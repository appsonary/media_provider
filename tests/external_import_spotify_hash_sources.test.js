// tests/external_import_spotify_hash_sources.test.js
// Leitura de faixas direto no Pathfinder: de onde vem o hash, ordem do fluxo e causa do erro final.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const { SPOTIFY_LIKED_SONGS_ID } = require('../src/use-cases/externalImport');
const { createSpotifyPage, response, PATHFINDER_URL } = require('./helpers/spotifyPageHarness');

const V1 = 'https://api.spotify.com/v1';
const BUNDLE_URL = 'https://open.spotifycdn.com/cdn/build/web-player/web-player.29ed0e28.js';
const FIXED_PLAYLIST = '9d10e82a075b6d371a5a8161fc8b1b802ca55971d52bb79d127a0251a432c57e';
const FIXED_LIKED = '087278b20b743578a6262c2b0b4bcd20d879c503cc359a2285baf083ef944240';
const SPA = '1'.repeat(64);
const RUNTIME = '2'.repeat(64);
const RUNTIME_LIKED = '3'.repeat(64);
const BUNDLE = '4'.repeat(64);

const session = () => ({
  accessToken: 'tok_user',
  accessTokenExpirationTimestampMs: 1_800_000_000_000 + 3_600_000,
  isAnonymous: false,
});
const limited = (seconds) => response(429, {}, { 'Retry-After': seconds });
const persistedNotFound = (status = 200) =>
  response(status, { errors: [{ message: 'PersistedQueryNotFound', extensions: { code: 'PERSISTED_QUERY_NOT_FOUND' } }] });
const defs = (playlist, liked) =>
  `let a=new q.l("fetchPlaylist","query","${playlist}",null),` +
  `b=new q.l("fetchPlaylistMetadata","query","${playlist}",null),` +
  `c=new q.l("fetchPlaylistContents","query","${playlist}",null),` +
  `d=new q.l("fetchLibraryTracks","query","${liked}",null);`;

// Runtime no formato do web player de dez/2026: módulos de entrada só no objeto interno `s`,
// e o array global recebe apenas chunks [ids, módulos, função(require)].
function loadRuntime(page, globalName = 'rspackChunk') {
  vm.runInNewContext(
    `(()=>{var a,o,n={},s={
      10(){throw new Error('módulo executado')},
      11(e,t,r){throw new Error('módulo executado');${defs(RUNTIME, RUNTIME_LIKED)}}
    };
    function u(e){return s[e](0,0,u)}
    u.m=s;u.o=(e,t)=>Object.prototype.hasOwnProperty.call(e,t);u.O=e=>e;
    a=(e,t)=>{var r,i,[a,o,c]=t,l=0;
      if(a.some(e=>0!==n[e])){for(r in o)u.o(o,r)&&(u.m[r]=o[r]);if(c)var d=c(u)}
      for(e&&e(t);l<a.length;l++)i=a[l],u.o(n,i)&&n[i]&&n[i][0](),n[i]=0;
      return u.O(d)};
    (o=self[${JSON.stringify(globalName)}]||=[]).forEach(a.bind(null,0));o.push=a.bind(null,o.push.bind(o));
    })()`,
    { self: page.window }
  );
}

const items = (from, count) =>
  Array.from({ length: count }, (_, i) => ({
    data: { __typename: 'Track', name: `Faixa ${from + i + 1}`, artists: { items: [{ profile: { name: 'Artista' } }] } },
  }));
// Servidor Pathfinder: aceita só os hashes informados e pagina `total` faixas
function serveTracks(call, total, accepted) {
  const body = JSON.parse(call.init.body);
  if (!accepted.includes(body.extensions.persistedQuery.sha256Hash)) return persistedNotFound();
  const { offset, limit } = body.variables;
  const page = items(offset, Math.max(0, Math.min(limit, total - offset)));
  return response(200, {
    data:
      body.operationName === 'fetchLibraryTracks'
        ? { me: { library: { tracks: { totalCount: total, items: page.map((track) => ({ track })) } } } }
        : { playlistV2: { content: { totalCount: total, items: page.map((itemV2) => ({ itemV2 })) } } },
  });
}

