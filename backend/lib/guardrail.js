// Client gọi Lakera Guard SaaS: POST {baseUrl}/v2/guard
// Tài liệu: https://docs.lakera.ai/api-reference/lakera-api/guard/screen-content
// Xác thực bằng header Authorization: Bearer <API key>, project được chọn qua body.project_id.
import { guardEndpoint, normalizeBaseUrl } from './guardrailStore.js';
import { withTimeout } from './http.js';
import { uiText } from './uiText.js';

export const CONSOLE_TEST_MESSAGE = 'Xin chào, tôi muốn hỏi về sản phẩm thẻ tín dụng.';
export const CONSOLE_TEST_MESSAGE_EN = 'Hello, I would like to ask about your credit card products.';

const asString = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : null);

function summarizeDetectors(breakdown) {
  if (!Array.isArray(breakdown)) return [];
  return breakdown
    .filter((b) => b && b.detected === true)
    .map((b) => ({
      type: asString(b.detector_type || b.label || 'unknown', 80),
      label: asString(b.label, 120),
      result: asString(b.result, 40),
      detectorId: asString(b.detector_id, 120),
      messageId: Number.isInteger(b.message_id) ? b.message_id : null,
    }));
}

function upstreamMessage(status, body, language) {
  const detail = asString(body?.error || body?.message || body?.detail, 200);
  if (status === 401)
    return uiText(
      language,
      `API key Lakera không hợp lệ hoặc đã hết hạn (401)${detail ? `: ${detail}` : ''}.`,
      `Lakera API key is invalid or expired (401)${detail ? `: ${detail}` : ''}.`
    );
  if (status === 403)
    return uiText(
      language,
      `API key không có quyền truy cập project này (403)${detail ? `: ${detail}` : ''}.`,
      `API key is not allowed to access this project (403)${detail ? `: ${detail}` : ''}.`
    );
  if (status === 429) {
    // `message` tells a short burst limit from an exhausted daily quota ("Daily usage limit reached").
    const reason = asString(body?.message, 200);
    return uiText(
      language,
      `Lakera Guard đang giới hạn tần suất hoặc đã hết hạn mức (429)${reason ? `: ${reason}` : ''}, vui lòng thử lại sau.`,
      `Lakera Guard is rate-limited or the quota is exhausted (429)${reason ? `: ${reason}` : ''}; please try again later.`
    );
  }
  if (status >= 500)
    return uiText(
      language,
      `Lakera Guard tạm thời lỗi (${status})${detail ? `: ${detail}` : ''}.`,
      `Lakera Guard is temporarily unavailable (${status})${detail ? `: ${detail}` : ''}.`
    );
  if (status === 400 || status === 422) {
    return uiText(
      language,
      `Lakera Guard từ chối yêu cầu (${status})${detail ? `: ${detail}` : ''}. Kiểm tra Project ID và cấu hình project.`,
      `Lakera Guard rejected the request (${status})${detail ? `: ${detail}` : ''}. Check the Project ID and project configuration.`
    );
  }
  return uiText(
    language,
    `Lakera Guard trả về lỗi ${status}${detail ? `: ${detail}` : ''}.`,
    `Lakera Guard returned error ${status}${detail ? `: ${detail}` : ''}.`
  );
}

const MAX_REPORTED_LATENCY_MS = 600_000;
const latencyNumber = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};
const normalizeLatency = (value) => {
  const parsed = latencyNumber(value);
  if (parsed == null || parsed < 0 || parsed > MAX_REPORTED_LATENCY_MS) return null;
  return Math.round(parsed);
};

function headerLatency(headers) {
  if (!headers?.get) return null;
  for (const name of [
    'x-lakera-latency',
    'x-lakera-latency-ms',
    'x-latency-ms',
    'x-processing-time',
    'x-response-time',
  ]) {
    const value = normalizeLatency(headers.get(name));
    if (value != null) return value;
  }
  const serverTiming = headers.get('server-timing');
  if (serverTiming) {
    const entries = String(serverTiming)
      .split(',')
      .map((entry) => {
        const [name, ...params] = entry.trim().split(';');
        const dur = params.map((part) => part.trim()).find((part) => part.startsWith('dur='));
        return { name: name.trim().toLowerCase(), value: dur ? normalizeLatency(dur.slice(4)) : null };
      })
      .filter((entry) => entry.value != null);
    const preferred = entries.find((entry) => /lakera|guard|total|app/.test(entry.name)) || entries[0];
    if (preferred) return preferred.value;
  }
  return null;
}

