// tests/external_import_spotify_library_direct.test.js
// Listagem de playlists em aparelho lento: consulta direta de libraryV3, sem esperar a interface da SPA.
const test = require('node:test');
const assert = require('node:assert');
const {
  createSpotifyPage,
  response,
  loadBundlerRuntime,
  PATHFINDER_URL,
} = require('./helpers/spotifyPageHarness');

const V1 = 'https://api.spotify.com/v1';
const BUNDLE_URL = 'https://open.spotifycdn.com/cdn/build/web-player/web-player.38e0b014.js';
const FIXED = '83c39c86ce0bd2f045ba068154ef1bf7a75483951fa1c7f1bf28a77b9540f38c';
const FIXED_PLAYLIST = '9d10e82a075b6d371a5a8161fc8b1b802ca55971d52bb79d127a0251a432c57e';
const SPA = '1'.repeat(64);
const RUNTIME = '2'.repeat(64);
const BUNDLE = '4'.repeat(64);
const TRACKS = '5'.repeat(64);

const limited = (seconds) => response(429, {}, seconds === undefined ? {} : { 'Retry-After': seconds });
const persistedNotFound = () =>
  response(200, { errors: [{ message: 'PersistedQueryNotFound', extensions: { code: 'PERSISTED_QUERY_NOT_FOUND' } }] });
const libraryDef = (hash) => `let pC=new a1.l("libraryV3","query","${hash}",null);`;
const tracksDef = (hash) =>
  `let a=new q.l("fetchPlaylistContents","query","${hash}",null),b=new q.l("fetchLibraryTracks","query","${hash}",null);`;
const never = () => new Promise(() => {});

function library(total, offset = 0, limit = 50) {
  const count = Math.max(0, Math.min(limit, total - offset));
  return response(200, {
    data: {
      me: {
        libraryV3: {
          totalCount: total,
          items: Array.from({ length: count }, (_, i) => ({
            item: {
              data: { __typename: 'Playlist', uri: `spotify:playlist:p${offset + i + 1}`, name: `Lista ${offset + i + 1}` },
            },
          })),
        },
      },
    },
  });
}
const bodyOf = (call) => JSON.parse(call.init.body);
const hashOf = (call) => bodyOf(call).extensions.persistedQuery.sha256Hash;

// Servidor Pathfinder: aceita só os hashes informados e pagina `total` playlists
const serve = (accepted, total = 3) => (call) => {
  const { offset, limit } = bodyOf(call).variables;
  return accepted.includes(hashOf(call)) ? library(total, offset, limit) : persistedNotFound();
};

// Aparelho lento: a SPA obtém o token e o client-token e faz uma consulta qualquer com 200, mas a interface
// não monta e libraryV3 não é consultado. O app pede a lista assim que recebe import_ready.
async function openSlowPage({
  pathfinder = serve([]),
  spa = () => response(200, { data: {} }),
  rest = () => limited(19),
  bundle,
  clientToken = true,
  before,
} = {}) {
  const pushed = [];
  const page = createSpotifyPage({
    readyState: 'loading',
    autoList: true,
    onNavigate: (path) => pushed.push(path),
    respond: (call) => {
      if (call.url.includes('/api/token')) {
        return call.by === 'spa'
          ? response(200, {
              isAnonymous: false,
              accessToken: 'tok_user',
              accessTokenExpirationTimestampMs: 1_800_000_000_000 + 3_600_000,
            })
          : response(400);
      }
      if (call.url.includes('clienttoken')) return response(200, { granted_token: { token: 'ct_user' } });
      if (call.url === BUNDLE_URL) {
        return bundle ? { ok: true, status: 200, text: bundle } : Promise.reject(new TypeError('Failed to fetch'));
      }
      if (call.url === PATHFINDER_URL) return call.by === 'spa' ? spa(call) : pathfinder(call);
      if (call.url.startsWith(V1)) return rest(call);
      return null;
    },
  });
  page.pushed = pushed;
  page.window.document.scripts = [{ src: BUNDLE_URL }];
  page.pf = () => page.calls.filter((c) => c.by === 'script' && c.url === PATHFINDER_URL);
  page.bundleCalls = () => page.calls.filter((c) => c.url === BUNDLE_URL);
  page.names = (id = 'auto') => page.find('import_playlists_result', id)?.playlists.map((p) => p.name);
  page.replies = (id) => page.messages.filter((m) => m.requestId === id);
  if (before) before(page);
  page.inject();
  page.after(50, async () => {
    await page.spaFetch('https://open.spotify.com/api/token?totp=1');
    if (!clientToken) return;
    await page.spaFetch('https://clienttoken.spotify.com/v1/clienttoken');
    await page.spaQuery('accountAttributes', {}, { hash: 'e'.repeat(64) });
  });
  await page.advance(50);
  assert.ok(page.find('import_ready'));
  return page;
}

