/**
 * Casos de uso: Faixas relacionadas, conteúdo relacionado e Rádio Infinita (por faixa ou artista).
 */

import {
  ArtistSearchResult,
  AudioStreamResult,
  RadioResult,
  RelatedContentPayload,
  TrackSummary,
} from '../contract/mediaProvider';
import { extractTrackMetadata } from '../contract/trackMetadata';
import { InnerTubeClient } from '../infra/innerTubeClient';
import { createTtlCache } from '../infra/ttlCache';
import {
  ArtistRadioEndpoint,
  extractArtistRadioEndpoint,
  parseArtistBrowsePayload,
} from '../parsers/browseParsers';
import {
  buildRecommendationSongKey,
  classifyRecommendationTier,
  curateRecommendationTracks,
  DEFAULT_RECOMMENDATION_POOL_SIZE,
  extractRelatedTabBrowseId,
  parsePlaylistPanelItems,
  parseRelatedBrowseTracks,
  RecommendationCandidate,
} from '../parsers/radioParsers';
import {
  artistCandidateMatchesQuery,
  extractVideoId,
  normalizeArtistForMatch,
} from '../parsers/searchParsers';

const ARTIST_RADIO_ENDPOINT_CACHE_TTL_MS = 30 * 60 * 1000; // 30 min (apenas metadado do playlistId RDEM, nunca as faixas)
const ARTIST_RADIO_BUDGET_MS = 11_000; // Teto global abaixo do RPC_TIMEOUT_MS (15s) da WebView do host
const MIN_STAGE_BUDGET_MS = 350;
const NEXT_RADIO_TIMEOUT_MS = 5_500;
const RELATED_TAB_BROWSE_TIMEOUT_MS = 3_000;
const ARTIST_BROWSE_TIMEOUT_MS = 4_500;
const ARTIST_SEARCH_TIMEOUT_MS = 3_500;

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

interface CachedArtistRadioSource {
  channelId?: string;
  radioEndpoint?: ArtistRadioEndpoint;
  fallbackSeedVideoId?: string;
}

export interface RadioAndRelatedDeps {
  innerTube: Pick<InnerTubeClient, 'postYtmNext' | 'postYtmBrowse'>;
  searchTracks: (query: string) => Promise<TrackSummary[]>;
  searchArtists?: (
    query: string,
    limit?: number,
    timeoutMs?: number
  ) => Promise<ArtistSearchResult[]>;
  getCachedStream: (mediaId: string) => AudioStreamResult | undefined;
}

function extractNextContinuationToken(panel: any, parsedToken?: string): string | undefined {
  return (
    parsedToken ||
    panel?.continuations?.[0]?.nextRadioContinuationData?.continuation ||
    panel?.continuations?.[0]?.nextContinuationData?.continuation
  );
}

function extractPlaylistPanel(data: any): any {
  return (
    data?.continuationContents?.playlistPanelContinuation ||
    data?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
      ?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.musicQueueRenderer?.content?.playlistPanelRenderer
  );
}

