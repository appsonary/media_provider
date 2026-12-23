/**
 * Parser puro e curadoria para painéis de rádio e faixas relacionadas (/youtubei/v1/next e aba MPTRt_).
 */

import { TrackArtistCredit, TrackSummary } from '../contract/mediaProvider';
import {
  extractTrackMetadata,
  formatDurationSeconds,
  isValidMusicTrack,
  OFFICIAL_TITLE_TAG_REGEX,
  parseDurationToSeconds,
} from '../contract/trackMetadata';
import {
  extractBrowseSections,
  getBrowsePageType,
  joinRunsText,
  parseMusicListTrackItem,
} from './browseParsers';
import { KARAOKE_OR_TRIBUTE_REGEX } from './providerMetadata';
import { normalizeArtistForMatch, upgradeYtmTrackThumbUrl } from './searchParsers';

export const MAX_RECOMMENDATION_DURATION_SEC = 720; // 12 min
export const DEFAULT_RECOMMENDATION_POOL_SIZE = 35;

const AMATEUR_COVER_REGEX =
  /(?:\(|\[|\||[-–—]\s*|\b(?:acoustic|piano|guitar|vocal|violin|cello|ukulele|drum|bass|fingerstyle|lo-?fi|amateur|full|english|portuguese|spanish|male|female|slow)\s+)cover\b|\bcover\s+(?:by|de|por|version|vers[ãa]o)\b|\([^)]*\bcover\b[^)]*\)|\[[^\]]*\bcover\b[^\]]*\]/i;

const GIMMICK_EDIT_REGEX =
  /\b(?:sped\s*up|speed\s*up|slowed(?:\s*(?:\+|&|and|e)?\s*reverb)?|reverb\s*only|nightcore|daycore|8d(?:\s+audio)?|bass\s+boosted|chopped\s*(?:and|&|\+)\s*screwed|pitched\s*(?:up|down)|tiktok\s+version|looped|1\s*hour|10\s*hours?)\b/i;

const NON_SONG_RECOMMENDATION_REGEX =
  /\b(?:reacts?|reaction|reagindo|review|breakdown|tutorial|lesson|aula|interview|entrevista|podcast|full\s+album|[áa]lbum\s+completo|full\s+(?:live\s+)?set|dj\s+set|megamix|nonstop\s+mix|\d+\s*(?:hour|hr|minute|min)\s+mix|compilation|compila[çc][ãa]o|playlist\s+mix|mashup|type\s+beat|backing\s+track|minus\s+one|playthrough|guitar\s+tab)\b/i;

const SUBTITLE_TRANSLATION_TAG_REGEX =
  /[\(\[][^)\]]*\b(?:legenda(?:do)?|tradu[çc][ãa]o|traduzido)\b[^)\]]*[\)\]]/i;

const VIDEO_TAG_TITLE_REGEX =
  /[\(\[][^)\]]*\b(?:official\s*(?:music\s*)?video|music\s*video|lyric\s*video|official\s*lyric\s*video|official\s*visualizer|visualizer|clipe\s*oficial|v[íi]deo\s*oficial|mv)\b[^)\]]*[\)\]]|\bofficial\s+(?:music\s+)?video\b/i;

const OTHER_PERFORMANCES_SHELF_REGEX =
  /outras\s+apresenta|other\s+performances|vers[õo]es|covers?/i;

const SIMILAR_SONGS_SHELF_REGEX =
  /talvez\s+voc[êe]\s+tamb[ée]m\s+goste|you\s+might\s+also\s+like|similar\s+songs|m[úu]sicas?\s+(?:similares|parecidas|relacionadas)/i;

export type RecommendationQualityTier = 0 | 1 | 2 | 3;

export interface RecommendationCandidate {
  track: TrackSummary;
  musicVideoType?: string;
  tier: RecommendationQualityTier;
}

export interface ParsedPlaylistPanel {
  tracks: TrackSummary[];
  candidates: RecommendationCandidate[];
  continuationToken?: string;
  seedTitle?: string;
  seedArtist?: string;
  seedTrack?: TrackSummary;
}

export function isCleanRecommendationTrack(track: TrackSummary): boolean {
  if (!isValidMusicTrack(track)) return false;
  if (track.duration > MAX_RECOMMENDATION_DURATION_SEC) return false;

  const title = (track.title || '').trim();
  const artist = (track.artist || '').trim();

  if (KARAOKE_OR_TRIBUTE_REGEX.test(title) || KARAOKE_OR_TRIBUTE_REGEX.test(artist)) {
    return false;
  }
  if (
    AMATEUR_COVER_REGEX.test(title) ||
    GIMMICK_EDIT_REGEX.test(title) ||
    NON_SONG_RECOMMENDATION_REGEX.test(title) ||
    SUBTITLE_TRANSLATION_TAG_REGEX.test(title)
  ) {
    return false;
  }
  if (NON_SONG_RECOMMENDATION_REGEX.test(artist)) {
    return false;
  }

  return true;
}

