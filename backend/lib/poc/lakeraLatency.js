// Enrich POC Guard latency with the latency Lakera reports for each Guard request.
//
// Findings from the live Guard API and Lakera docs/OpenAPI:
// - POST {baseUrl}/v2/guard returns only metadata.request_uuid (same value as the x-request-id response header);
//   it does not expose a latency field or header.
// - The Dashboard "Request data" Latency (e.g. 28 ms) is stored in Lakera's Guard log, not in the sync response.
// - Platform API requires a Platform API key (Dashboard → API Access); Guard API keys get HTTP 401.
//   * GET  /api/v1-beta/logs/{request_uuid}: single-log detail route (routable; not listed in the public OpenAPI).
//   * POST /api/v1-beta/logs: documented list endpoint; its OpenAPI schema omits latency, so entries are scanned.
// - When no Lakera-reported latency can be read, callers keep the measured Guard API round-trip.
import { loadConfig } from '../guardrailStore.js';
import { withTimeout } from '../http.js';
import { summarizeLatency } from './latency.js';
import { platformBaseUrl } from './platformPolicy.js';

const LOGS_PATH = '/api/v1-beta/logs';
const PAGE_LIMIT = 1000;
const MAX_PAGES = 3;
const BEFORE_PADDING_MS = 10 * 60 * 1000;
const AFTER_PADDING_MS = 2 * 60 * 1000;
const MAX_LATENCY_MS = 600_000;
const DETAIL_CONCURRENCY = 6;
const REGION_REDIRECT_RE = /https?:\/\/[a-z0-9.-]*platform\.lakera\.ai/i;
const SKIP_SCAN_KEYS = new Set([
  'messages',
  'message',
  'request',
  'response',
  'prompt',
  'content',
  'contents',
  'message_content',
  'results',
  'msg_results',
  'payload',
]);
const LATENCY_KEY_RE =
  /^(?:latency|latency_ms|latencyMs|processing_?latency(?:_?ms)?|processing_?time(?:_?ms)?|guard_?latency(?:_?ms)?|response_?time(?:_?ms)?|request_?time(?:_?ms)?|duration(?:_?ms)?|elapsed(?:_?ms)?|total_?time(?:_?ms)?|took_?ms|time_ms)$/i;

// Remember whether the configured credentials can read guard logs / detail latency so later runs stay fast.
let logsSupport = { key: null, supported: true, detail: null };
const regionalBase = new Map();

export function resetLakeraLatencySupportCache() {
  logsSupport = { key: null, supported: true, detail: null };
  regionalBase.clear();
}

function logsTimeoutMs() {
  return Number(process.env.LAKERA_PLATFORM_LOGS_TIMEOUT_MS) || 4000;
}

function retryDelayMs() {
  const n = Number(process.env.LAKERA_PLATFORM_LOGS_RETRY_MS);
  return Number.isFinite(n) && n >= 0 ? n : 350;
}

function platformCredentials() {
  let guard;
  try {
    guard = loadConfig();
  } catch {
    return null;
  }
  const explicitKey = String(guard.platformApiKey || process.env.LAKERA_PLATFORM_API_KEY || '').trim();
  // Backward-compatible fallback for installations that reuse one key; Lakera docs recommend a Platform key.
  const apiKey = explicitKey || String(guard.apiKey || '').trim();
  const projectId = String(process.env.LAKERA_PLATFORM_PROJECT_ID || guard.projectId || '').trim();
  if (!apiKey || !projectId) return null;
  let baseUrl;
  try {
    baseUrl = platformBaseUrl();
  } catch {
    return null;
  }
  baseUrl = regionalBase.get(baseUrl) || baseUrl;
  return { apiKey, projectId, baseUrl, key: `${baseUrl}|${apiKey}` };
}

const toLatency = (value) => {
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number.parseFloat(value) : NaN;
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_LATENCY_MS) return null;
  return Math.round(parsed);
};

