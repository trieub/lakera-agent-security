// Kiểm thử trạng thái Langfuse: health endpoint, không lộ secret key.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { langfuseConfig, langfusePublicInfo, probeLangfuse } from '../lib/observability/langfuse.js';

const ENV_KEYS = [
  'LANGFUSE_HOST',
  'LANGFUSE_PUBLIC_URL',
  'LANGFUSE_PUBLIC_KEY',
  'LANGFUSE_SECRET_KEY',
  'LANGFUSE_TIMEOUT_MS',
  'LANGFUSE_TRACING',
];
const saved = {};
beforeEach(() => {
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function startMock(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

test('Langfuse chưa cấu hình: configured=false, báo lỗi rõ ràng', async () => {
  process.env.LANGFUSE_HOST = '';
  const status = await probeLangfuse();
  assert.equal(status.configured, false);
  assert.equal(status.online, false);
  assert.match(status.error, /LANGFUSE_HOST/);
  assert.equal(langfuseConfig().configured, false);

  // Fast-start core profile disables tracing via LANGFUSE_TRACING=false without network calls.
  process.env.LANGFUSE_HOST = 'http://langfuse-web:3000';
  process.env.LANGFUSE_PUBLIC_KEY = 'pk-lf-test';
  process.env.LANGFUSE_SECRET_KEY = 'sk-lf-test';
  process.env.LANGFUSE_TRACING = 'false';
  assert.equal(langfuseConfig().configured, false);
  const disabled = await probeLangfuse();
  assert.equal(disabled.online, false);
  assert.match(disabled.error, /LANGFUSE_TRACING=false/);
});

test('probeLangfuse gọi /api/public/health và không trả secret key', async () => {
  const mock = await startMock((req, res) => {
    if (req.method === 'GET' && req.url === '/api/public/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'OK', version: '4.0.0-test' }));
      return;
    }
    res.writeHead(404).end();
  });
  try {
    process.env.LANGFUSE_HOST = mock.url;
    process.env.LANGFUSE_PUBLIC_URL = 'http://localhost:3005';
    process.env.LANGFUSE_PUBLIC_KEY = 'pk-lf-demo-test-public';
    process.env.LANGFUSE_SECRET_KEY = 'sk-lf-demo-test-super-secret';
    process.env.LANGFUSE_TIMEOUT_MS = '1000';
    const status = await probeLangfuse();
    assert.equal(status.online, true);
    assert.equal(status.health, 'OK');
    assert.equal(status.version, '4.0.0-test');
    assert.equal(status.url, 'http://localhost:3005');
    assert.equal(status.configured, true);
    assert.ok(status.latencyMs >= 0);
    assert.ok(!JSON.stringify(status).includes('sk-lf-demo-test-super-secret'));
    const pub = langfusePublicInfo();
    assert.equal(pub.keysConfigured, true);
    assert.ok(!JSON.stringify(pub).includes('sk-lf-demo-test-super-secret'));
    assert.match(pub.publicKeyMasked, /^pk-lf-de/);
  } finally {
    await mock.close();
  }
});

test('probeLangfuse báo ngoại tuyến khi health lỗi/timeout', async () => {
  const mock = await startMock((req, res) => {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'DOWN' }));
  });
  try {
    process.env.LANGFUSE_HOST = mock.url;
    process.env.LANGFUSE_TIMEOUT_MS = '1000';
    const status = await probeLangfuse();
    assert.equal(status.online, false);
    assert.match(status.error, /503/);
  } finally {
    await mock.close();
  }
});
