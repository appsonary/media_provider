// tests/external_import_spotify_item_formats.test.js
// Formatos de item do Pathfinder conforme o web player de dez/2026: cada item traz itemV2 (faixa) e itemV3 (entidade).
const test = require('node:test');
const assert = require('node:assert');
const { SPOTIFY_LIKED_SONGS_ID } = require('../src/use-cases/externalImport');
const { createSpotifyPage, response, PATHFINDER_URL } = require('./helpers/spotifyPageHarness');

const trackV2 = (n) => ({
  __typename: 'TrackResponseWrapper',
  data: {
    __typename: 'Track',
    uri: `spotify:track:t${n}`,
    name: `Faixa ${n}`,
    artists: {
      items: [
        { uri: 'spotify:artist:a', profile: { name: 'Artista A' } },
        { uri: 'spotify:artist:b', profile: { name: 'Artista B' } },
      ],
    },
    albumOfTrack: { name: 'Álbum' },
    trackDuration: { totalMilliseconds: 180400 },
  },
});
const entityV3 = (uri, name) => ({
  __typename: 'EntityResponseWrapper',
  data: {
    __typename: 'Entity',
    uri,
    identityTrait: {
      __typename: 'IdentityTrait',
      name,
      type: 'Song',
      contributors: {
        items: [
          { name: 'Artista A', uri: 'spotify:artist:a' },
          { name: 'Artista B', uri: 'spotify:artist:b' },
        ],
      },
    },
  },
});
const item = (n, overrides = {}) => ({
  addedAt: { isoString: '2026-12-01T00:00:00Z' },
  addedBy: null,
  attributes: [],
  itemV3: entityV3(`spotify:track:t${n}`, `Faixa ${n}`),
  itemV2: trackV2(n),
  uid: `u${n}`,
  ...overrides,
});
const omit = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));
const many = (count) => Array.from({ length: count }, (_, i) => item(i + 1));
const full = (n) => ({
  title: `Faixa ${n}`,
  artist: 'Artista A',
  artists: ['Artista A', 'Artista B'],
  album: 'Álbum',
  durationSec: 180,
});

async function importItems(all, playlistId = 'alvo') {
  const page = createSpotifyPage({
    session: { accessToken: 'tok_user', accessTokenExpirationTimestampMs: 1_800_003_600_000, isAnonymous: false },
    respond: (call) => {
      if (call.url.includes('clienttoken')) return response(200, { granted_token: { token: 'ct_user' } });
      if (call.url.startsWith('https://api.spotify.com/')) return response(429, {}, { 'Retry-After': 14 });
      if (call.url !== PATHFINDER_URL) return null;
      const { operationName, variables } = JSON.parse(call.init.body);
      const items = all.slice(variables.offset, variables.offset + variables.limit);
      const box = { totalCount: all.length, items };
      return response(200, {
        data: operationName === 'fetchLibraryTracks' ? { me: { library: { tracks: box } } } : { playlistV2: { content: box } },
      });
    },
  });
  page.inject();
  await page.advance(0);
  await page.spaFetch('https://clienttoken.spotify.com/v1/clienttoken');
  page.tracks('t1', playlistId);
  await page.advance(40_000);
  return { page, tracks: page.find('import_tracks_result', 't1')?.tracks, error: page.find('import_error', 't1') };
}

test('itemV2 e itemV3 juntos: página de 30 itens importa as 30 faixas completas, sem /v1', async () => {
  const { page, tracks } = await importItems(many(30));
  assert.deepStrictEqual(tracks, Array.from({ length: 30 }, (_, i) => full(i + 1)));
  assert.strictEqual(page.v1().length, 0);
});

test('só itemV3 (Entity): título e artistas, sem inventar álbum nem duração', async () => {
  const { page, tracks } = await importItems([omit(item(1), 'itemV2')]);
  assert.deepStrictEqual(tracks, [{ title: 'Faixa 1', artist: 'Artista A', artists: ['Artista A', 'Artista B'] }]);
  assert.strictEqual(page.v1().length, 0);
});

test('itemV2 ilegível: tenta o itemV3 antes de desistir', async () => {
  const { tracks } = await importItems([item(1, { itemV2: { __typename: 'TrackResponseWrapper', data: { __typename: 'Track' } } })]);
  assert.deepStrictEqual(tracks.map((t) => t.title), ['Faixa 1']);
});

test('episódio, indisponível, restrito e itemV2 nulo são ignorados mesmo com itemV3 presente', async () => {
  const { page, tracks, error } = await importItems([
    item(1, {
      itemV2: { __typename: 'EpisodeOrChapterResponseWrapper', data: { __typename: 'Episode', uri: 'spotify:episode:e1', name: 'Ep' } },
      itemV3: entityV3('spotify:episode:e1', 'Ep'),
    }),
    item(2, { itemV2: { __typename: 'TrackResponseWrapper', data: { __typename: 'NotFound' } } }),
    item(3, { itemV2: { __typename: 'TrackResponseWrapper', data: { __typename: 'RestrictedContent' } } }),
    item(4, { itemV2: null }),
    item(5),
  ]);
  assert.strictEqual(error, undefined);
  assert.deepStrictEqual(tracks, [full(5)]);
  assert.strictEqual(page.v1().length, 0);
});

test('paginação com os dois wrappers: 250 faixas de playlist e 120 curtidas, completas e em ordem', async () => {
  const playlist = await importItems(many(250));
  assert.deepStrictEqual(playlist.tracks, Array.from({ length: 250 }, (_, i) => full(i + 1)));
  const liked = await importItems(
    Array.from({ length: 120 }, (_, i) => ({ addedAt: {}, track: trackV2(i + 1) })),
    SPOTIFY_LIKED_SONGS_ID
  );
  assert.deepStrictEqual(liked.tracks, Array.from({ length: 120 }, (_, i) => full(i + 1)));
  assert.strictEqual(playlist.page.v1().length + liked.page.v1().length, 0);
});

test('pf-parse-empty informa o __typename dos wrappers e dos data tentados, inteiro no limite de 300 e sem dados da faixa', async () => {
  const unreadable = item(1, {
    itemV2: { __typename: 'TrackResponseWrapper', data: { __typename: 'Track', headline: 'Segredo' } },
    itemV3: { __typename: 'EntityResponseWrapper', data: { __typename: 'Entity', uri: 'spotify:track:t1', headline: 'Segredo' } },
  });
  const { tracks, error } = await importItems([unreadable]);
  assert.strictEqual(tracks, undefined);
  assert.match(error.message, /pf-parse-empty op=\w+ raw=1 tried=itemV2:TrackRW\/Track,itemV3:EntityRW\/Entity/);
  assert.ok(error.message.length <= 300);
  assert.ok(!error.message.includes('Segredo'));
});
