// tests/external_import_spotify.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { createDefaultMediaProvider } = require('../src/index');
const {
  SPOTIFY_IMPORT_SCRIPT_CODE,
  SPOTIFY_LIKED_SONGS_ID,
  SPOTIFY_SOURCE_ID,
} = require('../src/use-cases/externalImport');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(PROJECT_ROOT, 'dist', 'manifest.json');
const BUNDLE_PATH = path.join(PROJECT_ROOT, 'dist', 'bundle.js');
const PACKAGE_PATH = path.join(PROJECT_ROOT, 'package.json');

const MAX_EXTERNAL_IMPORT_SCRIPT_BYTES = 512 * 1024;
const MAX_IMPORT_AUTH_HOSTS = 20;
const SAFE_HOST_PATTERN_REGEX =
  /^(\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function isHostAllowedByAllowlist(hostname, allowedHosts) {
  const normalized = String(hostname || '').trim().toLowerCase();
  if (!normalized) return false;
  for (const rawPattern of allowedHosts) {
    const pattern = String(rawPattern || '').trim().toLowerCase();
    if (!pattern) continue;
    if (pattern.startsWith('*.')) {
      const suffix = pattern.slice(2);
      if (normalized.endsWith(`.${suffix}`) && normalized.length > suffix.length + 1) {
        return true;
      }
    } else if (normalized === pattern) {
      return true;
    }
  }
  return false;
}

function makeMockResponse({ ok, status = 200, json, headers = {} }) {
  const lowerHeaders = Object.create(null);
  for (const [k, v] of Object.entries(headers)) {
    lowerHeaders[k.toLowerCase()] = String(v);
  }
  const body = json;
  const resp = {
    ok: ok !== undefined ? ok : status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        const key = String(name || '').toLowerCase();
        return Object.prototype.hasOwnProperty.call(lowerHeaders, key) ? lowerHeaders[key] : null;
      },
    },
    json: async () => body,
    clone() {
      return makeMockResponse({ ok: resp.ok, status, json: body, headers });
    },
  };
  return resp;
}

function flushMicrotasks(rounds = 8) {
  let p = Promise.resolve();
  for (let i = 0; i < rounds; i += 1) {
    p = p.then(() => new Promise((r) => setImmediate(r)));
  }
  return p;
}

function createSpotifyVmEnv({
  hostname = 'open.spotify.com',
  sessionJson = undefined,
  fetchImpl,
  customTimers = null,
} = {}) {
  const postedMessages = [];
  const activeIntervals = new Set();
  const activeTimeouts = new Set();

  const wrappedSetTimeout = customTimers?.setTimeout
    ? customTimers.setTimeout
    : (fn, ms) => {
        const id = setTimeout(() => {
          activeTimeouts.delete(id);
          fn();
        }, ms);
        activeTimeouts.add(id);
        if (typeof id.unref === 'function') id.unref();
        return id;
      };
  const wrappedClearTimeout = customTimers?.clearTimeout
    ? customTimers.clearTimeout
    : (id) => {
        activeTimeouts.delete(id);
        clearTimeout(id);
      };
  const wrappedSetInterval = customTimers?.setInterval
    ? customTimers.setInterval
    : (fn, ms) => {
        const id = setInterval(fn, ms);
        activeIntervals.add(id);
        if (typeof id.unref === 'function') id.unref();
        return id;
      };
  const wrappedClearInterval = customTimers?.clearInterval
    ? customTimers.clearInterval
    : (id) => {
        activeIntervals.delete(id);
        clearInterval(id);
      };

  const mockDocument = {
    getElementById(id) {
      if (id === 'session' && sessionJson !== undefined) {
        return {
          textContent:
            typeof sessionJson === 'string' ? sessionJson : JSON.stringify(sessionJson),
        };
      }
      return null;
    },
  };

  const sandboxWindow = {
    location: {
      hostname,
      href: `https://${hostname}/`,
    },
    fetch: fetchImpl || (async () => makeMockResponse({ status: 404, json: {} })),
    ReactNativeWebView: {
      postMessage(raw) {
        postedMessages.push(JSON.parse(String(raw)));
      },
    },
  };

  const ctx = vm.createContext({
    window: sandboxWindow,
    document: mockDocument,
    setTimeout: wrappedSetTimeout,
    clearTimeout: wrappedClearTimeout,
    setInterval: wrappedSetInterval,
    clearInterval: wrappedClearInterval,
    Promise,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Math,
    Date,
    Error,
    Set,
    Map,
    isFinite,
    parseInt,
    encodeURIComponent,
    decodeURIComponent,
    console,
  });
  ctx.globalThis = ctx;

  function inject(scriptCode = SPOTIFY_IMPORT_SCRIPT_CODE) {
    vm.runInContext(scriptCode, ctx);
  }

  function sendHost(msg) {
    assert.strictEqual(typeof sandboxWindow.__SONARY_IMPORT_ON_HOST_MESSAGE__, 'function');
    sandboxWindow.__SONARY_IMPORT_ON_HOST_MESSAGE__(msg);
  }

  function cleanup() {
    for (const id of activeIntervals) clearInterval(id);
    for (const id of activeTimeouts) clearTimeout(id);
    activeIntervals.clear();
    activeTimeouts.clear();
  }

  return {
    window: sandboxWindow,
    postedMessages,
    inject,
    sendHost,
    cleanup,
  };
}