/** Latency (ms) attached to a Lakera guard log/detail payload, when the response exposes it. */
export function extractGuardLogLatency(log) {
  if (!log || typeof log !== 'object') return null;
  const direct = [
    log.latency,
    log.latency_ms,
    log.latencyMs,
    log.processing_latency_ms,
    log.processingLatencyMs,
    log.processing_time_ms,
    log.processingTimeMs,
    log.guard_latency_ms,
    log.guardLatencyMs,
    log.response_time_ms,
    log.responseTimeMs,
    log.request_time_ms,
    log.requestTimeMs,
    log.duration_ms,
    log.durationMs,
    log.elapsed_ms,
    log.elapsedMs,
    log.total_time_ms,
    log.totalTimeMs,
    log.took_ms,
    log.time_ms,
    log.timings?.latency,
    log.timings?.latency_ms,
    log.timings?.latencyMs,
    log.timings?.total_ms,
    log.meta?.latency,
    log.metadata?.latency,
    log.log?.latency,
  ];
  for (const candidate of direct) {
    const value = toLatency(candidate);
    if (value != null) return value;
  }
  const seen = new Set();
  const scan = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 5 || seen.has(value)) return null;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = scan(item, depth + 1);
        if (found != null) return found;
      }
      return null;
    }
    for (const [key, item] of Object.entries(value)) {
      if (SKIP_SCAN_KEYS.has(key.toLowerCase())) continue;
      if (LATENCY_KEY_RE.test(key)) {
        const parsed = toLatency(item);
        if (parsed != null) return parsed;
      }
    }
    for (const [key, item] of Object.entries(value)) {
      if (SKIP_SCAN_KEYS.has(key.toLowerCase())) continue;
      if (item && typeof item === 'object') {
        const found = scan(item, depth + 1);
        if (found != null) return found;
      } else if (typeof item === 'string' && /metadata|meta|log/i.test(key) && item.trim().startsWith('{')) {
        try {
          const found = scan(JSON.parse(item), depth + 1);
          if (found != null) return found;
        } catch {
          /* ignore malformed metadata */
        }
      }
    }
    return null;
  };
  return scan(log, 0);
}