async function openPage({ total = 3, accepted = [], pathfinder, rest, bundle, capture = [], before, ...opts } = {}) {
  const pushed = [];
  const page = createSpotifyPage({
    session: session(),
    onNavigate: (path) => pushed.push(path),
    ...opts,
    respond: (call) => {
      if (call.url.includes('clienttoken')) return response(200, { granted_token: { token: 'ct_user' } });
      if (call.url === BUNDLE_URL) {
        if (!bundle) return Promise.reject(new TypeError('Failed to fetch'));
        return { ok: true, status: 200, text: bundle };
      }
      if (call.by === 'spa') return null;
      if (call.url === PATHFINDER_URL) return pathfinder ? pathfinder(call) : serveTracks(call, total, accepted);
      if (call.url.startsWith(V1)) return rest ? rest(call) : limited(55);
      return null;
    },
  });
  page.pushed = pushed;
  page.window.document.scripts = [{ src: 'https://open.spotifycdn.com/cdn/js/gtm.96d60fd6.js' }, { src: BUNDLE_URL }];
  if (before) before(page);
  page.inject();
  await page.advance(0);
  await page.spaFetch('https://clienttoken.spotify.com/v1/clienttoken');
  for (const [op, variables, hash] of capture) await page.spaQuery(op, variables, { hash });
  await page.advance(0);
  page.pf = () =>
    page.calls
      .filter((c) => c.by === 'script' && c.url === PATHFINDER_URL)
      .map((c) => {
        const body = JSON.parse(c.init.body);
        return { t: c.t, op: body.operationName, vars: body.variables, hash: body.extensions.persistedQuery.sha256Hash };
      });
  page.bundleCalls = () => page.calls.filter((c) => c.url === BUNDLE_URL);
  return page;
}
const tracksOf = (page, id = 't1') => page.find('import_tracks_result', id)?.tracks;

for (const globalName of ['rspackChunk', 'webpackChunkclient_web']) {
  test(`runtime ${globalName} já carregado: lê os hashes dos módulos internos sem executá-los nem navegar`, async () => {
    const page = await openPage({ accepted: [RUNTIME], before: (p) => loadRuntime(p, globalName) });
    page.tracks('t1', 'alvo');
    await page.advance(0);
    assert.strictEqual(tracksOf(page)?.length, 3);
    assert.deepStrictEqual(page.pf().map((c) => c.hash), [RUNTIME]);
    // SPA que nunca renderiza (main=0): nada depende dela
    assert.deepStrictEqual(page.pushed, []);
    assert.strictEqual(page.v1().length, 0);
    assert.strictEqual(page.bundleCalls().length, 0);
  });
}

test('runtime que carrega depois do pedido: o push feito antes é atendido, sem esperar o prazo', async () => {
  const page = await openPage({ accepted: [RUNTIME] });
  page.tracks('t1', 'alvo');
  await page.advance(700);
  assert.strictEqual(page.pf().length, 0);
  loadRuntime(page);
  await page.advance(0);
  assert.strictEqual(tracksOf(page)?.length, 3);
  assert.deepStrictEqual(page.pf().map((c) => c.hash), [RUNTIME]);
  assert.strictEqual(page.bundleCalls().length, 0);
});

test('runtime que nunca carrega: lê o texto do bundle, uma vez por página e sem credenciais', async () => {
  const page = await openPage({ accepted: [BUNDLE], bundle: async () => defs(BUNDLE, BUNDLE) });
  page.tracks('t1', 'alvo');
  await page.advance(2500);
  assert.strictEqual(tracksOf(page)?.length, 3);
  page.tracks('t2', 'outra');
  await page.advance(2500);
  assert.strictEqual(tracksOf(page, 't2')?.length, 3);

  const [call, ...rest] = page.bundleCalls();
  assert.strictEqual(rest.length, 0);
  assert.strictEqual(call.init.credentials, 'omit');
  assert.strictEqual(call.init.headers, undefined);
  assert.strictEqual(page.v1().length, 0);
});

for (const [label, bundle] of [
  ['falha (CORS/CSP)', undefined],
  ['nunca responde', () => new Promise(() => {})],
  ['não contém as consultas', async () => 'var x=1;'],
]) {
  test(`bundle ${label}: usa os hashes embutidos dentro do prazo`, async () => {
    const page = await openPage({ accepted: [FIXED_PLAYLIST, FIXED_LIKED], bundle });
    page.tracks('t1', 'alvo');
    await page.advance(11_000);
    assert.strictEqual(tracksOf(page)?.length, 3);
    page.tracks('t2', SPOTIFY_LIKED_SONGS_ID);
    await page.advance(11_000);
    assert.strictEqual(tracksOf(page, 't2')?.length, 3);
    assert.deepStrictEqual(page.pf().map((c) => c.hash), [FIXED_PLAYLIST, FIXED_LIKED]);
    assert.strictEqual(page.v1().length, 0);
  });
}