export function classifyRecommendationTier(
  track: Pick<TrackSummary, 'title'>,
  musicVideoType?: string
): RecommendationQualityTier {
  const hasVideoTag = VIDEO_TAG_TITLE_REGEX.test(track.title || '');
  if (musicVideoType === 'MUSIC_VIDEO_TYPE_UGC') return 3;
  if (musicVideoType === 'MUSIC_VIDEO_TYPE_ATV') return hasVideoTag ? 2 : 0;
  if (
    musicVideoType === 'MUSIC_VIDEO_TYPE_OMV' ||
    musicVideoType === 'MUSIC_VIDEO_TYPE_OFFICIAL_SOURCE_MUSIC'
  ) {
    return hasVideoTag ? 2 : 1;
  }
  return hasVideoTag ? 2 : 0;
}

export function buildRecommendationSongKey(title?: string, artist?: string): string {
  const strippedTitle = (title || '')
    .replace(VIDEO_TAG_TITLE_REGEX, '')
    .replace(OFFICIAL_TITLE_TAG_REGEX, '')
    .trim();
  const meta = extractTrackMetadata(strippedTitle || title, artist);
  const titleNorm = normalizeArtistForMatch(meta.cleanTitle || strippedTitle || title || '');
  const artistNorm = normalizeArtistForMatch(meta.primaryArtist || artist || '');
  return titleNorm && artistNorm ? `${titleNorm}::${artistNorm}` : '';
}

export interface CurateRecommendationsOptions {
  excludeId?: string;
  excludeSongKey?: string;
  maxCount?: number;
  maxPerArtist?: number;
}

/**
 * Filtra ruído, deduplica faixas da mesma música preferindo áudio oficial de catálogo (ATV)
 * sobre videoclipes/UGC e aplica diversidade suave por artista preservando a relevância.
 */
export function curateRecommendationTracks(
  candidates: RecommendationCandidate[],
  options: CurateRecommendationsOptions = {}
): TrackSummary[] {
  const {
    excludeId,
    excludeSongKey,
    maxCount = DEFAULT_RECOMMENDATION_POOL_SIZE,
    maxPerArtist = 4,
  } = options;

  const deduped: RecommendationCandidate[] = [];
  const indexById = new Map<string, number>();
  const indexBySongKey = new Map<string, number>();

  for (const cand of candidates) {
    const track = cand?.track;
    if (!track?.id || (excludeId && track.id === excludeId)) continue;
    if (!isCleanRecommendationTrack(track)) continue;

    const songKey = buildRecommendationSongKey(track.title, track.artist);
    if (excludeSongKey && songKey && songKey === excludeSongKey) continue;

    const existingIdx =
      indexById.get(track.id) ??
      (songKey ? indexBySongKey.get(songKey) : undefined);

    if (existingIdx !== undefined) {
      const existing = deduped[existingIdx];
      if (cand.tier < existing.tier) {
        const enrichedTrack: TrackSummary =
          track.duration === 0 && existing.track.duration > 0
            ? {
                ...track,
                duration: existing.track.duration,
                formattedDuration: existing.track.formattedDuration,
              }
            : track;
        deduped[existingIdx] = { ...cand, track: enrichedTrack };
        indexById.set(enrichedTrack.id, existingIdx);
      } else if (existing.track.duration === 0 && track.duration > 0) {
        deduped[existingIdx] = {
          ...existing,
          track: {
            ...existing.track,
            duration: track.duration,
            formattedDuration: track.formattedDuration,
          },
        };
      }
      continue;
    }

    const idx = deduped.length;
    deduped.push(cand);
    indexById.set(track.id, idx);
    if (songKey) {
      indexBySongKey.set(songKey, idx);
    }
  }

  const tier0 = deduped.filter((c) => c.tier === 0);
  const tier1 = deduped.filter((c) => c.tier === 1);
  const tier2 = deduped.filter((c) => c.tier === 2);
  const tier3 = deduped.filter((c) => c.tier === 3);

  const ordered: TrackSummary[] = tier0.map((c) => c.track);
  if (ordered.length < 20 && tier1.length > 0) {
    const fillLimit = tier0.length === 0 ? maxCount : Math.min(maxCount, 25);
    for (const c of tier1) {
      if (ordered.length >= fillLimit) break;
      ordered.push(c.track);
    }
  }
  if (ordered.length < 10 && tier2.length > 0) {
    for (const c of tier2) {
      if (ordered.length >= 15) break;
      ordered.push(c.track);
    }
  }
  if (ordered.length === 0 && tier3.length > 0) {
    for (const c of tier3) {
      if (ordered.length >= 10) break;
      ordered.push(c.track);
    }
  }

  if (maxPerArtist <= 0 || ordered.length <= 20) {
    return ordered.slice(0, maxCount);
  }

  const selected: TrackSummary[] = [];
  const overflow: TrackSummary[] = [];
  const artistCounts = new Map<string, number>();

  for (const track of ordered) {
    const meta = extractTrackMetadata(track.title, track.artist);
    const artistKey = normalizeArtistForMatch(meta.primaryArtist || track.artist || '');
    const count = artistKey ? artistCounts.get(artistKey) || 0 : 0;
    if (!artistKey || count < maxPerArtist) {
      if (artistKey) artistCounts.set(artistKey, count + 1);
      selected.push(track);
    } else {
      overflow.push(track);
    }
  }

  const minFloor = Math.min(20, maxCount);
  for (const track of overflow) {
    if (selected.length >= minFloor) break;
    selected.push(track);
  }

  return selected.slice(0, maxCount);
}

