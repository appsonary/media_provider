// tests/helpers/providerApiHarness.js — Fachada leve sobre createDefaultMediaProvider() para os testes de integração
const {
  createDefaultMediaProvider,
  extractDirectMediaId,
  hasLetterboxArtwork,
  resolveFallbackArtworkUrl,
} = require('../../src/index');
const {
  extractTrackMetadata,
  inferDominantArtistFromTracks,
} = require('../../src/contract/trackMetadata');
const {
  AllInstancesFailedError,
  InvalidApiResponseError,
  InvalidMediaResponseError,
  MediaProviderUnavailableError,
} = require('../../src/contract/mediaProvider');

const api = {
  extractDirectMediaId,
  extractYouTubeUrlVideoId: extractDirectMediaId,
  extractTrackMetadata,
  inferDominantArtistFromTracks,
  hasLetterboxArtwork,
  resolveFallbackArtworkUrl,
  AllInstancesFailedError,
  InvalidApiResponseError,
  InvalidMediaResponseError,
  MediaProviderUnavailableError,
};

let activeProvider = null;

function createProviderWithApiHooks() {
  return createDefaultMediaProvider({
    getSearchTracks: () =>
      api.searchTracks !== defaultMethods.searchTracks ? api.searchTracks : undefined,
    getSearchArtists: () =>
      api.searchArtists !== defaultMethods.searchArtists ? api.searchArtists : undefined,
    getAudioStream: () =>
      api.getAudioStream !== defaultMethods.getAudioStream ? api.getAudioStream : undefined,
    getRelatedTracks: () =>
      api.getRelatedTracks !== defaultMethods.getRelatedTracks ? api.getRelatedTracks : undefined,
  });
}

function getProvider() {
  if (!activeProvider) {
    activeProvider = createProviderWithApiHooks();
  }
  return activeProvider;
}

const defaultMethods = {
  searchTracksPage: (query, options) => getProvider().searchTracksPage(query, options),
  searchTracks: (query) => getProvider().searchTracks(query),
  searchArtists: (query, limit) => getProvider().searchArtists(query, limit),
  getAudioStream: (mediaId) => getProvider().getAudioStream(mediaId),
  invalidateStreamCache: (mediaId) => getProvider().invalidateStreamCache(mediaId),
  warmUpMediaProvider: () => getProvider().warmUp().catch(() => undefined),
  getRelatedTracks: (mediaId, title, artist) => getProvider().getRelatedTracks(mediaId, title, artist),
  getRelatedContent: (mediaId, title, artist) => getProvider().getRelatedContent(mediaId, title, artist),
  getTrackRadio: (mediaId, token, title, artist) =>
    getProvider().getTrackRadio(mediaId, token, title, artist),
  getArtistRadio: (artistName, channelId, title) =>
    getProvider().getArtistRadio(artistName, channelId, title),
  getArtistTopTracks: (browseId, params, fallbackArtist, timeoutMs) =>
    getProvider().getArtistTopTracks(browseId, params, fallbackArtist, timeoutMs),
  getArtistProfile: (artistName, channelId) => getProvider().getArtistProfile(artistName, channelId),
  getAlbumDetail: (browseId, fallbackMeta) => getProvider().getAlbumDetail(browseId, fallbackMeta),
  clearArtistAndAlbumCaches: () => getProvider().clearArtistAndAlbumCaches(),
};

Object.assign(api, defaultMethods);

function resetProviderHarness() {
  activeProvider = null;
  Object.assign(api, defaultMethods);
}

module.exports = {
  api,
  resetProviderHarness,
};
