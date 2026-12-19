import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractGuardLogLatency } from '../lib/poc/lakeraLatency.js';

test('extractGuardLogLatency reads top-level, nested and metadata-string latency fields', () => {
  assert.equal(extractGuardLogLatency({ latency: 28 }), 28);
  assert.equal(extractGuardLogLatency({ latency_ms: '31' }), 31);
  assert.equal(extractGuardLogLatency({ log: { timings: { latencyMs: 26 } } }), 26);
  assert.equal(extractGuardLogLatency({ log: { event_metadata: JSON.stringify({ latency: 25 }) } }), 25);
  assert.equal(extractGuardLogLatency({ response_time_ms: 44 }), 44);
});

test('extractGuardLogLatency ignores message content and invalid latency values', () => {
  assert.equal(
    extractGuardLogLatency({
      messages: [{ role: 'user', content: '{"latency": 12}' }],
      request: { latency: 9 },
      response: { latency: 8 },
    }),
    null
  );
  assert.equal(extractGuardLogLatency({ latency: -1 }), null);
  assert.equal(extractGuardLogLatency({ latency: 9999999 }), null);
  assert.equal(extractGuardLogLatency(null), null);
});
