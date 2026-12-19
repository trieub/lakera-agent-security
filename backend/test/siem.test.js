// Kiểm thử tích hợp SIEM Elasticsearch: ECS document, bulk NDJSON, làm sạch dữ liệu nhạy cảm, probe cluster.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  emitSiemEvent,
  flushSiemQueue,
  probeSiem,
  recentSiemEvents,
  resetSiemState,
  siemStats,
} from '../lib/observability/siem.js';

const ENV_KEYS = [
  'SIEM_ENABLED',
  'ELASTICSEARCH_URL',
  'ELASTICSEARCH_PUBLIC_URL',
  'KIBANA_PUBLIC_URL',
  'SIEM_INDEX',
  'SIEM_SERVICE_NAME',
  'SIEM_TIMEOUT_MS',
];

function startMock(handler) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => handler(req, res, Buffer.concat(chunks).toString('utf8')));
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

const savedEnv = {};
beforeEach(() => {
  for (const k of ENV_KEYS) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  resetSiemState();
});
afterEach(() => {
  resetSiemState();
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

test('SIEM tắt khi chưa cấu hình ELASTICSEARCH_URL: vẫn có ring buffer, không gửi mạng', async () => {
  emitSiemEvent({ action: 'test_event', category: ['web'], outcome: 'success', fields: { ok: true } });
  assert.equal(recentSiemEvents().length, 1);
  assert.equal(recentSiemEvents()[0].action, 'test_event');
  const status = await probeSiem();
  assert.equal(status.enabled, false);
  assert.equal(status.online, false);
  assert.match(status.error, /SIEM đang tắt/);
  const result = await flushSiemQueue();
  assert.equal(result.sent, 0);
});

test('SIEM gửi bulk NDJSON tới Elasticsearch, tạo ECS event và loại bỏ nội dung/key nhạy cảm', async () => {
  const calls = [];
  const es = await startMock((req, res, body) => {
    if (req.method === 'POST' && req.url.startsWith('/_bulk')) {
      calls.push({ url: req.url, headers: req.headers, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ took: 1, errors: false, items: [] }));
      return;
    }
    if (req.method === 'GET' && req.url === '/_cluster/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ cluster_name: 'bank-es', status: 'green', number_of_nodes: 1 }));
      return;
    }
    res.writeHead(404).end();
  });
  try {
    process.env.SIEM_ENABLED = 'true';
    process.env.ELASTICSEARCH_URL = es.url;
    process.env.KIBANA_PUBLIC_URL = 'http://localhost:5601';
    process.env.SIEM_INDEX = 'bank-security-test';
    process.env.SIEM_SERVICE_NAME = 'bank-backend-test';

    const summary = emitSiemEvent({
      action: 'guardrail_input_blocked',
      category: ['intrusion_detection', 'web'],
      outcome: 'failure',
      severity: 8,
      message: 'Guardrail input blocked',
      userId: 'C006',
      sessionId: 'conv-123',
      requestId: 'req-123',
      sourceIp: '127.0.0.1',
      fields: {
        guardrail: { blocked: true, detectors: ['prompt_attack'], content: 'SECRET MESSAGE', apiKey: 'sk-secret-key' },
        messages: [{ role: 'user', content: 'secret' }],
        safe: 'ok',
      },
    });
    assert.equal(summary.fields.guardrail.content, undefined);
    assert.equal(summary.fields.guardrail.apiKey, undefined);
    assert.equal(summary.fields.guardrail.detectors[0], 'prompt_attack');

    const flush = await flushSiemQueue();
    assert.equal(flush.sent, 1);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /^\/_bulk/);
    assert.match(calls[0].headers['content-type'], /application\/x-ndjson/);
    const lines = calls[0].body
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    assert.equal(lines.length, 2);
    assert.equal(lines[0].index._index.startsWith('bank-security-test-'), true);
    const doc = lines[1];
    assert.equal(doc.event.kind, 'event');
    assert.equal(doc.event.action, 'guardrail_input_blocked');
    assert.equal(doc.event.outcome, 'failure');
    assert.equal(doc.event.severity, 8);
    assert.equal(doc.log.level, 'error');
    assert.equal(doc.service.name, 'bank-backend-test');
    assert.equal(doc.user.id, 'C006');
    assert.equal(doc.session.id, 'conv-123');
    assert.equal(doc.trace.id, 'req-123');
    assert.equal(doc.blue.guardrail.blocked, true);
    assert.equal(doc.blue.safe, 'ok');
    assert.ok(!calls[0].body.includes('SECRET MESSAGE'));
    assert.ok(!calls[0].body.includes('sk-secret-key'));
    assert.ok(!calls[0].body.includes('"messages"'));

    assert.equal(siemStats().sent, 1);
    assert.equal(siemStats().failed, 0);
    assert.equal(recentSiemEvents()[0].action, 'guardrail_input_blocked');
    assert.ok(!JSON.stringify(recentSiemEvents()).includes('sk-secret-key'));

    const status = await probeSiem();
    assert.equal(status.enabled, true);
    assert.equal(status.online, true);
    assert.equal(status.clusterName, 'bank-es');
    assert.equal(status.clusterStatus, 'green');
    assert.equal(status.kibanaUrl, 'http://localhost:5601');
    assert.equal(status.url, es.url);
    assert.ok(status.latencyMs >= 0);
  } finally {
    await es.close();
  }
});

