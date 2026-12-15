// tests/helpers/spotifyPageHarness.js
// Página open.spotify.com simulada com relógio virtual: o tempo só anda em `advance(ms)`,
// e Date/setTimeout/setInterval do script compartilham o mesmo relógio.
const vm = require('vm');
const { SPOTIFY_IMPORT_SCRIPT_CODE } = require('../../src/use-cases/externalImport');

const PATHFINDER_URL = 'https://api-partner.spotify.com/pathfinder/v2/query';
const ROW_SELECTOR = '[data-testid="tracklist-row"]';

function response(status, body = {}, headers = {}) {
  const lower = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => lower[String(name).toLowerCase()] ?? null },
    json: async () => body,
    clone() {
      return response(status, body, headers);
    },
  };
}

async function flush(rounds = 6) {
  for (let i = 0; i < rounds; i += 1) await new Promise((r) => setImmediate(r));
}

function domRow({ index, title, artist = 'Artista', duration = '3:00' }) {
  return {
    textContent: `${title} ${artist} ${duration}`,
    getAttribute: (name) => (name === 'aria-rowindex' ? String(index) : null),
    querySelector(sel) {
      if (sel === '[data-testid="internal-track-link"]') return { textContent: title };
      if (sel === '[aria-colindex="5"]') return { textContent: duration };
      return null;
    },
    querySelectorAll: (sel) => (sel.includes('/artist/') ? [{ textContent: artist }] : []),
  };
}

function createSpotifyPage({
  respond = () => null,
  session = null,
  readyState = 'complete',
  onNavigate = () => {},
  extraWindow = {},
  autoList = false,
} = {}) {
  let now = 1_800_000_000_000;
  const startedAt = now;
  let nextId = 1;
  const timers = new Map();
  const messages = [];
  const calls = [];
  const listeners = {};
  const dom = { rows: [], elements: {} };
  let issuer = 'script';

  const schedule = (fn, ms, every) => {
    const id = nextId;
    nextId += 1;
    timers.set(id, { fn, at: now + Math.max(0, Number(ms) || 0), every });
    return id;
  };
  const clear = (id) => timers.delete(id);

  class VirtualDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(now);
      else super(...args);
    }
    static now() {
      return now;
    }
  }

  const document = {
    readyState,
    getElementById: (id) => (id === 'session' && session ? { textContent: JSON.stringify(session) } : null),
    querySelector: (sel) => (sel === ROW_SELECTOR ? dom.rows[0] || null : dom.elements[sel] || null),
    querySelectorAll: (sel) => (sel === ROW_SELECTOR ? [...dom.rows] : []),
    addEventListener: (name, cb) => {
      (listeners[name] = listeners[name] || []).push(cb);
    },
  };

  const window = {
    location: { hostname: 'open.spotify.com', pathname: '/' },
    document,
    history: {
      pushState(_state, _title, path) {
        window.location.pathname = path;
        onNavigate(path, page);
      },
    },
    dispatchEvent() {},
    fetch: async (url, init) => {
      const call = { t: now - startedAt, by: issuer, url: String(url), init };
      calls.push(call);
      const res = await respond(call, page);
      if (res) return res;
      return response(404);
    },
    ReactNativeWebView: {
      postMessage(raw) {
        const msg = JSON.parse(raw);
        messages.push({ t: now - startedAt, ...msg });
        // O app pede a lista imediatamente após import_ready
        if (autoList && msg.type === 'import_ready') {
          window.__SONARY_IMPORT_ON_HOST_MESSAGE__({ type: 'list_playlists', requestId: 'auto' });
        }
      },
    },
    ...extraWindow,
  };

  const context = vm.createContext({
    window,
    document,
    setTimeout: (fn, ms) => schedule(fn, ms, null),
    clearTimeout: clear,
    setInterval: (fn, ms) => schedule(fn, ms, ms),
    clearInterval: clear,
    Date: VirtualDate,
    console,
  });

  const page = {
    window,
    dom,
    calls,
    messages,
    timers,
    inject: () => vm.runInContext(SPOTIFY_IMPORT_SCRIPT_CODE, context),
    send: (msg) => window.__SONARY_IMPORT_ON_HOST_MESSAGE__(msg),
    list: (requestId) => page.send({ type: 'list_playlists', requestId }),
    tracks: (requestId, playlistId) =>
      page.send({ type: 'fetch_playlist_tracks', requestId, playlistId }),
    cancel: (requestId) => page.send({ type: 'cancel_request', requestId }),
    find: (type, requestId) =>
      messages.find((m) => m.type === type && (!requestId || m.requestId === requestId)),
    v1: () => calls.filter((c) => c.by === 'script' && c.url.startsWith('https://api.spotify.com/v1')),
    elapsed: () => now - startedAt,
    after: (ms, fn) => schedule(fn, ms, null),
    fireDomContentLoaded() {
      document.readyState = 'interactive';
      for (const cb of listeners.DOMContentLoaded || []) cb();
    },
    // Requisição emitida pela própria SPA, usando o window.fetch vigente no momento
    spaFetch(url, init) {
      issuer = 'spa';
      try {
        return window.fetch(url, init);
      } finally {
        issuer = 'script';
      }
    },
    spaQuery(operationName, variables, { hash = 'a'.repeat(64) } = {}) {
      return page.spaFetch(PATHFINDER_URL, {
        method: 'POST',
        headers: { authorization: 'Bearer tok_user', 'client-token': 'ct_user' },
        body: JSON.stringify({
          operationName,
          variables,
          extensions: { persistedQuery: { version: 1, sha256Hash: hash } },
        }),
      });
    },
    async advance(ms) {
      const target = now + ms;
      await flush();
      for (;;) {
        let next = null;
        for (const [id, timer] of timers) {
          if (timer.at <= target && (!next || timer.at < next.timer.at)) next = { id, timer };
        }
        if (!next) break;
        now = Math.max(now, next.timer.at);
        if (next.timer.every) next.timer.at = now + next.timer.every;
        else timers.delete(next.id);
        next.timer.fn();
        await flush();
      }
      now = target;
      await flush();
    },
  };
  return page;
}

// Runtime no formato do web player de dez/2026: módulos de entrada só no objeto interno `s`,
// e o array global recebe apenas chunks [ids, módulos, função(require)].
function loadBundlerRuntime(page, moduleSource, globalName = 'rspackChunk') {
  vm.runInNewContext(
    `(()=>{var a,o,n={},s={
      10(){throw new Error('módulo executado')},
      11(e,t,r){throw new Error('módulo executado');${moduleSource}}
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

module.exports = { createSpotifyPage, response, domRow, loadBundlerRuntime, PATHFINDER_URL };
