// Kiểm thử tích hợp SIEM Elasticsearch: ECS document, bulk NDJSON, làm sạch dữ liệu nhạy cảm, probe cluster.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearGatewayEvents,
  gatewayStats,
  recordGatewayEvent,
  recentGatewayEvents,
  restoreGatewayEvents,
} from '../lib/ai/gatewayEvents.js';
import {
  clearRecentSiemEvents,
  drainSiemQueue,
  emitSiemEvent,
  flushSiemQueue,
  loadSiemHistory,
  probeSiem,
  recentSiemEvents,
  resetSiemState,
  siemStats,
} from '../lib/observability/siem.js';
import { sleep, startMock } from './helpers/server.js';

const ENV_KEYS = [
  'SIEM_ENABLED',
  'ELASTICSEARCH_URL',
  'ELASTICSEARCH_PUBLIC_URL',
  'KIBANA_PUBLIC_URL',
  'SIEM_INDEX',
  'SIEM_SERVICE_NAME',
  'SIEM_TIMEOUT_MS',
];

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
  const es = await startMock((req, res, _json, body) => {
    if (req.method === 'POST' && req.url.startsWith('/_bulk')) {
      calls.push({ url: req.url, headers: req.headers, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ took: 1, errors: false, items: [] }));
      return;
    }
    if (req.method === 'GET' && req.url === '/_cluster/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ cluster_name: 'demo-es', status: 'green', number_of_nodes: 1 }));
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
    assert.equal(doc.bank.guardrail.blocked, true);
    assert.equal(doc.bank.safe, 'ok');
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
    assert.equal(status.clusterName, 'demo-es');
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
  const es = await startMock((req, res, _json, raw) => {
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

test('SIEM: a failed early flush waits for its backoff, not for the timer of the event', async () => {
  let calls = 0;
  const es = await startMock((_req, res) => {
    calls += 1;
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  try {
    process.env.SIEM_ENABLED = 'true';
    process.env.ELASTICSEARCH_URL = es.url;
    emitSiemEvent({ action: 'early_event' }); // sets a timer of 250 ms
    await flushSiemQueue();
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(calls, 1, 'the first retry comes after 1 second');
    assert.equal(siemStats().queued, 1);
  } finally {
    await es.close();
  }
});

/** Runs `run` with a bulk endpoint; `answer(call)` gives the HTTP status and body, `sent` the action lines and events. */
async function withBulk(answer, run) {
  const sent = [];
  const es = await startMock(async (_req, res, _json, raw) => {
    const lines = raw
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    sent.push(lines);
    const { status = 200, body = { errors: false } } = (await answer(sent.length)) ?? {};
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  Object.assign(process.env, { SIEM_ENABLED: 'true', ELASTICSEARCH_URL: es.url });
  try {
    await run(sent);
  } finally {
    await es.close();
  }
}

test('SIEM: a retried event keeps its ID and the index of its day, so it is stored once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T23:59:59.500Z') });
  await withBulk(
    (call) => (call === 1 ? { status: 503 } : undefined),
    async (sent) => {
      emitSiemEvent({ action: 'late_event' });
      await flushSiemQueue();
      t.mock.timers.setTime(Date.parse('2026-12-24T00:00:01.000Z'));
      await flushSiemQueue();
      const [first, second] = sent.map(([action]) => action.index);
      assert.ok(first._id);
      assert.deepEqual(second, first);
      assert.equal(first._index, 'bank-security-2026.12.23');
    }
  );
});

test('SIEM: an answer that is not JSON is not counted as delivered', async () => {
  await withBulk(
    (call) => (call === 1 ? { body: '<html>proxy</html>' } : undefined),
    async () => {
      emitSiemEvent({ action: 'kept' });
      assert.deepEqual(await flushSiemQueue(), { sent: 0, failed: 1 });
      assert.equal(siemStats().queued, 1);
      assert.doesNotMatch(siemStats().lastError, /proxy/);
      assert.deepEqual(await flushSiemQueue(), { sent: 1, failed: 0 });
    }
  );
});

test('SIEM: events survive a restart of Elasticsearch that takes longer than a few retries', async () => {
  await withBulk(
    (call) => (call <= 8 ? { status: 503 } : undefined),
    async () => {
      emitSiemEvent({ action: 'during_restart' });
      for (let attempt = 0; attempt < 8; attempt += 1) await flushSiemQueue();
      assert.deepEqual([siemStats().queued, siemStats().dropped], [1, 0]);
      assert.deepEqual(await flushSiemQueue(), { sent: 1, failed: 0 });
    }
  );
});

test('SIEM: a rejected event after an outage does not keep the next events waiting', async () => {
  const answers = [{ status: 503 }, { body: { errors: true, items: [{ index: { status: 400 } }] } }];
  await withBulk(
    (call) => answers[call - 1],
    async (sent) => {
      emitSiemEvent({ action: 'bad_mapping' });
      await flushSiemQueue();
      await flushSiemQueue();
      emitSiemEvent({ action: 'next' });
      await sleep(600);
      assert.equal(sent.length, 3, 'sent after 250 ms, not after the backoff of the outage');
    }
  );
});

test('SIEM: shutdown also delivers the events that arrived during a running request', async () => {
  await withBulk(
    (call) => (call === 1 ? sleep(100) : undefined),
    async (sent) => {
      emitSiemEvent({ action: 'first' });
      const running = flushSiemQueue();
      emitSiemEvent({ action: 'last_words' });
      await drainSiemQueue();
      await running;
      assert.deepEqual(
        sent.map(([, doc]) => doc.event.action),
        ['first', 'last_words']
      );
      assert.equal(siemStats().queued, 0);
    }
  );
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

test('SIEM: only the rejected items of a bulk request are lost; stored ones are not sent twice', async () => {
  const bodies = [];
  const es = await startMock((req, res, _json, body) => {
    bodies.push(body);
    const first = bodies.length === 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        errors: first,
        items: (first ? [201, 400, 429] : [201]).map((status) => ({ index: { status } })),
      })
    );
  });
  try {
    process.env.SIEM_ENABLED = 'true';
    process.env.ELASTICSEARCH_URL = es.url;
    for (const action of ['stored', 'bad_mapping', 'busy']) emitSiemEvent({ action, outcome: 'success', severity: 2 });
    assert.deepEqual(await flushSiemQueue(), { sent: 1, failed: 2 });
    const { sent, dropped, queued } = siemStats();
    assert.deepEqual({ sent, dropped, queued }, { sent: 1, dropped: 1, queued: 1 });
    assert.deepEqual(await flushSiemQueue(), { sent: 1, failed: 0 });
    assert.match(bodies[1], /"busy"/);
    assert.doesNotMatch(bodies[1], /"stored"|"bad_mapping"/);
  } finally {
    await es.close();
  }
});

test('A gateway call without an HTTP status is recorded without one, not as status 0', () => {
  try {
    const event = recordGatewayEvent({
      model: 'm',
      status: 'error',
      httpStatus: null,
      totalTokens: undefined,
      round: 1,
    });
    assert.deepEqual([event.httpStatus, event.totalTokens, event.round], [null, null, 1]);
  } finally {
    clearGatewayEvents();
  }
});

const storedEvent = (action, minute, extra = {}) => ({
  _source: {
    '@timestamp': `2026-12-20T13:${minute}:00.000Z`,
    event: { action, outcome: 'success', severity: 2, module: 'bank-backend' },
    log: { level: 'info' },
    message: `${action} message`,
    user: { id: 'guest' },
    trace: { id: 'trace-1' },
    ...extra,
  },
});
const storedCall = (minute, status = 'ok') =>
  storedEvent('llm_gateway_call', minute, {
    bank: {
      gateway: {
        request_id: `req-${minute}`,
        model: 'bank-chat/gpt-oss:20b',
        round: 1,
        status,
        latency_ms: 6285,
        total_tokens: 1526,
      },
    },
  });

async function withHistory(respond, run) {
  const queries = [];
  const es = await startMock((req, res, _json, body) => {
    queries.push({ url: req.url, body: JSON.parse(body) });
    const { status = 200, hits = [] } = respond(queries.length);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ hits: { hits } }));
  });
  Object.assign(process.env, { SIEM_ENABLED: 'true', ELASTICSEARCH_URL: es.url, SIEM_SERVICE_NAME: 'bank-backend' });
  clearGatewayEvents();
  try {
    await run(queries);
  } finally {
    clearGatewayEvents();
    await es.close();
  }
}

