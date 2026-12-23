// Đẩy sự kiện an toàn/kiểm toán (ECS-compatible) sang SIEM Elasticsearch.
// - Bất đồng bộ, theo lô (bulk), best-effort: lỗi SIEM không làm gián đoạn chat.
// - Không bao giờ gửi nội dung tin nhắn, câu trả lời hay API key; chỉ metadata kỹ thuật.
import { randomUUID } from 'node:crypto';

const MAX_RECENT = 100;
const MAX_QUEUE = 500;
const MAX_STRING = 500;
// A temporary failure (Elasticsearch restarting, timeout, 5xx, 429) is retried after 1, 2, 4 … 30 seconds. 20 attempts are
// about 7 minutes; the limit only keeps an event that Elasticsearch can never answer from blocking the queue for good.
const MAX_ATTEMPTS = 20;
const MAX_RETRY_DELAY_MS = 30000;
const SENSITIVE_KEY_RE =
  /^(content|messages?|prompt|response|answer|authorization|api[_-]?key|secret|password|token|otp|pin|cvv)$/i;

const queue = [];
const recent = [];
const stats = { sent: 0, failed: 0, dropped: 0, queued: 0, lastAt: null, lastLatencyMs: null, lastError: null };
let timer = null;
let flushing = null;
let retryDelayMs = 0;
let consecutiveFailures = 0;

const trimSlash = (s) => String(s || '').replace(/\/+$/, '');
const nowIso = () => new Date().toISOString();
/** Daily index of an event. The day of the event decides, also when it is delivered later; it changes at 00:00 UTC. */
const indexFor = (cfg, ts = nowIso()) => `${cfg.index}-${ts.slice(0, 10).replace(/-/g, '.')}`;

function siemConfig() {
  const internalUrl = trimSlash(process.env.ELASTICSEARCH_URL || 'http://elasticsearch:9200');
  return {
    // Bắt buộc có URL đích; tránh vô tình gửi log tới host mặc định khi chỉ bật cờ trong test/local.
    enabled: process.env.SIEM_ENABLED !== 'false' && Boolean(process.env.ELASTICSEARCH_URL),
    url: internalUrl,
    publicUrl: trimSlash(process.env.ELASTICSEARCH_PUBLIC_URL || internalUrl),
    kibanaUrl: trimSlash(process.env.KIBANA_PUBLIC_URL || ''),
    index: (process.env.SIEM_INDEX || 'bank-security').replace(/[^a-z0-9._-]/gi, '').toLowerCase() || 'bank-security',
    timeoutMs: Number(process.env.SIEM_TIMEOUT_MS) || 3000,
    serviceName: process.env.SIEM_SERVICE_NAME || 'bank-backend',
  };
}

/**
 * Kibana Discover filtered to one trace, or null when the SIEM is off. `backend/setup.js` creates the data view, whose
 * ID is the index pattern.
 */
export function kibanaTraceUrl(traceId, { from, to }) {
  const { enabled, kibanaUrl, index } = siemConfig();
  if (!enabled || !kibanaUrl || !/^[a-f0-9]{32}$/.test(String(traceId))) return null;
  const time = (ms) => new Date(ms).toISOString();
  const query = encodeURIComponent(`trace.id:"${traceId}"`);
  const global = `(filters:!(),time:(from:'${time(from)}',to:'${time(to)}'))`;
  const app =
    `(columns:!(event.action,event.outcome,message),dataSource:(dataViewId:'${index}-*',type:dataView),` +
    `query:(language:kuery,query:'${query}'),sort:!(!('@timestamp',asc)))`;
  return `${kibanaUrl}/app/discover#/?_g=${global}&_a=${app}`;
}

function sanitizeValue(value, depth = 0) {
  if (value == null) return undefined;
  if (typeof value === 'string') return value.slice(0, MAX_STRING);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 4) return undefined;
  if (Array.isArray(value)) {
    return value
      .slice(0, 25)
      .map((v) => sanitizeValue(v, depth + 1))
      .filter((v) => v !== undefined);
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(k)) continue;
      const clean = sanitizeValue(v, depth + 1);
      if (clean !== undefined) out[k] = clean;
    }
    return out;
  }
  return undefined;
}

function levelFor(severity) {
  if (severity >= 7) return 'error';
  if (severity >= 4) return 'warning';
  return 'info';
}

function outcomeFor(outcome) {
  return ['success', 'failure', 'unknown'].includes(outcome) ? outcome : 'unknown';
}

