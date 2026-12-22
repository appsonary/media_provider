// tests/external_import_spotify_resume.test.js
// Retomada da leitura de uma playlist: o progresso traz cada página lida (checkpoint) e o app pode pedir a
// leitura de novo a partir dela (resumeOffset), sem reler o que já tinha. O resultado informa resumedFrom.
const test = require('node:test');
const assert = require('node:assert');
const { SPOTIFY_LIKED_SONGS_ID } = require('../src/use-cases/externalImport');
const { createSpotifyPage, response, PATHFINDER_URL } = require('./helpers/spotifyPageHarness');

const SESSION = { accessToken: 'tok_user', accessTokenExpirationTimestampMs: 1_800_003_600_000, isAnonymous: false };

const trackItem = (n) => ({
  addedAt: { isoString: '2026-12-01T00:00:00Z' },
  itemV2: {
    __typename: 'TrackResponseWrapper',
    data: {
      __typename: 'Track',
      uri: `spotify:track:t${n}`,
      name: `Faixa ${n}`,
      artists: { items: [{ uri: 'spotify:artist:a', profile: { name: 'Artista A' } }] },
      albumOfTrack: { name: 'Álbum' },
      trackDuration: { totalMilliseconds: 180000 },
    },
  },
  uid: `u${n}`,
});
const episodeItem = (n) => ({
  addedAt: {},
  itemV2: {
    __typename: 'EpisodeOrChapterResponseWrapper',
    data: { __typename: 'Episode', uri: `spotify:episode:e${n}`, name: `Ep ${n}` },
  },
  uid: `e${n}`,
});
const many = (count) => Array.from({ length: count }, (_, i) => trackItem(i + 1));
const titles = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `Faixa ${from + i}`);

/** Página com Pathfinder liberado; a SPA já guardou a primeira página da playlist em cache. */
async function pathfinderPage(all, { cacheFirstPage = false } = {}) {
  const pfOffsets = [];
  const page = createSpotifyPage({
    session: SESSION,
    respond: (call) => {
      if (call.url.includes('clienttoken')) return response(200, { granted_token: { token: 'ct_user' } });
      if (call.url.startsWith('https://api.spotify.com/')) return response(429, {}, { 'Retry-After': 14 });
      if (call.url !== PATHFINDER_URL) return null;
      const { operationName, variables } = JSON.parse(call.init.body);
      if (call.by === 'script') pfOffsets.push(variables.offset);
      const box = { totalCount: all.length, items: all.slice(variables.offset, variables.offset + variables.limit) };
      return response(200, {
        data: operationName === 'fetchLibraryTracks' ? { me: { library: { tracks: box } } } : { playlistV2: { content: box } },
      });
    },
  });
  page.inject();
  await page.advance(0);
  await page.spaFetch('https://clienttoken.spotify.com/v1/clienttoken');
  if (cacheFirstPage) {
    await page.spaQuery('fetchPlaylist', { uri: 'spotify:playlist:alvo', offset: 0, limit: 25 });
    await page.advance(0);
  }
  return { page, pfOffsets };
}

function progressOf(page, requestId) {
  return page.messages.filter((m) => m.type === 'import_tracks_progress' && m.requestId === requestId);
}

test('cada página lida vai no progresso com seus offsets e só as faixas novas', async () => {
  const { page } = await pathfinderPage(many(250));
  page.tracks('t1', 'alvo');
  await page.advance(40_000);

  const prog = progressOf(page, 't1');
  assert.deepStrictEqual(
    prog.map((m) => [m.loaded, m.checkpoint.offset, m.checkpoint.nextOffset, m.checkpoint.tracks.length]),
    [
      [100, 0, 100, 100],
      [200, 100, 200, 100],
      [250, 200, 250, 50],
    ]
  );
  // Juntando os checkpoints, o app tem exatamente a lista final
  const joined = prog.flatMap((m) => m.checkpoint.tracks.map((t) => t.title));
  const result = page.find('import_tracks_result', 't1');
  assert.deepStrictEqual(joined, result.tracks.map((t) => t.title));
  assert.strictEqual(result.resumedFrom, undefined);
});

