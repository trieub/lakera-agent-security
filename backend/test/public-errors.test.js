import test from 'node:test';
import assert from 'node:assert/strict';
import { publicDiagnostic, publicDocumentError, publicObservability, publicPayload } from '../lib/publicErrors.js';

const INFRA = /ai-gateway|rag-service|10\.0\.0|:4000|API_KEY|https?:/;

test('publicDiagnostic maps raw upstream errors to a fixed vocabulary', () => {
  for (const [raw, expected] of [
    ['Chưa cấu hình AI_GATEWAY_API_KEY (virtual key LiteLLM) cho backend.', 'Chưa cấu hình'],
    ['Langfuse tracing đang tắt (LANGFUSE_TRACING=false).', 'Đang tắt'],
    ['SIEM đang tắt hoặc chưa cấu hình ELASTICSEARCH_URL.', 'Đang tắt'],
    ['AI Gateway từ chối xác thực (401). Kiểm tra LITELLM_MASTER_KEY.', 'Từ chối xác thực (401)'],
    ['AI Gateway tạm thời lỗi (502): connect http://ai-gateway:4000', 'Lỗi dịch vụ (502)'],
    ['Không kết nối được AI Gateway tại http://ai-gateway:4000 (ECONNREFUSED).', 'Không kết nối được'],
    ['AI Gateway trả về stream rỗng', 'Phản hồi rỗng'],
    ['some unexpected secret text', 'Không kết nối được'],
  ]) {
    assert.equal(publicDiagnostic(raw), expected);
  }
  assert.equal(publicDiagnostic(null), null);
});

test('publicPayload strips nested addresses, raw errors and env names but keeps model names and timestamps', () => {
  const result = publicPayload({
    url: 'http://ai-gateway:4000',
    models: ['ollama/gpt-oss:20b'],
    ts: '2026-12-20T10:30:00.000Z',
    mcp: { servers: [{ name: 'bank', url: 'http://mcp:8100' }] },
    events: [
      { message: 'lỗi tools/list: http://ai-gateway:4000/mcp 10.0.0.4:4000 AI_GATEWAY_API_KEY', error: 'x 10.0.0.4' },
    ],
  });
  assert.doesNotMatch(JSON.stringify(result), INFRA);
  assert.deepEqual(result.models, ['ollama/gpt-oss:20b']);
  assert.equal(result.ts, '2026-12-20T10:30:00.000Z');
  assert.deepEqual(result.mcp.servers, [{ name: 'bank' }]);
});

test('publicObservability keeps dashboard links only when a browser can open them', () => {
  const status = (url, kibanaUrl) => publicObservability({ langfuse: { url }, siem: { kibanaUrl } });
  const open = status('http://localhost:3005', 'https://kibana.example.com');
  assert.equal(open.langfuse.url, 'http://localhost:3005');
  assert.equal(open.siem.kibanaUrl, 'https://kibana.example.com');
  const internal = status('http://langfuse-web:3000', 'http://kibana.ns.svc:5601');
  assert.equal(internal.langfuse.url, undefined);
  assert.equal(internal.siem.kibanaUrl, null);
});

test('publicDocumentError keeps actionable 4xx messages and hides internal failures', () => {
  assert.equal(publicDocumentError('Tệp quá lớn', 413), 'Tệp quá lớn');
  for (const status of [500, 502, undefined]) {
    assert.doesNotMatch(publicDocumentError('fetch http://rag-service:8301 failed', status), INFRA);
  }
});