/**
 * Extrai o browseId `MPTRt_...` da aba "Relacionados" retornada por /youtubei/v1/next.
 */
export function extractRelatedTabBrowseId(nextData: any): string | null {
  const tabs =
    nextData?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
      ?.watchNextTabbedResultsRenderer?.tabs;
  if (!Array.isArray(tabs)) return null;

  for (const tab of tabs) {
    const browseId = tab?.tabRenderer?.endpoint?.browseEndpoint?.browseId;
    if (typeof browseId === 'string' && browseId.startsWith('MPTRt_')) {
      return browseId;
    }
  }
  return null;
}

/**
 * Extrai candidatos de faixas similares da aba "Relacionados" (`MPTRt_...`),
 * ignorando a prateleira "Outras apresentações" (covers/sped up/remixes).
 */
export function parseRelatedBrowseTracks(
  browseData: any,
  excludeId?: string
): RecommendationCandidate[] {
  const sections =
    browseData?.contents?.sectionListRenderer?.contents ||
    extractBrowseSections(browseData);
  if (!Array.isArray(sections)) return [];

  const shelves: Array<{ title: string; contents: any[] }> = [];
  for (const section of sections) {
    const carousel = section?.musicCarouselShelfRenderer;
    if (!carousel || !Array.isArray(carousel.contents)) continue;
    const hasTrackItems = carousel.contents.some((it: any) => it?.musicResponsiveListItemRenderer);
    if (!hasTrackItems) continue;

    const shelfTitle = joinRunsText(
      carousel?.header?.musicCarouselShelfBasicHeaderRenderer?.title?.runs
    );
    if (OTHER_PERFORMANCES_SHELF_REGEX.test(shelfTitle)) continue;

    shelves.push({ title: shelfTitle, contents: carousel.contents });
  }

  if (shelves.length === 0) return [];
  const primaryShelf =
    shelves.find((s) => SIMILAR_SONGS_SHELF_REGEX.test(s.title)) || shelves[0];

  const candidates: RecommendationCandidate[] = [];
  for (const entry of primaryShelf.contents) {
    const renderer = entry?.musicResponsiveListItemRenderer;
    if (!renderer) continue;

    const track = parseMusicListTrackItem(renderer, 'Artista Desconhecido');
    if (!track || (excludeId && track.id === excludeId)) continue;

    const musicVideoType =
      renderer?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
        ?.playNavigationEndpoint?.watchEndpoint?.watchEndpointMusicSupportedConfigs
        ?.watchEndpointMusicConfig?.musicVideoType ||
      renderer?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]
        ?.navigationEndpoint?.watchEndpoint?.watchEndpointMusicSupportedConfigs
        ?.watchEndpointMusicConfig?.musicVideoType;

    candidates.push({
      track,
      musicVideoType,
      tier: classifyRecommendationTier(track, musicVideoType),
    });
  }

  return candidates;
}