/**
 * Ghi nhận một sự kiện an toàn/kiểm toán vào hàng đợi SIEM và ring buffer cho UI.
 * @param {object} e { action, category?, outcome?, severity?, message?, userId?, sessionId?, traceId?, requestId?, sourceIp?, fields? }
 * @returns {object} bản tóm tắt đã làm sạch (không chứa dữ liệu nhạy cảm)
 */
export function emitSiemEvent(e = {}) {
  const cfg = siemConfig();
  const ts = nowIso();
  const severity = Number.isFinite(Number(e.severity)) ? Math.max(0, Math.min(100, Math.round(Number(e.severity)))) : 2;
  const level = levelFor(severity);
  const outcome = outcomeFor(e.outcome);
  const action = String(e.action || 'event').slice(0, 120);
  const message = typeof e.message === 'string' ? e.message.slice(0, MAX_STRING) : action;
  const category = (Array.isArray(e.category) && e.category.length ? e.category : ['web'])
    .slice(0, 10)
    .map((c) => String(c).slice(0, 60));
  const fields = sanitizeValue(e.fields && typeof e.fields === 'object' ? e.fields : {}) || {};
  const userId = typeof e.userId === 'string' && e.userId ? e.userId.slice(0, 80) : null;
  const sessionId = typeof e.sessionId === 'string' && e.sessionId ? e.sessionId.slice(0, 120) : null;
  const requestId = typeof e.requestId === 'string' && e.requestId ? e.requestId.slice(0, 120) : null;
  const traceId = typeof e.traceId === 'string' && e.traceId ? e.traceId.slice(0, 120) : null;
  const sourceIp = typeof e.sourceIp === 'string' && e.sourceIp ? e.sourceIp.slice(0, 64) : null;
  const correlationId = traceId || requestId;

  const doc = {
    '@timestamp': ts,
    event: {
      kind: 'event',
      category,
      action,
      outcome,
      severity,
      dataset: 'bank.security',
      module: cfg.serviceName,
    },
    log: { level },
    message,
    service: { name: cfg.serviceName, type: 'application' },
    observer: { product: 'bank-ai-guardrail', vendor: 'bank' },
    ...(userId ? { user: { id: userId } } : {}),
    ...(sessionId ? { session: { id: sessionId } } : {}),
    ...(sourceIp ? { source: { ip: sourceIp } } : {}),
    ...(correlationId ? { trace: { id: correlationId } } : {}),
    bank: fields,
  };

  const summary = {
    ts,
    action,
    outcome,
    severity,
    level,
    message,
    customerId: userId,
    conversationId: sessionId,
    traceId,
    requestId,
    fields,
  };
  recent.unshift(summary);
  if (recent.length > MAX_RECENT) recent.length = MAX_RECENT;

  if (cfg.enabled) {
    // With its own ID an event is stored once, also when a delivery timed out after Elasticsearch had written it.
    queue.push({ id: randomUUID(), doc, attempts: 0 });
    trimQueue();
    stats.queued = queue.length;
    // Đang backoff vì ES lỗi thì chờ tới lượt retry, không dội request mới.
    if (queue.length >= 20 && !retryDelayMs) void flushSiemQueue();
    else scheduleFlush();
  }
  return summary;
}

function trimQueue() {
  if (queue.length <= MAX_QUEUE) return;
  const overflow = queue.length - MAX_QUEUE;
  queue.splice(0, overflow);
  stats.dropped += overflow;
}

function scheduleFlush() {
  if (timer || flushing) return;
  timer = setTimeout(() => {
    timer = null;
    void flushSiemQueue();
  }, retryDelayMs || 250);
  if (typeof timer.unref === 'function') timer.unref();
}

const isTransient = (status) => status >= 500 || status === 429;