test('Contract & Manifest: importAuthHosts, bundle SHA-256, version, sources and scriptCode constraints match Stage 1', async () => {
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_PATH, 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const bundleCode = fs.readFileSync(BUNDLE_PATH, 'utf8');

  // 1. Version & SHA-256 integrity
  assert.strictEqual(manifest.schemaVersion, 1);
  assert.strictEqual(manifest.version, pkg.version);
  const actualSha = crypto
    .createHash('sha256')
    .update(bundleCode.replace(/\r\n/g, '\n'), 'utf8')
    .digest('hex');
  assert.strictEqual(manifest.sha256, actualSha);

  // 2. importAuthHosts validation (HTTPS public hosts, <= 20, core Spotify hosts present)
  assert.ok(Array.isArray(manifest.importAuthHosts));
  assert.ok(manifest.importAuthHosts.length >= 6);
  assert.ok(manifest.importAuthHosts.length <= MAX_IMPORT_AUTH_HOSTS);
  for (const host of manifest.importAuthHosts) {
    assert.match(host, SAFE_HOST_PATTERN_REGEX);
    assert.ok(!host.includes('localhost') && !/^\d+\.\d+\.\d+\.\d+$/.test(host));
  }
  for (const requiredHost of [
    'accounts.spotify.com',
    'open.spotify.com',
    'api.spotify.com',
    'api-partner.spotify.com',
    'challenge.spotify.com',
    'login5.spotify.com',
  ]) {
    assert.ok(
      manifest.importAuthHosts.includes(requiredHost),
      `Manifest must include ${requiredHost}`
    );
  }

  // 3. Execute dist/bundle.js in sandbox and verify registered MediaProvider matches source provider
  let registeredProvider = null;
  const bundleCtx = vm.createContext({
    console,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    Promise,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Math,
    Date,
    Error,
    Map,
    Set,
    encodeURIComponent,
    decodeURIComponent,
    __SONARY_REGISTER_PROVIDER__(provider) {
      registeredProvider = provider;
    },
  });
  bundleCtx.globalThis = bundleCtx;
  vm.runInContext(bundleCode, bundleCtx);
  assert.ok(registeredProvider, 'bundle.js must register provider via __SONARY_REGISTER_PROVIDER__');

  for (const provider of [createDefaultMediaProvider(), registeredProvider]) {
    const sources = await provider.getExternalImportSources();
    assert.ok(Array.isArray(sources) && sources.length === 1);
    const spotify = sources[0];
    assert.strictEqual(spotify.id, SPOTIFY_SOURCE_ID);
    assert.strictEqual(spotify.name, 'Spotify');

    const loginParsed = new URL(spotify.loginUrl);
    assert.strictEqual(loginParsed.protocol, 'https:');
    assert.ok(isHostAllowedByAllowlist(loginParsed.hostname, manifest.importAuthHosts));

    assert.ok(Array.isArray(spotify.readyUrlPrefixes) && spotify.readyUrlPrefixes.length > 0);
    for (const prefix of spotify.readyUrlPrefixes) {
      const parsed = new URL(prefix);
      assert.strictEqual(parsed.protocol, 'https:');
      assert.ok(isHostAllowedByAllowlist(parsed.hostname, manifest.importAuthHosts));
    }

    const scriptPayload = await provider.getExternalImportScript('spotify');
    assert.ok(scriptPayload);
    assert.strictEqual(scriptPayload.sourceId, 'spotify');
    assert.strictEqual(typeof scriptPayload.scriptCode, 'string');
    assert.ok(scriptPayload.scriptCode.length > 500);
    assert.ok(scriptPayload.scriptCode.length <= MAX_EXTERNAL_IMPORT_SCRIPT_BYTES);
    assert.ok(
      scriptPayload.scriptCode.length < 25 * 1024,
      `scriptCode should stay compact (<25KB), got ${scriptPayload.scriptCode.length} bytes`
    );
    assert.strictEqual(/<\/script/i.test(scriptPayload.scriptCode), false);

    assert.strictEqual(await provider.getExternalImportScript('unknown_source'), null);
    assert.strictEqual(await provider.getExternalImportScript(''), null);
  }
});