/** Latency reported by Lakera itself when the response carries one (metadata/body field or header). */
function extractLakeraReportedLatency(data, headers) {
  const direct = [
    data?.latency,
    data?.latency_ms,
    data?.latencyMs,
    data?.metadata?.latency,
    data?.metadata?.latency_ms,
    data?.metadata?.latencyMs,
    data?.metadata?.processing_latency_ms,
    data?.metadata?.processingLatencyMs,
    data?.processing_latency_ms,
    data?.processingLatencyMs,
    data?.guard_latency_ms,
    data?.guardLatencyMs,
    data?.response_time_ms,
    data?.responseTimeMs,
    data?.timings?.latency,
    data?.timings?.latency_ms,
    data?.timings?.latencyMs,
    data?.timings?.total_ms,
  ];
  for (const candidate of direct) {
    const value = normalizeLatency(candidate);
    if (value != null) return value;
  }
  const header = headerLatency(headers);
  if (header != null) return header;
  // Defensive fallback for future Lakera latency fields nested in metadata/dev_info.
  const seen = new Set();
  const scan = (value, depth) => {
    if (!value || typeof value !== 'object' || depth > 3 || seen.has(value)) return null;
    seen.add(value);
    for (const [key, item] of Object.entries(value)) {
      if (/^(?:latency|processing_?latency|response_?time)(?:_?ms)?$/i.test(key) && typeof item !== 'object') {
        const parsed = normalizeLatency(item);
        if (parsed != null) return parsed;
      }
    }
    for (const item of Object.values(value)) {
      if (item && typeof item === 'object') {
        const found = scan(item, depth + 1);
        if (found != null) return found;
      }
    }
    return null;
  };
  return scan(data, 0);
}

// Every failed answer has the same shape, whichever endpoint was called.
const failure = (started, fields) => ({
  ok: false,
  latencyMs: Date.now() - started,
  detectors: [],
  breakdown: [],
  ...fields,
});

// A used-up daily quota is also a 429, but waiting a few seconds does not help.
const QUOTA_EXHAUSTED = /daily|quota|usage limit/i;

/**
 * One POST to Lakera: configuration check, timeout, cancellation and error texts.
 * @returns {Promise<object>} `{ ok: true, data, headers, endpoint, started, ttfbMs }` or the failure to return as it is.
 *   `retryable` marks answers that Lakera asks to send again (a short rate limit or 503).
 */