const THREE = ['Lista 1', 'Lista 2', 'Lista 3'];
const bySource = {
  runtime: { hash: RUNTIME, before: (p) => loadBundlerRuntime(p, libraryDef(RUNTIME)), bundle: async () => libraryDef(BUNDLE) },
  bundle: { hash: BUNDLE, bundle: async () => libraryDef(BUNDLE) },
  fixed: { hash: FIXED },
};

for (const [source, { hash, ...opts }] of Object.entries(bySource)) {
  test(`aparelho lento: lista pelo hash de ${source}, sem /v1 nem navegação`, async () => {
    const page = await openSlowPage({ ...opts, pathfinder: serve([hash]) });
    await page.advance(12_000);
    assert.deepStrictEqual(page.names(), THREE);
    assert.deepStrictEqual(page.pf().map(hashOf), [hash]);
    assert.strictEqual(page.pf()[0].init.headers['client-token'], 'ct_user');
    assert.deepStrictEqual(page.v1(), []);
    assert.deepStrictEqual(page.pushed, []);
    assert.strictEqual(page.bundleCalls().length, source === 'runtime' ? 0 : 1);
    for (const call of page.bundleCalls()) {
      assert.strictEqual(call.init.credentials, 'omit');
      assert.strictEqual(call.init.headers, undefined);
    }
  });
}

test('bundle que nunca responde: usa o hash embutido dentro do prazo', async () => {
  const page = await openSlowPage({ bundle: never, pathfinder: serve([FIXED]) });
  await page.advance(13_000);
  assert.deepStrictEqual(page.names(), THREE);
  assert.strictEqual(page.v1().length, 0);
});

test('consulta direta: pagina e usa as variáveis do web player atual', async () => {
  const page = await openSlowPage({ ...bySource.runtime, pathfinder: serve([RUNTIME], 120) });
  await page.advance(5000);
  assert.deepStrictEqual(page.names(), Array.from({ length: 120 }, (_, i) => `Lista ${i + 1}`));
  assert.deepStrictEqual(
    page.pf().map((c) => bodyOf(c).variables),
    [0, 50, 100].map((offset) => ({
      filters: ['Playlists'],
      order: null,
      textFilter: null,
      features: ['LIKED_SONGS', 'YOUR_EPISODES_V2', 'PRERELEASES', 'PRERELEASES_V2', 'EVENTS'],
      limit: 50,
      offset,
      flatten: true,
      folderUri: null,
      includeFoldersWhenFlattening: true,
    }))
  );
});

test('SPA rápida: libraryV3 dentro da tolerância responde do cache, sem consulta própria nem leitura do bundle', async () => {
  const page = await openSlowPage({ ...bySource.runtime, spa: () => library(3) });
  page.after(1000, () => page.spaQuery('libraryV3', { offset: 0, limit: 50 }, { hash: SPA }));
  await page.advance(1000);
  assert.deepStrictEqual(page.names(), THREE, 'responde na hora, sem esperar a tolerância acabar');
  await page.advance(20_000);
  assert.strictEqual(page.pf().length + page.v1().length + page.bundleCalls().length, 0);
  assert.strictEqual(page.replies('auto').length, 1);
});