test('Auth detection & double-injection guard: accounts.spotify.com and anonymous sessions emit import_auth_required; authenticated DOM session emits import_ready once', async () => {
  // Case 1: Login page on accounts.spotify.com
  const loginEnv = createSpotifyVmEnv({ hostname: 'accounts.spotify.com' });
  try {
    loginEnv.inject();
    await flushMicrotasks();
    assert.deepStrictEqual(loginEnv.postedMessages, [
      { type: 'import_auth_required', sourceId: 'spotify' },
    ]);
  } finally {
    loginEnv.cleanup();
  }

  // Case 2: open.spotify.com with anonymous DOM session (isAnonymous: true)
  const anonDomEnv = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'anon_guest_token',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: true,
    },
  });
  try {
    anonDomEnv.inject();
    await flushMicrotasks();
    assert.deepStrictEqual(anonDomEnv.postedMessages, [
      { type: 'import_auth_required', sourceId: 'spotify' },
    ]);
  } finally {
    anonDomEnv.cleanup();
  }

  // Case 3: open.spotify.com with anonymous /get_access_token response
  const anonFetchEnv = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    fetchImpl: async (url) => {
      if (String(url).includes('/get_access_token')) {
        return makeMockResponse({
          status: 200,
          json: { accessToken: 'guest_tok', isAnonymous: true },
        });
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });
  try {
    anonFetchEnv.inject();
    await flushMicrotasks();
    assert.deepStrictEqual(anonFetchEnv.postedMessages, [
      { type: 'import_auth_required', sourceId: 'spotify' },
    ]);
  } finally {
    anonFetchEnv.cleanup();
  }

  // Case 4: Authenticated DOM session + Stage 1 guarded wrapper + double injection guard
  const secretToken = 'BQ_SUPER_SECRET_TOKEN_NEVER_LEAK';
  const authEnv = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: secretToken,
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
  });
  try {
    const guardedScript = `(function(){if(window.__SONARY_IMPORT_INJECTED__==="sonary_import:spotify"){return;}window.__SONARY_IMPORT_INJECTED__="sonary_import:spotify";${SPOTIFY_IMPORT_SCRIPT_CODE}\n})();true;`;
    authEnv.inject(guardedScript);
    authEnv.inject(); // second injection must be ignored by internal guard
    await flushMicrotasks();
    assert.deepStrictEqual(authEnv.postedMessages, [{ type: 'import_ready', sourceId: 'spotify' }]);
    assert.strictEqual(JSON.stringify(authEnv.postedMessages).includes(secretToken), false);
  } finally {
    authEnv.cleanup();
  }
});