async function doFlush() {
  const cfg = siemConfig();
  if (!cfg.enabled) {
    queue.length = 0;
    stats.queued = 0;
    return { sent: 0, failed: 0 };
  }
  const batch = queue.splice(0, queue.length);
  if (!batch.length) {
    stats.queued = 0;
    return { sent: 0, failed: 0 };
  }
  const body =
    batch
      .flatMap(({ id, doc }) => [
        JSON.stringify({ index: { _index: indexFor(cfg, doc['@timestamp']), _id: id } }),
        JSON.stringify(doc),
      ])
      .join('\n') + '\n';
  const started = Date.now();
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), cfg.timeoutMs);
  let undelivered = batch;
  try {
    const res = await fetch(`${cfg.url}/_bulk?refresh=false`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-ndjson', Accept: 'application/json' },
      body,
      signal: ctrl.signal,
    });
    // An unreadable answer to an accepted request says nothing about the events, so it counts as a failed delivery.
    const data = await res.json().catch((err) => {
      if (!res.ok) return {};
      // The message of a syntax error quotes the answer, which does not belong in a log.
      throw err.name === 'SyntaxError' ? new Error('Elasticsearch trả về nội dung không đọc được') : err;
    });
    if (!res.ok) {
      throw Object.assign(
        new Error(`Elasticsearch trả về ${res.status}${data?.error?.reason ? `: ${data.error.reason}` : ''}`),
        { retry: isTransient(res.status) ? batch : [] }
      );
    }
    if (data?.errors === true) {
      // Bulk trả kết quả theo từng item: item đã ghi thì không gửi lại, item lỗi tạm thời (429, 5xx) được thử lại,
      // item bị từ chối (mapping...) thì gửi lại cũng không khắc phục được.
      const statusOf = (item) => Number(Object.values(item || {})[0]?.status) || 0;
      const statuses = batch.map((_, i) => statusOf(data.items?.[i]));
      undelivered = batch.filter((_, i) => !(statuses[i] >= 200 && statuses[i] < 300));
      const transient = batch.filter((_, i) => isTransient(statuses[i]));
      stats.sent += batch.length - undelivered.length;
      throw Object.assign(new Error('Elasticsearch bulk có item lỗi'), { retry: transient });
    }
    undelivered = [];
    stats.sent += batch.length;
    stats.lastLatencyMs = Date.now() - started;
    stats.lastAt = nowIso();
    stats.lastError = null;
    if (consecutiveFailures) console.log(`[siem] Đã kết nối lại Elasticsearch sau ${consecutiveFailures} lần lỗi.`);
    consecutiveFailures = 0;
    retryDelayMs = 0;
  } catch (err) {
    stats.failed += undelivered.length;
    stats.lastLatencyMs = Date.now() - started;
    stats.lastAt = nowIso();
    stats.lastError = (
      err?.name === 'AbortError' ? `SIEM timeout sau ${cfg.timeoutMs}ms` : err?.message || 'không gửi được SIEM'
    ).slice(0, 300);
    consecutiveFailures += 1;
    const temporary = err?.retry ?? batch;
    const retry = temporary.filter((e) => ++e.attempts < MAX_ATTEMPTS);
    stats.dropped += undelivered.length - retry.length;
    queue.unshift(...retry);
    trimQueue();
    // Events that were rejected for good got an answer: Elasticsearch works, so the next events need not wait.
    retryDelayMs = temporary.length ? Math.min(retryDelayMs ? retryDelayMs * 2 : 1000, MAX_RETRY_DELAY_MS) : 0;
    // Tránh spam log khi ES ngừng lâu: chỉ ghi lần lỗi đầu và mỗi 10 lần sau đó.
    if (consecutiveFailures === 1 || consecutiveFailures % 10 === 0) {
      console.warn(
        `[siem] Không gửi được ${undelivered.length} sự kiện tới Elasticsearch: ${stats.lastError}` +
          (retry.length ? ` — thử lại sau ${retryDelayMs}ms` : '')
      );
    }
  } finally {
    clearTimeout(timeout);
    stats.queued = queue.length;
  }
  return { sent: batch.length - undelivered.length, failed: undelivered.length };
}

export function flushSiemQueue() {
  if (flushing) return flushing;
  // This flush takes the whole queue. A timer left over from `emitSiemEvent` would retry a failure before its backoff.
  clearTimeout(timer);
  timer = null;
  flushing = doFlush().finally(() => {
    flushing = null;
    if (queue.length) scheduleFlush();
  });
  return flushing;
}

/**
 * For shutdown. A request that is already running does not carry the events that arrived after it started, so there is a
 * second round; it is also the last try after a failure.
 */
export async function drainSiemQueue() {
  for (let round = 0; round < 2 && (flushing || queue.length); round += 1) await flushSiemQueue();
}

export function siemStats() {
  return { ...stats, queued: queue.length };
}

export function recentSiemEvents(limit = 30) {
  const n = Math.min(Math.max(Number(limit) || 30, 1), MAX_RECENT);
  return recent.slice(0, n);
}

const HISTORY_WINDOW = '24h';
const STARTED_AT = nowIso();
let historyLoaded = false;
let historyClears = 0;