test('SPA consultando: espera a resposta lenta dela em vez de duplicar a consulta', async () => {
  // No início, e também enquanto o script já procura o hash (o bundle não responde)
  for (const at of [1000, 5000]) {
    const page = await openSlowPage({
      bundle: never,
      spa: (call) =>
        bodyOf(call).operationName === 'libraryV3'
          ? new Promise((resolve) => page.after(7000, () => resolve(library(3))))
          : response(200, { data: {} }),
    });
    page.after(at, () => page.spaQuery('libraryV3', { offset: 0, limit: 50 }, { hash: SPA }));
    await page.advance(at + 7000);
    assert.deepStrictEqual(page.names(), THREE, `${at}`);
    await page.advance(20_000);
    assert.strictEqual(page.pf().length + page.v1().length, 0, `${at}`);
  }
});

test('consulta da SPA que nunca responde não prende a listagem', async () => {
  const page = await openSlowPage({
    ...bySource.runtime,
    spa: (call) => (bodyOf(call).operationName === 'libraryV3' ? never() : response(200, { data: {} })),
    pathfinder: serve([SPA]),
  });
  page.after(500, () => page.spaQuery('libraryV3', { offset: 0, limit: 50 }, { hash: SPA }));
  await page.advance(15_000);
  assert.deepStrictEqual(page.names(), THREE);
  assert.strictEqual(page.v1().length, 0);
});

test('resposta da SPA que chega durante a consulta própria é usada se esta falhar, sem ir ao /v1', async () => {
  const page = await openSlowPage({
    ...bySource.runtime,
    spa: () => library(3),
    pathfinder: () => new Promise((resolve) => page.after(5000, () => resolve(response(500)))),
  });
  await page.advance(3000);
  assert.strictEqual(page.pf().length, 1);
  await page.spaQuery('libraryV3', { offset: 0, limit: 50 }, { hash: SPA });
  await page.advance(6000);
  assert.deepStrictEqual(page.names(), THREE);
  assert.strictEqual(page.pf().length, 1);
  assert.strictEqual(page.v1().length, 0);
});

test('nova tentativa: libraryV3 da SPA chegando depois da primeira falha conclui o segundo pedido', async () => {
  const page = await openSlowPage({ clientToken: false, spa: () => library(3) });
  await page.advance(20_000);
  assert.strictEqual(page.find('import_error', 'auto').code, 'EXTRACTION_FAILED');
  const restCalls = page.v1().length;

  await page.spaQuery('libraryV3', { offset: 0, limit: 50 }, { hash: SPA });
  page.list('r2');
  await page.advance(0);
  assert.deepStrictEqual(page.names('r2'), THREE);
  assert.strictEqual(page.v1().length, restCalls);
});

test('nova tentativa: client-token chegando depois da primeira falha basta para concluir', async () => {
  const page = await openSlowPage({ ...bySource.runtime, clientToken: false, pathfinder: serve([RUNTIME]) });
  await page.advance(20_000);
  assert.ok(page.find('import_error', 'auto'));
  await page.spaFetch('https://clienttoken.spotify.com/v1/clienttoken');
  page.list('r2');
  await page.advance(2500);
  assert.deepStrictEqual(page.names('r2'), THREE);
});

test('nova tentativa: falha passageira do Pathfinder não volta a esperar a tolerância', async () => {
  let down = true;
  const page = await openSlowPage({
    ...bySource.runtime,
    pathfinder: (call) => (down ? response(500) : serve([RUNTIME])(call)),
  });
  await page.advance(13_000);
  assert.ok(page.find('import_error', 'auto'));
  down = false;
  page.list('r2');
  await page.advance(0);
  assert.deepStrictEqual(page.names('r2'), THREE);
});

