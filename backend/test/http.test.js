// Kiểm thử helper HTTP dùng chung: timeout gộp signal huỷ, IP client sau reverse proxy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { clientIp, requestUrl, withTimeout } from '../lib/http.js';

test('withTimeout: timeout riêng + signal của caller, clear() không cắt signal caller', async () => {
  const t = withTimeout(undefined, 30);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(t.signal.aborted, true);
  assert.equal(t.timedOut(), true);

  const caller = new AbortController();
  const linked = withTimeout(caller.signal, 1000);
  linked.clear();
  assert.equal(linked.signal.aborted, false);
  caller.abort();
  assert.equal(linked.signal.aborted, true, 'client huỷ vẫn lan tới request/stream đang đọc');
  assert.equal(linked.timedOut(), false);

  const none = withTimeout(caller.signal, 0);
  assert.equal(none.signal, caller.signal);
});

test('requestUrl: a malformed request target becomes an unknown path instead of stopping the process', () => {
  assert.equal(requestUrl({ url: '/api/ping?x=1' }).pathname, '/api/ping');
  for (const url of ['//', '///', 'http://', undefined]) assert.ok(requestUrl({ url }) instanceof URL, String(url));
  assert.equal(requestUrl({ url: '//' }).pathname, '/');
  // Every server parses the target before its try/catch, so none may call `new URL` on it directly.
  for (const file of ['../server.js', '../agent.js', '../rag.js', '../lib/internal.js', '../../mcp/server.js']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(source, /const url = requestUrl\(req\);/, file);
    assert.doesNotMatch(source, /new URL\(req\.url/, file);
  }
});

test('clientIp: chỉ tin X-Real-IP khi TRUST_PROXY=true', () => {
  const req = { headers: { 'x-real-ip': '203.0.113.7' }, socket: { remoteAddress: '::ffff:172.18.0.5' } };
  const saved = process.env.TRUST_PROXY;
  try {
    delete process.env.TRUST_PROXY;
    assert.equal(clientIp(req), '172.18.0.5');
    process.env.TRUST_PROXY = 'true';
    assert.equal(clientIp(req), '203.0.113.7');
    assert.equal(clientIp({ headers: {}, socket: { remoteAddress: '10.0.0.1' } }), '10.0.0.1');
  } finally {
    if (saved === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = saved;
  }
});

test('handleShutdown: a request that never ends does not stop the last delivery', async () => {
  const script = `
    import http from 'node:http';
    import { handleShutdown } from ${JSON.stringify(new URL('../lib/http.js', import.meta.url).href)};
    const server = http.createServer((req, res) => res.write('open'));
    handleShutdown(server, { graceMs: 3300, onClose: () => console.log('delivered') });
    server.listen(0, '127.0.0.1', () => console.log('port=' + server.address().port));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  while (!output.includes('port=')) await once(child.stdout, 'data');
  const response = await fetch(`http://127.0.0.1:${/port=(\d+)/.exec(output)[1]}`);
  child.kill('SIGTERM');
  await Promise.all([once(child, 'close'), assert.rejects(response.text())]);
  assert.match(output, /delivered/);
});