test('Passive fetch interceptor captures SPA Bearer + client-token when /get_access_token is blocked and verifies via /v1/me', async () => {
  const capturedClientTokensSeen = [];
  const intervals = [];
  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    customTimers: {
      setTimeout,
      clearTimeout,
      setInterval: (fn) => {
        const handle = { fn, active: true };
        intervals.push(handle);
        return handle;
      },
      clearInterval: (handle) => {
        if (handle) handle.active = false;
      },
    },
    fetchImpl: async (url, init) => {
      const u = String(url);
      if (u.includes('/get_access_token') || u.includes('/api/token')) {
        return makeMockResponse({ status: 403, json: { error: 'totp required' } });
      }
      if (u === 'https://api.spotify.com/v1/me') {
        const auth = init?.headers?.Authorization || init?.headers?.authorization;
        capturedClientTokensSeen.push(init?.headers?.['client-token'] || null);
        if (auth === 'Bearer spa_user_token') {
          return makeMockResponse({ status: 200, json: { id: 'user_123' } });
        }
        return makeMockResponse({ status: 401, json: {} });
      }
      if (u.startsWith('https://api-partner.spotify.com/')) {
        return makeMockResponse({ status: 200, json: { data: {} } });
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();
    assert.strictEqual(env.postedMessages.length, 0, 'Should still be waiting for SPA token');

    // Simulate Spotify's own web player calling api-partner with Bearer + client-token
    await env.window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer spa_user_token',
        'client-token': 'ct_abc_123',
      },
    });

    assert.ok(intervals.length > 0 && intervals[0].active);
    intervals[0].fn();
    await flushMicrotasks();

    assert.deepStrictEqual(env.postedMessages, [{ type: 'import_ready', sourceId: 'spotify' }]);
    assert.strictEqual(intervals[0].active, false, 'Polling interval must stop once ready');
    assert.strictEqual(capturedClientTokensSeen[0], 'ct_abc_123');
    assert.strictEqual(JSON.stringify(env.postedMessages).includes('spa_user_token'), false);
    assert.strictEqual(JSON.stringify(env.postedMessages).includes('ct_abc_123'), false);
  } finally {
    env.cleanup();
  }
});

