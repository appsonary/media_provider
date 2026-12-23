/**
 * Composition Root do provedor padrão de mídia do Sonary (`media-provider/`).
 * Compõe infraestrutura, parsers puros e casos de uso SOLID atrás do contrato `MediaProvider`.
 */

import {
  AlbumDetail,
  ArtistProfile,
  AudioStreamResult,
  MediaProvider,
  MediaProviderHooks,
  TrackSummary,
} from './contract/mediaProvider';
import {
  API_INSTANCES,
  createFallbackInstancesClient,
  PIPED_INSTANCES,
} from './infra/fallbackInstances';
import { createHttpClient } from './infra/httpClient';
import {
  createInnerTubeClient,
  INNERTUBE_USER_AGENT,
} from './infra/innerTubeClient';
import { createTtlCache } from './infra/ttlCache';
import {
  isProviderVersionSuffix,
  normalizeProviderArtistLabel,
  reconcileProviderStreamMetadata,
} from './parsers/providerMetadata';
import { createArtistAndAlbumUseCases } from './use-cases/artistAndAlbum';
import {
  createResolveDirectLinkUseCase,
  extractDirectMediaId,
} from './use-cases/directLink';
import {
  createExtractAudioStreamUseCase,
  createFallbackInstancesAudioStrategy,
  createInnerTubeAudioStrategy,
} from './use-cases/extractAudioStream';
import { createExternalImportUseCases } from './use-cases/externalImport';
import { createRadioAndRelatedUseCases } from './use-cases/radioAndRelated';
import {
  createSearchArtistsUseCase,
  createSearchCatalogUseCases,
} from './use-cases/searchCatalog';

const STREAM_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hora
const VISITOR_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 horas

export {
  API_INSTANCES,
  PIPED_INSTANCES,
  INNERTUBE_USER_AGENT,
  extractDirectMediaId,
  extractDirectMediaId as extractYouTubeUrlVideoId,
};

const YOUTUBE_VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export function hasLetterboxArtwork(uri?: string | null): boolean {
  return Boolean(uri && /(?:hqdefault|sddefault)\.jpg/i.test(uri));
}

export function resolveFallbackArtworkUrl(mediaId?: string | null): string | null {
  if (!mediaId || mediaId.startsWith('local_') || !YOUTUBE_VIDEO_ID_REGEX.test(mediaId)) {
    return null;
  }
  return `https://i.ytimg.com/vi/${mediaId}/hqdefault.jpg`;
}

export function createDefaultMediaProvider(hooks?: MediaProviderHooks): MediaProvider {
  const http = createHttpClient();
  const visitorCache = createTtlCache<string>(VISITOR_CACHE_TTL_MS);
  const streamCache = createTtlCache<AudioStreamResult>(STREAM_CACHE_TTL_MS);
  const artistProfileCache = createTtlCache<ArtistProfile>(STREAM_CACHE_TTL_MS);
  const artistTopTracksCache = createTtlCache<TrackSummary[]>(STREAM_CACHE_TTL_MS);
  const albumDetailCache = createTtlCache<AlbumDetail>(STREAM_CACHE_TTL_MS);

  const innerTube = createInnerTubeClient({ http, visitorCache });
  const fallback = createFallbackInstancesClient({ http });

  const streamUseCase = createExtractAudioStreamUseCase({
    strategies: [
      createInnerTubeAudioStrategy(innerTube),
      createFallbackInstancesAudioStrategy(fallback),
    ],
    cache: streamCache,
    onInvalidate: () => innerTube.clearVisitorCache(),
  });

  const searchArtists = createSearchArtistsUseCase(innerTube);

  // Encadeamento explícito para respeitar hooks de monkey-patch em testes de integração
  const resolveSearchTracks = (query: string) =>
    (hooks?.getSearchTracks?.() || searchCatalog.searchTracks)(query);
  const resolveSearchArtists = (query: string, limit?: number, timeoutMs?: number) => {
    const mocked = hooks?.getSearchArtists?.();
    return mocked ? mocked(query, limit) : searchArtists(query, limit, timeoutMs);
  };
  const resolveAudioStream = (mediaId: string) =>
    (hooks?.getAudioStream?.() || streamUseCase.execute)(mediaId);
  const resolveRelatedTracks = (
    mediaId: string,
    trackTitle?: string,
    trackArtist?: string,
    timeoutMs?: number
  ) => {
    const mocked = hooks?.getRelatedTracks?.();
    return mocked
      ? mocked(mediaId, trackTitle, trackArtist)
      : radioAndRelated.getRelatedTracks(mediaId, trackTitle, trackArtist, timeoutMs);
  };

  const radioAndRelated = createRadioAndRelatedUseCases({
    innerTube,
    searchTracks: resolveSearchTracks,
    searchArtists: resolveSearchArtists,
    getCachedStream: (id) => streamUseCase.getCached(id),
  });

  const resolveDirectLink = createResolveDirectLinkUseCase({
    getAudioStream: resolveAudioStream,
    hasMockedAudioStream: () => Boolean(hooks?.getAudioStream?.()),
    getCachedStream: (id) => streamUseCase.getCached(id),
    cacheStream: (id, stream) => streamCache.set(id, stream),
    postPlayer: innerTube.postPlayer,
    fetchOEmbed: innerTube.fetchOEmbed,
    postYtmNext: innerTube.postYtmNext,
    getRelatedTracks: resolveRelatedTracks,
    hasMockedRelatedTracks: () => Boolean(hooks?.getRelatedTracks?.()),
    searchArtists: resolveSearchArtists,
    postYtmBrowse: innerTube.postYtmBrowse,
    postYtmSearch: innerTube.postYtmSearch,
  });

  const searchCatalog = createSearchCatalogUseCases({
    innerTube,
    fallback,
    searchArtists,
    resolveDirectLink,
    hooks,
  });

  const artistAndAlbum = createArtistAndAlbumUseCases({
    innerTube,
    searchArtists,
    searchTracks: searchCatalog.searchTracks,
    caches: {
      artistProfile: artistProfileCache,
      artistTopTracks: artistTopTracksCache,
      albumDetail: albumDetailCache,
    },
    hooks,
  });

  const externalImport = createExternalImportUseCases();

  return {
    id: 'default-media-provider',
    extractDirectMediaId,
    hasLetterboxArtwork,
    resolveFallbackArtworkUrl,
    normalizeArtistLabel: normalizeProviderArtistLabel,
    isProviderVersionSuffix,
    reconcileStreamMetadata: reconcileProviderStreamMetadata,
    searchTracksPage: searchCatalog.searchTracksPage,
    searchTracks: searchCatalog.searchTracks,
    searchArtists,
    getAudioStream: streamUseCase.execute,
    invalidateStreamCache: streamUseCase.invalidateCache,
    async warmUp(): Promise<void> {
      await innerTube.getVisitorData().catch(() => undefined);
    },
    getRelatedTracks: radioAndRelated.getRelatedTracks,
    getRelatedContent: radioAndRelated.getRelatedContent,
    getTrackRadio: radioAndRelated.getTrackRadio,
    getArtistRadio: radioAndRelated.getArtistRadio,
    getArtistTopTracks: artistAndAlbum.getArtistTopTracks,
    getAlbumDetail: artistAndAlbum.getAlbumDetail,
    getArtistProfile: artistAndAlbum.getArtistProfile,
    clearArtistAndAlbumCaches: () => {
      artistAndAlbum.clearArtistAndAlbumCaches();
      radioAndRelated.clearRadioCaches();
    },
    getExternalImportSources: externalImport.getExternalImportSources,
    getExternalImportScript: externalImport.getExternalImportScript,
  };
}
