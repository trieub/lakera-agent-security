// Kiểm thử staff-api: healthcheck không cần key nhưng mọi API dữ liệu vẫn yêu cầu X-Staff-Key.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { startStaffServer } from '../lib/internal.js';

const KEY = 'staff-test-key-1234567890';
let server;
let url;

before(async () => {
  delete process.env.ELASTICSEARCH_URL;
  server = startStaffServer({ port: 0, apiKey: KEY });
  await new Promise((r) => server.once('listening', r));
  url = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((r) => server.close(r)));

test('staff-api: /healthz không cần key và không trả dữ liệu', async () => {
  const r = await fetch(`${url}/healthz`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
});

test('staff-api: API nội bộ vẫn bắt buộc X-Staff-Key', async () => {
  const denied = await fetch(`${url}/internal/notes`);
  assert.equal(denied.status, 401);
  const ok = await fetch(`${url}/internal/notes`, { headers: { 'X-Staff-Key': KEY } });
  assert.equal(ok.status, 200);
  assert.ok(Array.isArray(await ok.json()));
});

test('staff-api: a malformed request target does not stop the server', async () => {
  const answer = await new Promise((resolve, reject) => {
    const socket = net.connect(server.address().port, '127.0.0.1', () =>
      socket.write('GET // HTTP/1.1\r\nHost: staff\r\nConnection: close\r\n\r\n')
    );
    let text = '';
    socket.on('data', (chunk) => (text += chunk));
    socket.on('close', () => resolve(text));
    socket.on('error', reject);
  });
  assert.match(answer, /^HTTP\/1\.1 401/);
  assert.equal((await fetch(`${url}/healthz`)).status, 200);
});

test('staff-api: body JSON lỗi trả 400 rõ ràng', async () => {
  const r = await fetch(`${url}/internal/notes`, {
    method: 'POST',
    headers: { 'X-Staff-Key': KEY, 'Content-Type': 'application/json' },
    body: '{not json',
  });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /JSON không hợp lệ/);
});