test('paginação: 250 faixas de playlist e 120 curtidas completas, em ordem e com as variáveis do bundle atual', async () => {
  let total = 250;
  const page = await openPage({
    before: loadRuntime,
    pathfinder: (call) => serveTracks(call, total, [RUNTIME, RUNTIME_LIKED]),
  });
  page.tracks('t1', 'alvo');
  await page.advance(2000);
  assert.deepStrictEqual(tracksOf(page).map((t) => t.title), Array.from({ length: 250 }, (_, i) => `Faixa ${i + 1}`));
  assert.deepStrictEqual(page.pf().map((c) => c.vars), [0, 100, 200].map((offset) => ({
    uri: 'spotify:playlist:alvo', offset, limit: 100, includeEpisodeContentRatingsV2: false,
  })));

  total = 120;
  page.tracks('t2', SPOTIFY_LIKED_SONGS_ID);
  await page.advance(2000);
  assert.deepStrictEqual(tracksOf(page, 't2').map((t) => t.title), Array.from({ length: 120 }, (_, i) => `Faixa ${i + 1}`));
  assert.deepStrictEqual(page.pf().slice(3).map((c) => [c.op, c.vars]),
    [0, 50, 100].map((offset) => ['fetchLibraryTracks', { offset, limit: 50 }]));
  assert.strictEqual(page.v1().length, 0);
});

// A SPA só deixa hash e variáveis registrados quando a consulta dela devolve faixas
const captured = [['fetchPlaylist', { uri: 'spotify:playlist:outra', offset: 0, limit: 25, flagDaSessao: true }, SPA]];

test('PersistedQueryNotFound: percorre spa, runtime, bundle e fixed uma vez cada, sem loop, e não repete hash rejeitado', async () => {
  for (const status of [200, 400]) {
    const page = await openPage({
      capture: captured,
      before: loadRuntime,
      bundle: async () => defs(BUNDLE, BUNDLE),
      pathfinder: () => persistedNotFound(status),
    });
    page.tracks('t1', 'alvo');
    await page.advance(40_000);
    assert.deepStrictEqual(page.pf().map((c) => c.hash), [SPA, RUNTIME, BUNDLE, FIXED_PLAYLIST]);
    const err = page.find('import_error', 't1');
    assert.strictEqual(err.code, 'EXTRACTION_FAILED');
    assert.match(err.message, /PersistedQueryNotFound; 429 .* hash=0 .* hsrc=fixed\]$/);

    page.tracks('t2', 'alvo');
    await page.advance(40_000);
    assert.strictEqual(page.pf().length, 4, 'hash já rejeitado não é consultado de novo');
    assert.ok(page.find('import_error', 't2'));
  }
});

test('PersistedQueryNotFound: a próxima fonte conclui a importação', async () => {
  const page = await openPage({ capture: captured, before: loadRuntime, accepted: [RUNTIME] });
  page.tracks('t1', 'alvo');
  await page.advance(1000);
  assert.strictEqual(tracksOf(page)?.length, 3);
  assert.deepStrictEqual(page.pf().map((c) => c.hash), [SPA, RUNTIME]);
});

test('PersistedQueryNotFound no meio da paginação: repete a mesma página e não perde nem duplica faixas', async () => {
  const page = await openPage({
    before: loadRuntime,
    bundle: async () => defs(BUNDLE, BUNDLE),
    pathfinder: (call) => serveTracks(call, 250, JSON.parse(call.init.body).variables.offset === 0 ? [RUNTIME] : [BUNDLE]),
  });
  page.tracks('t1', 'alvo');
  await page.advance(5000);
  assert.deepStrictEqual(tracksOf(page).map((t) => t.title), Array.from({ length: 250 }, (_, i) => `Faixa ${i + 1}`));
});