test('sau khi khởi động lại: nạp lại sự kiện SIEM và lượt gọi AI Gateway từ Elasticsearch, một lần', async () => {
  const hits = [storedCall('50'), storedEvent('guardrail_input_blocked', '49'), storedCall('48', 'error')];
  await withHistory(
    () => ({ hits }),
    async (queries) => {
      emitSiemEvent({ action: 'demo_login' });
      restoreGatewayEvents(await loadSiemHistory());
      assert.deepEqual(
        recentSiemEvents().map((e) => e.action),
        ['demo_login', 'llm_gateway_call', 'guardrail_input_blocked', 'llm_gateway_call']
      );
      const [latest, failed] = recentGatewayEvents();
      assert.equal(latest.ts, '2026-12-20T13:50:00.000Z');
      assert.equal(latest.model, 'bank-chat/gpt-oss:20b');
      assert.equal(latest.latencyMs, 6285);
      assert.equal(latest.totalTokens, 1526);
      assert.equal(latest.customerId, null);
      assert.equal(failed.status, 'error');
      assert.deepEqual(
        [gatewayStats().requests, gatewayStats().errors, gatewayStats().lastAt],
        [2, 1, '2026-12-20T13:50:00.000Z']
      );
      assert.deepEqual(await loadSiemHistory(), []);
      assert.equal(queries.length, 1);
      // Staff audit shares the index: the query must be limited to this service.
      assert.deepEqual(queries[0].body.query.bool.filter[0], { term: { 'event.module': 'bank-backend' } });
      assert.match(queries[0].url, /^\/bank-security-\*\/_search/);
    }
  );
});

