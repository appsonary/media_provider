// tests/external_import_spotify_rate_limit.test.js
// Corrida import_ready x libraryV3, cooldown compartilhado do REST /v1 e provas de navegação da SPA.
const test = require('node:test');
const assert = require('node:assert');
const { SPOTIFY_LIKED_SONGS_ID } = require('../src/use-cases/externalImport');
const { createSpotifyPage, response, domRow, PATHFINDER_URL } = require('./helpers/spotifyPageHarness');

const V1 = 'https://api.spotify.com/v1';
const session = () => ({
  accessToken: 'tok_user',
  accessTokenExpirationTimestampMs: 1_800_000_000_000 + 3_600_000,
  isAnonymous: false,
});
const limited = (seconds) => response(429, {}, { 'Retry-After': seconds });

const libraryPayload = (names = ['Reggaeton']) => ({
  data: {
    me: {
      libraryV3: {
        totalCount: names.length,
        items: names.map((name) => ({
          item: { data: { __typename: 'Playlist', uri: `spotify:playlist:${name.toLowerCase()}`, name } },
        })),
      },
    },
  },
});
const tracksPayload = (id, titles) => ({
  data: {
    playlistV2: {
      uri: `spotify:playlist:${id}`,
      content: {
        totalCount: titles.length,
        items: titles.map((name) => ({
          itemV2: { data: { __typename: 'Track', name, artists: { items: [{ profile: { name: 'Artista' } }] } } },
        })),
      },
    },
  },
});
const opOf = (call) => (call.url === PATHFINDER_URL ? JSON.parse(call.init.body).operationName : null);
const titlesOf = (msg) => msg.tracks.map((t) => t.title);

// SPA que recebe o token, o client-token e, `libraryDelay` ms depois, consulta libraryV3
function bootSpa(page, { libraryDelay }) {
  page.after(50, async () => {
    await page.spaFetch('https://open.spotify.com/api/token?totp=1');
    await page.spaFetch('https://clienttoken.spotify.com/v1/clienttoken');
    if (libraryDelay !== undefined) {
      page.after(libraryDelay, () => page.spaQuery('libraryV3', { offset: 0, limit: 50 }));
    }
  });
}
function spaRespond(call) {
  if (call.url.includes('/api/token')) {
    return call.by === 'spa'
      ? response(200, {
          isAnonymous: false,
          accessToken: 'tok_user',
          accessTokenExpirationTimestampMs: 1_800_000_000_000 + 3_600_000,
        })
      : response(400);
  }
  if (call.url.includes('/get_access_token')) return response(403);
  if (call.url.includes('clienttoken')) return response(200, { granted_token: { token: 'ct_user' } });
  if (opOf(call) === 'libraryV3') return response(200, libraryPayload());
  if (call.url.startsWith(V1)) return limited(29);
  return null;
}

test('listagem: token observado e libraryV3 600ms depois responde do cache, sem nenhuma chamada /v1', async () => {
  const page = createSpotifyPage({ readyState: 'loading', respond: spaRespond, autoList: true });
  page.inject();
  bootSpa(page, { libraryDelay: 600 });
  page.after(30, page.fireDomContentLoaded);
  await page.advance(3000);

  assert.strictEqual(page.messages.filter((m) => m.type === 'import_ready').length, 1);
  assert.deepStrictEqual(page.v1().map((c) => c.url), []);
  const result = page.find('import_playlists_result', 'auto');
  assert.ok(result, 'deve listar playlists');
  assert.deepStrictEqual(result.playlists.map((p) => p.name), ['Reggaeton']);
  assert.ok(result.t < 1000, 'deve acordar pelo evento, não pelo prazo');
  assert.strictEqual(
    page.calls.filter((c) => c.by === 'script' && c.url === PATHFINDER_URL).length,
    0,
    'não duplica a consulta que a SPA já fez'
  );
});

test('listagem: a espera também vale quando import_ready sai da sessão no DOM (injeção tardia)', async () => {
  const page = createSpotifyPage({ session: session(), respond: spaRespond, autoList: true });
  page.inject();
  page.after(2500, () => page.spaQuery('libraryV3', { offset: 0, limit: 50 }));
  await page.advance(4000);
  assert.ok(page.find('import_playlists_result', 'auto'));
  assert.strictEqual(page.v1().length, 0);
});

test('listagem: libraryV3 nunca chega, REST só depois do prazo (10 a 15s)', async () => {
  const page = createSpotifyPage({
    session: session(),
    respond: (call) => {
      if (call.url.startsWith(`${V1}/me/tracks`)) return response(200, { total: 0, items: [] });
      if (call.url.startsWith(`${V1}/me/playlists`)) {
        return response(200, { total: 1, next: null, items: [{ id: 'p1', name: 'Via REST', tracks: { total: 1 } }] });
      }
      return null;
    },
  });
  page.inject();
  await page.advance(0);
  page.list('r1');
  await page.advance(9900);
  assert.strictEqual(page.v1().length, 0);
  await page.advance(5200);
  assert.ok(page.v1().length >= 1);
  assert.ok(page.v1()[0].t >= 10_000 && page.v1()[0].t <= 15_000);
  assert.strictEqual(page.find('import_playlists_result', 'r1').playlists[0].name, 'Via REST');
});