test('PersistedQueryNotFound: percorre as quatro fontes uma vez cada e não repete hash rejeitado', async () => {
  const page = await openSlowPage({ ...bySource.runtime, spa: () => response(500), pathfinder: persistedNotFound });
  await page.spaQuery('libraryV3', { offset: 0, limit: 50 }, { hash: SPA });
  await page.advance(50_000);
  assert.deepStrictEqual(page.pf().map(hashOf), [SPA, RUNTIME, BUNDLE, FIXED]);
  const err = page.find('import_error', 'auto');
  assert.strictEqual(err.code, 'EXTRACTION_FAILED');
  assert.match(err.message, /pf=pathfinder libraryV3 PersistedQueryNotFound; 429 .* hash=0 .* hsrc=fixed\]$/);

  page.list('r2');
  await page.advance(50_000);
  assert.strictEqual(page.pf().length, 4);
  assert.ok(page.find('import_error', 'r2'));
});

test('PersistedQueryNotFound: a próxima fonte conclui, inclusive no meio da paginação', async () => {
  const page = await openSlowPage({
    ...bySource.runtime,
    pathfinder: (call) => serve([bodyOf(call).variables.offset === 0 ? RUNTIME : BUNDLE], 120)(call),
  });
  await page.advance(10_000);
  assert.deepStrictEqual(page.names(), Array.from({ length: 120 }, (_, i) => `Lista ${i + 1}`));
  assert.deepStrictEqual(page.pf().map(hashOf), [RUNTIME, RUNTIME, BUNDLE, BUNDLE]);
  assert.strictEqual(page.v1().length, 0);
});

const gqlError = () => response(200, { errors: [{ message: 'segredo' }] });
const offline = () => Promise.reject(new TypeError('Failed to fetch'));
const askLibraryAt = (page, t) =>
  page.after(t - page.elapsed(), () => page.spaQuery('libraryV3', { offset: 0, limit: 50 }, { hash: SPA }));

for (const [label, pathfinder] of [
  ['erro GraphQL', gqlError],
  ['HTTP 400', () => response(400)],
  ['falha de rede', offline],
  ['hash recusado', persistedNotFound],
  ['429', () => limited(300)],
]) {
  test(`consulta direta com ${label}: espera a SPA, que responde aos 4s, sem ir ao /v1`, async () => {
    const page = await openSlowPage({ ...bySource.runtime, spa: () => library(3), pathfinder });
    askLibraryAt(page, 4000);
    await page.advance(3900);
    const direct = page.pf().length;
    assert.ok(direct >= 1, 'a consulta direta já falhou');
    assert.deepStrictEqual(page.replies('auto'), []);
    await page.advance(50);
    assert.deepStrictEqual(page.names(), THREE, 'responde assim que a SPA recebe a lista');
    await page.advance(20_000);
    assert.strictEqual(page.pf().length, direct, 'sem nova consulta direta');
    assert.strictEqual(page.v1().length, 0);
    assert.strictEqual(page.replies('auto').length, 1);
  });
}

test('consulta direta vazia: usa as playlists que a SPA recebe aos 4s', async () => {
  const page = await openSlowPage({ ...bySource.runtime, spa: () => library(3), pathfinder: () => library(0) });
  askLibraryAt(page, 4000);
  await page.advance(20_000);
  assert.deepStrictEqual(page.names(), THREE);
  assert.strictEqual(page.replies('auto').length, 1);
  assert.strictEqual(page.pf().length, 1);
  assert.strictEqual(page.v1().length, 0);
});

test('consulta direta vazia e SPA em silêncio: lista vazia, sem erro, ao fim da espera', async () => {
  const page = await openSlowPage({ ...bySource.runtime, pathfinder: () => library(0) });
  await page.advance(11_900);
  assert.deepStrictEqual(page.replies('auto'), []);
  await page.advance(20_000);
  assert.deepStrictEqual(page.names(), []);
  assert.ok(page.find('import_playlists_result', 'auto').t <= 12_100);
  assert.strictEqual(page.replies('auto').length, 1);
  assert.strictEqual(page.pf().length, 1);
  assert.strictEqual(page.v1().length, 0);
});

