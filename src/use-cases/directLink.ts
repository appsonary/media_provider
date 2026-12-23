/**
 * Caso de uso: Parsing e resolução de links diretos de mídia (com enriquecimento de artistas relacionados).
 */

import {
  ArtistSearchResult,
  AudioStreamResult,
  SearchPageResult,
  TrackSummary,
} from '../contract/mediaProvider';
import {
  extractTrackMetadata,
  formatDurationSeconds,
} from '../contract/trackMetadata';
import {
  isProviderGenericArtistName,
  pickPreferredTrackArtist,
  resolveStreamArtist,
} from '../parsers/providerMetadata';
import {
  InnerTubeClient,
  YTM_SONGS_SEARCH_PARAMS,
} from '../infra/innerTubeClient';
import { parseArtistBrowsePayload } from '../parsers/browseParsers';
import { parsePlaylistPanelItems } from '../parsers/radioParsers';
import { parseInnerTubeAudioStream } from './extractAudioStream';
import {
  artistCandidateMatchesQuery,
  artistMatchesInferred,
  DEFAULT_ARTIST_SEARCH_LIMIT,
  GENERIC_ARTIST_NAME_REGEX,
  normalizeArtistForMatch,
  normalizeArtistKey,
  parseYtmSearchTracksResponse,
  queryRequestsVideoVariant,
  TITLE_DASH_SEPARATOR_REGEX,
  TRIBUTE_OR_COVER_REGEX,
} from '../parsers/searchParsers';

const YOUTUBE_VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const YOUTUBE_ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
]);
const YOUTUBE_BARE_HOST_PREFIX_REGEX =
  /^(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)\//i;

/**
 * Extrai o ID de 11 caracteres apenas quando a entrada é uma URL válida de faixa individual.
 * Retorna null para buscas textuais comuns, outros domínios ou links puros de playlist.
 */