test('retoma pelo Pathfinder a partir do offset pedido, sem reler o começo', async () => {
  const { page, pfOffsets } = await pathfinderPage(many(250), { cacheFirstPage: true });
  page.send({ type: 'fetch_playlist_tracks', requestId: 't2', playlistId: 'alvo', resumeOffset: 200, resumeLoaded: 200 });
  await page.advance(40_000);

  const result = page.find('import_tracks_result', 't2');
  assert.ok(result, 'a leitura retomada termina');
  assert.strictEqual(result.resumedFrom, 200);
  assert.deepStrictEqual(result.tracks.map((t) => t.title), titles(201, 250));
  assert.strictEqual(pfOffsets[0], 200, 'a primeira consulta já começa no ponto de retomada');
  assert.ok(!pfOffsets.includes(0), 'a página guardada pela SPA (início) não entra na retomada');

  const prog = progressOf(page, 't2');
  assert.deepStrictEqual(
    prog.map((m) => [m.loaded, m.checkpoint.offset, m.checkpoint.nextOffset]),
    [[250, 200, 250]],
    'a contagem continua de onde o app parou'
  );
  assert.strictEqual(page.v1().length, 0);
});

test('retomar além do fim (a playlist encolheu) termina sem erro e sem faixas', async () => {
  const { page } = await pathfinderPage(many(150));
  page.send({ type: 'fetch_playlist_tracks', requestId: 't3', playlistId: 'alvo', resumeOffset: 200, resumeLoaded: 200 });
  await page.advance(40_000);

  assert.strictEqual(page.find('import_error', 't3'), undefined);
  const result = page.find('import_tracks_result', 't3');
  assert.deepStrictEqual(result.tracks, []);
  assert.strictEqual(result.resumedFrom, 200);
});

test('trecho retomado só com episódios não é tratado como falha de leitura', async () => {
  const all = [...many(100), episodeItem(1), episodeItem(2)];
  const { page } = await pathfinderPage(all);
  page.send({ type: 'fetch_playlist_tracks', requestId: 't4', playlistId: 'alvo', resumeOffset: 100, resumeLoaded: 100 });
  await page.advance(40_000);

  assert.strictEqual(page.find('import_error', 't4'), undefined);
  assert.deepStrictEqual(page.find('import_tracks_result', 't4').tracks, []);
});

test('o teto de faixas conta o que o app já leu', async () => {
  const { page } = await pathfinderPage(many(250));
  page.send({ type: 'fetch_playlist_tracks', requestId: 't5', playlistId: 'alvo', resumeOffset: 100, resumeLoaded: 4_950 });
  await page.advance(40_000);
  assert.strictEqual(page.find('import_tracks_result', 't5').tracks.length, 50, '4950 já lidas + 50 = limite de 5000');
});

test('ponto de retomada inválido lê a playlist desde o início', async () => {
  for (const [i, resumeOffset] of [-5, 'abc', 0, 5_000_000].entries()) {
    const { page, pfOffsets } = await pathfinderPage(many(30));
    const reqId = `bad_${i}`;
    page.send({ type: 'fetch_playlist_tracks', requestId: reqId, playlistId: 'alvo', resumeOffset, resumeLoaded: 10 });
    await page.advance(40_000);
    const result = page.find('import_tracks_result', reqId);
    assert.strictEqual(result.tracks.length, 30, `resumeOffset=${String(resumeOffset)}`);
    assert.strictEqual(result.resumedFrom, undefined);
    assert.strictEqual(pfOffsets[0], 0);
    assert.strictEqual(progressOf(page, reqId)[0].loaded, 30, 'sem retomada, a contagem não soma resumeLoaded');
  }
});