test('consulta direta falha e SPA em silêncio: REST só depois de 12s do pedido, com erro em menos de 60s', async () => {
  const page = await openSlowPage({ ...bySource.runtime, pathfinder: gqlError });
  await page.advance(59_000);
  assert.deepStrictEqual(page.v1().map((c) => c.t), [12_050]);
  assert.ok(page.find('import_error', 'auto').t < 59_000);
  assert.strictEqual(page.pf().length, 1);
});

test('Pathfinder falhando e /v1 com 429: o texto segue o tipo de falha, sem sugerir o prazo do REST', async () => {
  const slow = /^O Spotify demorou a carregar sua biblioteca\. Verifique a conexão e tente novamente\. \[/;
  const neutral = /^Não foi possível carregar sua biblioteca do Spotify\. Tente novamente\. \[/;
  for (const [opts, text, cause] of [
    [{ clientToken: false }, slow, /\[pf=lib-timeout; 429 \/v1\/me\/tracks retry-after=19s; ct=0 hash=0 /],
    [{ pathfinder: never }, slow, /\[pf=timeout pathfinder\/libraryV3; 429 \/v1\/me\/tracks retry-after=19s; ct=1 hash=1 /],
    [{ pathfinder: offline }, slow, /\[pf=net pathfinder\/libraryV3; 429 \/v1\/me\/tracks retry-after=19s; ct=1 hash=1 /],
    [{ pathfinder: () => response(500) }, neutral, /\[pf=HTTP 500 pathfinder\/libraryV3; 429 \/v1\/me\/tracks retry-after=19s; ct=1 hash=1 .* hsrc=runtime\]$/],
    [{ pathfinder: () => response(400) }, neutral, /\[pf=HTTP 400 pathfinder\/libraryV3; 429 /],
    [{ pathfinder: gqlError }, neutral, /\[pf=pathfinder libraryV3 gql-error; 429 /],
    [{ pathfinder: persistedNotFound }, neutral, /\[pf=pathfinder libraryV3 PersistedQueryNotFound; 429 /],
  ]) {
    const page = await openSlowPage({ ...bySource.runtime, ...opts });
    await page.advance(59_000);
    const err = page.find('import_error', 'auto');
    assert.strictEqual(err?.code, 'EXTRACTION_FAILED', String(cause));
    assert.match(err.message, text);
    assert.match(err.message, cause);
    assert.ok(err.message.length <= 300, `${err.message.length}`);
    for (const secret of ['tok_user', 'ct_user', 'segredo']) assert.ok(!err.message.includes(secret));
    assert.strictEqual(page.v1().length, 1);
  }
});

test('Pathfinder com 429: mantém RATE_LIMITED e o prazo dele, nunca o do /v1', async () => {
  const page = await openSlowPage({ ...bySource.runtime, pathfinder: () => limited(300) });
  await page.advance(59_000);
  const err = page.find('import_error', 'auto');
  assert.strictEqual(err.code, 'RATE_LIMITED');
  assert.match(err.message, /em 300s\. \[pf=429 pathfinder\/libraryV3 retry-after=300s; 429 \/v1\/me\/tracks /);

  // Sem Retry-After no Pathfinder, o app não pode ler o prazo do REST no lugar
  const bare = await openSlowPage({ ...bySource.runtime, pathfinder: () => limited() });
  await bare.advance(59_000);
  const { code, message } = bare.find('import_error', 'auto');
  assert.strictEqual(code, 'RATE_LIMITED');
  assert.match(message, /429 pathfinder\/libraryV3; 429 \/v1\/me\/tracks/);
  assert.doesNotMatch(message, /retry-after=19s/);
});

test('tudo pendurado: cada pedido termina com erro em menos de 60s', async () => {
  for (const opts of [
    { bundle: never, pathfinder: never, rest: never },
    { clientToken: false, rest: never },
    { pathfinder: () => limited(14), rest: () => limited(14) },
  ]) {
    const page = await openSlowPage(opts);
    await page.advance(59_000);
    assert.ok(page.find('import_error', 'auto'));
    const start = page.elapsed();
    page.list('r2');
    await page.advance(59_000);
    assert.ok(page.find('import_error', 'r2')?.t - start < 59_000);
    assert.strictEqual(page.replies('auto').length, 1);
  }
});

test('hashes compartilhados: achar só um dos grupos não encerra a espera do outro', async () => {
  // Runtime só com faixas: a listagem segue até o bundle
  const list = await openSlowPage({
    before: (p) => loadBundlerRuntime(p, tracksDef(TRACKS)),
    bundle: async () => libraryDef(BUNDLE),
    pathfinder: serve([BUNDLE]),
  });
  await list.advance(5000);
  assert.deepStrictEqual(list.names(), THREE);

  // Runtime só com libraryV3: as faixas ainda esperam o runtime e vão ao bundle
  const page = await openSlowPage({
    before: (p) => loadBundlerRuntime(p, libraryDef(RUNTIME)),
    bundle: async () => tracksDef(TRACKS),
    pathfinder: serve([RUNTIME]),
  });
  await page.advance(3000);
  assert.deepStrictEqual(page.names(), THREE);
  const asked = page.elapsed();
  page.tracks('t1', 'alvo');
  await page.advance(5000);
  const call = page.pf().find((c) => bodyOf(c).operationName === 'fetchPlaylistContents');
  assert.strictEqual(hashOf(call), TRACKS);
  assert.ok(call.t - asked >= 1900, `${call.t - asked}`);
});

test('listagem que usou o hash embutido, ou não achou o bundle, não tira das faixas a vez do runtime e do bundle', async () => {
  const page = await openSlowPage({
    before: (p) => { p.window.document.scripts = []; },
    bundle: async () => tracksDef(TRACKS),
    pathfinder: serve([FIXED]),
  });
  await page.advance(5000);
  assert.deepStrictEqual(page.names(), THREE);
  page.window.document.scripts = [{ src: BUNDLE_URL }];
  page.tracks('t1', 'alvo');
  await page.advance(5000);
  const hashes = page.pf().filter((c) => bodyOf(c).operationName === 'fetchPlaylistContents').map(hashOf);
  assert.strictEqual(hashes[0], TRACKS);
  assert.notStrictEqual(hashes[0], FIXED_PLAYLIST);
});

test('cancel_request durante a tolerância, o runtime, o bundle, a consulta da SPA, a consulta própria e a espera após ela', async () => {
  for (const [label, at, opts, spaLibrary] of [
    ['tolerância', 500, {}],
    ['runtime', 2500, {}],
    ['bundle', 6000, { bundle: never }],
    ['consulta da SPA', 8000, { spa: (c) => (bodyOf(c).operationName === 'libraryV3' ? never() : response(200, { data: {} })) }, true],
    ['consulta própria', 8000, { ...bySource.runtime, pathfinder: never }],
    ['SPA após falha', 8000, { ...bySource.runtime, pathfinder: gqlError }],
    ['SPA após lista vazia', 8000, { ...bySource.runtime, pathfinder: () => library(0) }],
  ]) {
    const page = await openSlowPage(opts);
    if (spaLibrary) void page.spaQuery('libraryV3', { offset: 0, limit: 50 }, { hash: SPA });
    await page.advance(at);
    assert.deepStrictEqual(page.replies('auto'), [], `${label}: ainda esperando`);
    page.cancel('auto');
    const sent = page.calls.length;
    await page.advance(3000); // vence o timer de reserva do boot (2,5s), que não é do pedido
    assert.strictEqual(page.timers.size, 0, `${label}: nenhum timer pendente`);
    await page.advance(60_000);
    assert.strictEqual(page.calls.length, sent, label);
    assert.deepStrictEqual(page.replies('auto'), [], label);
  }
});