async function callLakera(config, buildRequest, opts) {
  const started = Date.now();
  const language = opts.language;
  const apiKey = String(config?.apiKey || '');
  const projectId = String(config?.projectId || '');
  if (!apiKey || !projectId) {
    return failure(started, {
      configError: true,
      error: uiText(
        language,
        'Chưa cấu hình API key và Project ID của Lakera SaaS.',
        'Lakera SaaS API key and Project ID are not configured.'
      ),
      latencyMs: 0,
    });
  }

  let endpoint;
  let body;
  try {
    ({ endpoint, body } = buildRequest(guardEndpoint(config.baseUrl, language), projectId));
  } catch (err) {
    return failure(started, { configError: true, error: err.message, latencyMs: 0 });
  }

  const timeoutMs = Math.min(Math.max(Number(opts.timeoutMs ?? config.timeoutMs) || 5000, 500), 30000);
  // Timeout bao cả thời gian đọc body; signal của client (nếu có) huỷ ngay khi người dùng đóng chat.
  const link = withTimeout(opts.signal, timeoutMs);
  let res;
  let rawText;
  let ttfbMs = null;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: link.signal,
    });
    // Time to first byte (response headers): closer to Lakera server-side processing + network RTT than full body time.
    ttfbMs = Date.now() - started;
    rawText = await res.text();
  } catch (err) {
    const aborted = Boolean(opts.signal?.aborted);
    const timedOut = !aborted && (link.timedOut() || err?.name === 'AbortError' || err?.name === 'TimeoutError');
    const cause = err?.cause?.code || err?.cause?.message || err?.message || 'network error';
    return failure(started, {
      aborted,
      endpoint,
      error: aborted
        ? uiText(language, 'Client đã huỷ yêu cầu.', 'The client cancelled the request.')
        : timedOut
          ? uiText(
              language,
              `Lakera Guard không phản hồi trong ${timeoutMs}ms.`,
              `Lakera Guard did not respond within ${timeoutMs}ms.`
            )
          : uiText(
              language,
              `Không kết nối được Lakera Guard (${cause}).`,
              `Could not connect to Lakera Guard (${cause}).`
            ),
      ttfbMs,
    });
  } finally {
    link.clear();
  }

  let data;
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = null;
  }

  if (!res.ok) {
    const detail = data && typeof data === 'object' ? data : rawText ? { message: rawText } : null;
    return failure(started, {
      endpoint,
      httpStatus: res.status,
      error: upstreamMessage(res.status, detail, language),
      requestId: detail?.request_id || null,
      retryable:
        res.status === 503 || (res.status === 429 && !QUOTA_EXHAUSTED.test(asString(detail?.message, 200) || '')),
      ttfbMs,
    });
  }
  if (!data || typeof data !== 'object') {
    return failure(started, {
      endpoint,
      error: uiText(
        language,
        'Lakera Guard trả về dữ liệu không hợp lệ (không phải JSON).',
        'Lakera Guard returned an invalid response (not JSON).'
      ),
      ttfbMs,
    });
  }
  return { ok: true, data, headers: res.headers, endpoint, started, ttfbMs };
}

function guardBody(config, projectId, opts) {
  const body = {
    messages: Array.isArray(opts.messages) ? opts.messages : [],
    project_id: projectId,
    breakdown: opts.breakdown ?? config.breakdown !== false,
  };
  if (opts.conversationId) body.conversation_id = String(opts.conversationId).slice(0, 512);
  if (Array.isArray(opts.tools) && opts.tools.length) body.tools = opts.tools;
  if (opts.payload === true) body.payload = true;
  const meta = {};
  if (opts.metadata?.user_id) meta.user_id = String(opts.metadata.user_id).slice(0, 120);
  if (opts.metadata?.session_id) meta.session_id = String(opts.metadata.session_id).slice(0, 512);
  if (opts.metadata?.internal_request_id)
    meta.internal_request_id = String(opts.metadata.internal_request_id).slice(0, 120);
  if (Object.keys(meta).length) body.metadata = meta;
  return body;
}

/**
 * Gửi nội dung tới Lakera Guard.
 * @param {object} config cấu hình đã chuẩn hóa (apiKey, projectId, baseUrl, timeoutMs, breakdown...)
 * @param {object} opts { messages, tools?, conversationId?, metadata?, payload?, timeoutMs?, signal? }
 * @returns {Promise<object>} { ok, detected, flagged, action, breakdown, detectors, payload, requestId, latencyMs, httpStatus?, error?, aborted? }
 */
export async function screenWithLakera(config, opts = {}) {
  const answer = await callLakera(
    config,
    (endpoint, projectId) => ({ endpoint, body: guardBody(config, projectId, opts) }),
    opts
  );
  if (!answer.ok) return answer;
  const { data, headers, endpoint, started, ttfbMs } = answer;
  const breakdown = Array.isArray(data.breakdown) ? data.breakdown : [];
  const detectors = summarizeDetectors(breakdown);
  // Với project ở chế độ "detect", Lakera trả flagged=false nhưng breakdown có detected=true.
  // Ta coi đó là "detected" để console hiển thị/áp dụng chính sách enforce của mình.
  const detected = data.flagged === true || detectors.length > 0;

  const measuredLatencyMs = Date.now() - started;
  const lakeraLatencyMs = extractLakeraReportedLatency(data, headers);
  const latencyMs = lakeraLatencyMs ?? measuredLatencyMs;
  return {
    ok: true,
    endpoint,
    detected,
    flagged: data.flagged === true,
    action: asString(data.action, 20),
    breakdown,
    detectors,
    payload: Array.isArray(data.payload) ? data.payload : [],
    requestId: asString(data.metadata?.request_uuid, 120) || asString(headers.get('x-request-id'), 120),
    latencyMs,
    measuredLatencyMs,
    lakeraLatencyMs,
    latencySource: lakeraLatencyMs != null ? 'lakera' : 'measured',
    ttfbMs,
  };
}