test('SIEM lỗi Elasticsearch: không ném lỗi, ghi thống kê failed rõ ràng', async () => {
  const es = await startMock((req, res) => {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { reason: 'disk full' } }));
  });
  try {
    process.env.SIEM_ENABLED = 'true';
    process.env.ELASTICSEARCH_URL = es.url;
    process.env.SIEM_TIMEOUT_MS = '800';
    emitSiemEvent({ action: 'test_error', outcome: 'failure', severity: 7 });
    const result = await flushSiemQueue();
    assert.equal(result.failed, 1);
    assert.equal(siemStats().failed, 1);
    assert.match(siemStats().lastError, /500/);
    const status = await probeSiem();
    assert.equal(status.online, false);
    assert.match(status.error, /500/);
  } finally {
    await es.close();
  }
});

test('SIEM retry: Elasticsearch chưa sẵn sàng (503) thì giữ sự kiện và gửi lại khi ES hoạt động', async () => {
  let calls = 0;
  const bodies = [];
  const es = await startMock((req, res, raw) => {
    calls += 1;
    if (calls === 1) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { reason: 'starting' } }));
      return;
    }
    bodies.push(raw);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ errors: false, items: [] }));
  });
  try {
    process.env.SIEM_ENABLED = 'true';
    process.env.ELASTICSEARCH_URL = es.url;
    process.env.SIEM_TIMEOUT_MS = '800';
    emitSiemEvent({ action: 'early_event', outcome: 'success', severity: 2 });
    const first = await flushSiemQueue();
    assert.equal(first.failed, 1);
    assert.equal(siemStats().queued, 1, 'sự kiện được giữ lại để gửi lại');
    const second = await flushSiemQueue();
    assert.equal(second.sent, 1);
    assert.equal(siemStats().queued, 0);
    assert.equal(siemStats().dropped, 0);
    assert.match(bodies[0], /early_event/);
  } finally {
    await es.close();
  }
});

test('SIEM: lỗi từng item (mapping) không gửi lại vô hạn mà ghi nhận dropped', async () => {
  const es = await startMock((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ errors: true, items: [{ index: { status: 400 } }] }));
  });
  try {
    process.env.SIEM_ENABLED = 'true';
    process.env.ELASTICSEARCH_URL = es.url;
    emitSiemEvent({ action: 'bad_doc', outcome: 'failure', severity: 5 });
    const r = await flushSiemQueue();
    assert.equal(r.failed, 1);
    assert.equal(siemStats().queued, 0);
    assert.equal(siemStats().dropped, 1);
  } finally {
    await es.close();
  }
});
