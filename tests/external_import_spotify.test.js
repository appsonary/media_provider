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
const { createSpotifyPage, response } = require('./helpers/spotifyPageHarness');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(PROJECT_ROOT, 'dist', 'manifest.json');
const BUNDLE_PATH = path.join(PROJECT_ROOT, 'dist', 'bundle.js');
const PACKAGE_PATH = path.join(PROJECT_ROOT, 'package.json');

const MAX_EXTERNAL_IMPORT_SCRIPT_BYTES = 512 * 1024;
const MAX_IMPORT_AUTH_HOSTS = 20;
const SAFE_HOST_PATTERN_REGEX =
  /^(\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const SAMPLE_HASH_LIB = 'a'.repeat(64);
const SAMPLE_HASH_PL = 'b'.repeat(64);
const SAMPLE_HASH_LIKED = 'c'.repeat(64);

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

function flushMicrotasks(rounds = 12) {
  let p = Promise.resolve();
  for (let i = 0; i < rounds; i += 1) {
    p = p.then(() => new Promise((r) => setImmediate(r)));
  }
  return p;
}

function createSpotifyVmEnv({
  hostname = 'open.spotify.com',
  sessionJson = undefined,
  readyState = 'complete',
  webpackChunks = undefined,
  extraWindowProps = undefined,
  querySelectorImpl = undefined,
  querySelectorAllImpl = undefined,
  historyImpl = undefined,
  dispatchEventImpl = undefined,
  fetchImpl,
  customTimers = null,
  fastTimeouts = true,
} = {}) {
  const postedMessages = [];
  const recordedTimeoutDelays = [];
  const activeIntervals = new Set();
  const activeTimeouts = new Set();
  const domListeners = Object.create(null);

  const wrappedSetTimeout = customTimers?.setTimeout
    ? customTimers.setTimeout
    : fastTimeouts
      ? (fn, ms) => {
          recordedTimeoutDelays.push(ms);
          const id = setImmediate(() => {
            activeTimeouts.delete(id);
            fn();
          });
          activeTimeouts.add(id);
          return id;
        }
      : (fn, ms) => {
          recordedTimeoutDelays.push(ms);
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
    : fastTimeouts
      ? (id) => {
          activeTimeouts.delete(id);
          clearImmediate(id);
        }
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
    readyState,
    getElementById(id) {
      if (id === 'session' && sessionJson !== undefined) {
        return {
          textContent:
            typeof sessionJson === 'string' ? sessionJson : JSON.stringify(sessionJson),
        };
      }
      return null;
    },
    addEventListener(event, cb) {
      if (!domListeners[event]) domListeners[event] = [];
      domListeners[event].push(cb);
    },
    ...(querySelectorImpl ? { querySelector: querySelectorImpl } : {}),
    ...(querySelectorAllImpl ? { querySelectorAll: querySelectorAllImpl } : {}),
  };

  const sandboxWindow = {
    location: {
      hostname,
      pathname: '/',
      href: `https://${hostname}/`,
    },
    fetch: fetchImpl || (async () => makeMockResponse({ status: 404, json: {} })),
    ReactNativeWebView: {
      postMessage(raw) {
        postedMessages.push(JSON.parse(String(raw)));
      },
    },
    ...(historyImpl ? { history: historyImpl } : {}),
    ...(dispatchEventImpl ? { dispatchEvent: dispatchEventImpl } : {}),
    ...(webpackChunks !== undefined ? { webpackChunkclient_web: webpackChunks } : {}),
    ...(extraWindowProps || {}),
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
    Infinity,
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

  function fireDomEvent(name) {
    mockDocument.readyState = 'interactive';
    const list = domListeners[name] || [];
    domListeners[name] = [];
    for (const cb of list) cb();
  }

  function cleanup() {
    for (const id of activeIntervals) clearInterval(id);
    for (const id of activeTimeouts) {
      if (fastTimeouts) clearImmediate(id);
      else clearTimeout(id);
    }
    activeIntervals.clear();
    activeTimeouts.clear();
  }

  return {
    window: sandboxWindow,
    document: mockDocument,
    postedMessages,
    recordedTimeoutDelays,
    inject,
    sendHost,
    fireDomEvent,
    cleanup,
  };
}

test('Contract & Manifest: importAuthHosts (with clienttoken), Desktop UA, bundle SHA-256, version and scriptCode constraints match Stage 1', async () => {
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

  // 2. importAuthHosts validation (HTTPS public hosts, <= 20, core Spotify hosts + clienttoken present)
  assert.ok(Array.isArray(manifest.importAuthHosts));
  assert.ok(manifest.importAuthHosts.length >= 7);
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
    'clienttoken.spotify.com',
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
    assert.ok(typeof spotify.userAgent === 'string' && spotify.userAgent.includes('Chrome/'));
    assert.strictEqual(/;\s*wv\b/i.test(spotify.userAgent), false, 'UA must not include WebView wv');
    assert.strictEqual(/\bMobile\b/i.test(spotify.userAgent), false, 'UA should be Desktop Chrome for full Web Player');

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
      scriptPayload.scriptCode.length < 128 * 1024,
      `scriptCode should stay compact (<128KB), got ${scriptPayload.scriptCode.length} bytes`
    );
    assert.strictEqual(/<\/script/i.test(scriptPayload.scriptCode), false);

    assert.strictEqual(await provider.getExternalImportScript('unknown_source'), null);
    assert.strictEqual(await provider.getExternalImportScript(''), null);
  }
});

test('Spotify source icon: iconBase64 is a single-line 96x96 transparent PNG within app limits, and bundle stays under 2 MB', async () => {
  const [spotify] = await createDefaultMediaProvider().getExternalImportSources();
  const icon = spotify.iconBase64;

  assert.match(icon, /^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/, 'raw base64 PNG: no data: prefix, spaces or line breaks');
  assert.strictEqual(icon.length % 4, 0);
  assert.ok(icon.length < 8000, `${icon.length} chars`);

  const png = Buffer.from(icon, 'base64');
  assert.strictEqual(png.toString('base64'), icon);
  assert.strictEqual(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.strictEqual(png.toString('latin1', 12, 16), 'IHDR');
  assert.strictEqual(png.readUInt32BE(16), 96);
  assert.strictEqual(png.readUInt32BE(20), 96);
  assert.strictEqual(png[25], 6, 'RGBA color type (alpha channel)');

  assert.ok(fs.statSync(BUNDLE_PATH).size < 2 * 1024 * 1024);
  assert.ok(fs.readFileSync(BUNDLE_PATH, 'utf8').includes(icon), 'bundle must ship the icon');
});

test('Auth detection & double-injection guard: accounts.spotify.com and anonymous sessions emit import_auth_required; authenticated DOM session emits import_ready once', async () => {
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
    authEnv.inject();
    await flushMicrotasks();
    assert.deepStrictEqual(authEnv.postedMessages, [{ type: 'import_ready', sourceId: 'spotify' }]);
    assert.strictEqual(JSON.stringify(authEnv.postedMessages).includes(secretToken), false);
  } finally {
    authEnv.cleanup();
  }
});

