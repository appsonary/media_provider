// tests/setup.js — Loader TypeScript (@babel/core) e guarda de rede para a suíte isolada do media_provider
const fs = require('fs');
const babel = require('@babel/core');

require.extensions['.ts'] = function loadTs(mod, filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const transformed = babel.transformSync(source, {
    filename,
    babelrc: false,
    configFile: false,
    presets: [
      ['@babel/preset-env', { modules: 'commonjs', targets: { node: 'current' } }],
      '@babel/preset-typescript',
    ],
  });
  mod._compile(transformed.code, filename);
};

// Fail fast em chamadas de rede não mockadas
global.fetch = function blockedTestFetch(url) {
  return Promise.reject(new Error(`[test] Unmocked fetch blocked: ${String(url)}`));
};
