// Tracer Langfuse phía backend — backend "sở hữu" trace của mỗi lượt chat.
//
// Vì sao cần: LiteLLM chỉ log từng lượt gọi model (generation). Một câu hỏi có gọi tool cần 2 lượt gọi model
// (vòng 1: model chọn tool; vòng 2: model đọc kết quả tool rồi trả lời), nên Langfuse chỉ thấy 2 generation rời
// rạc "round-1/round-2", trace input/output là của vòng 1, lượt gọi MCP nằm ở trace riêng, và không thấy bước
// guardrail/tool. Tracer này tạo cây observation đọc được như một pipeline:
//
//   Blue Assistant Chat (agent)            input = tin nhắn khách, output = câu trả lời cuối
//   ├─ guardrail.input (guardrail)        quyết định Lakera đầu vào
//   ├─ Bước 1 · Chọn tool: … (chain)      ← generation của LiteLLM gắn vào qua parent_observation_id
//   ├─ tool.get_… (tool)                  args + kết quả; ← lượt gọi LiteLLM MCP Gateway gắn qua header
//   │   └─ guardrail.tool (guardrail)
//   ├─ Bước 2 · Trả lời khách hàng (chain) ← generation vòng 2
//   └─ guardrail.output (guardrail)
//
// Gửi bằng OTLP/HTTP JSON tới Langfuse v4 (`/api/public/otel/v1/traces`, chế độ events_only): mỗi lượt chat
// gom thành một request khi kết thúc; best-effort (lỗi Langfuse không ảnh hưởng chat).
import { randomBytes } from 'node:crypto';
import { langfuseConfig } from './langfuse.js';

const MAX_FIELD_CHARS = 8000;
const MAX_QUEUE = 50;
const queue = [];
const stats = { exported: 0, failed: 0, lastError: null };
let flushing = null;
let failuresInRow = 0;

export const newSpanId = () => randomBytes(8).toString('hex');
const nowNs = () => BigInt(Date.now()) * 1_000_000n;

export function tracerEnabled() {
  const cfg = langfuseConfig();
  return cfg.configured && process.env.LANGFUSE_TRACING !== 'false';
}

const environment = () => process.env.LANGFUSE_TRACING_ENVIRONMENT || process.env.LANGFUSE_ENVIRONMENT || 'default';

function toText(value) {
  if (value === undefined || value === null) return null;
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  return s.length > MAX_FIELD_CHARS ? `${s.slice(0, MAX_FIELD_CHARS)}…(+${s.length - MAX_FIELD_CHARS} ký tự)` : s;
}

function attr(key, value) {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) {
    return { key, value: { arrayValue: { values: value.map((v) => ({ stringValue: String(v) })) } } };
  }
  if (typeof value === 'boolean') return { key, value: { boolValue: value } };
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number.isInteger(value)
      ? { key, value: { intValue: String(value) } }
      : { key, value: { doubleValue: value } };
  }
  return { key, value: { stringValue: String(value) } };
}

function metadataAttrs(prefix, metadata) {
  if (!metadata || typeof metadata !== 'object') return [];
  return Object.entries(metadata)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => attr(`${prefix}.${k}`, typeof v === 'object' && !Array.isArray(v) ? toText(v) : v));
}

class Span {
  constructor(trace, { id, name, type = 'span', parentId, input, metadata }) {
    this.trace = trace;
    this.id = id || newSpanId();
    this.name = name;
    this.type = type;
    this.parentId = parentId === undefined ? trace.rootId : parentId;
    this.input = input;
    this.metadata = { ...(metadata || {}) };
    this.start = nowNs();
    this.endNs = null;
  }

  // Bắt đầu một span con (vd guardrail.tool nằm trong tool.*).
  child(opts) {
    return this.trace.span({ ...opts, parentId: this.id });
  }

  end({ output, level = 'DEFAULT', statusMessage, metadata, name } = {}) {
    if (this.endNs) return this;
    this.endNs = nowNs();
    if (output !== undefined) this.output = output;
    if (name) this.name = name;
    this.level = level;
    this.statusMessage = statusMessage;
    if (metadata) Object.assign(this.metadata, metadata);
    return this;
  }

  toOtlp() {
    const attributes = [
      attr('langfuse.observation.type', this.type),
      attr('langfuse.observation.input', toText(this.input)),
      attr('langfuse.observation.output', toText(this.output)),
      attr('langfuse.observation.level', this.level && this.level !== 'DEFAULT' ? this.level : null),
      attr('langfuse.observation.status_message', this.statusMessage),
      attr('langfuse.environment', environment()),
      ...metadataAttrs('langfuse.observation.metadata', this.metadata),
      ...(this.extraAttributes || []),
    ].filter(Boolean);
    return {
      traceId: this.trace.traceId,
      spanId: this.id,
      ...(this.parentId ? { parentSpanId: this.parentId } : {}),
      name: this.name,
      kind: 1,
      startTimeUnixNano: String(this.start),
      endTimeUnixNano: String(this.endNs || nowNs()),
      attributes,
      status: { code: this.level === 'ERROR' ? 2 : 1 },
    };
  }
}

class Trace {
  // parentObservationId: gắn vào một trace đã có (vd RAG service thêm span "rag.search" dưới span tool.* của
  // backend) — khi đó không ghi đè thuộc tính cấp trace (name/user/session/input/output).
  constructor({ traceId, name, userId, sessionId, tags, input, metadata, type = 'agent', parentObservationId = null }) {
    this.traceId = traceId;
    this.rootId = newSpanId();
    this.spans = [];
    this.finished = false;
    this.owned = !parentObservationId;
    this.root = new Span(this, { id: this.rootId, name, type, parentId: parentObservationId || null, input, metadata });
    if (!this.owned) {
      this.root.extraAttributes = [attr('user.id', userId), attr('session.id', sessionId)].filter(Boolean);
      return;
    }
    this.root.extraAttributes = [
      attr('langfuse.trace.name', name),
      attr('user.id', userId),
      attr('session.id', sessionId),
      attr('langfuse.trace.tags', Array.isArray(tags) && tags.length ? [...new Set(tags)] : null),
      attr('langfuse.trace.input', toText(input)),
    ].filter(Boolean);
  }