test('Passive beforeContentLoaded interception captures Authorization, client-token, app-version, libraryV3 hash & response, skips /v1/me, and serves list_playlists from cache + Pathfinder pagination', async () => {
  const outboundCalls = [];
  const secretBearer = 'BQ_SPA_SECRET_BEARER';
  const secretClient = 'CT_SPA_SECRET_CLIENT';

  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    readyState: 'loading',
    fetchImpl: async (url, init) => {
      const u = String(url);
      outboundCalls.push({ url: u, method: init?.method || 'GET', headers: init?.headers, body: init?.body });

      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query' && init?.method === 'POST') {
        const body = JSON.parse(init.body);
        if (body.operationName === 'libraryV3' && body.variables?.offset === 0) {
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                me: {
                  libraryV3: {
                    totalCount: 4,
                    items: [
                      {
                        item: {
                          __typename: 'PseudoPlaylistResponseWrapper',
                          _uri: 'spotify:user:u1:collection',
                          data: { __typename: 'PseudoPlaylist', uri: 'spotify:user:u1:collection', count: 87 },
                        },
                      },
                      {
                        item: {
                          __typename: 'PlaylistResponseWrapper',
                          _uri: 'spotify:playlist:pl_pf_1',
                          data: {
                            __typename: 'Playlist',
                            uri: 'spotify:playlist:pl_pf_1',
                            name: '<b>Focus &amp; Code</b>',
                            description: 'Deep work',
                            content: { totalCount: 34 },
                            images: { items: [{ sources: [{ url: 'https://i.scdn.co/image/focus.jpg' }] }] },
                          },
                        },
                      },
                      {
                        // Non-playlist item (Album) must be ignored
                        item: {
                          __typename: 'AlbumResponseWrapper',
                          _uri: 'spotify:album:alb_ignored',
                          data: { __typename: 'Album', uri: 'spotify:album:alb_ignored', name: 'Some Album' },
                        },
                      },
                    ],
                  },
                },
              },
            },
          });
        }
        if (body.operationName === 'libraryV3' && body.variables?.offset === 3) {
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                me: {
                  libraryV3: {
                    totalCount: 4,
                    items: [
                      {
                        item: {
                          __typename: 'PlaylistResponseWrapper',
                          _uri: 'spotify:playlist:pl_pf_2',
                          data: {
                            __typename: 'Playlist',
                            uri: 'spotify:playlist:pl_pf_2',
                            name: 'Privada Pathfinder',
                            description: '',
                            images: { items: [] },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          });
        }
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();
    assert.strictEqual(env.postedMessages.length, 0, 'Still waiting during loading phase');

    // Simulate Spotify SPA making its own initial libraryV3 call
    await env.window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretBearer}`,
        'client-token': secretClient,
        'app-platform': 'WebPlayer',
        'spotify-app-version': '1.2.50',
      },
      body: JSON.stringify({
        operationName: 'libraryV3',
        variables: { filters: [], order: null, textFilter: '', offset: 0, limit: 50 },
        extensions: { persistedQuery: { version: 1, sha256Hash: SAMPLE_HASH_LIB } },
      }),
    });
    await flushMicrotasks();

    // Must immediately emit import_ready WITHOUT calling GET /v1/me!
    assert.deepStrictEqual(env.postedMessages, [{ type: 'import_ready', sourceId: 'spotify' }]);
    assert.strictEqual(
      outboundCalls.some((c) => c.url.includes('/v1/me')),
      false,
      'Must not waste an extra GET /v1/me call when SPA libraryV3 already confirmed user session'
    );

    const callsBeforeList = outboundCalls.length;
    env.sendHost({ type: 'list_playlists', requestId: 'req_pf_lib' });
    await flushMicrotasks(20);

    // Page 0 came from cache; only page 1 (offset=3) should have been fetched via Pathfinder!
    const newCalls = outboundCalls.slice(callsBeforeList);
    assert.strictEqual(newCalls.length, 1);
    assert.strictEqual(newCalls[0].url, 'https://api-partner.spotify.com/pathfinder/v2/query');
    assert.strictEqual(newCalls[0].headers['client-token'], secretClient);
    assert.strictEqual(newCalls[0].headers['app-platform'], 'WebPlayer');
    assert.strictEqual(newCalls[0].headers['spotify-app-version'], '1.2.50');
    const reqBody = JSON.parse(newCalls[0].body);
    assert.strictEqual(reqBody.extensions.persistedQuery.sha256Hash, SAMPLE_HASH_LIB);
    assert.strictEqual(reqBody.variables.offset, 3);
    assert.ok(env.recordedTimeoutDelays.includes(180), 'Should pace subsequent pages by 180ms');

    const resMsg = env.postedMessages.find((m) => m.type === 'import_playlists_result');
    assert.ok(resMsg);
    assert.deepStrictEqual(resMsg.playlists, [
      {
        id: SPOTIFY_LIKED_SONGS_ID,
        name: 'Músicas Curtidas',
        description: null,
        trackCount: 87,
        coverUrl: null,
        isLikedSongs: true,
      },
      {
        id: 'pl_pf_1',
        name: 'Focus & Code',
        description: 'Deep work',
        trackCount: 34,
        coverUrl: 'https://i.scdn.co/image/focus.jpg',
        isLikedSongs: false,
      },
      {
        id: 'pl_pf_2',
        name: 'Privada Pathfinder',
        description: null,
        trackCount: -1,
        coverUrl: null,
        isLikedSongs: false,
      },
    ]);

    const serialized = JSON.stringify(env.postedMessages);
    assert.strictEqual(serialized.includes(secretBearer), false);
    assert.strictEqual(serialized.includes(secretClient), false);
  } finally {
    env.cleanup();
  }
});

test('Pathfinder tracks extraction (webpack hash discovery): extracts playlists & Liked Songs via Pathfinder, filtering episodes/nulls/empty local tracks', async () => {
  const mockWebpack = [
    [
      [1],
      {
        100: new Function(
          `return { a: ["fetchPlaylistContents","query","${SAMPLE_HASH_PL}"], b: ["fetchLibraryTracks","query","${SAMPLE_HASH_LIKED}"] };`
        ),
      },
    ],
  ];

  const pfOpsCalled = [];
  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    webpackChunks: mockWebpack,
    sessionJson: {
      accessToken: 'tok_pf_tracks',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    fetchImpl: async (url, init) => {
      const u = String(url);
      if (u === 'https://clienttoken.spotify.com/v1/clienttoken') {
        return makeMockResponse({ status: 200, json: { granted_token: { token: 'ct_from_endpoint' } } });
      }
      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        const body = JSON.parse(init.body);
        pfOpsCalled.push({ op: body.operationName, hash: body.extensions.persistedQuery.sha256Hash, offset: body.variables.offset });
        if (body.operationName === 'fetchPlaylistContents') {
          if (body.variables.offset === 0) {
            return makeMockResponse({
              status: 200,
              json: {
                data: {
                  playlistV2: {
                    content: {
                      totalCount: 5,
                      items: [
                        {
                          itemV2: {
                            __typename: 'TrackResponseWrapper',
                            data: {
                              __typename: 'Track',
                              uri: 'spotify:track:t1',
                              name: 'Midnight City',
                              trackDuration: { totalMilliseconds: 243500 },
                              artists: { items: [{ profile: { name: 'M83' } }, { profile: { name: 'Guest' } }] },
                              albumOfTrack: { name: "Hurry Up, We're Dreaming" },
                            },
                          },
                        },
                        {
                          itemV2: {
                            __typename: 'EpisodeResponseWrapper',
                            data: { __typename: 'Episode', uri: 'spotify:episode:ep1', name: 'Podcast Ep' },
                          },
                        },
                        { itemV2: { __typename: 'NotFound', data: {} } },
                        {
                          itemV2: {
                            __typename: 'LocalTrackResponseWrapper',
                            data: { __typename: 'LocalTrack', uri: 'spotify:local:::file:120', name: 'raw.mp3', artists: { items: [] } },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            });
          }
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                playlistV2: {
                  content: {
                    totalCount: 5,
                    items: [
                      {
                        itemV2: {
                          __typename: 'TrackResponseWrapper',
                          data: {
                            __typename: 'Track',
                            uri: 'spotify:track:t2',
                            name: 'Intro &amp; Outro',
                            duration: { totalMilliseconds: 180200 },
                            artists: { items: [{ profile: { name: 'The xx' } }] },
                            albumOfTrack: { name: 'xx' },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          });
        }
        if (body.operationName === 'fetchLibraryTracks') {
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                me: {
                  library: {
                    tracks: {
                      totalCount: 1,
                      items: [
                        {
                          track: {
                            data: {
                              __typename: 'Track',
                              uri: 'spotify:track:liked1',
                              name: 'Liked Song PF',
                              duration: { totalMilliseconds: 199600 },
                              artists: { items: [{ profile: { name: 'Artist PF' } }] },
                              albumOfTrack: { name: 'Album PF' },
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            },
          });
        }
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    // SPA obtains client-token via clienttoken.spotify.com
    await env.window.fetch('https://clienttoken.spotify.com/v1/clienttoken', { method: 'POST', body: '{}' });
    await flushMicrotasks();

    // 1. Fetch regular playlist tracks via Pathfinder
    env.sendHost({ type: 'fetch_playlist_tracks', requestId: 'req_pf_tr', playlistId: 'pl_xyz' });
    await flushMicrotasks(20);

    const trRes = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_pf_tr');
    assert.ok(trRes);
    assert.deepStrictEqual(trRes.tracks, [
      {
        title: 'Midnight City',
        artist: 'M83',
        artists: ['M83', 'Guest'],
        album: "Hurry Up, We're Dreaming",
        durationSec: 244,
      },
      {
        title: 'Intro & Outro',
        artist: 'The xx',
        artists: ['The xx'],
        album: 'xx',
        durationSec: 180,
      },
    ]);

    // 2. Fetch Liked Songs via Pathfinder fetchLibraryTracks
    env.sendHost({ type: 'fetch_playlist_tracks', requestId: 'req_pf_liked', playlistId: SPOTIFY_LIKED_SONGS_ID });
    await flushMicrotasks(20);

    const likedRes = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_pf_liked');
    assert.ok(likedRes);
    assert.deepStrictEqual(likedRes.tracks, [
      {
        title: 'Liked Song PF',
        artist: 'Artist PF',
        artists: ['Artist PF'],
        album: 'Album PF',
        durationSec: 200,
      },
    ]);

    assert.strictEqual(pfOpsCalled[0].op, 'fetchPlaylistContents');
    assert.strictEqual(pfOpsCalled[0].hash, SAMPLE_HASH_PL);
    assert.strictEqual(pfOpsCalled[2].op, 'fetchLibraryTracks');
    assert.strictEqual(pfOpsCalled[2].hash, SAMPLE_HASH_LIKED);
  } finally {
    env.cleanup();
  }
});

test('Bidirectional fallback: PersistedQueryNotFound falls back to REST /v1 (with client-token + app-platform), and REST /v1/me/tracks 403 does not abort list_playlists', async () => {
  const restHeadersSeen = [];
  let likedProbeCalls = 0;

  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_fb',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    webpackChunks: [
      [[1], { 1: new Function(`return ["libraryV3","query","${SAMPLE_HASH_LIB}"];`) }],
    ],
    fetchImpl: async (url, init) => {
      const u = String(url);
      if (u === 'https://clienttoken.spotify.com/v1/clienttoken') {
        return makeMockResponse({ status: 200, json: { granted_token: { token: 'ct_fb' } } });
      }
      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        return makeMockResponse({
          status: 200,
          json: {
            errors: [{ message: 'PersistedQueryNotFound', extensions: { code: 'PERSISTED_QUERY_NOT_FOUND' } }],
          },
        });
      }
      if (u === 'https://api.spotify.com/v1/me/tracks?limit=1&offset=0') {
        likedProbeCalls += 1;
        restHeadersSeen.push(init.headers);
        return makeMockResponse({ status: 403, json: {} });
      }
      if (u === 'https://api.spotify.com/v1/me/playlists?limit=50&offset=0') {
        restHeadersSeen.push(init.headers);
        return makeMockResponse({
          status: 200,
          json: {
            total: 1,
            next: null,
            items: [
              { id: 'pl_rest_ok', name: 'Sobreviveu ao 403', description: null, tracks: { total: 5 }, images: [] },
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
    await env.window.fetch('https://clienttoken.spotify.com/v1/clienttoken', { method: 'POST', body: '{}' });
    await flushMicrotasks();

    env.sendHost({ type: 'list_playlists', requestId: 'req_fb_1' });
    await flushMicrotasks(20);

    // Optional liked probe must fail fast (1 call, 0 retries) and not abort list_playlists
    assert.strictEqual(likedProbeCalls, 1);
    assert.strictEqual(restHeadersSeen[0]['client-token'], 'ct_fb');
    assert.strictEqual(restHeadersSeen[0]['app-platform'], 'WebPlayer');

    const resMsg = env.postedMessages.find((m) => m.type === 'import_playlists_result');
    assert.ok(resMsg);
    assert.deepStrictEqual(resMsg.playlists, [
      {
        id: 'pl_rest_ok',
        name: 'Sobreviveu ao 403',
        description: null,
        trackCount: 5,
        coverUrl: null,
        isLikedSongs: false,
      },
    ]);
  } finally {
    env.cleanup();
  }
});

test('REST 429 -> Pathfinder fallback: when REST /v1/me/tracks returns 429 and Pathfinder becomes available, recovers via Pathfinder', async () => {
  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_r2p',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    fetchImpl: async (url, init) => {
      const u = String(url);
      if (u.startsWith('https://api.spotify.com/v1/me/')) {
        // Simulate SPA capturing libraryV3 while REST is failing with 429
        if (u.includes('/v1/me/tracks')) {
          void env.window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
            method: 'POST',
            headers: { Authorization: 'Bearer tok_r2p', 'client-token': 'ct_late' },
            body: JSON.stringify({
              operationName: 'libraryV3',
              variables: { offset: 0, limit: 50 },
              extensions: { persistedQuery: { version: 1, sha256Hash: SAMPLE_HASH_LIB } },
            }),
          });
        }
        return makeMockResponse({ status: 429, headers: { 'Retry-After': '0' }, json: {} });
      }
      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        return makeMockResponse({
          status: 200,
          json: {
            data: {
              me: {
                libraryV3: {
                  totalCount: 1,
                  items: [
                    {
                      item: {
                        __typename: 'PlaylistResponseWrapper',
                        _uri: 'spotify:playlist:pl_recovered_pf',
                        data: { __typename: 'Playlist', uri: 'spotify:playlist:pl_recovered_pf', name: 'Via Pathfinder', content: { totalCount: 9 } },
                      },
                    },
                  ],
                },
              },
            },
          },
        });
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({ type: 'list_playlists', requestId: 'req_r2p' });
    await flushMicrotasks(25);

    const resMsg = env.postedMessages.find((m) => m.type === 'import_playlists_result');
    assert.ok(resMsg);
    assert.strictEqual(resMsg.playlists.length, 1);
    assert.strictEqual(resMsg.playlists[0].id, 'pl_recovered_pf');
  } finally {
    env.cleanup();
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

test('list_playlists (REST): includes Músicas Curtidas, paginates multiple pages, deduplicates, cleans HTML and keeps safe HTTPS covers', async () => {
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
    await flushMicrotasks(20);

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

test('fetch_playlist_tracks (REST): filters podcasts, null items, and empty local files, rounds durationSec, keeps main artist + artists[], and falls back from /tracks to /items', async () => {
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
                  duration_ms: 230456,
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
              { is_local: false, item: null },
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
                  duration_ms: 354600,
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
                  duration_ms: 125500,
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
    await flushMicrotasks(20);

    const progressMsgs = env.postedMessages.filter((m) => m.type === 'import_tracks_progress');
    assert.deepStrictEqual(progressMsgs, [
      { type: 'import_tracks_progress', requestId: 'req_tr_1', loaded: 1, total: 7, checkpoint: progressMsgs[0].checkpoint },
      { type: 'import_tracks_progress', requestId: 'req_tr_1', loaded: 3, total: 7, checkpoint: progressMsgs[1].checkpoint },
    ]);
    // Ponto de retomada: offsets dos itens brutos (o próximo vem do "next" da API) e só as faixas novas
    assert.deepStrictEqual(
      progressMsgs.map((m) => [m.checkpoint.offset, m.checkpoint.nextOffset, m.checkpoint.tracks.map((x) => x.title)]),
      [
        [0, 100, ['Starboy']],
        [100, 102, ['Bohemian & Rhapsody', 'Acoustic Demo']],
      ]
    );
    assert.strictEqual(
      env.postedMessages.find((m) => m.type === 'import_tracks_result').resumedFrom,
      undefined,
      'leitura desde o início devolve a lista completa'
    );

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

test('Liked Songs pagination (REST): paginates /v1/me/tracks across multiple pages and emits progress per page', async () => {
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
    await flushMicrotasks(20);

    const progressMsgs = env.postedMessages.filter((m) => m.type === 'import_tracks_progress');
    assert.deepStrictEqual(progressMsgs, [
      { type: 'import_tracks_progress', requestId: 'req_liked', loaded: 2, total: 3, checkpoint: progressMsgs[0].checkpoint },
      { type: 'import_tracks_progress', requestId: 'req_liked', loaded: 3, total: 3, checkpoint: progressMsgs[1].checkpoint },
    ]);
    assert.deepStrictEqual(
      progressMsgs.map((m) => [m.checkpoint.offset, m.checkpoint.nextOffset, m.checkpoint.tracks.length]),
      [
        [0, 50, 2],
        [50, 51, 1],
      ]
    );

    const resultMsg = env.postedMessages.find((m) => m.type === 'import_tracks_result');
    assert.ok(resultMsg);
    assert.strictEqual(resultMsg.playlistId, SPOTIFY_LIKED_SONGS_ID);
    assert.strictEqual(resultMsg.tracks.length, 3);
    assert.strictEqual(resultMsg.tracks[2].durationSec, 211);
  } finally {
    env.cleanup();
  }
});

test('HTTP 429 Retry-After: gives up after 2 retries and keeps the 429 only in the safe diagnostic', async () => {
  const secretTok = 'SECRET_SHOULD_NOT_APPEAR_IN_DIAG';
  const page = createSpotifyPage({
    session: { accessToken: secretTok, accessTokenExpirationTimestampMs: 0, isAnonymous: false },
    // Só a listagem ainda repete um 429 do /v1; a leitura de faixas faz uma única chamada
    respond: (call) => call.url.includes('/v1/me/tracks') ? response(403) : response(429, {}, { 'Retry-After': '15' }),
  });
  // Sem navegação possível na página: isola o comportamento do REST
  delete page.window.history;
  delete page.window.document.querySelector;
  page.inject();
  await page.advance(0);
  page.list('req_429_fail');
  await page.advance(60_000);

  const listCalls = page.calls.filter((c) => c.url.includes('/v1/me/playlists'));
  assert.strictEqual(listCalls.length, 3, 'Should attempt initial call + 2 retries');
  const errMsg = page.find('import_error', 'req_429_fail');
  // A biblioteca nunca carregou: o prazo do /v1 não é apresentado como solução
  assert.strictEqual(errMsg.code, 'EXTRACTION_FAILED');
  assert.match(errMsg.message, /^O Spotify demorou a carregar/);
  assert.match(errMsg.message, /\[pf=lib-timeout; 429 \/v1\/me\/playlists retry-after=15s; ct=0 hash=0 /);
  assert.strictEqual(errMsg.message.split('[').length, 2, 'Single diagnostic block');
  assert.strictEqual(errMsg.message.includes(secretTok), false);
});

test('HTTP 401 AUTH_EXPIRED: refreshes token once when available, and emits AUTH_EXPIRED when session is dead', async () => {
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
    await flushMicrotasks(20);

    assert.strictEqual(playlistCalls, 2);
    const resMsg = refreshEnv.postedMessages.find((m) => m.type === 'import_playlists_result');
    assert.ok(resMsg);
    assert.deepStrictEqual(resMsg.playlists, []);
  } finally {
    refreshEnv.cleanup();
  }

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
    await flushMicrotasks(20);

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
    fastTimeouts: false,
    sessionJson: {
      accessToken: 'tok_cancel_sleep',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    // O /v1 não repete mais 429 na leitura de faixas: a espera cancelável é a do Pathfinder
    webpackChunks: [[[1], { 1: new Function(`return ["fetchLibraryTracks","query","${SAMPLE_HASH_LIKED}"]`) }]],
    fetchImpl: async (url) => {
      if (String(url).startsWith('https://clienttoken.spotify.com/')) {
        return makeMockResponse({ status: 200, json: { granted_token: { token: 'ct_cancel_sleep' } } });
      }
      fetchedCount += 1;
      return makeMockResponse({ status: 429, headers: { 'Retry-After': '10' }, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    await env.window.fetch('https://clienttoken.spotify.com/v1/clienttoken', { method: 'POST', body: '{}' });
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

test('SPA soft-navigation (DOM click) captures fetchPlaylistWithGatedEntityRelations passively, paginates page 2, and reuses hash on 2nd playlist without navigating again', async () => {
  const HASH_GATED = 'd'.repeat(64);
  const clickedSelectors = [];
  const pushedPaths = [];
  const restCalls = [];
  const pfCalls = [];
  const secretBearer = 'BQ_SPA_NAV_SECRET';
  const secretClient = 'CT_SPA_NAV_SECRET';

  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: secretBearer,
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    querySelectorImpl: (sel) => {
      if (sel === 'a[href="/playlist/pl_nav_1"]') {
        return {
          click() {
            clickedSelectors.push(sel);
            env.window.location.pathname = '/playlist/pl_nav_1';
            // Simulate Spotify SPA loading playlist page 0 via fetchPlaylistWithGatedEntityRelations
            setImmediate(() => {
              void env.window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${secretBearer}`,
                  'client-token': secretClient,
                  'app-platform': 'WebPlayer',
                },
                body: JSON.stringify({
                  operationName: 'fetchPlaylistWithGatedEntityRelations',
                  variables: {
                    uri: 'spotify:playlist:pl_nav_1',
                    offset: 0,
                    limit: 25,
                    enableWatchFeedEntrypoint: false,
                  },
                  extensions: { persistedQuery: { version: 1, sha256Hash: HASH_GATED } },
                }),
              });
            });
          },
        };
      }
      return null;
    },
    historyImpl: {
      pushState(_s, _t, pathUrl) {
        pushedPaths.push(pathUrl);
      },
    },
    dispatchEventImpl: () => {},
    fetchImpl: async (url, init) => {
      const u = String(url);
      if (u.startsWith('https://api.spotify.com/')) {
        restCalls.push(u);
        return makeMockResponse({ status: 429, headers: { 'Retry-After': '5' }, json: {} });
      }
      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        const body = JSON.parse(init.body);
        pfCalls.push({ op: body.operationName, hash: body.extensions.persistedQuery.sha256Hash, vars: body.variables });
        if (body.variables.uri === 'spotify:playlist:pl_nav_1' && body.variables.offset === 0) {
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                playlistV2: {
                  uri: 'spotify:playlist:pl_nav_1',
                  content: {
                    totalCount: 3,
                    pagingInfo: { offset: 0, limit: 25 },
                    items: [
                      {
                        itemV2: {
                          __typename: 'TrackResponseWrapper',
                          data: {
                            __typename: 'Track',
                            uri: 'spotify:track:s1',
                            name: 'Track One',
                            trackDuration: { totalMilliseconds: 180000 },
                            artists: { items: [{ profile: { name: 'Artist 1' } }] },
                            albumOfTrack: { name: 'Album 1' },
                          },
                        },
                      },
                      {
                        itemV2: {
                          __typename: 'TrackResponseWrapper',
                          data: {
                            __typename: 'Track',
                            uri: 'spotify:track:s2',
                            name: 'Track Two',
                            trackDuration: { totalMilliseconds: 200600 },
                            artists: { items: [{ profile: { name: 'Artist 2' } }] },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          });
        }
        if (body.variables.uri === 'spotify:playlist:pl_nav_1' && body.variables.offset === 2) {
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                playlistV2: {
                  uri: 'spotify:playlist:pl_nav_1',
                  content: {
                    totalCount: 3,
                    pagingInfo: { offset: 2, limit: 100 },
                    items: [
                      {
                        itemV2: {
                          __typename: 'TrackResponseWrapper',
                          data: {
                            __typename: 'Track',
                            uri: 'spotify:track:s3',
                            name: 'Track Three',
                            trackDuration: { totalMilliseconds: 215400 },
                            artists: { items: [{ profile: { name: 'Artist 3' } }] },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          });
        }
        if (body.variables.uri === 'spotify:playlist:pl_nav_2' && body.variables.offset === 0) {
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                playlistV2: {
                  uri: 'spotify:playlist:pl_nav_2',
                  content: {
                    totalCount: 1,
                    items: [
                      {
                        itemV2: {
                          __typename: 'TrackResponseWrapper',
                          data: {
                            __typename: 'Track',
                            uri: 'spotify:track:s4',
                            name: 'Second Playlist Track',
                            trackDuration: { totalMilliseconds: 195000 },
                            artists: { items: [{ profile: { name: 'Artist 4' } }] },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          });
        }
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    // 1st playlist: no hash yet -> clicks DOM link -> captures page 0 + op/hash -> paginates page 2
    env.sendHost({ type: 'fetch_playlist_tracks', requestId: 'req_nav_1', playlistId: 'pl_nav_1' });
    await flushMicrotasks(25);

    assert.deepStrictEqual(clickedSelectors, ['a[href="/playlist/pl_nav_1"]']);
    assert.strictEqual(pushedPaths.length, 0);
    assert.strictEqual(restCalls.length, 0, 'Must never hit REST /v1 when SPA Pathfinder succeeds');

    const res1 = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_nav_1');
    assert.ok(res1);
    assert.strictEqual(res1.tracks.length, 3);
    assert.strictEqual(res1.tracks[1].durationSec, 201);
    assert.strictEqual(res1.tracks[2].title, 'Track Three');

    // Page 0 came from SPA (1 call), page 2 from our pathfinderQuery with templateVars (1 call)
    assert.strictEqual(pfCalls.length, 2);
    assert.strictEqual(pfCalls[1].op, 'fetchPlaylistWithGatedEntityRelations');
    assert.strictEqual(pfCalls[1].vars.enableWatchFeedEntrypoint, false);
    assert.strictEqual(pfCalls[1].vars.offset, 2);

    // 2nd playlist: capturedPlaylistOp is already cached -> NO DOM click and NO pushState!
    env.sendHost({ type: 'fetch_playlist_tracks', requestId: 'req_nav_2', playlistId: 'pl_nav_2' });
    await flushMicrotasks(25);

    assert.strictEqual(clickedSelectors.length, 1, '2nd playlist must not trigger SPA click again');
    assert.strictEqual(pushedPaths.length, 0, '2nd playlist must not trigger pushState');
    assert.strictEqual(restCalls.length, 0);

    const res2 = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_nav_2');
    assert.ok(res2);
    assert.deepStrictEqual(res2.tracks, [
      {
        title: 'Second Playlist Track',
        artist: 'Artist 4',
        artists: ['Artist 4'],
        durationSec: 195,
      },
    ]);

    const serialized = JSON.stringify(env.postedMessages);
    assert.strictEqual(serialized.includes(secretBearer), false);
    assert.strictEqual(serialized.includes(secretClient), false);
  } finally {
    env.cleanup();
  }
});

test('SPA soft-navigation (history.pushState + popstate) captures Liked Songs (/collection/tracks) via me.library.tracks and paginates page 2 without REST', async () => {
  const HASH_LIKED_CUSTOM = 'e'.repeat(64);
  const pushedPaths = [];
  const dispatchedEvents = [];
  const restCalls = [];

  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_liked_spa',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    querySelectorImpl: () => null, // Link not in virtualized sidebar -> must use pushState + popstate
    historyImpl: {
      pushState(_s, _t, pathUrl) {
        pushedPaths.push(pathUrl);
        env.window.location.pathname = pathUrl;
      },
    },
    dispatchEventImpl: (ev) => {
      dispatchedEvents.push(ev.type);
      if (ev.type === 'popstate' && env.window.location.pathname === '/collection/tracks') {
        setImmediate(() => {
          void env.window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
            method: 'POST',
            headers: { Authorization: 'Bearer tok_liked_spa', 'client-token': 'ct_liked_spa' },
            body: JSON.stringify({
              operationName: 'fetchLibraryTracks',
              variables: { offset: 0, limit: 50 },
              extensions: { persistedQuery: { version: 1, sha256Hash: HASH_LIKED_CUSTOM } },
            }),
          });
        });
      }
    },
    fetchImpl: async (url, init) => {
      const u = String(url);
      if (u.startsWith('https://api.spotify.com/')) {
        restCalls.push(u);
        return makeMockResponse({ status: 429, json: {} });
      }
      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        const body = JSON.parse(init.body);
        if (body.operationName === 'fetchLibraryTracks' && body.variables.offset === 0) {
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                me: {
                  library: {
                    tracks: {
                      totalCount: 2,
                      pagingInfo: { offset: 0, limit: 50 },
                      items: [
                        {
                          track: {
                            data: {
                              __typename: 'Track',
                              uri: 'spotify:track:l1',
                              name: 'Liked One',
                              duration: { totalMilliseconds: 170000 },
                              artists: { items: [{ profile: { name: 'Liked Artist 1' } }] },
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            },
          });
        }
        if (body.operationName === 'fetchLibraryTracks' && body.variables.offset === 1) {
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                me: {
                  library: {
                    tracks: {
                      totalCount: 2,
                      pagingInfo: { offset: 1, limit: 50 },
                      items: [
                        {
                          track: {
                            data: {
                              __typename: 'Track',
                              uri: 'spotify:track:l2',
                              name: 'Liked Two',
                              duration: { totalMilliseconds: 210000 },
                              artists: { items: [{ profile: { name: 'Liked Artist 2' } }] },
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            },
          });
        }
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_liked_spa',
      playlistId: SPOTIFY_LIKED_SONGS_ID,
    });
    await flushMicrotasks(25);

    assert.deepStrictEqual(pushedPaths, ['/collection/tracks']);
    assert.deepStrictEqual(dispatchedEvents, ['popstate']);
    assert.strictEqual(restCalls.length, 0);

    const res = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_liked_spa');
    assert.ok(res);
    assert.strictEqual(res.tracks.length, 2);
    assert.strictEqual(res.tracks[0].title, 'Liked One');
    assert.strictEqual(res.tracks[1].title, 'Liked Two');
  } finally {
    env.cleanup();
  }
});

test('discoverWebpackHashes supports sha256Hash appearing before operationName and fetchPlaylistWithGatedEntityRelations', async () => {
  const REV_HASH = 'f'.repeat(64);
  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_rev',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    webpackChunks: [
      [
        [9],
        {
          999: new Function(
            `return { sha256Hash: "${REV_HASH}", operationName: "fetchPlaylistWithGatedEntityRelations" };`
          ),
        },
      ],
    ],
    fetchImpl: async (url, init) => {
      const u = String(url);
      if (u === 'https://clienttoken.spotify.com/v1/clienttoken') {
        return makeMockResponse({ status: 200, json: { granted_token: { token: 'ct_rev' } } });
      }
      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        const body = JSON.parse(init.body);
        assert.strictEqual(body.operationName, 'fetchPlaylistWithGatedEntityRelations');
        assert.strictEqual(body.extensions.persistedQuery.sha256Hash, REV_HASH);
        return makeMockResponse({
          status: 200,
          json: {
            data: {
              playlistV2: {
                content: {
                  totalCount: 1,
                  items: [
                    {
                      itemV2: {
                        __typename: 'TrackResponseWrapper',
                        data: {
                          __typename: 'Track',
                          name: 'Reverse Hash Track',
                          duration: { totalMilliseconds: 150000 },
                          artists: { items: [{ profile: { name: 'Rev Artist' } }] },
                        },
                      },
                    },
                  ],
                },
              },
            },
          },
        });
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();
    await env.window.fetch('https://clienttoken.spotify.com/v1/clienttoken', { method: 'POST', body: '{}' });
    await flushMicrotasks();

    env.sendHost({ type: 'fetch_playlist_tracks', requestId: 'req_rev', playlistId: 'pl_rev' });
    await flushMicrotasks(20);

    const res = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_rev');
    assert.ok(res);
    assert.strictEqual(res.tracks[0].title, 'Reverse Hash Track');
  } finally {
    env.cleanup();
  }
});

test('SPA navigation wait supports immediate cancel_request and reports combined pf+REST diagnostic when SPA times out and REST 429s', async () => {
  // Part A: cancel_request during SPA navigation wait aborts immediately (<1s) without hitting REST
  let restCalledOnCancel = false;
  const cancelEnv = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    fastTimeouts: false,
    sessionJson: {
      accessToken: 'tok_nav_cancel',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    querySelectorImpl: () => null,
    historyImpl: { pushState: () => {} },
    dispatchEventImpl: () => {},
    fetchImpl: async () => {
      restCalledOnCancel = true;
      return makeMockResponse({ status: 200, json: { total: 0, items: [] } });
    },
  });

  try {
    cancelEnv.inject();
    await flushMicrotasks();
    const t0 = Date.now();

    cancelEnv.sendHost({ type: 'fetch_playlist_tracks', requestId: 'req_nav_cancel', playlistId: 'pl_slow' });
    await flushMicrotasks(4);
    cancelEnv.sendHost({ type: 'cancel_request', requestId: 'req_nav_cancel' });
    await flushMicrotasks(4);

    assert.ok(Date.now() - t0 < 1000, 'Cancel during SPA navigation wait must abort immediately');
    assert.strictEqual(restCalledOnCancel, false);
    assert.strictEqual(
      cancelEnv.postedMessages.some((m) => m.type === 'import_tracks_result' || m.type === 'import_error'),
      false
    );
  } finally {
    cancelEnv.cleanup();
  }

  // Part B: SPA navigation times out -> falls back to REST -> REST returns 429 -> combined safe diagnostic
  const secretTok = 'SECRET_NAV_TIMEOUT_TOK';
  const timeoutEnv = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    fastTimeouts: true,
    sessionJson: {
      accessToken: secretTok,
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    querySelectorImpl: () => null,
    historyImpl: { pushState: () => {} },
    dispatchEventImpl: () => {},
    fetchImpl: async () => makeMockResponse({ status: 429, headers: { 'Retry-After': '20' }, json: {} }),
  });

  try {
    timeoutEnv.inject();
    await flushMicrotasks();

    timeoutEnv.sendHost({ type: 'fetch_playlist_tracks', requestId: 'req_nav_429', playlistId: 'pl_429' });
    await flushMicrotasks(25);

    const errMsg = timeoutEnv.postedMessages.find((m) => m.type === 'import_error' && m.requestId === 'req_nav_429');
    assert.ok(errMsg);
    assert.strictEqual(errMsg.code, 'RATE_LIMITED');
    assert.match(errMsg.message, /\[pf=spa-timeout path=\/ ops=none rows=0; 429 \/v1\/playlists\/tracks retry-after=20s; ct=/);
    assert.strictEqual(errMsg.message.includes(secretTok), false);
  } finally {
    timeoutEnv.cleanup();
  }
});

test('SPA metadata response with items: [] and totalCount > 0 (or limit: 0) is ignored until real tracks response arrives', async () => {
  const HASH_META = '1'.repeat(64);
  const HASH_REAL = '2'.repeat(64);
  const restCalls = [];

  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    fastTimeouts: false,
    sessionJson: {
      accessToken: 'tok_meta_guard',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    querySelectorImpl: (sel) => {
      if (sel === 'a[href="/playlist/pl_reggaeton"]') {
        return {
          click() {
            env.window.location.pathname = '/playlist/pl_reggaeton';
            // 1. First, SPA sends metadata-only query with limit: 0 and items: [] while totalCount: 20
            setTimeout(() => {
              void env.window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
                method: 'POST',
                headers: { Authorization: 'Bearer tok_meta_guard', 'client-token': 'ct_meta_guard' },
                body: JSON.stringify({
                  operationName: 'fetchPlaylist',
                  variables: { uri: 'spotify:playlist:pl_reggaeton', offset: 0, limit: 0 },
                  extensions: { persistedQuery: { version: 1, sha256Hash: HASH_META } },
                }),
              });
            }, 10);

            // 2. Later, SPA sends the real tracks query with actual items
            setTimeout(() => {
              void env.window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
                method: 'POST',
                headers: { Authorization: 'Bearer tok_meta_guard', 'client-token': 'ct_meta_guard' },
                body: JSON.stringify({
                  operationName: 'fetchPlaylistContents',
                  variables: { uri: 'spotify:playlist:pl_reggaeton', offset: 0, limit: 25 },
                  extensions: { persistedQuery: { version: 1, sha256Hash: HASH_REAL } },
                }),
              });
            }, 60);
          },
        };
      }
      return null;
    },
    historyImpl: { pushState: () => {} },
    dispatchEventImpl: () => {},
    fetchImpl: async (url, init) => {
      const u = String(url);
      if (u.startsWith('https://api.spotify.com/')) {
        restCalls.push(u);
        return makeMockResponse({ status: 429, json: {} });
      }
      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        const body = JSON.parse(init.body);
        if (body.operationName === 'fetchPlaylist') {
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                playlistV2: {
                  uri: 'spotify:playlist:pl_reggaeton',
                  content: { totalCount: 20, items: [] },
                },
              },
            },
          });
        }
        if (body.operationName === 'fetchPlaylistContents') {
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                playlistV2: {
                  uri: 'spotify:playlist:pl_reggaeton',
                  content: {
                    totalCount: 2,
                    pagingInfo: { offset: 0, limit: 25 },
                    items: [
                      {
                        itemV3: {
                          __typename: 'EntityResponseWrapper',
                          data: {
                            __typename: 'Entity',
                            uri: 'spotify:track:reg1',
                            identityTrait: {
                              __typename: 'IdentityTrait',
                              name: 'Gasolina',
                              type: 'Song',
                              contributors: { items: [{ name: 'Daddy Yankee', uri: 'spotify:artist:dy' }] },
                            },
                          },
                        },
                        itemV2: {
                          __typename: 'TrackResponseWrapper',
                          data: {
                            __typename: 'Track',
                            uri: 'spotify:track:reg1',
                            name: 'Gasolina',
                            trackDuration: { totalMilliseconds: 192600 },
                            artists: { items: [{ uri: 'spotify:artist:dy', profile: { name: 'Daddy Yankee' } }] },
                            albumOfTrack: { name: 'Barrio Fino' },
                          },
                        },
                      },
                      {
                        trackV2: {
                          data: {
                            __typename: 'Track',
                            title: 'Dakiti',
                            duration: { totalMilliseconds: 205100 },
                            artists: [{ name: 'Bad Bunny' }, { name: 'Jhayco' }],
                            album: { name: 'EL ÚLTIMO TOUR DEL MUNDO' },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          });
        }
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_meta_guard',
      playlistId: 'pl_reggaeton',
    });

    // Wait up to 400ms for the 60ms delayed real response
    for (let i = 0; i < 25; i += 1) {
      if (env.postedMessages.some((m) => m.type === 'import_tracks_result' || m.type === 'import_error')) {
        break;
      }
      await new Promise((r) => setTimeout(r, 20));
    }

    assert.strictEqual(restCalls.length, 0);
    const res = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_meta_guard');
    assert.ok(res, 'Must resolve with real tracks instead of empty metadata response');
    assert.deepStrictEqual(res.tracks, [
      {
        title: 'Gasolina',
        artist: 'Daddy Yankee',
        artists: ['Daddy Yankee'],
        album: 'Barrio Fino',
        durationSec: 193,
      },
      {
        title: 'Dakiti',
        artist: 'Bad Bunny',
        artists: ['Bad Bunny', 'Jhayco'],
        album: 'EL ÚLTIMO TOUR DEL MUNDO',
        durationSec: 205,
      },
    ]);
  } finally {
    env.cleanup();
  }
});

test('Pathfinder unrecognized item schema throws EXTRACTION_FAILED with safe [pf-parse-empty ...] diagnostic without leaking private data', async () => {
  const HASH_UNKNOWN = '3'.repeat(64);
  const privateSongTitle = 'SUPER_PRIVATE_SONG_TITLE_123';
  const privateToken = 'BQ_PRIVATE_SCHEMA_TOKEN';

  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: privateToken,
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    webpackChunks: [
      [[1], { 1: new Function(`return ["fetchPlaylist","query","${HASH_UNKNOWN}"];`) }],
    ],
    fetchImpl: async (url) => {
      const u = String(url);
      if (u === 'https://clienttoken.spotify.com/v1/clienttoken') {
        return makeMockResponse({ status: 200, json: { granted_token: { token: 'ct_schema' } } });
      }
      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        return makeMockResponse({
          status: 200,
          json: {
            data: {
              playlistV2: {
                content: {
                  totalCount: 2,
                  items: [
                    {
                      uid: 'u1',
                      unknownContainerV9: {
                        __typename: 'PlaylistTrackV9',
                        headline: privateSongTitle,
                      },
                    },
                    {
                      uid: 'u2',
                      unknownContainerV9: {
                        __typename: 'PlaylistTrackV9',
                        headline: 'Another Secret',
                      },
                    },
                  ],
                },
              },
            },
          },
        });
      }
      // REST fallback also fails with 429 so we verify the combined diagnostic preserves pf-parse-empty
      return makeMockResponse({ status: 429, headers: { 'Retry-After': '5' }, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();
    await env.window.fetch('https://clienttoken.spotify.com/v1/clienttoken', { method: 'POST', body: '{}' });
    await flushMicrotasks();

    env.sendHost({ type: 'fetch_playlist_tracks', requestId: 'req_unknown_schema', playlistId: 'pl_v9' });
    await flushMicrotasks(25);

    assert.strictEqual(
      env.postedMessages.some((m) => m.type === 'import_tracks_result'),
      false,
      'Must NOT silently emit import_tracks_result with tracks: [] when items failed to parse'
    );
    const errMsg = env.postedMessages.find((m) => m.type === 'import_error' && m.requestId === 'req_unknown_schema');
    assert.ok(errMsg);
    assert.match(errMsg.message, /pf-parse-empty op=fetchPlaylist raw=2 keys=uid,unknownContainerV9 type=PlaylistTrackV9/);
    assert.strictEqual(errMsg.message.includes(privateSongTitle), false);
    assert.strictEqual(errMsg.message.includes(privateToken), false);
  } finally {
    env.cleanup();
  }
});

test('Legitimately empty playlist (totalCount: 0, items: [], limit !== 0) returns tracks: [] cleanly', async () => {
  const HASH_EMPTY = '4'.repeat(64);
  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_empty_ok',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    querySelectorImpl: (sel) => {
      if (sel === 'a[href="/playlist/pl_empty"]') {
        return {
          click() {
            setImmediate(() => {
              void env.window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
                method: 'POST',
                headers: { Authorization: 'Bearer tok_empty_ok', 'client-token': 'ct_empty_ok' },
                body: JSON.stringify({
                  operationName: 'fetchPlaylistContents',
                  variables: { uri: 'spotify:playlist:pl_empty', offset: 0, limit: 25 },
                  extensions: { persistedQuery: { version: 1, sha256Hash: HASH_EMPTY } },
                }),
              });
            });
          },
        };
      }
      return null;
    },
    historyImpl: { pushState: () => {} },
    dispatchEventImpl: () => {},
    fetchImpl: async (url) => {
      if (String(url) === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        return makeMockResponse({
          status: 200,
          json: {
            data: {
              playlistV2: {
                uri: 'spotify:playlist:pl_empty',
                content: { totalCount: 0, pagingInfo: { offset: 0, limit: 25 }, items: [] },
              },
            },
          },
        });
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({ type: 'fetch_playlist_tracks', requestId: 'req_empty_ok', playlistId: 'pl_empty' });
    await flushMicrotasks(20);

    const res = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_empty_ok');
    assert.ok(res);
    assert.deepStrictEqual(res.tracks, []);
    assert.strictEqual(env.postedMessages.some((m) => m.type === 'import_error'), false);
  } finally {
    env.cleanup();
  }
});

test('Android regression (v1.0.31): ignores fetchPlaylistMetadata with 30 stub TrackResponseWrapper items (no name) and waits for fetchPlaylistContents without hitting REST', async () => {
  const HASH_META_STUBS = '5'.repeat(64);
  const HASH_CONTENTS = '6'.repeat(64);
  const restCalls = [];
  const pfOpsCalled = [];

  const stubItems = Array.from({ length: 30 }, (_, idx) => ({
    itemV2: {
      __typename: 'TrackResponseWrapper',
      data: {
        __typename: 'Track',
        uri: `spotify:track:stub_${idx}`,
      },
    },
  }));

  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    fastTimeouts: false,
    sessionJson: {
      accessToken: 'tok_android_stub',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    querySelectorImpl: (sel) => {
      if (sel === 'a[href="/playlist/pl_reggaeton_real"]') {
        return {
          click() {
            env.window.location.pathname = '/playlist/pl_reggaeton_real';
            // 1. SPA fires fetchPlaylistMetadata first with 30 stub TrackResponseWrapper items (no name/artists)
            setTimeout(() => {
              void env.window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
                method: 'POST',
                headers: { Authorization: 'Bearer tok_android_stub', 'client-token': 'ct_android_stub' },
                body: JSON.stringify({
                  operationName: 'fetchPlaylistMetadata',
                  variables: { uri: 'spotify:playlist:pl_reggaeton_real', offset: 0, limit: 30 },
                  extensions: { persistedQuery: { version: 1, sha256Hash: HASH_META_STUBS } },
                }),
              });
            }, 10);

            // 2. SPA fires fetchPlaylistContents shortly after with complete track objects
            setTimeout(() => {
              void env.window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
                method: 'POST',
                headers: { Authorization: 'Bearer tok_android_stub', 'client-token': 'ct_android_stub' },
                body: JSON.stringify({
                  operationName: 'fetchPlaylistContents',
                  variables: { uri: 'spotify:playlist:pl_reggaeton_real', offset: 0, limit: 25 },
                  extensions: { persistedQuery: { version: 1, sha256Hash: HASH_CONTENTS } },
                }),
              });
            }, 60);
          },
        };
      }
      return null;
    },
    historyImpl: { pushState: () => {} },
    dispatchEventImpl: () => {},
    fetchImpl: async (url, init) => {
      const u = String(url);
      if (u.startsWith('https://api.spotify.com/')) {
        restCalls.push(u);
        return makeMockResponse({ status: 429, headers: { 'Retry-After': '16' }, json: {} });
      }
      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        const body = JSON.parse(init.body);
        pfOpsCalled.push({ op: body.operationName, uri: body.variables?.uri });
        if (body.operationName === 'fetchPlaylistMetadata') {
          return makeMockResponse({
            status: 200,
            json: {
              data: {
                playlistV2: {
                  uri: 'spotify:playlist:pl_reggaeton_real',
                  content: { totalCount: 30, items: stubItems },
                },
              },
            },
          });
        }
        if (body.operationName === 'fetchPlaylistContents') {
          if (body.variables?.uri === 'spotify:playlist:pl_reggaeton_real') {
            return makeMockResponse({
              status: 200,
              json: {
                data: {
                  playlistV2: {
                    uri: 'spotify:playlist:pl_reggaeton_real',
                    content: {
                      totalCount: 2,
                      pagingInfo: { offset: 0, limit: 25 },
                      items: [
                        {
                          itemV2: {
                            __typename: 'TrackResponseWrapper',
                            data: {
                              __typename: 'Track',
                              uri: 'spotify:track:real1',
                              name: 'Tití Me Preguntó',
                              trackDuration: { totalMilliseconds: 243716 },
                              artists: { items: [{ profile: { name: 'Bad Bunny' } }] },
                              albumOfTrack: { name: 'Un Verano Sin Ti' },
                            },
                          },
                        },
                        {
                          itemV2: {
                            __typename: 'TrackResponseWrapper',
                            data: {
                              __typename: 'Track',
                              uri: 'spotify:track:real2',
                              name: 'PROVENZA',
                              trackDuration: { totalMilliseconds: 210200 },
                              artists: { items: [{ profile: { name: 'KAROL G' } }] },
                              albumOfTrack: { name: 'MAÑANA SERÁ BONITO' },
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            });
          }
          if (body.variables?.uri === 'spotify:playlist:pl_second_ok') {
            return makeMockResponse({
              status: 200,
              json: {
                data: {
                  playlistV2: {
                    uri: 'spotify:playlist:pl_second_ok',
                    content: {
                      totalCount: 1,
                      items: [
                        {
                          itemV2: {
                            __typename: 'TrackResponseWrapper',
                            data: {
                              __typename: 'Track',
                              name: 'Con Calma',
                              trackDuration: { totalMilliseconds: 193226 },
                              artists: { items: [{ profile: { name: 'Daddy Yankee' } }, { profile: { name: 'Snow' } }] },
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            });
          }
        }
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_android_1',
      playlistId: 'pl_reggaeton_real',
    });

    for (let i = 0; i < 25; i += 1) {
      if (env.postedMessages.some((m) => m.requestId === 'req_android_1' && (m.type === 'import_tracks_result' || m.type === 'import_error'))) {
        break;
      }
      await new Promise((r) => setTimeout(r, 20));
    }

    assert.strictEqual(restCalls.length, 0, 'Must never fall back to REST /v1 when fetchPlaylistContents arrives');
    const res1 = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_android_1');
    assert.ok(res1, 'Must capture tracks from fetchPlaylistContents after ignoring fetchPlaylistMetadata stubs');
    assert.deepStrictEqual(res1.tracks, [
      {
        title: 'Tití Me Preguntó',
        artist: 'Bad Bunny',
        artists: ['Bad Bunny'],
        album: 'Un Verano Sin Ti',
        durationSec: 244,
      },
      {
        title: 'PROVENZA',
        artist: 'KAROL G',
        artists: ['KAROL G'],
        album: 'MAÑANA SERÁ BONITO',
        durationSec: 210,
      },
    ]);

    // 2nd playlist must reuse fetchPlaylistContents (never fetchPlaylistMetadata)
    env.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_android_2',
      playlistId: 'pl_second_ok',
    });
    for (let i = 0; i < 25; i += 1) {
      if (env.postedMessages.some((m) => m.requestId === 'req_android_2' && (m.type === 'import_tracks_result' || m.type === 'import_error'))) {
        break;
      }
      await new Promise((r) => setTimeout(r, 20));
    }

    const res2 = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_android_2');
    assert.ok(res2);
    assert.strictEqual(res2.tracks[0].title, 'Con Calma');
    assert.strictEqual(
      pfOpsCalled.some((c) => c.uri === 'spotify:playlist:pl_second_ok' && c.op === 'fetchPlaylistMetadata'),
      false,
      'Must never reuse fetchPlaylistMetadata for subsequent playlists'
    );
    assert.strictEqual(restCalls.length, 0);
  } finally {
    env.cleanup();
  }
});

test('v1.0.32 discoverWebpackHashes: scans any webpackChunk* property with proximity matcher without literal "query" and ignores fetchPlaylistMetadata', async () => {
  const HASH_META_IGNORED = '7'.repeat(64);
  const HASH_PROX = '8'.repeat(64);
  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_prox',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    extraWindowProps: {
      webpackChunk_spotify_web_next: [
        [
          [42],
          {
            4200: new Function(
              `const m = { id: "${HASH_META_IGNORED}", op: "fetchPlaylistMetadata" }; const c = defineOp("fetchPlaylistContents", { persist: true, digest: "${HASH_PROX}" }); return [m, c];`
            ),
          },
        ],
      ],
    },
    fetchImpl: async (url, init) => {
      const u = String(url);
      if (u === 'https://clienttoken.spotify.com/v1/clienttoken') {
        return makeMockResponse({ status: 200, json: { granted_token: { token: 'ct_prox' } } });
      }
      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        const body = JSON.parse(init.body);
        assert.strictEqual(body.operationName, 'fetchPlaylistContents');
        assert.strictEqual(body.extensions.persistedQuery.sha256Hash, HASH_PROX);
        return makeMockResponse({
          status: 200,
          json: {
            data: {
              playlistV2: {
                content: {
                  totalCount: 1,
                  items: [
                    {
                      itemV2: {
                        __typename: 'TrackResponseWrapper',
                        data: {
                          __typename: 'Track',
                          name: 'Proximity Discovered Track',
                          trackDuration: { totalMilliseconds: 185000 },
                          artists: { items: [{ profile: { name: 'Webpack Artist' } }] },
                        },
                      },
                    },
                  ],
                },
              },
            },
          },
        });
      }
      return makeMockResponse({ status: 404, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();
    await env.window.fetch('https://clienttoken.spotify.com/v1/clienttoken', { method: 'POST', body: '{}' });
    await flushMicrotasks();

    env.sendHost({ type: 'fetch_playlist_tracks', requestId: 'req_prox', playlistId: 'pl_prox' });
    await flushMicrotasks(20);

    const res = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_prox');
    assert.ok(res);
    assert.strictEqual(res.tracks[0].title, 'Proximity Discovered Track');
    assert.strictEqual(res.tracks[0].durationSec, 185);
  } finally {
    env.cleanup();
  }
});

test('v1.0.32 DOM fallback: extracts title, artists[], album and durationSec (3:45 -> 225) from [data-testid="tracklist-row"] with scroll pagination without hitting REST /v1', async () => {
  const restCalls = [];
  const scroller = { scrollTop: 0, clientHeight: 500 };

  function makeDomRow({ rowIndex, title, artists, album, duration, isEpisode = false }) {
    return {
      getAttribute(attr) {
        return attr === 'aria-rowindex' ? String(rowIndex) : null;
      },
      textContent: `${title} ${artists.join(', ')} ${album || ''} ${duration || ''}`,
      querySelector(sel) {
        if (sel === 'a[href*="/episode/"]') return isEpisode ? {} : null;
        if (sel === '[data-testid="internal-track-link"]' || sel === 'a[href*="/track/"]') {
          return { textContent: title };
        }
        if (sel === 'a[href*="/album/"]') return album ? { textContent: album } : null;
        if (sel === '[aria-colindex="5"]') return duration ? { textContent: duration } : null;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === 'a[href*="/artist/"]') {
          return artists.map((name) => ({ textContent: name }));
        }
        return [];
      },
    };
  }

  const page1Rows = [
    makeDomRow({ rowIndex: 2, title: 'La Modelo', artists: ['Ozuna', 'Cardi B'], album: 'Aura', duration: '3:45' }),
    makeDomRow({ rowIndex: 3, title: 'Podcast Ep', artists: ['Host'], duration: '45:00', isEpisode: true }),
  ];
  const page2Rows = [
    makeDomRow({ rowIndex: 4, title: 'Danza Kuduro', artists: ['Don Omar', 'Lucenzo'], album: 'Meet the Orphans', duration: '3:18' }),
  ];

  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    fastTimeouts: true,
    sessionJson: {
      accessToken: 'tok_dom_fb',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    querySelectorImpl: (sel) => {
      if (sel === '[data-testid="playlist-page"]') return scroller;
      return null;
    },
    querySelectorAllImpl: (sel) => {
      if (sel === '[data-testid="tracklist-row"]') {
        if (!env.window.location.pathname.startsWith('/playlist/')) return [];
        return scroller.scrollTop >= 500 ? [...page1Rows, ...page2Rows] : page1Rows;
      }
      return [];
    },
    historyImpl: {
      pushState(_s, _t, pathUrl) {
        env.window.location.pathname = pathUrl;
      },
    },
    dispatchEventImpl: () => {},
    fetchImpl: async (url) => {
      restCalls.push(String(url));
      return makeMockResponse({ status: 429, headers: { 'Retry-After': '35' }, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({ type: 'fetch_playlist_tracks', requestId: 'req_dom_fb', playlistId: 'pl_dom_only' });
    await flushMicrotasks(35);

    assert.strictEqual(restCalls.length, 0, 'Must not hit REST /v1 when DOM fallback succeeds');
    const res = env.postedMessages.find((m) => m.type === 'import_tracks_result' && m.requestId === 'req_dom_fb');
    assert.ok(res);
    assert.deepStrictEqual(res.tracks, [
      {
        title: 'La Modelo',
        artist: 'Ozuna',
        artists: ['Ozuna', 'Cardi B'],
        album: 'Aura',
        durationSec: 225,
      },
      {
        title: 'Danza Kuduro',
        artist: 'Don Omar',
        artists: ['Don Omar', 'Lucenzo'],
        album: 'Meet the Orphans',
        durationSec: 198,
      },
    ]);
  } finally {
    env.cleanup();
  }
});

test('v1.0.32 spa-timeout telemetry includes safe path, recent ops and DOM row count, and 429 Retry-After: 35 fails fast on attempt 1', async () => {
  let restAttempts = 0;
  const secretPlaylistId = '37i9dQZF1SecretPlaylist99';
  const secretToken = 'BQ_TELEMETRY_SECRET_TOKEN';

  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    fastTimeouts: true,
    sessionJson: {
      accessToken: secretToken,
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    querySelectorImpl: () => null,
    querySelectorAllImpl: () => [],
    historyImpl: {
      pushState(_s, _t, pathUrl) {
        env.window.location.pathname = pathUrl;
        // Simulate SPA only firing fetchPlaylistMetadata during the navigation window
        void env.window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
          method: 'POST',
          // Sem client-token: com ele, as faixas seriam lidas direto do Pathfinder
          headers: { Authorization: `Bearer ${secretToken}` },
          body: JSON.stringify({
            operationName: 'fetchPlaylistMetadata',
            variables: { uri: `spotify:playlist:${secretPlaylistId}`, offset: 0, limit: 30 },
            extensions: { persistedQuery: { version: 1, sha256Hash: '9'.repeat(64) } },
          }),
        });
      },
    },
    dispatchEventImpl: () => {},
    fetchImpl: async (url) => {
      const u = String(url);
      if (u === 'https://api-partner.spotify.com/pathfinder/v2/query') {
        return makeMockResponse({
          status: 200,
          json: {
            data: {
              playlistV2: {
                uri: `spotify:playlist:${secretPlaylistId}`,
                content: { totalCount: 10, items: [{ itemV2: { __typename: 'TrackResponseWrapper', data: { __typename: 'Track' } } }] },
              },
            },
          },
        });
      }
      restAttempts += 1;
      return makeMockResponse({ status: 429, headers: { 'Retry-After': '35' }, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_tel_429',
      playlistId: secretPlaylistId,
    });
    await flushMicrotasks(30);

    // Fail-fast on Retry-After: 35s (> 15s) -> MUST stop on attempt 1 without waiting 2x10s!
    assert.strictEqual(restAttempts, 1, '429 with Retry-After > 15s must fail fast on attempt 1');
    const errMsg = env.postedMessages.find((m) => m.type === 'import_error' && m.requestId === 'req_tel_429');
    assert.ok(errMsg);
    assert.strictEqual(errMsg.code, 'RATE_LIMITED');
    assert.match(
      errMsg.message,
      /\[pf=spa-timeout path=\/playlist\/:id ops=fetchPlaylistMetadata rows=0; 429 \/v1\/playlists\/tracks retry-after=35s; ct=0 hash=0 hooks=late nav=push moved=query /
    );
    assert.strictEqual(errMsg.message.includes(secretPlaylistId), false, 'Diagnostic must mask playlist ID');
    assert.strictEqual(errMsg.message.includes(secretToken), false, 'Diagnostic must never leak token');
  } finally {
    env.cleanup();
  }
});

test('v1.0.33 DOM scroll container: ignores left sidebar viewport, scrolls real tracklist ancestor to extract all 45 virtualized tracks in aria-rowindex order', async () => {
  const TOTAL_TRACKS = 45;
  const ROW_HEIGHT = 56;
  const VIEWPORT_HEIGHT = 500;
  const TOTAL_HEIGHT = TOTAL_TRACKS * ROW_HEIGHT;
  const restCalls = [];

  // 1st [data-overlayscrollbars-viewport]: Left sidebar ("Sua Biblioteca") — MUST NOT be scrolled!
  const sidebarViewport = {
    scrollTop: 0,
    clientHeight: 600,
    scrollHeight: 2400,
    hasAttribute: (attr) => attr === 'data-overlayscrollbars-viewport',
    parentElement: null,
  };

  // 2nd [data-overlayscrollbars-viewport]: Real ancestor of the tracklist!
  let _mainScrollTop = 0;
  const mainTracklistViewport = {
    get scrollTop() {
      return _mainScrollTop;
    },
    set scrollTop(val) {
      const maxTop = Math.max(0, TOTAL_HEIGHT - VIEWPORT_HEIGHT);
      _mainScrollTop = Math.max(0, Math.min(maxTop, Number(val) || 0));
    },
    clientHeight: VIEWPORT_HEIGHT,
    scrollHeight: TOTAL_HEIGHT,
    hasAttribute: (attr) => attr === 'data-overlayscrollbars-viewport',
    parentElement: null,
  };

  const tracklistContainer = {
    scrollTop: 0,
    clientHeight: TOTAL_HEIGHT,
    scrollHeight: TOTAL_HEIGHT,
    hasAttribute: () => false,
    parentElement: mainTracklistViewport,
    querySelector: (sel) =>
      sel === '[role="grid"][aria-rowcount]'
        ? { getAttribute: (a) => (a === 'aria-rowcount' ? String(TOTAL_TRACKS + 1) : null) }
        : null,
  };

  function makeVirtualizedRows() {
    // Only ~9 rows exist in the virtualized window around _mainScrollTop (plus 1 skeleton row)
    const startIdx = Math.max(0, Math.floor(_mainScrollTop / ROW_HEIGHT));
    const endIdx = Math.min(TOTAL_TRACKS, startIdx + 9);
    const rows = [];
    // Deliberately emit in reverse order inside each window to verify aria-rowindex sorting!
    for (let idx = endIdx - 1; idx >= startIdx; idx -= 1) {
      const trackNum = idx + 1;
      const ariaRowIndex = trackNum + 1; // row 1 is header
      const roleRowAncestor = {
        getAttribute: (a) => (a === 'aria-rowindex' ? String(ariaRowIndex) : null),
        parentElement: tracklistContainer,
      };
      rows.push({
        parentElement: roleRowAncestor,
        getAttribute: () => null, // aria-rowindex is ONLY on ancestor [role="row"]!
        closest: (sel) => (sel === '[aria-rowindex]' ? roleRowAncestor : null),
        textContent: `Track ${trackNum} Artist ${trackNum} 3:30`,
        querySelector: (sel) => {
          if (sel === 'a[href*="/episode/"]') return null;
          if (sel === '[data-testid="internal-track-link"]' || sel === 'a[href*="/track/"]') {
            return { textContent: `Track ${trackNum}` };
          }
          if (sel === 'a[href*="/album/"]') return { textContent: `Album ${trackNum}` };
          if (sel === '[aria-colindex="5"]') return { textContent: '3:30' };
          return null;
        },
        querySelectorAll: (sel) =>
          sel === 'a[href*="/artist/"]' ? [{ textContent: `Artist ${trackNum}` }] : [],
      });
    }
    // Add an unloaded skeleton row (no title) to ensure it is cleanly ignored
    rows.push({
      parentElement: tracklistContainer,
      getAttribute: () => null,
      textContent: '',
      querySelector: () => null,
      querySelectorAll: () => [],
    });
    return rows;
  }

  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    fastTimeouts: true,
    sessionJson: {
      accessToken: 'tok_dual_vp',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    querySelectorImpl: (sel) => {
      if (sel === '[data-overlayscrollbars-viewport]') return sidebarViewport;
      if (sel === '[data-testid="tracklist-row"]') return makeVirtualizedRows()[0];
      if (sel === '[data-testid="playlist-tracklist"]') return tracklistContainer;
      if (sel === '[role="grid"][aria-rowcount]') {
        return { getAttribute: (a) => (a === 'aria-rowcount' ? String(TOTAL_TRACKS + 1) : null) };
      }
      return null;
    },
    querySelectorAllImpl: (sel) => {
      if (sel === '[data-testid="tracklist-row"]') {
        return env.window.location.pathname.startsWith('/playlist/') ? makeVirtualizedRows() : [];
      }
      return [];
    },
    historyImpl: {
      pushState(_s, _t, pathUrl) {
        env.window.location.pathname = pathUrl;
      },
    },
    dispatchEventImpl: () => {},
    fetchImpl: async (url) => {
      restCalls.push(String(url));
      return makeMockResponse({ status: 429, headers: { 'Retry-After': '35' }, json: {} });
    },
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_dual_vp',
      playlistId: 'pl_meu_amapa',
    });
    await flushMicrotasks(60);

    assert.strictEqual(restCalls.length, 0, 'Must never fall back to REST /v1');
    assert.strictEqual(sidebarViewport.scrollTop, 0, 'Left sidebar viewport must NEVER be scrolled');
    assert.ok(_mainScrollTop > 0, 'Real tracklist viewport must be scrolled');

    const progressMsgs = env.postedMessages.filter(
      (m) => m.type === 'import_tracks_progress' && m.requestId === 'req_dual_vp'
    );
    assert.ok(progressMsgs.length >= 2);
    assert.strictEqual(progressMsgs[0].total, TOTAL_TRACKS);

    const res = env.postedMessages.find(
      (m) => m.type === 'import_tracks_result' && m.requestId === 'req_dual_vp'
    );
    assert.ok(res);
    assert.strictEqual(res.tracks.length, TOTAL_TRACKS, 'Must extract all 45 tracks beyond 1st viewport');
    for (let i = 0; i < TOTAL_TRACKS; i += 1) {
      assert.strictEqual(res.tracks[i].title, `Track ${i + 1}`, `Order mismatch at index ${i}`);
      assert.strictEqual(res.tracks[i].artist, `Artist ${i + 1}`);
      assert.strictEqual(res.tracks[i].durationSec, 210);
    }
  } finally {
    env.cleanup();
  }
});

test('v1.0.33 DOM scroll respects cancel_request immediately mid-scroll without emitting result or error', async () => {
  let _scrollTop = 0;
  const mainViewport = {
    get scrollTop() {
      return _scrollTop;
    },
    set scrollTop(v) {
      _scrollTop = Math.max(0, Math.min(5000, Number(v) || 0));
    },
    clientHeight: 500,
    scrollHeight: 5500,
    hasAttribute: (a) => a === 'data-overlayscrollbars-viewport',
    parentElement: null,
  };

  function makeRows() {
    const idx = Math.floor(_scrollTop / 50) + 1;
    return [
      {
        parentElement: mainViewport,
        getAttribute: (a) => (a === 'aria-rowindex' ? String(idx + 1) : null),
        textContent: `Song ${idx} Artist ${idx} 3:00`,
        querySelector: (sel) => {
          if (sel === 'a[href*="/episode/"]') return null;
          if (sel === '[data-testid="internal-track-link"]' || sel === 'a[href*="/track/"]') {
            return { textContent: `Song ${idx}` };
          }
          if (sel === '[aria-colindex="5"]') return { textContent: '3:00' };
          return null;
        },
        querySelectorAll: (sel) => (sel === 'a[href*="/artist/"]' ? [{ textContent: `Artist ${idx}` }] : []),
      },
    ];
  }

  let sleepCount = 0;
  let cancelCallback = null;
  const env = createSpotifyVmEnv({
    hostname: 'open.spotify.com',
    sessionJson: {
      accessToken: 'tok_dom_cancel',
      accessTokenExpirationTimestampMs: Date.now() + 3600_000,
      isAnonymous: false,
    },
    customTimers: {
      setTimeout: (fn, ms) => {
        if (ms !== 280) {
          // Expire every wait except the scroll step, so we enter DOM scroll right away
          return setImmediate(fn);
        }
        sleepCount += 1;
        if (sleepCount === 1) {
          // Hold on first DOM scroll sleep so we can send cancel_request deterministically
          cancelCallback = fn;
          return { cancelled: false };
        }
        return setImmediate(fn);
      },
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
    },
    querySelectorImpl: (sel) => {
      if (sel === '[data-testid="tracklist-row"]') return makeRows()[0];
      return null;
    },
    querySelectorAllImpl: (sel) =>
      sel === '[data-testid="tracklist-row"]' && env.window.location.pathname.startsWith('/playlist/') ? makeRows() : [],
    historyImpl: {
      pushState(_s, _t, pathUrl) {
        env.window.location.pathname = pathUrl;
      },
    },
    dispatchEventImpl: () => {},
    fetchImpl: async () => makeMockResponse({ status: 429, json: {} }),
  });

  try {
    env.inject();
    await flushMicrotasks();

    env.sendHost({
      type: 'fetch_playlist_tracks',
      requestId: 'req_dom_cancel',
      playlistId: 'pl_cancel_dom',
    });
    await flushMicrotasks(15);
    assert.strictEqual(typeof cancelCallback, 'function', 'Should be paused inside DOM scroll sleep');
    assert.ok(
      env.postedMessages.some((m) => m.type === 'import_tracks_progress'),
      'DOM extraction must have started before the cancel'
    );

    env.sendHost({ type: 'cancel_request', requestId: 'req_dom_cancel' });
    await flushMicrotasks(10);

    assert.strictEqual(
      env.postedMessages.some((m) => m.type === 'import_tracks_result' || m.type === 'import_error'),
      false,
      'Cancelled DOM extraction must not emit result or error'
    );
  } finally {
    env.cleanup();
  }
});