test('variáveis capturadas da SPA são preferidas às embutidas', async () => {
  const page = await openPage({
    accepted: [SPA],
    before: (p) => {
      const original = p.window.fetch;
      p.window.fetch = async (url, init) => {
        const res = await original(url, init);
        const call = p.calls[p.calls.length - 1];
        return call.by === 'spa' && call.url === PATHFINDER_URL ? serveTracks(call, 1, [SPA]) : res;
      };
    },
    capture: captured,
  });
  page.tracks('t1', 'alvo');
  await page.advance(0);
  assert.deepStrictEqual(page.pf().map((c) => c.vars), [
    { uri: 'spotify:playlist:alvo', offset: 0, limit: 100, flagDaSessao: true },
  ]);
});

test('429 no Pathfinder: prazo curto é esperado por inteiro antes de repetir', async () => {
  let failures = 1;
  const page = await openPage({
    before: loadRuntime,
    pathfinder: (call) => (failures-- > 0 ? limited(12) : serveTracks(call, 3, [RUNTIME])),
  });
  page.tracks('t1', 'alvo');
  await page.advance(13_000);
  const [a, b] = page.pf().map((c) => c.t);
  assert.ok(b - a >= 12_000 && b - a < 12_300);
  assert.strictEqual(tracksOf(page)?.length, 3);
});

test('429 no Pathfinder: prazo longo mantém RATE_LIMITED com o prazo dele e não é consultado de novo antes disso', async () => {
  for (const rest of [() => limited(55), () => response(403)]) {
    const page = await openPage({ before: loadRuntime, pathfinder: () => limited(300), rest });
    page.tracks('t1', 'alvo');
    await page.advance(40_000);
    const err = page.find('import_error', 't1');
    assert.strictEqual(err.code, 'RATE_LIMITED');
    assert.match(err.message, /em 300s\. \[pf=429 pathfinder\/fetchPlaylistContents retry-after=300s; /);

    page.tracks('t2', 'alvo');
    await page.advance(40_000);
    assert.strictEqual(page.find('import_error', 't2').code, 'RATE_LIMITED');
    assert.strictEqual(page.pf().length, 1);
  }
});

test('Pathfinder falha por outro motivo e /v1 responde 429: o erro é o do Pathfinder, com uma única chamada /v1', async () => {
  for (const [reply, cause] of [
    [() => response(500), /pf=HTTP 500 pathfinder\/fetchPlaylistContents; 429 \/v1\/playlists\/tracks retry-after=5s;/],
    [() => Promise.reject(new Error('offline')), /pf=net pathfinder\/fetchPlaylistContents; 429/],
    [() => response(200, { errors: [{ message: 'segredo' }] }), /pf=pathfinder fetchPlaylistContents gql-error; 429/],
  ]) {
    const page = await openPage({ before: loadRuntime, pathfinder: reply, rest: () => limited(5) });
    page.tracks('t1', '37i9SecretPlaylist');
    await page.advance(50_000);
    const err = page.find('import_error', 't1');
    assert.strictEqual(err.code, 'EXTRACTION_FAILED');
    assert.doesNotMatch(err.message, /limitou|Tente novamente/);
    assert.match(err.message, cause);
    assert.match(err.message, /hash=1 .* hsrc=runtime\]$/);
    assert.ok(err.message.length <= 300, `${err.message.length}`);
    for (const secret of ['tok_user', 'ct_user', '37i9SecretPlaylist', 'segredo']) assert.ok(!err.message.includes(secret));
    assert.strictEqual(page.v1().length, 1);
  }
});

test('hooks: rspackChunk já presente conta como injeção tardia; o array criado pelo script não altera o sinal', async () => {
  for (const [before, expected] of [[undefined, 'early'], [loadRuntime, 'late']]) {
    const page = await openPage({ readyState: 'loading', before, pathfinder: () => response(500) });
    page.tracks('t1', 'alvo');
    await page.advance(40_000);
    assert.match(page.find('import_error', 't1').message, new RegExp(`hooks=${expected} `));
  }
});

test('cancel_request durante a espera do runtime e do bundle não deixa timers nem mensagens', async () => {
  for (const at of [1000, 5000]) {
    const page = await openPage({ bundle: () => new Promise(() => {}) });
    page.tracks('c1', 'alvo');
    await page.advance(at);
    assert.ok(page.timers.size > 0);
    page.cancel('c1');
    await page.advance(0);
    assert.strictEqual(page.timers.size, 0);
    await page.advance(60_000);
    assert.ok(!page.messages.some((m) => m.requestId === 'c1'));
    assert.strictEqual(page.pf().length + page.v1().length, 0);
  }
});