test('lịch sử SIEM không vượt qua lần khôi phục mặc định và không quay lại sau khi bị xoá', async () => {
  const hits = [storedCall('50'), storedEvent('factory_reset', '45'), storedCall('40')];
  await withHistory(
    () => ({ hits }),
    async (queries) => {
      const history = await loadSiemHistory();
      assert.deepEqual(
        history.map((e) => e.action),
        ['llm_gateway_call', 'factory_reset']
      );
      clearRecentSiemEvents();
      assert.deepEqual(await loadSiemHistory(), []);
      assert.deepEqual(recentSiemEvents(), []);
      assert.equal(queries.length, 1);
    }
  );
});

test('a reset while the history is loading keeps the list empty, also when that load fails', async () => {
  for (const status of [200, 503]) {
    resetSiemState();
    await withHistory(
      () => ({ status, hits: [storedCall('50')] }),
      async (queries) => {
        const loading = loadSiemHistory();
        clearRecentSiemEvents();
        assert.deepEqual(await loading, []);
        assert.deepEqual(await loadSiemHistory(), []);
        assert.deepEqual(recentSiemEvents(), []);
        assert.equal(queries.length, 1);
      }
    );
  }
});

test('Elasticsearch chưa sẵn sàng: không lỗi, lần đọc sau thử lại', async () => {
  await withHistory(
    (call) => (call === 1 ? { status: 503 } : { hits: [storedCall('50')] }),
    async () => {
      assert.deepEqual(await loadSiemHistory(), []);
      assert.equal((await loadSiemHistory()).length, 1);
    }
  );
});

test('probe trả tên index thật đang ghi (theo ngày UTC), khớp với index của bulk', async () => {
  let written = null;
  const es = await startMock((req, res, _json, body) => {
    if (req.url.startsWith('/_bulk')) written = JSON.parse(body.split('\n')[0]).index._index;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'green', errors: false }));
  });
  Object.assign(process.env, { SIEM_ENABLED: 'true', ELASTICSEARCH_URL: es.url, SIEM_INDEX: 'bank-security' });
  try {
    emitSiemEvent({ action: 'test_event' });
    await flushSiemQueue();
    const { currentIndex } = await probeSiem();
    assert.match(currentIndex, /^bank-security-\d{4}\.\d{2}\.\d{2}$/);
    assert.equal(currentIndex, written);
  } finally {
    await es.close();
  }
});