test('list_playlists: includes Músicas Curtidas, paginates multiple pages, deduplicates, cleans HTML and keeps safe HTTPS covers', async () => {
  const requestedUrls = [];
  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    fetchImpl: async (url, init) => {
      const u = String(url);
      requestedUrls.push({ url: u, credentials: init?.credentials, auth: init?.headers?.Authorization });
      if (u.includes('/get_access_token')) {
        return makeMockResponse({
          status: 200,
          json: {
            accessToken: 'tok_playlists',
            accessTokenExpirationTimestampMs: Date.now() + 3600_000,
            isAnonymous: false,
          },
        });
      }
      if (u === 'https://api.spotify.com/v1/me/tracks?limit=1&offset=0') {
        return makeMockResponse({ status: 200, json: { total: 42, items: [] } });
      }
      if (u === 'https://api.spotify.com/v1/me/playlists?limit=50&offset=0') {
        return makeMockResponse({
          status: 200,
          json: {
            total: 3,
            next: 'https://api.spotify.com/v1/me/playlists?limit=50&offset=50',
            items: [
              {
                id: 'pl_1',
                name: '<b>Rock &amp; Blues</b>',
                description: 'Melhores faixas <a href="https://x">ao vivo</a> &amp; cl&#xE1;ssicos',
                tracks: { total: 120 },
                images: [
                  { url: 'http://insecure.example.com/no.jpg' },
                  { url: 'https://i.scdn.co/image/pl1.jpg' },
                ],
              },
              null,
              {
                id: 'pl_2',
                name: 'Privada',
                description: '',
                items: { total: 15 },
                images: [],
              },
            ],
          },
        });
      }
      if (u === 'https://api.spotify.com/v1/me/playlists?limit=50&offset=50') {
        return makeMockResponse({
          status: 200,
          json: {
            total: 3,
            next: null,
            items: [
              { id: 'pl_1', name: 'Duplicada', tracks: { total: 120 }, images: [] },
              {
                id: 'pl_3',
                name: 'Treino',
                description: 'Energia &#39;26',
                tracks: { total: 8 },
                images: [{ url: 'https://i.scdn.co/image/pl3.jpg' }],
              },
            ],
          },
        });
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();
    assert.deepStrictEqual(env.postedMessages, [{ type: 'import_ready', sourceId: 'spotify' }]);

    env.sendHost({ type: 'list_playlists', requestId: 'req_pl_1' });
    await flushMicrotasks();

    const resultMsg = env.postedMessages.find((m) => m.type === 'import_playlists_result');
    assert.ok(resultMsg);
    assert.strictEqual(resultMsg.requestId, 'req_pl_1');
    assert.deepStrictEqual(resultMsg.playlists, [
      {
        id: SPOTIFY_LIKED_SONGS_ID,
        name: 'Músicas Curtidas',
        description: null,
        trackCount: 42,
        coverUrl: null,
        isLikedSongs: true,
      },
      {
        id: 'pl_1',
        name: 'Rock & Blues',
        description: 'Melhores faixas ao vivo & clássicos',
        trackCount: 120,
        coverUrl: 'https://i.scdn.co/image/pl1.jpg',
        isLikedSongs: false,
      },
      {
        id: 'pl_2',
        name: 'Privada',
        description: null,
        trackCount: 15,
        coverUrl: null,
        isLikedSongs: false,
      },
      {
        id: 'pl_3',
        name: 'Treino',
        description: "Energia '26",
        trackCount: 8,
        coverUrl: 'https://i.scdn.co/image/pl3.jpg',
        isLikedSongs: false,
      },
    ]);

    const tokenReq = requestedUrls.find((r) => r.url.includes('/get_access_token'));
    assert.strictEqual(tokenReq.credentials, 'include');
  } finally {
    env.cleanup();
  }
});

test('fetch_playlist_tracks: filters podcasts, null items, and empty local files, rounds durationSec, keeps main artist + artists[], and falls back from /tracks to /items', async () => {
  const requestedUrls = [];
  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_tracks',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    fetchImpl: async (url) => {
      const u = String(url);
      requestedUrls.push(u);

      // /tracks returns 404 -> must fallback to /items
      if (u.startsWith('https://api.spotify.com/v1/playlists/pl_mixed/tracks')) {
        return makeMockResponse({ status: 404, json: { error: { status: 404 } } });
      }
      if (u.startsWith('https://api.spotify.com/v1/playlists/pl_mixed/items?limit=100&offset=0')) {
        return makeMockResponse({
          status: 200,
          json: {
            total: 7,
            offset: 0,
            next: 'https://api.spotify.com/v1/playlists/pl_mixed/items?limit=100&offset=100',
            items: [
              {
                is_local: false,
                item: {
                  type: 'track',
                  name: 'Starboy',
                  artists: [{ name: 'The Weeknd' }, { name: 'Daft Punk' }, { name: 'the weeknd' }],
                  album: { name: 'Starboy (Deluxe)' },
                  duration_ms: 230456, // 230.456 -> rounds to 230
                  external_ids: { isrc: 'USUG11600976' },
                },
              },
              {
                is_local: false,
                item: {
                  type: 'episode',
                  uri: 'spotify:episode:ep123',
                  name: 'Podcast Episode #1',
                  artists: [],
                  duration_ms: 1800000,
                },
              },
              {
                is_local: false,
                item: null,
              },
              null,
              {
                is_local: true,
                item: {
                  type: 'track',
                  is_local: true,
                  name: '01_unknown_local.mp3',
                  artists: [{ name: '   ' }],
                  duration_ms: 190000,
                },
              },
            ],
          },
        });
      }
      if (u === 'https://api.spotify.com/v1/playlists/pl_mixed/items?limit=100&offset=100') {
        return makeMockResponse({
          status: 200,
          json: {
            total: 7,
            offset: 100,
            next: null,
            items: [
              {
                is_local: false,
                track: {
                  type: 'track',
                  name: '<i>Bohemian &amp; Rhapsody</i>',
                  artists: [{ name: 'Queen' }],
                  album: { name: 'A Night at the Opera' },
                  duration_ms: 354600, // 354.6 -> rounds to 355
                  external_ids: { isrc: 'GBUM71029604' },
                },
              },
              {
                is_local: true,
                track: {
                  type: 'track',
                  is_local: true,
                  name: 'Acoustic Demo',
                  artists: [{ name: 'Local Artist' }],
                  duration_ms: 125500, // 125.5 -> rounds to 126
                },
              },
            ],
          },
        });
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_tr_1',
      playlistId: 'pl_mixed',
    });
    await flushMicrotasks();

    const progressMsgs = env.postedMessages.filter((m) => m.type === 'import_tracks_progress');
    assert.deepStrictEqual(progressMsgs, [
      { type: 'import_tracks_progress', requestId: 'req_tr_1', loaded: 1, total: 7 },
      { type: 'import_tracks_progress', requestId: 'req_tr_1', loaded: 3, total: 7 },
    ]);

    const resultMsg = env.postedMessages.find((m) => m.type === 'import_tracks_result');
    assert.ok(resultMsg);
    assert.strictEqual(resultMsg.requestId, 'req_tr_1');
    assert.strictEqual(resultMsg.playlistId, 'pl_mixed');
    assert.deepStrictEqual(resultMsg.tracks, [
      {
        title: 'Starboy',
        artist: 'The Weeknd',
        artists: ['The Weeknd', 'Daft Punk'],
        album: 'Starboy (Deluxe)',
        durationSec: 230,
        isrc: 'USUG11600976',
      },
      {
        title: 'Bohemian & Rhapsody',
        artist: 'Queen',
        artists: ['Queen'],
        album: 'A Night at the Opera',
        durationSec: 355,
        isrc: 'GBUM71029604',
      },
      {
        title: 'Acoustic Demo',
        artist: 'Local Artist',
        artists: ['Local Artist'],
        durationSec: 126,
      },
    ]);

    assert.ok(requestedUrls[0].includes('/tracks'));
    assert.ok(requestedUrls[1].includes('/items'));
  } finally {
    env.cleanup();
  }
});