export function extractDirectMediaId(input: string): string | null {
  const trimmed = (input || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  let candidateUrl = trimmed;
  if (!/^https?:\/\//i.test(candidateUrl)) {
    if (!YOUTUBE_BARE_HOST_PREFIX_REGEX.test(candidateUrl)) {
      return null;
    }
    candidateUrl = `https://${candidateUrl}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_ALLOWED_HOSTS.has(host)) {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  let videoId: string | null = null;

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    videoId = segments.length === 1 ? segments[0] : null;
  } else if (segments.length === 1 && segments[0].toLowerCase() === 'watch') {
    videoId = parsed.searchParams.get('v');
  } else if (
    segments.length >= 2 &&
    ['shorts', 'live', 'embed', 'v'].includes(segments[0].toLowerCase())
  ) {
    videoId = segments[1];
  }

  return videoId && YOUTUBE_VIDEO_ID_REGEX.test(videoId) ? videoId : null;
}

function cleanArtistSeedName(raw?: string): string {
  if (!raw || isProviderGenericArtistName(raw)) return '';
  return raw
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBestArtistMatch(
  candidates: ArtistSearchResult[],
  seed: string,
  strict: boolean
): ArtistSearchResult | null {
  const valid = (candidates || []).filter(
    (a) => Boolean(a?.id && a?.name?.trim())
  );
  if (valid.length === 0) return null;

  const exactOrStrong = valid.find((a) => artistMatchesInferred(a.name, seed));
  if (exactOrStrong) return exactOrStrong;
  if (strict) return null;

  const seedIsTribute = TRIBUTE_OR_COVER_REGEX.test(seed);
  return (
    valid.find((a) => seedIsTribute || !TRIBUTE_OR_COVER_REGEX.test(a.name)) ||
    null
  );
}

export async function expandSingleArtistWithSimilar(
  artists: ArtistSearchResult[],
  postYtmBrowse: InnerTubeClient['postYtmBrowse'],
  timeoutMs: number = 5000
): Promise<ArtistSearchResult[]> {
  if (artists.length !== 1 || !artists[0]?.id?.startsWith('UC')) {
    return artists;
  }

  try {
    const bData = await postYtmBrowse(artists[0].id, undefined, timeoutMs);
    if (!bData) return artists;
    const parsed = parseArtistBrowsePayload(bData, artists[0].name);
    if (parsed.relatedArtists.length === 0) return artists;

    const merged: ArtistSearchResult[] = [artists[0]];
    const seenIds = new Set<string>([artists[0].id]);
    const seenNames = new Set<string>([normalizeArtistKey(artists[0].name)]);
    for (const similar of parsed.relatedArtists) {
      if (merged.length >= DEFAULT_ARTIST_SEARCH_LIMIT) break;
      const normName = normalizeArtistKey(similar.name);
      if (
        !similar.id ||
        !normName ||
        seenIds.has(similar.id) ||
        seenNames.has(normName)
      ) {
        continue;
      }
      seenIds.add(similar.id);
      seenNames.add(normName);
      merged.push(similar);
    }
    return merged;
  } catch {
    return artists;
  }
}

const OFFICIAL_VIDEO_TAG_STRIP_REGEX =
  /\s*(?:\((?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyric\s*video|visualizer|audio|hd|4k|hq|clipe\s*oficial|v[íi]deo\s*oficial|[áa]udio\s*oficial)\)|\[(?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyric\s*video|visualizer|audio|hd|4k|hq|clipe\s*oficial|v[íi]deo\s*oficial|[áa]udio\s*oficial)\])/gi;

const MAX_ATV_DURATION_DIFF_SEC = 15;
const DIRECT_LINK_UNAVAILABLE_MESSAGE =
  'Não foi possível carregar esta música a partir do link informado. Verifique se ele está correto e disponível.';

// Orçamento rígido abaixo do RPC_TIMEOUT_MS (15s) do host para garantir degradação graciosa
export const DEFAULT_DIRECT_LINK_BUDGET_MS = 10_000;
const PRIMARY_PLAYER_TIMEOUT_MS = 3_500;
const FALLBACK_METADATA_TIMEOUT_MS = 3_000;
const ATV_SEARCH_TIMEOUT_MS = 1_800;
const ENRICHMENT_TIMEOUT_MS = 3_500;
const RELATED_ARTISTS_TIMEOUT_MS = 2_000;
const BROWSE_SIMILAR_TIMEOUT_MS = 2_000;
const MIN_STAGE_BUDGET_MS = 350;

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallbackValue: T
): Promise<T> {
  if (timeoutMs <= 0) {
    promise.catch(() => undefined);
    return Promise.resolve(fallbackValue);
  }
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallbackValue);
      }
    }, timeoutMs);
    (timer as { unref?: () => void }).unref?.();

    promise.then(
      (value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallbackValue);
        }
      }
    );
  });
}

function withTimeoutReject<T>(
  promise: Promise<T>,
  timeoutMs: number,
  errorMessage: string
): Promise<T> {
  if (timeoutMs <= 0) {
    promise.catch(() => undefined);
    return Promise.reject(new Error(errorMessage));
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(errorMessage));
      }
    }, timeoutMs);
    (timer as { unref?: () => void }).unref?.();

    promise.then(
      (value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      },
      (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      }
    );
  });
}

async function tryResolveAtvCounterpart(
  primaryTrack: TrackSummary,
  postYtmSearch?: InnerTubeClient['postYtmSearch'],
  timeoutMs: number = ATV_SEARCH_TIMEOUT_MS
): Promise<TrackSummary> {
  if (!postYtmSearch || timeoutMs < MIN_STAGE_BUDGET_MS) return primaryTrack;
  if (isProviderGenericArtistName(primaryTrack.artist)) return primaryTrack;

  const rawTitleWithoutOfficial = (primaryTrack.title || '')
    .replace(/\s*\|\s*.*$/, '')
    .replace(OFFICIAL_VIDEO_TAG_STRIP_REGEX, '')
    .trim();
  if (!rawTitleWithoutOfficial || queryRequestsVideoVariant(rawTitleWithoutOfficial)) {
    return primaryTrack;
  }

  const meta = extractTrackMetadata(primaryTrack.title, primaryTrack.artist);
  const targetTitleNorm = normalizeArtistForMatch(meta.cleanTitle || '');
  const targetArtist = cleanArtistSeedName(meta.primaryArtist || primaryTrack.artist);
  if (!targetTitleNorm || !targetArtist) return primaryTrack;

  try {
    const data = await withTimeout(
      postYtmSearch(`${targetArtist} ${meta.cleanTitle}`, YTM_SONGS_SEARCH_PARAMS, timeoutMs),
      timeoutMs,
      null
    );
    if (!data) return primaryTrack;

    const candidates = parseYtmSearchTracksResponse(data, new Set<string>(), {
      kind: 'song',
    }).tracks.slice(0, 5);

    for (const atv of candidates) {
      const atvMeta = extractTrackMetadata(atv.title, atv.artist);
      const atvTitleNorm = normalizeArtistForMatch(atvMeta.cleanTitle || atv.title);
      if (atvTitleNorm !== targetTitleNorm) continue;

      const artistMatched =
        artistCandidateMatchesQuery(atv.artist, targetArtist) ||
        artistCandidateMatchesQuery(atvMeta.primaryArtist || '', targetArtist);
      if (!artistMatched) continue;

      if (
        atv.duration > 0 &&
        primaryTrack.duration > 0 &&
        Math.abs(atv.duration - primaryTrack.duration) > MAX_ATV_DURATION_DIFF_SEC
      ) {
        continue;
      }

      return atv;
    }
  } catch {
    // Fallback silencioso para manter o videoId exato do link
  }

  return primaryTrack;
}

export interface ResolveDirectLinkDeps {
  getAudioStream: (mediaId: string) => Promise<AudioStreamResult>;
  hasMockedAudioStream?: () => boolean;
  getCachedStream?: (mediaId: string) => AudioStreamResult | undefined;
  cacheStream?: (mediaId: string, stream: AudioStreamResult) => void;
  postPlayer?: InnerTubeClient['postPlayer'];
  fetchOEmbed?: InnerTubeClient['fetchOEmbed'];
  postYtmNext?: InnerTubeClient['postYtmNext'];
  getRelatedTracks: (
    mediaId: string,
    trackTitle?: string,
    trackArtist?: string,
    timeoutMs?: number
  ) => Promise<TrackSummary[]>;
  hasMockedRelatedTracks?: () => boolean;
  searchArtists: (
    query: string,
    limit?: number,
    timeoutMs?: number
  ) => Promise<ArtistSearchResult[]>;
  postYtmBrowse: InnerTubeClient['postYtmBrowse'];
  postYtmSearch?: InnerTubeClient['postYtmSearch'];
  budgetMs?: number;
}

interface ResolvedInitialTrack {
  initialTrack: TrackSummary;
  prefetchedRelated: TrackSummary[] | null;
}

export function createResolveDirectLinkUseCase({
  getAudioStream,
  hasMockedAudioStream,
  getCachedStream,
  cacheStream,
  postPlayer,
  fetchOEmbed,
  postYtmNext,
  getRelatedTracks,
  hasMockedRelatedTracks,
  searchArtists,
  postYtmBrowse,
  postYtmSearch,
  budgetMs = DEFAULT_DIRECT_LINK_BUDGET_MS,
}: ResolveDirectLinkDeps) {
  function buildTrackFromStream(videoId: string, stream: AudioStreamResult): TrackSummary {
    const initialId = stream.videoId || videoId;
    const duration = Math.max(0, Math.floor(stream.duration || 0));
    return {
      id: initialId,
      title: stream.title || 'Faixa Desconhecida',
      artist: stream.artist || 'Artista Desconhecido',
      duration,
      formattedDuration: formatDurationSeconds(duration),
      thumbnailUrl:
        stream.thumbnailUrl || `https://i.ytimg.com/vi/${initialId}/hqdefault.jpg`,
    };
  }

  async function resolveInitialTrack(
    videoId: string,
    remainingMs: () => number
  ): Promise<ResolvedInitialTrack> {
    if (hasMockedAudioStream?.() || !postPlayer) {
      const metadataBudget = Math.min(6_000, remainingMs());
      try {
        const stream = await withTimeoutReject(
          Promise.resolve().then(() => getAudioStream(videoId)),
          metadataBudget,
          'Direct link metadata timeout'
        );
        return {
          initialTrack: buildTrackFromStream(videoId, stream),
          prefetchedRelated: null,
        };
      } catch {
        throw new Error(DIRECT_LINK_UNAVAILABLE_MESSAGE);
      }
    }

    const cached = getCachedStream?.(videoId);
    if (cached) {
      return {
        initialTrack: buildTrackFromStream(videoId, cached),
        prefetchedRelated: null,
      };
    }

    const primaryTimeout = Math.min(PRIMARY_PLAYER_TIMEOUT_MS, remainingMs());
    if (primaryTimeout >= MIN_STAGE_BUDGET_MS) {
      const pData = await withTimeout(
        Promise.resolve()
          .then(() => postPlayer(videoId, primaryTimeout))
          .catch(() => null),
        primaryTimeout,
        null
      );

      const videoDetails = pData?.videoDetails;
      const playabilityStatus = pData?.playabilityStatus?.status;
      if (
        playabilityStatus !== 'ERROR' &&
        typeof videoDetails?.title === 'string' &&
        videoDetails.title.trim()
      ) {
        // Aproveita o payload já recebido para aquecer o cache de stream quando houver áudio direto
        if (cacheStream && playabilityStatus === 'OK') {
          try {
            cacheStream(videoId, parseInnerTubeAudioStream(videoId, pData));
          } catch {
            // Sem stream direto no player; ainda assim temos metadados completos
          }
        }

        const title = videoDetails.title.trim();
        const duration = Math.max(0, parseInt(videoDetails.lengthSeconds || '0', 10) || 0);
        const artist = resolveStreamArtist(
          videoDetails.author,
          title,
          videoDetails.shortDescription
        );
        return {
          initialTrack: {
            id: videoId,
            title,
            artist,
            duration,
            formattedDuration: formatDurationSeconds(duration),
            thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          },
          prefetchedRelated: null,
        };
      }
    }

    // Fallback leve e paralelo (oEmbed + YTM /next) sem entrar no loop pesado de instâncias Invidious
    const fallbackTimeout = Math.min(FALLBACK_METADATA_TIMEOUT_MS, remainingMs());
    if (fallbackTimeout < 150) {
      throw new Error(DIRECT_LINK_UNAVAILABLE_MESSAGE);
    }

    const [oembedSettled, nextSettled] = await Promise.allSettled([
      fetchOEmbed
        ? withTimeout(
            Promise.resolve()
              .then(() => fetchOEmbed(videoId, fallbackTimeout))
              .catch(() => null),
            fallbackTimeout,
            null
          )
        : Promise.resolve(null),
      postYtmNext
        ? withTimeout(
            Promise.resolve()
              .then(() => postYtmNext(videoId, undefined, fallbackTimeout))
              .catch(() => null),
            fallbackTimeout,
            null
          )
        : Promise.resolve(null),
    ]);

    const oembed = oembedSettled.status === 'fulfilled' ? oembedSettled.value : null;
    const nextData = nextSettled.status === 'fulfilled' ? nextSettled.value : null;

    const tabs =
      nextData?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
        ?.watchNextTabbedResultsRenderer?.tabs;
    const currentTab =
      tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer?.content
        ?.playlistPanelRenderer?.contents;
    const parsedNext = currentTab ? parsePlaylistPanelItems(currentTab, videoId) : null;
    const seedTrack = parsedNext?.seedTrack;

    const oembedTitle = typeof oembed?.title === 'string' ? oembed.title.trim() : '';
    if (!oembedTitle && !seedTrack) {
      throw new Error(DIRECT_LINK_UNAVAILABLE_MESSAGE);
    }

    const oembedArtist = oembedTitle
      ? resolveStreamArtist(oembed?.author_name, oembedTitle, null)
      : '';
    const title = oembedTitle || seedTrack!.title;
    const artist =
      seedTrack?.artist && !isProviderGenericArtistName(seedTrack.artist)
        ? pickPreferredTrackArtist(seedTrack.artist, oembedArtist, {
            trackTitle: seedTrack.title,
            streamTitle: oembedTitle || undefined,
            streamAuthor: oembed?.author_name,
            isOfficialArtTrack: false,
          })
        : oembedArtist || seedTrack?.artist || 'Artista Desconhecido';
    const duration = Math.max(0, Math.floor(seedTrack?.duration || 0));
    const thumbnailUrl =
      seedTrack?.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    return {
      initialTrack: {
        id: videoId,
        title,
        artist,
        duration,
        formattedDuration: formatDurationSeconds(duration),
        thumbnailUrl,
      },
      prefetchedRelated:
        parsedNext && parsedNext.tracks.length > 0 ? parsedNext.tracks : null,
    };
  }

  return async function resolveDirectLink(videoId: string): Promise<SearchPageResult> {
    const deadline = Date.now() + budgetMs;
    const remainingMs = () => Math.max(0, deadline - Date.now());

    const { initialTrack, prefetchedRelated } = await resolveInitialTrack(
      videoId,
      remainingMs
    );

    const remForAtv = remainingMs();
    const primaryTrack =
      remForAtv >= 2_200
        ? await tryResolveAtvCounterpart(
            initialTrack,
            postYtmSearch,
            Math.min(ATV_SEARCH_TIMEOUT_MS, remForAtv - 1_200)
          )
        : initialTrack;
    const resolvedId = primaryTrack.id;

    const extractedMeta = extractTrackMetadata(primaryTrack.title, primaryTrack.artist);
    const titleDashParts = (primaryTrack.title || '').split(TITLE_DASH_SEPARATOR_REGEX);
    const rightSideTitleCandidate =
      titleDashParts.length >= 2
        ? cleanArtistSeedName(titleDashParts[1].replace(/\s*[\(\[].*?[\)\]]/g, ''))
        : '';
    const channelArtistSeed = cleanArtistSeedName(primaryTrack.artist);
    const isCompactedChannelHandle =
      /(?:vevo|official)$/i.test(channelArtistSeed) ||
      (channelArtistSeed.length >= 6 && !/\s/.test(channelArtistSeed));

    const primarySeeds: Array<{ name: string; strict: boolean }> = [];
    const primarySeedKeys = new Set<string>();
    const addPrimarySeed = (rawName: string, strict: boolean) => {
      const cleaned = cleanArtistSeedName(rawName);
      const key = normalizeArtistKey(cleaned);
      if (!key || GENERIC_ARTIST_NAME_REGEX.test(cleaned) || primarySeedKeys.has(key)) {
        return;
      }
      primarySeedKeys.add(key);
      primarySeeds.push({ name: cleaned, strict });
    };

    addPrimarySeed(channelArtistSeed, !isCompactedChannelHandle);
    addPrimarySeed(extractedMeta.primaryArtist || '', true);
    if (rightSideTitleCandidate) {
      addPrimarySeed(rightSideTitleCandidate, true);
    }

    const canReusePrefetchedRelated = Boolean(
      prefetchedRelated &&
        resolvedId === initialTrack.id &&
        !hasMockedRelatedTracks?.()
    );

    const enrichBudget = Math.min(ENRICHMENT_TIMEOUT_MS, remainingMs());
    let rawRelated: TrackSummary[] = [];
    let primaryArtistBatches: ArtistSearchResult[][] = [];

    if (enrichBudget >= MIN_STAGE_BUDGET_MS) {
      const relatedPromise = canReusePrefetchedRelated
        ? Promise.resolve(prefetchedRelated!)
        : withTimeout(
            Promise.resolve()
              .then(() =>
                getRelatedTracks(
                  resolvedId,
                  primaryTrack.title,
                  primaryTrack.artist,
                  enrichBudget
                )
              )
              .catch(() => [] as TrackSummary[]),
            enrichBudget,
            [] as TrackSummary[]
          );

      const primaryArtistPromises = primarySeeds.map(({ name }) =>
        withTimeout(
          Promise.resolve()
            .then(() => searchArtists(name, 4, enrichBudget))
            .catch(() => [] as ArtistSearchResult[]),
          enrichBudget,
          [] as ArtistSearchResult[]
        )
      );

      const [relatedSettled, ...primaryArtistSettled] = await Promise.allSettled([
        relatedPromise,
        ...primaryArtistPromises,
      ]);

      rawRelated = relatedSettled.status === 'fulfilled' ? relatedSettled.value || [] : [];
      primaryArtistBatches = primaryArtistSettled.map((res) =>
        res.status === 'fulfilled' ? res.value || [] : []
      );
    } else if (canReusePrefetchedRelated) {
      rawRelated = prefetchedRelated!;
    }

    const seenIds = new Set<string>([primaryTrack.id]);
    const uniqueRelated: TrackSummary[] = [];
    for (const item of rawRelated) {
      if (!item?.id || seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      uniqueRelated.push(item);
    }

    const relatedArtistCounts = new Map<string, { name: string; count: number }>();
    for (const item of uniqueRelated) {
      const itemMeta = extractTrackMetadata(item.title, item.artist);
      const candidateName = cleanArtistSeedName(itemMeta.primaryArtist || item.artist);
      const key = normalizeArtistKey(candidateName);
      if (
        !key ||
        primarySeedKeys.has(key) ||
        GENERIC_ARTIST_NAME_REGEX.test(candidateName)
      ) {
        continue;
      }
      const existing = relatedArtistCounts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        relatedArtistCounts.set(key, { name: candidateName, count: 1 });
      }
    }

    const relatedSeeds = Array.from(relatedArtistCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
      .map((entry) => entry.name);

    const remRelatedArtists = remainingMs();
    let relatedArtistBatches: ArtistSearchResult[][] = [];
    if (relatedSeeds.length > 0 && remRelatedArtists >= MIN_STAGE_BUDGET_MS) {
      const relatedArtistsTimeout = Math.min(RELATED_ARTISTS_TIMEOUT_MS, remRelatedArtists);
      const settledRelatedArtists = await Promise.allSettled(
        relatedSeeds.map((seed) =>
          withTimeout(
            Promise.resolve()
              .then(() => searchArtists(seed, 4, relatedArtistsTimeout))
              .catch(() => [] as ArtistSearchResult[]),
            relatedArtistsTimeout,
            [] as ArtistSearchResult[]
          )
        )
      );
      relatedArtistBatches = settledRelatedArtists.map((res) =>
        res.status === 'fulfilled' ? res.value || [] : []
      );
    }

    const artists: ArtistSearchResult[] = [];
    const seenArtistIds = new Set<string>();
    const seenArtistNames = new Set<string>();
    const appendArtist = (candidate: ArtistSearchResult | null | undefined) => {
      if (!candidate?.id || !candidate.name?.trim()) return;
      if (artists.length >= DEFAULT_ARTIST_SEARCH_LIMIT) return;
      const normName = normalizeArtistKey(candidate.name);
      if (!normName || seenArtistIds.has(candidate.id) || seenArtistNames.has(normName)) {
        return;
      }
      seenArtistIds.add(candidate.id);
      seenArtistNames.add(normName);
      artists.push(candidate);
    };

    primarySeeds.forEach(({ name, strict }, idx) => {
      appendArtist(pickBestArtistMatch(primaryArtistBatches[idx] || [], name, strict));
    });
    relatedSeeds.forEach((seed, idx) => {
      appendArtist(pickBestArtistMatch(relatedArtistBatches[idx] || [], seed, true));
    });

    const remBrowse = remainingMs();
    const expandedArtists =
      artists.length === 1 && artists[0]?.id?.startsWith('UC') && remBrowse >= MIN_STAGE_BUDGET_MS
        ? await withTimeout(
            expandSingleArtistWithSimilar(
              artists,
              postYtmBrowse,
              Math.min(BROWSE_SIMILAR_TIMEOUT_MS, remBrowse)
            ),
            Math.min(BROWSE_SIMILAR_TIMEOUT_MS, remBrowse),
            artists
          )
        : artists;

    return {
      tracks: [primaryTrack, ...uniqueRelated],
      artists: expandedArtists,
      continuationToken: null,
    };
  };
}