const summaryOf = ({ _source: doc = {} }) => ({
  ts: doc['@timestamp'],
  action: String(doc.event?.action || 'event'),
  outcome: doc.event?.outcome || 'unknown',
  severity: Number(doc.event?.severity) || 0,
  level: doc.log?.level || 'info',
  message: String(doc.message || '').slice(0, MAX_STRING),
  customerId: doc.user?.id || null,
  conversationId: doc.session?.id || null,
  traceId: doc.trace?.id || null,
  requestId: doc.bank?.gateway?.request_id || null,
  fields: sanitizeValue(doc.bank || {}) || {},
});

/**
 * The on-screen list lives in memory, so a restart empties it while Elasticsearch still has the events. Restores them
 * once per process and returns what was added. Only this service's own events are read (the panel is customer-facing,
 * staff audit is not), and nothing older than the last "Restore defaults".
 */
export async function loadSiemHistory() {
  const cfg = siemConfig();
  if (historyLoaded || !cfg.enabled) return [];
  historyLoaded = true;
  const clears = historyClears;
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), cfg.timeoutMs);
  try {
    const res = await fetch(`${cfg.url}/${cfg.index}-*/_search?ignore_unavailable=true&allow_no_indices=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        size: MAX_RECENT,
        sort: [{ '@timestamp': { order: 'desc', unmapped_type: 'date' } }],
        query: {
          bool: {
            filter: [
              { term: { 'event.module': cfg.serviceName } },
              { range: { '@timestamp': { gte: `now-${HISTORY_WINDOW}`, lt: STARTED_AT } } },
            ],
          },
        },
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`Elasticsearch trả về ${res.status}`);
    const hits = (await res.json())?.hits?.hits ?? [];
    if (clears !== historyClears) return []; // "Restore defaults" came while Elasticsearch was answering
    const history = hits.map(summaryOf);
    const reset = history.findIndex(({ action }) => action === 'factory_reset');
    const kept = reset < 0 ? history : history.slice(0, reset + 1);
    recent.push(...kept.slice(0, Math.max(0, MAX_RECENT - recent.length)));
    return kept;
  } catch (err) {
    // Elasticsearch may still be starting: try again on the next status read, unless the list was cleared meanwhile.
    if (clears === historyClears) historyLoaded = false;
    console.warn(`[siem] Chưa nạp được lịch sử sự kiện: ${err.name === 'AbortError' ? 'timeout' : err.message}`);
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export function clearRecentSiemEvents() {
  recent.length = 0;
  historyLoaded = true; // a reset must not bring the old events back
  historyClears += 1;
}

export function resetSiemState() {
  historyLoaded = false;
  queue.length = 0;
  recent.length = 0;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  retryDelayMs = 0;
  consecutiveFailures = 0;
  Object.assign(stats, {
    sent: 0,
    failed: 0,
    dropped: 0,
    queued: 0,
    lastAt: null,
    lastLatencyMs: null,
    lastError: null,
  });
}

export async function probeSiem({ timeoutMs } = {}) {
  const cfg = siemConfig();
  const started = Date.now();
  const base = {
    provider: 'Elasticsearch',
    enabled: cfg.enabled,
    online: false,
    url: cfg.publicUrl,
    internalUrl: cfg.url,
    kibanaUrl: cfg.kibanaUrl || null,
    indexPrefix: cfg.index,
    currentIndex: indexFor(cfg),
    clusterName: null,
    clusterStatus: null,
    latencyMs: null,
    stats: siemStats(),
    error: null,
  };
  if (!cfg.enabled) {
    return { ...base, error: 'SIEM đang tắt hoặc chưa cấu hình ELASTICSEARCH_URL.' };
  }
  const ctrl = new AbortController();
  const ms = Math.min(Math.max(Number(timeoutMs) || cfg.timeoutMs, 500), 10000);
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(`${cfg.url}/_cluster/health`, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Elasticsearch trả về ${res.status}`);
    return {
      ...base,
      online: true,
      latencyMs: Date.now() - started,
      clusterName: typeof data.cluster_name === 'string' ? data.cluster_name.slice(0, 100) : null,
      clusterStatus: typeof data.status === 'string' ? data.status.slice(0, 20) : null,
    };
  } catch (err) {
    return {
      ...base,
      latencyMs: Date.now() - started,
      error:
        err?.name === 'AbortError'
          ? `Elasticsearch không phản hồi trong ${ms}ms.`
          : `Không kết nối được Elasticsearch: ${err.message}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