test('Liked Songs pagination: paginates /v1/me/tracks across multiple pages and emits progress per page', async () => {
  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_liked',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    fetchImpl: async (url) => {
      const u = String(url);
      if (u === 'https://api.spotify.com/v1/me/tracks?limit=50&offset=0') {
        return makeMockResponse({
          status: 200,
          json: {
            total: 3,
            offset: 0,
            next: 'https://api.spotify.com/v1/me/tracks?limit=50&offset=50',
            items: [
              { track: { type: 'track', name: 'Song 1', artists: [{ name: 'Artist A' }], duration_ms: 180000 } },
              { track: { type: 'track', name: 'Song 2', artists: [{ name: 'Artist B' }], duration_ms: 200400 } },
            ],
          },
        });
      }
      if (u === 'https://api.spotify.com/v1/me/tracks?limit=50&offset=50') {
        return makeMockResponse({
          status: 200,
          json: {
            total: 3,
            offset: 50,
            next: null,
            items: [
              { track: { type: 'track', name: 'Song 3', artists: [{ name: 'Artist C' }], duration_ms: 210600 } },
            ],
          },
        });
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_liked',
      playlistId: SPOTIFY_LIKED_SONGS_ID,
    });
    await flushMicrotasks();

    const progressMsgs = env.postedMessages.filter((m) => m.type === 'import_tracks_progress');
    assert.deepStrictEqual(progressMsgs, [
      { type: 'import_tracks_progress', requestId: 'req_liked', loaded: 2, total: 3 },
      { type: 'import_tracks_progress', requestId: 'req_liked', loaded: 3, total: 3 },
    ]);

    const resultMsg = env.postedMessages.find((m) => m.type === 'import_tracks_result');
    assert.ok(resultMsg);
    assert.strictEqual(resultMsg.playlistId, SPOTIFY_LIKED_SONGS_ID);
    assert.strictEqual(resultMsg.tracks.length, 3);
    assert.strictEqual(resultMsg.tracks[2].durationSec, 211);
  } finally {
    env.cleanup();
  }
});

