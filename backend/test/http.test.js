// Kiểm thử helper HTTP dùng chung: timeout gộp signal huỷ, IP client sau reverse proxy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIp, withTimeout } from '../lib/http.js';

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