test('listagem: com a biblioteca ausente, uma única navegação da SPA revela o client-token e evita o REST', async () => {
  const pushed = [];
  const page = createSpotifyPage({
    session: session(),
    extraWindow: {
      webpackChunkclient_web: [[[1], { 1: new Function(`return ["libraryV3","query","${'a'.repeat(64)}"]`) }]],
    },
    respond: spaRespond,
    onNavigate: (path, p) => {
      pushed.push(path);
      void p.spaQuery('fetchLibraryTracks', { offset: 0, limit: 25 }, { hash: 'c'.repeat(64) });
    },
  });
  page.inject();
  await page.advance(0);
  page.list('r1');
  await page.advance(15_000);
  assert.deepStrictEqual(pushed, ['/collection/tracks']);
  assert.ok(page.find('import_playlists_result', 'r1'));
  assert.strictEqual(page.v1().length, 0);
});

test('cooldown: 429 com Retry-After 29 bloqueia /v1 em três pedidos e libera após o prazo', async () => {
  const page = createSpotifyPage({
    session: session(),
    respond: (call) => (call.url.startsWith(V1) ? limited(29) : null),
  });
  page.inject();
  await page.advance(0);

  page.list('r1');
  await page.advance(13_000);
  assert.deepStrictEqual(
    page.v1().map((c) => c.url.split('?')[0]),
    [`${V1}/me/tracks`],
    '429 em /v1/me/tracks impede /v1/me/playlists'
  );
  const blockedAt = page.v1()[0].t;

  page.tracks('r2', SPOTIFY_LIKED_SONGS_ID);
  page.list('r3');
  await page.advance(blockedAt + 28_000 - page.elapsed());
  assert.strictEqual(page.v1().length, 1);
  // Nas listagens (r1, r3) a biblioteca não carregou: o prazo do /v1 fica só no diagnóstico
  for (const [id, code, main] of [
    ['r1', 'EXTRACTION_FAILED', /^O Spotify demorou a carregar[^\d]*\[pf=lib-timeout; 429 \/v1\/me\/tracks retry-after=29s/],
    ['r2', 'RATE_LIMITED', /em \d+s/],
    ['r3', 'EXTRACTION_FAILED', /^O Spotify demorou a carregar[^\d]*\[pf=lib-timeout; cooldown \/v1\/me\/tracks retry-after=\d+s/],
  ]) {
    const err = page.find('import_error', id);
    assert.strictEqual(err?.code, code, id);
    assert.match(err.message, main);
    assert.ok(err.message.length <= 300, `${err.message.length}`);
  }
  const left = Number(page.find('import_error', 'r3').message.match(/retry-after=(\d+)s/)[1]);
  assert.ok(left > 0 && left < 29, 'informa o tempo restante, não o original');

  await page.advance(2000);
  page.list('r4');
  await page.advance(13_000);
  assert.strictEqual(page.v1().length, 2, 'após o prazo volta a tentar');
});

test('cooldown: 429 na primeira playlist; a segunda usa Pathfinder e a terceira falha sem tocar no REST', async () => {
  const page = createSpotifyPage({
    session: session(),
    respond: (call) => {
      if (call.url.startsWith(V1)) return limited(59);
      if (opOf(call) === 'fetchPlaylist' && call.init.body.includes('playlist:segunda')) return response(200, tracksPayload('segunda', ['Via Pathfinder']));
      return null;
    },
    onNavigate: (path, p) => {
      p.dom.rows = [];
      if (path === '/playlist/segunda') {
        void p.spaQuery('fetchPlaylist', { uri: 'spotify:playlist:segunda', offset: 0, limit: 100 });
      }
    },
  });
  page.inject();
  await page.advance(0);
  page.tracks('t1', 'primeira');
  await page.advance(30_000);
  assert.strictEqual(page.find('import_error', 't1').code, 'RATE_LIMITED');
  assert.strictEqual(page.v1().length, 1);

  page.tracks('t2', 'segunda');
  await page.advance(5000);
  assert.deepStrictEqual(titlesOf(page.find('import_tracks_result', 't2')), ['Via Pathfinder']);

  page.tracks('t3', 'terceira');
  await page.advance(20_000);
  assert.match(page.find('import_error', 't3').message, /cooldown \/v1\/playlists\/tracks retry-after=\d+s/);
  assert.strictEqual(page.v1().length, 1);
});

test('cooldown: durante o bloqueio, a playlist seguinte ainda é lida pelo DOM', async () => {
  const page = createSpotifyPage({
    session: session(),
    respond: (call) => (call.url.startsWith(V1) ? limited(59) : null),
    onNavigate: (path, p) => {
      p.dom.rows = path === '/playlist/segunda' ? [domRow({ index: 2, title: 'Via DOM' })] : [];
    },
  });
  page.inject();
  await page.advance(0);
  page.tracks('t1', 'primeira');
  await page.advance(30_000);
  page.tracks('t2', 'segunda');
  await page.advance(20_000);
  assert.deepStrictEqual(titlesOf(page.find('import_tracks_result', 't2')), ['Via DOM']);
  assert.strictEqual(page.v1().length, 1);
});

test('listagem, Retry-After curto: espera o tempo real (sem teto de 10s), no máximo 2 retries', async () => {
  const waits = ['2', '12'];
  const page = createSpotifyPage({
    session: session(),
    respond: (call) => {
      if (!call.url.startsWith(V1)) return null;
      if (call.url.includes('/me/tracks')) return response(403);
      if (waits.length) return limited(waits.shift());
      return response(200, { total: 1, items: [{ id: 'p1', name: 'Ok', tracks: { total: 1 } }] });
    },
  });
  // Sem navegação possível: isola o comportamento do REST
  delete page.window.history;
  delete page.window.document.querySelector;
  page.inject();
  await page.advance(0);
  page.list('r1');
  await page.advance(30_000);
  const [a, b, c] = page.v1().filter((x) => x.url.includes('/me/playlists')).map((x) => x.t);
  assert.ok(b - a >= 2000 && b - a < 2300);
  assert.ok(c - b >= 12_000 && c - b < 12_300);
  assert.deepStrictEqual(page.find('import_playlists_result', 'r1').playlists.map((p) => p.name), ['Ok']);
});

for (const [label, reply] of [
  ['429', () => limited(20)],
  ['falha de rede', () => Promise.reject(new Error('offline'))],
]) {
  test(`verifyBearer: ${label} em /v1/me não rejeita o token nem pede novo login`, async () => {
    let failures = 1;
    const page = createSpotifyPage({
      respond: (call) => {
        if (call.url === `${V1}/me`) {
          if (failures > 0) {
            failures -= 1;
            return reply();
          }
          return response(200, { id: 'user' });
        }
        if (call.url === PATHFINDER_URL) return response(200, { data: {} });
        return null;
      },
    });
    page.inject();
    await page.advance(0);
    void page.spaQuery('home', {});
    await page.advance(25_000);
    assert.strictEqual(page.find('import_auth_required'), undefined);
    assert.ok(page.find('import_ready'), 'o mesmo token é aceito quando a verificação volta');
    assert.strictEqual(page.v1().length, 2);
  });
}

test('verifyBearer: 401 em /v1/me rejeita o token e pede login', async () => {
  const page = createSpotifyPage({
    respond: (call) => {
      if (call.url === `${V1}/me`) return response(401);
      if (call.url === PATHFINDER_URL) return response(200, { data: {} });
      return null;
    },
  });
  page.inject();
  await page.advance(0);
  void page.spaQuery('home', {});
  await page.advance(10_000);
  assert.strictEqual(page.v1().length, 1);
  assert.ok(page.find('import_auth_required'));
});

test('diagnóstico: pushState muda a URL, mas a SPA não navega', async () => {
  const secretId = '37i9SecretPlaylist';
  const page = createSpotifyPage({
    session: session(),
    respond: (call) => (call.url.startsWith(V1) ? limited(59) : null),
  });
  page.inject();
  await page.advance(0);
  page.tracks('t1', secretId);
  await page.advance(40_000);
  const err = page.find('import_error', 't1');
  assert.strictEqual(err.code, 'RATE_LIMITED');
  assert.match(err.message, /spa-timeout path=\/playlist\/:id ops=none rows=0/);
  assert.match(err.message, /ct=0 hash=0 hooks=late nav=push moved=0 fly=0 pfhttp=none/);
  assert.ok(err.message.length <= 300, `${err.message.length}`);
  assert.ok(!err.message.includes(secretId) && !err.message.includes('tok_user'));
});

test('diagnóstico: distingue consultas que a SPA fez fora dos hooks e o 429 recebido por ela', async () => {
  const entries = [];
  const page = createSpotifyPage({
    session: session(),
    extraWindow: { performance: { getEntriesByType: () => entries } },
    respond: (call) => (call.url.startsWith(V1) ? limited(59) : call.url === PATHFINDER_URL ? limited(40) : null),
    onNavigate: (path, p) => {
      // Uma consulta passa pelo hook; outra sai pelo fetch original guardado pela SPA
      entries.push({ name: PATHFINDER_URL }, { name: PATHFINDER_URL });
      void p.spaQuery('fetchPlaylistMetadata', { uri: 'spotify:playlist:alvo' });
    },
  });
  page.inject();
  await page.advance(0);
  page.tracks('t1', 'alvo');
  await page.advance(40_000);
  const { message } = page.find('import_error', 't1');
  // O hash não depende mais da SPA; o 429 que ela recebeu vale também para a consulta direta
  assert.match(message, /ct=1 hash=1/);
  assert.match(message, /pf=cooldown pathfinder\/fetchPlaylistContents retry-after=\d+s/);
  assert.strictEqual(page.calls.filter((c) => c.by === 'script' && c.url === PATHFINDER_URL).length, 0);
  assert.match(message, /moved=query/);
  assert.match(message, /pfhttp=spa:429/);
  assert.match(message, /spa=1\/2/);
});

test('diagnóstico: a listagem preserva a causa do Pathfinder junto com o erro REST', async () => {
  const page = createSpotifyPage({
    session: session(),
    respond: (call) => {
      if (call.url.startsWith(V1)) return limited(29);
      if (opOf(call) === 'libraryV3') return response(500);
      return null;
    },
  });
  page.inject();
  await page.advance(0);
  page.list('r1');
  void page.spaQuery('libraryV3', { offset: 0, limit: 50 });
  await page.advance(16_000);
  const { message } = page.find('import_error', 'r1');
  assert.match(message, /pf=HTTP 500 pathfinder\/libraryV3; 429 \/v1\/me\/tracks retry-after=29s; ct=1 hash=1/);
  assert.ok(message.length <= 300);
});

test('faixas: linhas do DOM que surgem com atraso são extraídas sem REST', async () => {
  const page = createSpotifyPage({
    session: session(),
    respond: (call) => (call.url.startsWith(V1) ? limited(59) : null),
    onNavigate: (path, p) => {
      p.after(13_000, () => {
        p.dom.rows = [domRow({ index: 2, title: 'Um' }), domRow({ index: 3, title: 'Dois' })];
      });
    },
  });
  page.inject();
  await page.advance(0);
  page.tracks('t1', 'reggaeton');
  await page.advance(30_000);
  assert.deepStrictEqual(titlesOf(page.find('import_tracks_result', 't1')), ['Um', 'Dois']);
  assert.strictEqual(page.v1().length, 0);
});

test('faixas: linhas da playlist anterior nunca são importadas como se fossem da playlist alvo', async () => {
  const page = createSpotifyPage({
    session: session(),
    respond: (call) => (call.url.startsWith(V1) ? limited(59) : null),
  });
  page.window.location.pathname = '/playlist/antiga';
  page.dom.rows = [domRow({ index: 2, title: 'Faixa antiga' })];
  page.inject();
  await page.advance(0);
  page.tracks('t1', 'alvo');
  await page.advance(40_000);
  assert.strictEqual(page.find('import_tracks_result', 't1'), undefined);
  const { message } = page.find('import_error', 't1');
  assert.match(message, /rows=1/);
  assert.match(message, /moved=0/);
});

test('faixas: erro sai em menos de 60s mesmo com Pathfinder limitado, DOM vazio e REST limitado', async () => {
  const page = createSpotifyPage({
    session: session(),
    respond: (call) =>
      call.url.startsWith(V1) ? limited(15) : call.url === PATHFINDER_URL && call.by === 'script' ? limited(15) : null,
  });
  page.inject();
  await page.advance(0);
  void page.spaQuery('fetchPlaylist', { uri: 'spotify:playlist:outra', offset: 0, limit: 100 });
  await page.advance(10);
  page.tracks('t1', 'alvo');
  await page.advance(70_000);
  const err = page.find('import_error', 't1');
  assert.ok(err && err.t < 59_000, `${err?.t}`);
});

test('cancel_request interrompe a espera da biblioteca, da navegação e das linhas do DOM', async () => {
  for (const [kind, at] of [['list', 3000], ['list', 8000], ['tracks', 3000], ['tracks', 14_000]]) {
    const page = createSpotifyPage({ session: session() });
    page.inject();
    await page.advance(0);
    if (kind === 'list') page.list('c1');
    else page.tracks('c1', 'alvo');
    await page.advance(at);
    assert.strictEqual(page.v1().length, 0, `${kind}@${at} ainda esperando`);
    assert.ok(page.timers.size > 0);
    page.cancel('c1');
    await page.advance(0);
    assert.strictEqual(page.timers.size, 0, `${kind}@${at}: nenhum timer pendente`);
    await page.advance(60_000);
    assert.strictEqual(page.v1().length, 0);
    assert.ok(!page.messages.some((m) => m.requestId === 'c1'));
  }
});