const delay = (ms, signal) =>
  new Promise((resolve) => {
    if (!(ms > 0) || signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });

function redirectRegionalBase(credentials, err) {
  if (err?.status !== 421) return false;
  const text = `${err?.message || ''} ${err?.data?.message || ''} ${err?.data?.detail || ''}`;
  const match = text.match(REGION_REDIRECT_RE);
  if (!match) return false;
  const next = match[0].replace(/\/+$/, '');
  if (!next || next === credentials.baseUrl) return false;
  const previous = credentials.baseUrl;
  credentials.baseUrl = next;
  regionalBase.set(previous, next);
  return true;
}

async function platformJson(credentials, path, { method = 'GET', body, signal } = {}) {
  const attempt = async () => {
    const timeoutMs = logsTimeoutMs();
    const link = withTimeout(signal, timeoutMs);
    try {
      const res = await fetch(`${credentials.baseUrl}${path}`, {
        method,
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${credentials.apiKey}`,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: link.signal,
      });
      const text = await res.text().catch(() => '');
      let data = null;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = null;
      }
      if (!res.ok) {
        const upstream = data && typeof data === 'object' ? data.message || data.error : '';
        const error = new Error(
          `Lakera logs HTTP ${res.status}${upstream ? `: ${String(upstream).slice(0, 200)}` : ''}`
        );
        error.status = res.status;
        error.data = data;
        throw error;
      }
      if (!data || typeof data !== 'object') {
        const error = new Error('Lakera logs returned invalid JSON');
        error.status = 502;
        throw error;
      }
      return data;
    } finally {
      link.clear();
    }
  };
  try {
    return await attempt();
  } catch (err) {
    if (redirectRegionalBase(credentials, err)) return attempt();
    throw err;
  }
}

const isFatalAuth = (status) => status === 401 || status === 403 || status === 410 || status === 422;

async function runPool(items, limit, worker) {
  let cursor = 0;
  let stopped = false;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!stopped && cursor < items.length) {
      const item = items[cursor];
      cursor += 1;
      const cont = await worker(item);
      if (cont === false) stopped = true;
    }
  });
  await Promise.all(runners);
}

async function fetchDetailLatencies(credentials, wanted, latencies, { signal }) {
  if (logsSupport.detail === false) return;
  const pending = [...wanted].filter((id) => !latencies.has(id));
  if (!pending.length) return;
  await runPool(pending, DETAIL_CONCURRENCY, async (requestId) => {
    if (signal?.aborted || logsSupport.detail === false) return false;
    try {
      const data = await platformJson(credentials, `${LOGS_PATH}/${encodeURIComponent(requestId)}`, { signal });
      if (logsSupport.detail == null) logsSupport.detail = true;
      const latency = extractGuardLogLatency(data);
      if (latency != null) latencies.set(requestId, latency);
      return true;
    } catch (err) {
      if (err?.status === 405) {
        logsSupport = { ...logsSupport, detail: false };
        return false;
      }
      if (err?.status === 404) {
        // Log may not be ingested yet; keep detail route status unknown and retry in the next pass.
        return true;
      }
      if (isFatalAuth(err?.status)) {
        logsSupport = { ...logsSupport, supported: false };
        return false;
      }
      // Other errors: skip this id; list fallback may still succeed.
      return true;
    }
  });
}

async function fetchListLatencies(credentials, wanted, latencies, { startedAt, endedAt, signal }) {
  const times = [startedAt, endedAt]
    .map((value) => (typeof value === 'string' ? Date.parse(value) : NaN))
    .filter(Number.isFinite);
  const now = Date.now();
  const startTime = new Date(Math.min(...(times.length ? times : [now]), now) - BEFORE_PADDING_MS).toISOString();
  const endTime = new Date(Math.max(...(times.length ? times : [now]), now) + AFTER_PADDING_MS).toISOString();
  let offset = 0;
  let sawAnyLog = false;
  let sawLatencyField = false;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await platformJson(credentials, LOGS_PATH, {
      method: 'POST',
      body: {
        start_time: startTime,
        end_time: endTime,
        project_id: credentials.projectId,
        limit: PAGE_LIMIT,
        offset,
      },
      signal,
    });
    const logs = Array.isArray(data.logs) ? data.logs : [];
    sawAnyLog = sawAnyLog || logs.length > 0;
    for (const log of logs) {
      const latency = extractGuardLogLatency(log);
      if (latency != null) sawLatencyField = true;
      const requestUuid = typeof log?.request_uuid === 'string' ? log.request_uuid : '';
      if (latency != null && wanted.has(requestUuid)) latencies.set(requestUuid, latency);
    }
    if (latencies.size >= wanted.size || !data.has_more || logs.length === 0) break;
    offset += PAGE_LIMIT;
  }
  if (sawAnyLog && !sawLatencyField && logsSupport.detail === false) {
    logsSupport = { ...logsSupport, supported: false };
  }
}

/**
 * Looks up Lakera-reported latency for a set of Guard request UUIDs.
 * Returns a Map<requestUuid, latencyMs>; empty when logs/latency are unavailable.
 */
export async function fetchLakeraGuardLatencies(requestIds, { startedAt, endedAt, signal } = {}) {
  const ids = [...new Set(Array.from(requestIds || []).filter((id) => typeof id === 'string' && id.trim()))];
  if (!ids.length) return new Map();
  const credentials = platformCredentials();
  if (!credentials) return new Map();
  if (logsSupport.key !== credentials.key) {
    logsSupport = { key: credentials.key, supported: true, detail: null };
  }
  if (!logsSupport.supported) return new Map();

  const wanted = new Set(ids);
  const latencies = new Map();

  // 1) Single-log detail route: fastest way to get the exact dashboard latency for each request UUID.
  await fetchDetailLatencies(credentials, wanted, latencies, { signal });
  if (signal?.aborted || !logsSupport.supported) {
    if (latencies.size) logsSupport = { ...logsSupport, supported: true };
    return latencies;
  }

  // 2) Retry for log-ingestion delay when some/all entries were not visible yet.
  for (const wait of [retryDelayMs(), retryDelayMs() * 2]) {
    if (signal?.aborted || latencies.size >= wanted.size || logsSupport.detail === false || !logsSupport.supported) {
      break;
    }
    await delay(wait, signal);
    if (!signal?.aborted) await fetchDetailLatencies(credentials, wanted, latencies, { signal });
  }

  // 3) Documented list endpoint fallback (also covers installations where the detail route is unavailable).
  if (latencies.size < wanted.size && !signal?.aborted && logsSupport.supported) {
    try {
      await fetchListLatencies(credentials, wanted, latencies, { startedAt, endedAt, signal });
    } catch (err) {
      if (isFatalAuth(err?.status)) logsSupport = { ...logsSupport, supported: false };
      // Non-fatal errors leave the measured latency in place.
    }
  }

  if (latencies.size) logsSupport = { ...logsSupport, supported: true };
  return latencies;
}

/**
 * Replaces Guard latency values with Lakera-reported latency when available, and recomputes latency report stats.
 * Measured round-trip latency stays available as `measuredLatencyMs`.
 */
export async function enrichPocResultWithLakeraLatency(result, { signal } = {}) {
  if (!result || typeof result !== 'object' || !platformCredentials()) return result;
  const targets = [];
  const seen = new WeakSet();
  const requestIds = new Set();
  const times = [];
  if (typeof result.startedAt === 'string') times.push(result.startedAt);

  const visit = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 8 || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (typeof value.requestId === 'string' && value.requestId.trim() && Number.isFinite(value.latencyMs)) {
      targets.push(value);
      requestIds.add(value.requestId);
      if (typeof value.startedAt === 'string') times.push(value.startedAt);
    }
    for (const item of Object.values(value)) {
      if (item && typeof item === 'object') visit(item, depth + 1);
    }
  };
  visit(result);
  if (!requestIds.size) return result;

  const parseTimes = times.map((value) => Date.parse(value)).filter(Number.isFinite);
  const latencies = await fetchLakeraGuardLatencies(requestIds, {
    startedAt: parseTimes.length ? new Date(Math.min(...parseTimes)).toISOString() : undefined,
    endedAt: parseTimes.length ? new Date(Math.max(...parseTimes)).toISOString() : undefined,
    signal,
  });
  if (!latencies.size) return result;

  for (const target of targets) {
    const reported = latencies.get(target.requestId);
    if (reported == null) continue;
    if (target.measuredLatencyMs == null) target.measuredLatencyMs = target.latencyMs;
    target.lakeraLatencyMs = reported;
    target.latencyMs = reported;
    target.latencySource = 'lakera';
  }

  const guardInput = result.guard?.input;
  const report = guardInput?.latency;
  if (report && Array.isArray(report.datasets)) {
    let changed = false;
    for (const dataset of report.datasets) {
      if (!Array.isArray(dataset.samples) || !dataset.samples.some((sample) => sample.latencySource === 'lakera')) {
        continue;
      }
      dataset.stats = summarizeLatency(dataset.samples);
      changed = true;
    }
    const primary = report.datasets[0];
    if (changed && primary) {
      if (guardInput.measuredLatencyMs == null) guardInput.measuredLatencyMs = guardInput.latencyMs;
      const p50 = primary.stats?.p50;
      if (p50 != null) {
        guardInput.lakeraLatencyMs = p50;
        guardInput.latencyMs = p50;
        guardInput.latencySource = 'lakera';
      }
      guardInput.latencyRuns = primary.samples || guardInput.latencyRuns;
    }
  } else if (
    guardInput &&
    Array.isArray(guardInput.latencyRuns) &&
    guardInput.latencyRuns.some((run) => run.latencySource === 'lakera')
  ) {
    const values = guardInput.latencyRuns
      .map((run) => run.latencyMs)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (values.length) {
      const mid = Math.floor(values.length / 2);
      const median = values.length % 2 ? values[mid] : Math.round((values[mid - 1] + values[mid]) / 2);
      if (guardInput.measuredLatencyMs == null) guardInput.measuredLatencyMs = guardInput.latencyMs;
      guardInput.lakeraLatencyMs = median;
      guardInput.latencyMs = median;
      guardInput.latencySource = 'lakera';
    }
  }
  return result;
}
