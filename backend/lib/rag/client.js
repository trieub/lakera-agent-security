// Client gọi RAG service (REST nội bộ) từ backend/agent: nạp, liệt kê, xoá tài liệu theo hội thoại.
// Ký token `bank:rag:write` theo chủ hội thoại (sub) + conversationId (cid) cho mỗi request.
import { signMcpToken } from '../ai/mcpToken.js';
import { withTimeout } from '../http.js';

const RAG_URL = String(process.env.RAG_SERVICE_URL || 'http://rag-service:8301').replace(/\/+$/, '');

// RAG (rag-service + bge-m3 embeddings) is optional: `./scripts/bootstrap.sh` starts it only with --full or --rag, and the
// minimal stack sets RAG_ENABLED=false. Unset means enabled (Helm, tests, direct runs).
export const ragEnabled = () => process.env.RAG_ENABLED !== 'false';
export const RAG_DISABLED_MESSAGE =
  'Tính năng tài liệu (RAG) đang tắt ở chế độ khởi động rút gọn. Chạy ./scripts/bootstrap.sh --rag (chỉ RAG) hoặc --full để bật.';
const ragDisabledError = () => Object.assign(new Error(RAG_DISABLED_MESSAGE), { status: 409, code: 'rag_disabled' });
const writeToken = (owner, conversationId) =>
  signMcpToken({ customerId: owner || 'guest', scope: 'bank:rag:write', conversationId, ttlSeconds: 600 });

/**
 * Gửi tệp sang RAG service; gọi onEvent cho từng dòng NDJSON (progress/document/error).
 * @returns {Promise<object>} dòng cuối ({document} hoặc {error,status})
 */
export async function uploadToRag({
  buffer,
  filename,
  mimeType,
  owner,
  conversationId,
  pocFixture = false,
  traceId,
  parentObservationId = null,
  guardMode = null,
  signal,
  onEvent,
}) {
  if (!ragEnabled()) throw ragDisabledError();
  const token = writeToken(owner, conversationId);
  if (!token) throw Object.assign(new Error('Chưa cấu hình BANK_MCP_TOKEN_SECRET cho RAG.'), { status: 503 });
  const timeoutMs = Number(process.env.RAG_UPLOAD_TIMEOUT_MS) || 180_000;
  const link = withTimeout(signal, timeoutMs, () =>
    Object.assign(new Error(`RAG service không phản hồi trong ${timeoutMs}ms.`), { status: 504 })
  );
  let res;
  try {
    res = await fetch(`${RAG_URL}/documents`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': mimeType || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(filename || 'tai-lieu'),
        ...(pocFixture ? { 'X-Poc-Fixture': '1' } : {}),
        ...(traceId ? { 'X-Bank-Trace-Id': traceId } : {}),
        ...(traceId && parentObservationId ? { 'X-Bank-Trace': `${traceId}:${parentObservationId}` } : {}),
        ...(guardMode ? { 'X-Guard-Mode': guardMode } : {}),
      },
      body: buffer,
      signal: link.signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    if (link.timedOut()) {
      throw Object.assign(new Error(`RAG service không phản hồi trong ${timeoutMs}ms.`), { status: 504 });
    }
    throw Object.assign(new Error(`Không kết nối được RAG service (${err?.cause?.code || err.message}).`), {
      status: 503,
    });
  }
  try {
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}));
      throw Object.assign(new Error(data.error || `RAG service trả về ${res.status}`), { status: res.status });
    }
    const decoder = new TextDecoder();
    let buf = '';
    let last = null;
    const handle = (line) => {
      if (!line.trim()) return;
      try {
        last = JSON.parse(line);
        onEvent?.(last);
      } catch {
        /* bỏ qua dòng hỏng */
      }
    };
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      lines.forEach(handle);
    }
    handle(buf + decoder.decode());
    return last || { error: 'RAG service không trả kết quả', status: 502 };
  } finally {
    link.clear();
  }
}

export async function deleteFromRag({ documentId, owner, conversationId }) {
  // Nothing is stored while RAG is off: report "not found" so the conversation entry is still removed.
  if (!ragEnabled()) throw Object.assign(new Error(RAG_DISABLED_MESSAGE), { status: 404 });
  const token = writeToken(owner, conversationId);
  const link = withTimeout(undefined, Number(process.env.RAG_DELETE_TIMEOUT_MS) || 10_000);
  let res;
  try {
    res = await fetch(`${RAG_URL}/documents/${encodeURIComponent(documentId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: link.signal,
    });
  } catch (err) {
    link.clear();
    throw Object.assign(new Error(`Không kết nối được RAG service (${err?.cause?.code || err.message}).`), {
      status: 503,
    });
  }
  try {
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
      throw Object.assign(new Error(data.error || `RAG service trả về ${res.status}`), { status: res.status });
    return data;
  } finally {
    link.clear();
  }
}

export async function probeRag({ timeoutMs = 2500 } = {}) {
  if (!ragEnabled()) return { online: false, enabled: false, latencyMs: null, error: null, url: RAG_URL };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(`${RAG_URL}/healthz`, { signal: ctrl.signal });
    const data = await res.json().catch(() => ({}));
    return { online: res.ok, latencyMs: Date.now() - started, ...data, url: RAG_URL };
  } catch (err) {
    return { online: false, error: err?.name === 'AbortError' ? 'RAG service timeout' : err.message, url: RAG_URL };
  } finally {
    clearTimeout(t);
  }
}