export function parsePlaylistPanelItems(
  contents: any[],
  excludeId?: string
): ParsedPlaylistPanel {
  const candidates: RecommendationCandidate[] = [];
  let continuationToken: string | undefined;
  let seedTitle: string | undefined;
  let seedArtist: string | undefined;
  let seedTrack: TrackSummary | undefined;

  if (!Array.isArray(contents)) {
    return { tracks: [], candidates: [] };
  }

  for (const item of contents) {
    const contToken =
      item?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
    if (contToken) {
      continuationToken = contToken;
      continue;
    }

    const renderer =
      item?.playlistPanelVideoRenderer ||
      item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
    if (!renderer || !renderer.videoId) continue;

    const rawTitle =
      renderer.title?.runs?.[0]?.text ||
      renderer.title?.simpleText ||
      '';
    const rawArtist =
      renderer.shortBylineText?.runs?.[0]?.text ||
      renderer.longBylineText?.runs?.[0]?.text ||
      '';
    const title = rawTitle || 'Música';
    const artist = rawArtist || 'Artista';

    if (renderer.videoId === excludeId) {
      seedTitle = title;
      seedArtist = artist;
      if (rawTitle.trim()) {
        const rawSeedLen =
          renderer.lengthText?.runs?.[0]?.text ||
          renderer.lengthText?.simpleText ||
          '';
        const seedDuration = rawSeedLen ? parseDurationToSeconds(rawSeedLen) : 0;
        const seedThumbs = renderer.thumbnail?.thumbnails;
        const rawSeedThumb =
          Array.isArray(seedThumbs) && seedThumbs.length > 0
            ? seedThumbs[seedThumbs.length - 1]?.url || ''
            : '';
        seedTrack = {
          id: renderer.videoId,
          title: rawTitle.trim(),
          artist: rawArtist.trim() || 'Artista Desconhecido',
          duration: seedDuration,
          formattedDuration: formatDurationSeconds(seedDuration),
          thumbnailUrl:
            upgradeYtmTrackThumbUrl(rawSeedThumb) ||
            `https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`,
        };
      }
      continue;
    }

    const lengthText =
      renderer.lengthText?.runs?.[0]?.text ||
      renderer.lengthText?.simpleText ||
      '3:30';
    const duration = parseDurationToSeconds(lengthText);
    const thumbs = renderer.thumbnail?.thumbnails;
    const rawThumb =
      Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url || '' : '';
    const thumbnailUrl =
      upgradeYtmTrackThumbUrl(rawThumb) ||
      `https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`;

    const longBylineRuns = Array.isArray(renderer.longBylineText?.runs)
      ? renderer.longBylineText.runs
      : [];
    const shortBylineRuns = Array.isArray(renderer.shortBylineText?.runs)
      ? renderer.shortBylineText.runs
      : [];
    const bylineRuns = longBylineRuns.length > 0 ? longBylineRuns : shortBylineRuns;

    const artistCredits: TrackArtistCredit[] = [];
    const seenCreditKeys = new Set<string>();
    let albumText: string | undefined;

    for (const run of bylineRuns) {
      const runText = typeof run?.text === 'string' ? run.text.trim() : '';
      if (!runText || runText === '•' || runText === '·' || runText === '&' || runText === ',') {
        continue;
      }
      const browseId = run?.navigationEndpoint?.browseEndpoint?.browseId;
      const pageType = getBrowsePageType(run?.navigationEndpoint);

      if (
        !albumText &&
        (pageType === 'MUSIC_PAGE_TYPE_ALBUM' ||
          (typeof browseId === 'string' && browseId.startsWith('MPREb_')))
      ) {
        albumText = runText;
        continue;
      }

      const isArtistRun =
        pageType === 'MUSIC_PAGE_TYPE_ARTIST' ||
        (typeof browseId === 'string' &&
          browseId.startsWith('UC') &&
          pageType !== 'MUSIC_PAGE_TYPE_USER_CHANNEL');
      if (!isArtistRun) continue;
      const key = `${runText.toLowerCase()}::${typeof browseId === 'string' ? browseId : ''}`;
      if (seenCreditKeys.has(key)) continue;
      seenCreditKeys.add(key);
      artistCredits.push({
        name: runText,
        ...(typeof browseId === 'string' && browseId.startsWith('UC') ? { id: browseId } : {}),
      });
    }

    const musicVideoType =
      renderer?.navigationEndpoint?.watchEndpoint?.watchEndpointMusicSupportedConfigs
        ?.watchEndpointMusicConfig?.musicVideoType;

    const track: TrackSummary = {
      id: renderer.videoId,
      title,
      artist,
      ...(artistCredits.length > 0 ? { artists: artistCredits } : {}),
      ...(albumText ? { album: albumText } : {}),
      duration,
      formattedDuration: lengthText,
      thumbnailUrl,
    };

    candidates.push({
      track,
      musicVideoType,
      tier: classifyRecommendationTier(track, musicVideoType),
    });
  }

  const seedSongKey =
    seedTitle && seedArtist
      ? buildRecommendationSongKey(seedTitle, seedArtist)
      : undefined;

  const tracks = curateRecommendationTracks(candidates, {
    excludeId,
    excludeSongKey: seedSongKey || undefined,
    maxCount: DEFAULT_RECOMMENDATION_POOL_SIZE,
    maxPerArtist: 0, // Preserva a ordem bruta do painel quando parsePlaylistPanelItems é chamado diretamente
  });

  return { tracks, candidates, continuationToken, seedTitle, seedArtist, seedTrack };
}