  span(opts) {
    const s = new Span(this, opts);
    this.spans.push(s);
    return s;
  }

  // Kết thúc trace và xếp hàng gửi Langfuse. Gọi nhiều lần chỉ có tác dụng lần đầu.
  end({ output, level, statusMessage, metadata, tags } = {}) {
    if (this.finished) return;
    this.finished = true;
    this.root.end({ output, level, statusMessage, metadata });
    const extra = this.root.extraAttributes;
    const traceOutput = this.owned ? attr('langfuse.trace.output', toText(output)) : null;
    if (traceOutput) extra.push(traceOutput);
    if (this.owned && Array.isArray(tags) && tags.length) {
      this.root.extraAttributes = extra.filter((a) => a.key !== 'langfuse.trace.tags');
      this.root.extraAttributes.push(attr('langfuse.trace.tags', [...new Set(tags)]));
    }
    for (const s of this.spans)
      if (!s.endNs) s.end({ level: 'WARNING', statusMessage: 'Kết thúc do lượt chat dừng sớm' });
    enqueue([this.root, ...this.spans].map((s) => s.toOtlp()));
  }
}

// Trace "rỗng" khi Langfuse chưa cấu hình: cùng API nhưng không làm gì.
class NoopSpan {
  constructor() {
    this.id = null;
    this.metadata = {};
  }
  child() {
    return new NoopSpan();
  }
  end() {
    return this;
  }
}
class NoopTrace {
  constructor() {
    this.traceId = null;
    this.rootId = null;
    this.enabled = false;
    this.root = new NoopSpan();
  }
  span() {
    return new NoopSpan();
  }
  end() {}
}

export function startTrace(opts) {
  if (!tracerEnabled() || !/^[a-f0-9]{32}$/.test(String(opts?.traceId || ''))) return new NoopTrace();
  if (opts.parentObservationId && !/^[a-f0-9]{16}$/.test(String(opts.parentObservationId))) return new NoopTrace();
  const t = new Trace(opts);
  t.enabled = true;
  return t;
}

function enqueue(spans) {
  queue.push(spans);
  if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
  void flushLangfuseTraces();
}

async function exportBatch(batch) {
  const cfg = langfuseConfig();
  const body = {
    resourceSpans: [
      {
        resource: {
          attributes: [
            attr('service.name', process.env.SIEM_SERVICE_NAME || 'bank-backend'),
            attr('deployment.environment', environment()),
          ],
        },
        scopeSpans: [{ scope: { name: 'bank-backend', version: '1.0.0' }, spans: batch.flat() }],
      },
    ],
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(cfg.timeoutMs, 3000));
  try {
    const res = await fetch(`${cfg.host}/api/public/otel/v1/traces`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${cfg.publicKey}:${cfg.secretKey}`).toString('base64')}`,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    await res.text().catch(() => '');
    if (!res.ok) throw new Error(`Langfuse OTLP trả về ${res.status}`);
  } finally {
    clearTimeout(timer);
  }
}

export function flushLangfuseTraces() {
  if (flushing) return flushing;
  flushing = (async () => {
    while (queue.length) {
      const batch = queue.splice(0, queue.length);
      try {
        await exportBatch(batch);
        stats.exported += batch.length;
        stats.lastError = null;
        failuresInRow = 0;
      } catch (err) {
        stats.failed += batch.length;
        stats.lastError = (err?.name === 'AbortError' ? 'Langfuse timeout' : err.message).slice(0, 200);
        failuresInRow += 1;
        if (failuresInRow === 1 || failuresInRow % 20 === 0) {
          console.warn(`[langfuse] Không gửi được ${batch.length} trace: ${stats.lastError}`);
        }
        break; // best-effort: bỏ lô lỗi, không retry dồn dập làm chậm chat
      }
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

export const langfuseTracerStats = () => ({ ...stats, queued: queue.length });

export function resetLangfuseTracer() {
  queue.length = 0;
  Object.assign(stats, { exported: 0, failed: 0, lastError: null });
  failuresInRow = 0;
}

// Ghi điểm (score) vào Langfuse — vd phản hồi 👍/👎 của khách cho một câu trả lời.
// id cố định theo trace → khách đổi ý thì ghi đè thay vì tạo điểm mới.
export async function sendLangfuseScore({
  id,
  traceId,
  name,
  value,
  dataType = 'NUMERIC',
  comment,
  observationId,
} = {}) {
  const cfg = langfuseConfig();
  if (!cfg.configured) return { ok: false, skipped: true };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(cfg.timeoutMs, 3000));
  try {
    const res = await fetch(`${cfg.host}/api/public/scores`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${cfg.publicKey}:${cfg.secretKey}`).toString('base64')}`,
      },
      body: JSON.stringify({
        ...(id ? { id } : {}),
        traceId,
        ...(observationId ? { observationId } : {}),
        name,
        value,
        dataType,
        environment: environment(),
        ...(comment ? { comment: String(comment).slice(0, 500) } : {}),
      }),
      signal: ctrl.signal,
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) return { ok: false, status: res.status, error: text.slice(0, 200) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Langfuse timeout' : err.message };
  } finally {
    clearTimeout(timer);
  }
}