export function createRadioAndRelatedUseCases({
  innerTube,
  searchTracks,
  searchArtists,
  getCachedStream,
}: RadioAndRelatedDeps) {
  // Cacheia somente o mapeamento estático artista -> endpoint RDEM (sem congelar a lista de músicas)
  const artistRadioSourceCache = createTtlCache<CachedArtistRadioSource>(
    ARTIST_RADIO_ENDPOINT_CACHE_TTL_MS
  );

  async function fetchRelatedTabCandidates(
    nextData: any,
    excludeId: string
  ): Promise<RecommendationCandidate[]> {
    const relatedBrowseId = extractRelatedTabBrowseId(nextData);
    if (!relatedBrowseId || !innerTube.postYtmBrowse) return [];

    try {
      const browseData = await innerTube.postYtmBrowse(
        relatedBrowseId,
        undefined,
        RELATED_TAB_BROWSE_TIMEOUT_MS
      );
      return browseData ? parseRelatedBrowseTracks(browseData, excludeId) : [];
    } catch {
      return [];
    }
  }

  async function getRelatedTracks(
    videoId: string,
    trackTitle?: string,
    trackArtist?: string,
    timeoutMs?: number
  ): Promise<TrackSummary[]> {
    const cleanId = extractVideoId(videoId.trim()) || videoId.trim();
    if (!cleanId) return [];

    const hasBudget = typeof timeoutMs === 'number';
    let discoveredTitle = trackTitle;
    let discoveredArtist = trackArtist;

    if (!discoveredTitle || !discoveredArtist) {
      const cached = getCachedStream(cleanId);
      if (cached) {
        discoveredTitle = discoveredTitle || cached.title;
        discoveredArtist = discoveredArtist || cached.artist;
      }
    }

    let nextData: any = null;
    let rdamvmCandidates: RecommendationCandidate[] = [];

    try {
      if (!hasBudget || timeoutMs! > 150) {
        nextData = await innerTube.postYtmNext(
          cleanId,
          undefined,
          hasBudget ? Math.min(8000, timeoutMs!) : NEXT_RADIO_TIMEOUT_MS
        );
        if (nextData) {
          const panel = extractPlaylistPanel(nextData);
          const parsed = parsePlaylistPanelItems(panel?.contents || [], cleanId);
          if (parsed.seedTitle && !discoveredTitle) {
            discoveredTitle = parsed.seedTitle;
          }
          if (parsed.seedArtist && !discoveredArtist) {
            discoveredArtist = parsed.seedArtist;
          }
          rdamvmCandidates = parsed.candidates;
        }
      }
    } catch (err) {
      console.warn('[InnerTube] Falha ao obter faixas relacionadas via next:', err);
    }

    const seedSongKey =
      discoveredTitle && discoveredArtist
        ? buildRecommendationSongKey(discoveredTitle, discoveredArtist)
        : undefined;

    // Em modo com orçamento estrito (ex.: link direto), mantém 1 única chamada de rede
    if (hasBudget) {
      return curateRecommendationTracks(rdamvmCandidates, {
        excludeId: cleanId,
        excludeSongKey: seedSongKey || undefined,
        maxCount: DEFAULT_RECOMMENDATION_POOL_SIZE,
        maxPerArtist: 4,
      });
    }

    // Enriquece com a aba "Relacionados" (MPTRt_) do YTM: faixas ATV de altíssima similaridade sonora
    const similarCandidates = nextData
      ? await fetchRelatedTabCandidates(nextData, cleanId)
      : [];

    const combined = curateRecommendationTracks(
      [...similarCandidates, ...rdamvmCandidates],
      {
        excludeId: cleanId,
        excludeSongKey: seedSongKey || undefined,
        maxCount: DEFAULT_RECOMMENDATION_POOL_SIZE,
        maxPerArtist: 4,
      }
    );

    if (combined.length > 0) {
      return combined;
    }

    // Fallback textual apenas quando o grafo musical (/next + MPTRt) não retornou nenhuma faixa
    const hasExplicitMetadata = Boolean(
      (discoveredTitle && discoveredTitle.trim()) ||
        (discoveredArtist && discoveredArtist.trim())
    );
    const meta = extractTrackMetadata(discoveredTitle, discoveredArtist);
    const validPrimaryArtist =
      meta.primaryArtist &&
      !/^artista(?:\s+desconhecido)?$/i.test(meta.primaryArtist)
        ? meta.primaryArtist
        : '';

    try {
      const queries: string[] = [];
      if (validPrimaryArtist && meta.cleanTitle && meta.cleanTitle !== 'Música') {
        queries.push(`${validPrimaryArtist} official audio`);
        queries.push(`${validPrimaryArtist} ${meta.cleanTitle}`);
      } else if (validPrimaryArtist) {
        queries.push(`${validPrimaryArtist} official audio`);
      } else if (hasExplicitMetadata && meta.cleanTitle) {
        queries.push(`${meta.cleanTitle} official audio`);
      } else {
        queries.push(cleanId);
      }

      if (meta.secondaryArtist) {
        queries.push(`${validPrimaryArtist || meta.cleanTitle} ${meta.secondaryArtist}`);
      }

      const fallbackCandidates: RecommendationCandidate[] = [];
      for (const q of queries) {
        const results = await searchTracks(q).catch(() => [] as TrackSummary[]);
        for (const item of results) {
          fallbackCandidates.push({
            track: item,
            tier: classifyRecommendationTier(item),
          });
        }
        if (fallbackCandidates.length >= 25) break;
      }

      return curateRecommendationTracks(fallbackCandidates, {
        excludeId: cleanId,
        excludeSongKey: seedSongKey || undefined,
        maxCount: 25,
        maxPerArtist: 4,
      });
    } catch {
      return [];
    }
  }

  async function getRelatedContent(
    videoId: string,
    trackTitle?: string,
    trackArtist?: string
  ): Promise<RelatedContentPayload> {
    const relatedTracks = await getRelatedTracks(videoId, trackTitle, trackArtist);
    const first = relatedTracks[0];
    return {
      videoId,
      relatedTracks,
      artistRadioPrompt: first
        ? {
            title: `Rádio de ${first.artist}`,
            subtitle: 'Descobertas e faixas similares',
            thumbnailUrl: first.thumbnailUrl,
          }
        : undefined,
    };
  }

  async function getTrackRadio(
    videoId: string,
    continuationToken?: string,
    trackTitle?: string,
    trackArtist?: string
  ): Promise<RadioResult> {
    const cleanId = extractVideoId(videoId.trim()) || videoId.trim();
    if (!cleanId) {
      return { seedId: '', title: 'Rádio', tracks: [] };
    }

    try {
      const data = await innerTube.postYtmNext(
        cleanId,
        continuationToken,
        NEXT_RADIO_TIMEOUT_MS
      );
      if (data) {
        const panel = extractPlaylistPanel(data);
        const parsed = parsePlaylistPanelItems(panel?.contents || [], cleanId);
        const nextToken = extractNextContinuationToken(panel, parsed.continuationToken);

        const seedTitle = trackTitle || parsed.seedTitle;
        const seedArtist = trackArtist || parsed.seedArtist;
        const seedSongKey =
          seedTitle && seedArtist
            ? buildRecommendationSongKey(seedTitle, seedArtist)
            : undefined;

        // Na primeira página do rádio, combina a aba "Relacionados" (MPTRt_ ATV) com o RDAMVM
        // para elevar similaridade sonora e resgatar sementes OMV/UGC sem perder o continuationToken
        const similarCandidates = !continuationToken
          ? await fetchRelatedTabCandidates(data, cleanId)
          : [];

        const tracks = curateRecommendationTracks(
          [...similarCandidates, ...parsed.candidates],
          {
            excludeId: cleanId,
            excludeSongKey: seedSongKey || undefined,
            maxCount: DEFAULT_RECOMMENDATION_POOL_SIZE,
            maxPerArtist: 4,
          }
        );

        if (tracks.length > 0) {
          return {
            seedId: cleanId,
            title: 'Rádio da Música',
            tracks,
            continuationToken: nextToken,
          };
        }
      }
    } catch (err) {
      console.warn('[Radio] Falha ao obter Track Radio via InnerTube:', err);
    }

    const fallbackTracks = await getRelatedTracks(cleanId, trackTitle, trackArtist);
    return {
      seedId: cleanId,
      title: 'Rádio da Música',
      tracks: fallbackTracks,
    };
  }

  async function resolveArtistRadioSource(
    cleanArtist: string,
    explicitChannelId: string | undefined,
    remainingMs: () => number
  ): Promise<CachedArtistRadioSource | null> {
    const trimmedChannelId = explicitChannelId?.trim();
    const cacheKey = trimmedChannelId
      ? `cid::${trimmedChannelId}`
      : `name::${normalizeArtistForMatch(cleanArtist)}`;

    const cached = artistRadioSourceCache.get(cacheKey);
    if (cached) return cached;

    let resolvedChannelId =
      trimmedChannelId && trimmedChannelId.startsWith('UC')
        ? trimmedChannelId
        : undefined;

    if (!resolvedChannelId && searchArtists) {
      const searchTimeout = Math.min(ARTIST_SEARCH_TIMEOUT_MS, remainingMs());
      if (searchTimeout >= MIN_STAGE_BUDGET_MS) {
        try {
          const matches = await withTimeout(
            searchArtists(cleanArtist, 5, searchTimeout).catch(
              () => [] as ArtistSearchResult[]
            ),
            searchTimeout,
            [] as ArtistSearchResult[]
          );
          if (Array.isArray(matches) && matches.length > 0) {
            const targetNorm = normalizeArtistForMatch(cleanArtist);
            const best =
              matches.find((a) => normalizeArtistForMatch(a.name) === targetNorm) ||
              matches.find((a) => artistCandidateMatchesQuery(a.name, cleanArtist));
            if (best?.id?.startsWith('UC')) {
              resolvedChannelId = best.id;
            }
          }
        } catch {
          // Continua para fallback abaixo se busca de artista falhar
        }
      }
    }

    if (!resolvedChannelId || !innerTube.postYtmBrowse) {
      return null;
    }

    const byChannelCached = artistRadioSourceCache.get(`cid::${resolvedChannelId}`);
    if (byChannelCached) {
      artistRadioSourceCache.set(cacheKey, byChannelCached);
      return byChannelCached;
    }

    const browseTimeout = Math.min(ARTIST_BROWSE_TIMEOUT_MS, remainingMs());
    if (browseTimeout < MIN_STAGE_BUDGET_MS) {
      return null;
    }

    try {
      const bData = await withTimeout(
        innerTube.postYtmBrowse(resolvedChannelId!, undefined, browseTimeout).catch(() => null),
        browseTimeout,
        null
      );
      if (!bData) return null;

      const radioEndpoint = extractArtistRadioEndpoint(bData) || undefined;
      const parsedBrowse = parseArtistBrowsePayload(bData, cleanArtist);
      const fallbackSeedVideoId = parsedBrowse.topTracks[0]?.id;

      if (!radioEndpoint && !fallbackSeedVideoId) {
        return null;
      }

      const source: CachedArtistRadioSource = {
        channelId: resolvedChannelId,
        radioEndpoint,
        fallbackSeedVideoId,
      };
      artistRadioSourceCache.set(cacheKey, source);
      artistRadioSourceCache.set(`cid::${resolvedChannelId}`, source);
      return source;
    } catch {
      return null;
    }
  }

  async function getArtistRadio(
    artistName: string,
    channelId?: string,
    trackTitle?: string
  ): Promise<RadioResult> {
    const meta = extractTrackMetadata(trackTitle, artistName);
    const cleanArtist = (
      meta.primaryArtist && meta.primaryArtist !== 'Artista'
        ? meta.primaryArtist
        : artistName
    ).trim();
    if (!cleanArtist) {
      return { seedId: channelId || '', title: 'Rádio do Artista', tracks: [] };
    }

    const deadline = Date.now() + ARTIST_RADIO_BUDGET_MS;
    const remainingMs = () => Math.max(0, deadline - Date.now());

    const source = await resolveArtistRadioSource(cleanArtist, channelId, remainingMs);
    const seedId = source?.channelId || channelId || cleanArtist;

    // 1. Caminho principal: Rádio oficial do artista no grafo do YouTube Music (RDEM... ou RDAMVM do top track)
    const rdemTimeout = Math.min(NEXT_RADIO_TIMEOUT_MS, remainingMs());
    if (source?.radioEndpoint?.playlistId && rdemTimeout >= MIN_STAGE_BUDGET_MS) {
      try {
        // Omitir videoId no RDEM faz o YTM gerar um mix dinâmico e variado a cada chamada
        const data = await withTimeout(
          innerTube
            .postYtmNext('', undefined, rdemTimeout, {
              playlistId: source.radioEndpoint!.playlistId,
              params: source.radioEndpoint!.params,
            })
            .catch(() => null),
          rdemTimeout,
          null
        );
        if (data) {
          const panel = extractPlaylistPanel(data);
          const parsed = parsePlaylistPanelItems(panel?.contents || []);
          const nextToken = extractNextContinuationToken(panel, parsed.continuationToken);
          const tracks = curateRecommendationTracks(parsed.candidates, {
            maxCount: DEFAULT_RECOMMENDATION_POOL_SIZE,
            maxPerArtist: 5,
          });
          if (tracks.length > 0) {
            return {
              seedId,
              title: `Rádio de ${cleanArtist}`,
              tracks,
              continuationToken: nextToken,
            };
          }
        }
      } catch (err) {
        console.warn('[Radio] Falha ao obter Artist Radio nativo (RDEM):', err);
      }
    }

    // 2. Fallback no grafo musical via top track do canal (RDAMVM<topTrackId>)
    const fallbackNextTimeout = Math.min(NEXT_RADIO_TIMEOUT_MS, remainingMs());
    if (source?.fallbackSeedVideoId && fallbackNextTimeout >= MIN_STAGE_BUDGET_MS) {
      try {
        const data = await withTimeout(
          innerTube
            .postYtmNext(source.fallbackSeedVideoId!, undefined, fallbackNextTimeout)
            .catch(() => null),
          fallbackNextTimeout,
          null
        );
        if (data) {
          const panel = extractPlaylistPanel(data);
          const parsed = parsePlaylistPanelItems(panel?.contents || []);
          const nextToken = extractNextContinuationToken(panel, parsed.continuationToken);
          const tracks = curateRecommendationTracks(parsed.candidates, {
            maxCount: DEFAULT_RECOMMENDATION_POOL_SIZE,
            maxPerArtist: 5,
          });
          if (tracks.length > 0) {
            return {
              seedId,
              title: `Rádio de ${cleanArtist}`,
              tracks,
              continuationToken: nextToken,
            };
          }
        }
      } catch {
        // Prossegue para fallback textual
      }
    }

    // 3. Fallback textual seguro (evita query "mix" que traz DJ sets de 1h e compilações)
    const fallbackSearchTimeout = remainingMs();
    if (fallbackSearchTimeout >= 1_500) {
      try {
        const searchResults = await withTimeout(
          searchTracks(`${cleanArtist} official audio`).catch(() => [] as TrackSummary[]),
          fallbackSearchTimeout,
          [] as TrackSummary[]
        );
        const candidates: RecommendationCandidate[] = (searchResults || []).map((t) => ({
          track: t,
          tier: classifyRecommendationTier(t),
        }));
        const validTracks = curateRecommendationTracks(candidates, {
          maxCount: 30,
          maxPerArtist: 6,
        });
        if (validTracks.length > 0) {
          return {
            seedId,
            title: `Rádio de ${cleanArtist}`,
            tracks: validTracks,
          };
        }
      } catch (err) {
        console.warn('[Radio] Falha ao obter Artist Radio:', err);
      }
    }

    return {
      seedId,
      title: `Rádio de ${cleanArtist}`,
      tracks: [],
    };
  }

  return {
    getRelatedTracks,
    getRelatedContent,
    getTrackRadio,
    getArtistRadio,
    clearRadioCaches: () => artistRadioSourceCache.clear(),
  };
}
