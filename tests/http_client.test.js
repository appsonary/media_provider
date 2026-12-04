// tests/http_client.test.js
const test = require('node:test');
const assert = require('node:assert');
const { createHttpClient, setHttpNetworkSampleReporter } = require('../src/infra/httpClient');

test('HttpClient: aborts on timeout and notifies network sample reporter', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const originalFetch = global.fetch;
  const samples = [];
  setHttpNetworkSampleReporter((sample) => samples.push(sample));

  global.fetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  try {
    const client = createHttpClient(25);
    const rejectionCheck = assert.rejects(() => client.fetch('https://example.test/timeout'), {
      name: 'AbortError',
    });
    t.mock.timers.tick(25);
    await rejectionCheck;
    assert.strictEqual(samples.length, 1);
    assert.strictEqual(samples[0].timedOut, true);
    assert.strictEqual(samples[0].networkError, false);
  } finally {
    setHttpNetworkSampleReporter(null);
    t.mock.timers.reset();
    global.fetch = originalFetch;
  }
});