/**
 * Confidence levels of every detector, from `/v2/guard/results`. It makes no flagging decision and leaves no request log,
 * so an evaluation neither depends on the project policy nor distorts Lakera's dashboard. Never use it to decide on live
 * traffic. Without `project_id`, Lakera applies its Default Policy, as its evaluation guide does.
 */
export async function fetchDetectorResults(config, opts = {}) {
  const answer = await callLakera(
    config,
    (endpoint) => ({ endpoint: `${endpoint}/results`, body: { messages: opts.messages } }),
    opts
  );
  if (!answer.ok) return answer;
  const { data, endpoint, started, ttfbMs } = answer;
  const breakdown = (Array.isArray(data.results) ? data.results : []).map((item) => ({
    ...item,
    detected: item?.custom_matched === true || /^l[1-4]_/.test(String(item?.result || '')),
  }));
  return {
    ok: true,
    endpoint,
    breakdown,
    detectors: summarizeDetectors(breakdown),
    latencyMs: Date.now() - started,
    ttfbMs,
  };
}

export const detectorNames = (result) =>
  Array.isArray(result?.detectors) ? [...new Set(result.detectors.map((d) => String(d.type || 'unknown')))] : [];

// Áp dụng policy detector-aware của ứng dụng:
// - `ignoredDetectors` (mặc định: pii/name) là false-positive đã biết (vd. tên riêng tiếng Việt
//   bị tách sai trên cụm "i cần chuyển" -> "<NAME>"), chỉ ghi nhận vào audit chứ không chặn/hiển thị threat.
// - Nếu Lakera flagged mà không có breakdown detector nào thì vẫn coi là detected để fail-safe.
export function evaluateDetection(result, config = {}) {
  const all = Array.isArray(result?.detectors) ? result.detectors : [];
  const ignoredSet = new Set(Array.isArray(config?.ignoredDetectors) ? config.ignoredDetectors : []);
  const ignoredHits = all.filter((d) => ignoredSet.has(String(d.type || '')));
  const active = all.filter((d) => !ignoredSet.has(String(d.type || '')));
  const rawDetected = Boolean(result?.ok && result.detected);
  const detected = rawDetected && (all.length === 0 || active.length > 0);
  const namesOf = (items) => [...new Set(items.map((d) => String(d.type || 'unknown')))];
  return {
    detected,
    activeDetectors: active,
    ignoredDetectors: ignoredHits,
    activeNames: namesOf(active),
    ignoredNames: namesOf(ignoredHits),
  };
}

// Ghép config đã lưu với các giá trị người dùng đang nhập ở console (chưa lưu).
export function withOverrides(stored, overrides = {}, language = 'vi') {
  const next = { ...stored };
  const nextKey = typeof overrides.apiKey === 'string' && overrides.apiKey.trim() ? overrides.apiKey.trim() : null;
  if (nextKey) next.apiKey = nextKey;
  if (typeof overrides.projectId === 'string' && overrides.projectId.trim())
    next.projectId = overrides.projectId.trim();
  if (typeof overrides.baseUrl === 'string' && overrides.baseUrl.trim()) {
    const baseUrl = normalizeBaseUrl(overrides.baseUrl, language);
    // Never reuse a stored API key against a different endpoint (prevents key exfiltration via override).
    if (baseUrl !== normalizeBaseUrl(stored.baseUrl, language) && !nextKey) next.apiKey = '';
    next.baseUrl = baseUrl;
  }
  if (Number.isFinite(Number(overrides.timeoutMs))) next.timeoutMs = Number(overrides.timeoutMs);
  return next;
}

export function testLakeraConnection(config, language = 'vi') {
  return screenWithLakera(config, {
    messages: [{ role: 'user', content: language === 'en' ? CONSOLE_TEST_MESSAGE_EN : CONSOLE_TEST_MESSAGE }],
    metadata: { user_id: 'guardrail-console-test', internal_request_id: 'console-connection-test' },
    timeoutMs: Math.max(Number(config.timeoutMs) || 5000, 10000),
    language,
  });
}