test('HTTP 429 Retry-After: caps delay at 10s, retries up to 2 times, succeeds on recovery, and emits RATE_LIMITED if exhausted', async () => {
  // Part A: Recovers on 3rd attempt (after 2 retries) and caps Retry-After: 120 -> 10000ms
  const recordedDelays = [];
  let attempt = 0;
  const recoverEnv = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_429_ok',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    customTimers: {
      setTimeout: (fn, ms) => {
        recordedDelays.push(ms);
        return setImmediate(fn);
      },
      clearTimeout: clearImmediate,
      setInterval,
      clearInterval,
    },
    fetchImpl: async (url) => {
      if (String(url).includes('/v1/me/tracks')) {
        attempt += 1;
        if (attempt === 1) {
          return makeMockResponse({ status: 429, headers: { 'Retry-After': '2' }, json: {} });
        }
        if (attempt === 2) {
          return makeMockResponse({ status: 429, headers: { 'Retry-After': '120' }, json: {} });
        }
        return makeMockResponse({
          status: 200,
          json: {
            total: 1,
            items: [{ track: { type: 'track', name: 'Recovered', artists: [{ name: 'Band' }], duration_ms: 150000 } }],
          },
        });
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    recoverEnv.inject();
    await flushMicrotasks();
    recoverEnv.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_429_ok',
      playlistId: SPOTIFY_LIKED_SONGS_ID,
    });
    await flushMicrotasks(15);

    assert.deepStrictEqual(recordedDelays, [2000, 10000]);
    const resultMsg = recoverEnv.postedMessages.find((m) => m.type === 'import_tracks_result');
    assert.ok(resultMsg);
    assert.strictEqual(resultMsg.tracks.length, 1);
    assert.strictEqual(resultMsg.tracks[0].title, 'Recovered');
  } finally {
    recoverEnv.cleanup();
  }

  // Part B: Exhausts 2 retries (3 consecutive 429s) -> emits RATE_LIMITED
  let failAttempts = 0;
  const failEnv = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_429_fail',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    fetchImpl: async () => {
      failAttempts += 1;
      return makeMockResponse({ status: 429, headers: { 'Retry-After': '0' }, json: {} });
    },
  });

  try {
    failEnv.inject();
    await flushMicrotasks();
    failEnv.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_429_fail',
      playlistId: SPOTIFY_LIKED_SONGS_ID,
    });
    await flushMicrotasks(15);

    assert.strictEqual(failAttempts, 3, 'Should attempt initial call + 2 retries');
    const errMsg = failEnv.postedMessages.find((m) => m.type === 'import_error');
    assert.ok(errMsg);
    assert.strictEqual(errMsg.requestId, 'req_429_fail');
    assert.strictEqual(errMsg.code, 'RATE_LIMITED');
  } finally {
    failEnv.cleanup();
  }
});