/** Página sem Pathfinder nem navegação: só o REST /v1 responde. */
async function restOnlyPage(respondRest) {
  const urls = [];
  const page = createSpotifyPage({
    session: SESSION,
    respond: (call) => {
      if (!call.url.startsWith('https://api.spotify.com/')) return null;
      urls.push(call.url);
      return respondRest(call.url) || response(404, {});
    },
  });
  delete page.window.history;
  delete page.window.document.querySelector;
  page.inject();
  await page.advance(0);
  return { page, urls };
}

const restTrack = (n) => ({ track: { type: 'track', name: `Faixa ${n}`, artists: [{ name: 'Artista A' }], duration_ms: 180000 } });

test('retoma pelo REST /v1 a partir do offset pedido e não usa a playlist embutida', async () => {
  const { page, urls } = await restOnlyPage((url) => {
    if (url.startsWith('https://api.spotify.com/v1/playlists/alvo/tracks?limit=100&offset=100&')) {
      return response(200, {
        total: 150,
        offset: 100,
        next: null,
        items: Array.from({ length: 50 }, (_, i) => restTrack(101 + i)),
      });
    }
    return null;
  });
  page.send({ type: 'fetch_playlist_tracks', requestId: 'r1', playlistId: 'alvo', resumeOffset: 100, resumeLoaded: 98 });
  await page.advance(40_000);

  const result = page.find('import_tracks_result', 'r1');
  assert.ok(result, JSON.stringify(page.find('import_error', 'r1')));
  assert.strictEqual(result.resumedFrom, 100);
  assert.deepStrictEqual(result.tracks.map((t) => t.title), titles(101, 150));
  assert.ok(!urls.some((u) => u.includes('offset=0')), 'nada é relido do início');
  const prog = progressOf(page, 'r1');
  assert.deepStrictEqual(prog.map((m) => [m.loaded, m.checkpoint.offset, m.checkpoint.nextOffset]), [[148, 100, 150]]);
});

test('playlist sem /tracks nem /items: a retomada falha em vez de devolver só a primeira página embutida', async () => {
  const { page, urls } = await restOnlyPage((url) => {
    if (url.includes('/tracks?') || url.includes('/items?')) return response(404, {});
    if (url.startsWith('https://api.spotify.com/v1/playlists/alvo?')) {
      return response(200, { tracks: { total: 150, items: [restTrack(1)] } });
    }
    return null;
  });
  page.send({ type: 'fetch_playlist_tracks', requestId: 'r2', playlistId: 'alvo', resumeOffset: 100, resumeLoaded: 100 });
  await page.advance(40_000);
  assert.strictEqual(page.find('import_tracks_result', 'r2'), undefined);
  assert.ok(page.find('import_error', 'r2'));
  assert.ok(!urls.some((u) => u.startsWith('https://api.spotify.com/v1/playlists/alvo?')));
});

test('Músicas Curtidas retomam pelo REST no offset pedido', async () => {
  const { page, urls } = await restOnlyPage((url) => {
    if (url === 'https://api.spotify.com/v1/me/tracks?limit=50&offset=50') {
      return response(200, { total: 60, offset: 50, next: null, items: Array.from({ length: 10 }, (_, i) => restTrack(51 + i)) });
    }
    return null;
  });
  page.send({
    type: 'fetch_playlist_tracks',
    requestId: 'r3',
    playlistId: SPOTIFY_LIKED_SONGS_ID,
    resumeOffset: 50,
    resumeLoaded: 50,
  });
  await page.advance(40_000);
  const result = page.find('import_tracks_result', 'r3');
  assert.ok(result, JSON.stringify(page.find('import_error', 'r3')));
  assert.strictEqual(result.resumedFrom, 50);
  assert.deepStrictEqual(result.tracks.map((t) => t.title), titles(51, 60));
  assert.ok(urls.includes('https://api.spotify.com/v1/me/tracks?limit=50&offset=50'));
});