test('HTTP 401 AUTH_EXPIRED: refreshes token once when available, and emits AUTH_EXPIRED when session is dead', async () => {
  // Case A: 401 followed by successful refresh via /get_access_token
  let playlistCalls = 0;
  const refreshEnv = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'old_token',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    fetchImpl: async (url, init) => {
      const u = String(url);
      if (u.includes('/get_access_token')) {
        return makeMockResponse({
          status: 200,
          json: {
            accessToken: 'fresh_token',
            accessTokenExpirationTimestampMs: Date.now() + 3600_000,
            isAnonymous: false,
          },
        });
      }
      if (u.includes('/v1/me/tracks')) {
        playlistCalls += 1;
        if (init?.headers?.Authorization === 'Bearer old_token') {
          return makeMockResponse({ status: 401, json: { error: { status: 401 } } });
        }
        return makeMockResponse({ status: 200, json: { total: 0, items: [] } });
      }
      if (u.includes('/v1/me/playlists')) {
        return makeMockResponse({ status: 200, json: { total: 0, items: [], next: null } });
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    refreshEnv.inject();
    await flushMicrotasks();
    refreshEnv.sendHost({ type: 'list_playlists', requestId: 'req_401_refresh' });
    await flushMicrotasks();

    assert.strictEqual(playlistCalls, 2);
    const resMsg = refreshEnv.postedMessages.find((m) => m.type === 'import_playlists_result');
    assert.ok(resMsg);
    assert.deepStrictEqual(resMsg.playlists, []);
  } finally {
    refreshEnv.cleanup();
  }

  // Case B: 401 and /get_access_token reports anonymous -> emits AUTH_EXPIRED
  const expiredEnv = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'dead_token',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes('/get_access_token')) {
        return makeMockResponse({ status: 200, json: { isAnonymous: true } });
      }
      return makeMockResponse({ status: 401, json: { error: { status: 401 } } });
    },
  });

  try {
    expiredEnv.inject();
    await flushMicrotasks();
    expiredEnv.sendHost({ type: 'list_playlists', requestId: 'req_401_dead' });
    await flushMicrotasks();

    const errMsg = expiredEnv.postedMessages.find((m) => m.type === 'import_error');
    assert.ok(errMsg);
    assert.strictEqual(errMsg.requestId, 'req_401_dead');
    assert.strictEqual(errMsg.code, 'AUTH_EXPIRED');
  } finally {
    expiredEnv.cleanup();
  }
});

test('cancel_request: stops mid-pagination immediately and never emits import_tracks_result or import_error', async () => {
  let page1Resolve;
  let page2Fetched = false;

  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_cancel',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes('offset=0')) {
        return new Promise((resolve) => {
          page1Resolve = () =>
            resolve(
              makeMockResponse({
                status: 200,
                json: {
                  total: 200,
                  offset: 0,
                  next: 'https://api.spotify.com/v1/playlists/pl_big/tracks?limit=100&offset=100',
                  items: [
                    { track: { type: 'track', name: 'Track 1', artists: [{ name: 'A' }], duration_ms: 180000 } },
                  ],
                },
              })
            );
        });
      }
      page2Fetched = true;
      return makeMockResponse({ status: 200, json: { total: 200, items: [], next: null } });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_cancel_mid',
      playlistId: 'pl_big',
    });
    await flushMicrotasks(4);
    assert.strictEqual(typeof page1Resolve, 'function');

    // Cancel while page 1 fetch is in-flight
    env.sendHost({ type: 'cancel_request', requestId: 'req_cancel_mid' });
    page1Resolve();
    await flushMicrotasks();

    assert.strictEqual(page2Fetched, false, 'Page 2 must never be requested after cancel_request');
    assert.strictEqual(
      env.postedMessages.some((m) => m.type === 'import_tracks_result'),
      false,
      'Cancelled request must not emit import_tracks_result'
    );
    assert.strictEqual(
      env.postedMessages.some((m) => m.type === 'import_error'),
      false,
      'Cancelled request must not emit import_error'
    );
  } finally {
    env.cleanup();
  }
});

test('cancel_request during HTTP 429 Retry-After sleep aborts immediately without waiting for timer', async () => {
  let fetchedCount = 0;
  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_cancel_sleep',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    fetchImpl: async () => {
      fetchedCount += 1;
      return makeMockResponse({ status: 429, headers: { 'Retry-After': '10' }, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    const startedAt = Date.now();
    env.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_cancel_429',
      playlistId: SPOTIFY_LIKED_SONGS_ID,
    });
    await flushMicrotasks(4);
    assert.strictEqual(fetchedCount, 1);

    env.sendHost({ type: 'cancel_request', requestId: 'req_cancel_429' });
    await flushMicrotasks(4);

    assert.ok(Date.now() - startedAt < 1000, 'Cancel must wake sleep immediately');
    assert.strictEqual(fetchedCount, 1, 'Must not retry after cancel');
    assert.strictEqual(
      env.postedMessages.some((m) => m.type === 'import_error' || m.type === 'import_tracks_result'),
      false
    );
  } finally {
    env.cleanup();
  }
});
