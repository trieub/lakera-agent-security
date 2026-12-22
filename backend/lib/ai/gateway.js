// Client gọi AI Gateway (LiteLLM) qua API OpenAI-compatible.
// Đây là đường DUY NHẤT backend gọi model. Gateway chạy cùng docker-compose, nằm trong mạng nội bộ
// `ai_gateway`; trình duyệt không kết nối trực tiếp và không bao giờ nhận master key.
import { withTimeout } from '../http.js';

const trimSlash = (s) => String(s || '').replace(/\/+$/, '');

export const GATEWAY_URL = trimSlash(process.env.AI_GATEWAY_URL || 'http://ai-gateway:4000');
// Đọc key theo thời điểm gọi để test/đổi env runtime dễ dàng; production key cố định trong compose.
export const gatewayKey = () => process.env.AI_GATEWAY_API_KEY || process.env.LITELLM_MASTER_KEY || '';
export const DEFAULT_MODEL = process.env.OLLAMA_MODEL || 'gpt-oss:20b';
const GATEWAY_PROVIDER = 'LiteLLM';
const GATEWAY_TIMEOUT_MS = Number(process.env.AI_GATEWAY_TIMEOUT_MS) || 5000;

// Nhóm model nội bộ dành riêng cho chatbot (đọc theo thời điểm gọi để test đổi env được).
const chatModelPrefix = () => String(process.env.CHAT_MODEL_PREFIX || '').trim();

// Bỏ model không dùng cho chat (embedding/rerank/audio) khỏi danh sách chọn model.
const NON_CHAT_MODEL_RE = /(?:^|[/:_-])(embed|embedding|bge|rerank|whisper|tts|speech|vision-embed)(?:$|[/:_-])/i;

function isConfigured() {
  return Boolean(gatewayKey());
}

function authHeaders(extra = {}) {
  const key = gatewayKey();
  return {
    ...(key ? { Authorization: `Bearer ${key}` } : {}),
    ...extra,
  };
}

function timeoutError(timeoutMs) {
  return Object.assign(new Error(`AI Gateway không phản hồi trong ${timeoutMs}ms.`), { code: 'ETIMEDOUT' });
}

// Gọi HTTP tới LiteLLM; tự gắn Bearer key phía server.
// timeoutMs áp dụng tới khi nhận header (stream chat dùng timeoutMs=0 và dựa vào signal huỷ của client).
export async function gatewayFetch(
  path,
  { method = 'GET', headers = {}, body, signal, timeoutMs = GATEWAY_TIMEOUT_MS } = {}
) {
  if (!isConfigured()) {
    throw Object.assign(new Error('AI Gateway chưa được cấu hình (thiếu AI_GATEWAY_API_KEY / LITELLM_MASTER_KEY).'), {
      code: 'ENOKEY',
      status: 503,
    });
  }
  const link = withTimeout(signal, timeoutMs, () => timeoutError(timeoutMs));
  try {
    return await fetchGatewayUrl(path, { method, headers, body, signal: link.signal });
  } catch (err) {
    throw gatewayTransportError(err, signal, link, timeoutMs);
  } finally {
    link.clear();
  }
}

async function fetchGatewayUrl(path, { method = 'GET', headers = {}, body, signal } = {}) {
  if (!isConfigured()) {
    throw Object.assign(new Error('AI Gateway chưa được cấu hình (thiếu AI_GATEWAY_API_KEY / LITELLM_MASTER_KEY).'), {
      code: 'ENOKEY',
      status: 503,
    });
  }
  return fetch(`${GATEWAY_URL}${path}`, {
    method,
    headers: authHeaders({
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    }),
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });
}

function gatewayTransportError(err, signal, link, timeoutMs) {
  if (signal?.aborted) return err;
  if (link.timedOut() || err?.name === 'AbortError' || err?.code === 'ETIMEDOUT') {
    return Object.assign(timeoutError(timeoutMs || GATEWAY_TIMEOUT_MS), { status: 504 });
  }
  const cause = err?.cause?.code || err?.cause?.message || err?.message || 'network error';
  return Object.assign(new Error(`Không kết nối được AI Gateway tại ${GATEWAY_URL} (${cause}).`), {
    code: 'ECONNREFUSED',
    status: 502,
  });
}

// Fetch + body read share one timeout (gatewayFetch only bounds headers so streaming callers can read SSE).
async function gatewayFetchJson(
  path,
  { method = 'GET', headers = {}, body, signal, timeoutMs = GATEWAY_TIMEOUT_MS } = {}
) {
  if (!isConfigured()) {
    throw Object.assign(new Error('AI Gateway chưa được cấu hình (thiếu AI_GATEWAY_API_KEY / LITELLM_MASTER_KEY).'), {
      code: 'ENOKEY',
      status: 503,
    });
  }
  const link = withTimeout(signal, timeoutMs, () => timeoutError(timeoutMs));
  try {
    const res = await fetchGatewayUrl(path, { method, headers, body, signal: link.signal });
    const text = await res.text().catch(() => '');
    let data = {};
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text.slice(0, 500) };
      }
    }
    return { res, data };
  } catch (err) {
    throw gatewayTransportError(err, signal, link, timeoutMs);
  } finally {
    link.clear();
  }
}

export async function readJsonSafe(res) {
  const text = await res.text().catch(() => '');
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 500) };
  }
}

export function gatewayHttpError(status, data) {
  const detail =
    (data && typeof data === 'object' && (data.error?.message || data.error || data.detail || data.message)) || '';
  const text = typeof detail === 'string' ? detail.slice(0, 300) : '';
  if (status === 401 || status === 403) {
    return `AI Gateway từ chối xác thực (${status}). Kiểm tra LITELLM_MASTER_KEY / AI_GATEWAY_API_KEY.`;
  }
  if (status === 404) {
    return `AI Gateway không tìm thấy model hoặc route này (404)${text ? `: ${text}` : ''}.`;
  }
  if (status === 429) return 'AI Gateway đang giới hạn tần suất (429), vui lòng thử lại sau.';
  if (status >= 500) return `AI Gateway tạm thời lỗi (${status})${text ? `: ${text}` : ''}.`;
  return `AI Gateway trả về lỗi ${status}${text ? `: ${text}` : ''}.`;
}

// Lấy danh sách model đang được định tuyến qua gateway (/v1/models).
export async function listGatewayModels({ signal, timeoutMs = GATEWAY_TIMEOUT_MS } = {}) {
  const started = Date.now();
  const { res, data } = await gatewayFetchJson('/v1/models', { signal, timeoutMs });
  if (!res.ok) {
    throw Object.assign(new Error(gatewayHttpError(res.status, data)), { status: 502, httpStatus: res.status });
  }
  const raw = Array.isArray(data?.data) ? data.data : [];
  const chatModels = raw
    .map((m) => (typeof m === 'string' ? m : m?.id))
    .filter((id) => typeof id === 'string' && id && !NON_CHAT_MODEL_RE.test(id));
  // Chatbot chỉ dùng nhóm model nội bộ (vd `bank-chat/*`) nếu gateway có cấu hình — nhóm này nằm ngoài
  // policy guardrail LiteLLM vì backend đã tự kiểm duyệt Lakera (tránh gửi prompt lên Lakera 2 lần).
  const prefix = chatModelPrefix();
  const scoped = prefix ? chatModels.filter((id) => id.startsWith(prefix)) : [];
  const models = scoped.length ? scoped : chatModels;
  modelsCache = { at: Date.now(), models };
  return { models, latencyMs: Date.now() - started };
}

// Danh mục model gần nhất (cập nhật mỗi lần probe/list) để phân giải model cho chat mà không tốn request.
let modelsCache = { at: 0, models: null };
const MODELS_CACHE_TTL_MS = 60000;

async function knownModels() {
  if (modelsCache.models && Date.now() - modelsCache.at < MODELS_CACHE_TTL_MS) return modelsCache.models;
  try {
    return (await listGatewayModels({ timeoutMs: Math.min(GATEWAY_TIMEOUT_MS, 3000) })).models;
  } catch {
    return modelsCache.models; // gateway tạm lỗi: dùng danh mục cũ (có thể null)
  }
}

// Tên model không kèm nhóm: `ollama/gpt-oss:20b` → `gpt-oss:20b`.
const baseModelName = (m) => String(m || '').replace(/^[^/]+\//, '');
const findByBase = (models, name) => {
  const base = baseModelName(name);
  return models.find((m) => m === base || baseModelName(m) === base) || null;
};

// Chuẩn hoá model client yêu cầu theo tên LiteLLM thực tế:
// - có trong danh mục → giữ nguyên; `gpt-oss:20b`/`ollama/gpt-oss:20b` → model cùng tên trong nhóm của chatbot
//   (vd `bank-chat/gpt-oss:20b`);
// - không gửi/không còn trong danh mục (UI cũ) → model mặc định của gateway.
// Không biết danh mục (gateway lỗi) → giữ yêu cầu để gateway tự trả lỗi rõ ràng.
export async function resolveChatModel(requested) {
  const models = await knownModels();
  const want = requested || DEFAULT_MODEL;
  if (!models?.length) return want;
  if (models.includes(want)) return want;
  return findByBase(models, want) || pickDefault(models);
}

export function resetGatewayModelsCache() {
  modelsCache = { at: 0, models: null };
}

// Danh mục MCP servers / A2A agents đăng ký trong LiteLLM (cho panel observability).
// Lỗi các endpoint phụ này không được làm gateway bị coi là offline.
async function fetchGatewayCatalog(path, { signal, timeoutMs = 3000 } = {}) {
  try {
    const { res, data } = await gatewayFetchJson(path, { signal, timeoutMs });
    if (!res.ok) return null;
    return data;
  } catch {
    return null;
  }
}

async function probeMcpServers({ signal, timeoutMs = 3000 } = {}) {
  const data = await fetchGatewayCatalog('/v1/mcp/server', { signal, timeoutMs });
  if (!Array.isArray(data)) return null;
  return data
    .map((s) => ({
      name: typeof s?.server_name === 'string' ? s.server_name : null,
      url: typeof s?.url === 'string' ? s.url : null,
      transport: typeof s?.transport === 'string' ? s.transport : null,
    }))
    .filter((s) => s.name);
}

async function probeAgents({ signal, timeoutMs = 3000 } = {}) {
  const data = await fetchGatewayCatalog('/v1/agents', { signal, timeoutMs });
  if (!Array.isArray(data)) return null;
  return data
    .map((a) => ({
      id: typeof a?.agent_id === 'string' ? a.agent_id : null,
      name: typeof a?.agent_name === 'string' ? a.agent_name : null,
      url: typeof a?.agent_card_params?.url === 'string' ? a.agent_card_params.url : null,
    }))
    .filter((a) => a.name || a.id);
}

function pickDefault(models) {
  const wanted = String(DEFAULT_MODEL || '').trim();
  if (!wanted) return models[0] || wanted;
  if (models.includes(wanted)) return wanted;
  return findByBase(models, wanted) || models[0] || wanted;
}

// Trạng thái công khai cho UI/API: tuyệt đối không trả master key.
export async function probeGateway({ signal, timeoutMs = GATEWAY_TIMEOUT_MS, includeCatalog = false } = {}) {
  const base = {
    provider: GATEWAY_PROVIDER,
    configured: isConfigured(),
    online: false,
    url: GATEWAY_URL,
    latencyMs: null,
    models: [],
    default: DEFAULT_MODEL,
    mcp: null,
    agents: null,
    error: null,
  };
  if (!isConfigured()) {
    return { ...base, error: 'Chưa cấu hình AI_GATEWAY_API_KEY (virtual key LiteLLM) cho backend.' };
  }
  const started = Date.now();
  try {
    const catalogTimeout = Math.min(timeoutMs, 3000);
    const [data, mcpServers, agents] = await Promise.all([
      listGatewayModels({ signal, timeoutMs }),
      includeCatalog ? probeMcpServers({ signal, timeoutMs: catalogTimeout }) : Promise.resolve(null),
      includeCatalog ? probeAgents({ signal, timeoutMs: catalogTimeout }) : Promise.resolve(null),
    ]);
    // Danh mục model lấy hoàn toàn từ LiteLLM (/v1/models) — backend không gọi trực tiếp Ollama.
    const models = data.models;
    return {
      ...base,
      online: true,
      latencyMs: Date.now() - started,
      models,
      default: pickDefault(models),
      ...(includeCatalog
        ? {
            mcp: mcpServers
              ? { online: true, count: mcpServers.length, servers: mcpServers }
              : { online: false, count: 0, servers: [] },
            agents: agents ? { online: true, count: agents.length, agents } : { online: false, count: 0, agents: [] },
          }
        : {}),
    };
  } catch (err) {
    return {
      ...base,
      latencyMs: Date.now() - started,
      error: err.message,
    };
  }
}

// Short TTL + singleflight cache for frequent status probes (/api/models, POC catalog). Different callers use
// different keys so their TTLs/payload shapes don't interfere; ttlMs=0 bypasses the cache (tests/refresh).
const probeCache = new Map();

export async function probeGatewayCached({ key = 'default', ttlMs = 3000, ...opts } = {}) {
  if (!(ttlMs > 0)) return probeGateway(opts);
  const now = Date.now();
  const hit = probeCache.get(key);
  if (hit?.value && now - hit.at < ttlMs) return hit.value;
  if (hit?.promise) return hit.promise;
  const promise = probeGateway(opts)
    .then((value) => {
      probeCache.set(key, { at: Date.now(), value, promise: null });
      return value;
    })
    .catch((err) => {
      probeCache.delete(key);
      throw err;
    });
  probeCache.set(key, { at: hit?.at ?? 0, value: hit?.value ?? null, promise });
  return promise;
}

export function clearGatewayCaches() {
  resetGatewayModelsCache();
  probeCache.clear();
}

export function gatewayPublicInfo() {
  return {
    provider: GATEWAY_PROVIDER,
    configured: isConfigured(),
    url: GATEWAY_URL,
    timeoutMs: GATEWAY_TIMEOUT_MS,
  };
}

// Mở một lượt chat completion dạng stream tới LiteLLM.
// `redaction` (xem redactionContext) để LiteLLM che dữ liệu cá nhân trước khi gọi model và khôi phục trong câu trả lời;
// guardrail ở gateway gỡ trường này khỏi request nên nó không tới model hay log.
export async function openGatewayChat({
  model,
  messages,
  tools,
  think,
  metadata,
  user,
  redaction,
  headers = {},
  signal,
  timeoutMs = 0,
}) {
  const body = {
    model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    temperature: 0.3,
    ...(Array.isArray(tools) && tools.length ? { tools, tool_choice: 'auto' } : {}),
    ...(think !== undefined ? { think } : {}),
    ...(user ? { user } : {}),
    ...(metadata ? { metadata } : {}),
    ...(redaction ? { bank_redaction: redaction } : {}),
  };
  const res = await gatewayFetch('/v1/chat/completions', {
    method: 'POST',
    headers: { Accept: 'text/event-stream', ...headers },
    body,
    signal,
    timeoutMs,
  });
  if (!res.ok) {
    const data = await readJsonSafe(res);
    throw Object.assign(new Error(gatewayHttpError(res.status, data)), {
      status: 502,
      httpStatus: res.status,
    });
  }
  return {
    response: res,
    requestId:
      res.headers.get('x-litellm-call-id') ||
      res.headers.get('x-request-id') ||
      res.headers.get('x-litellm-response-id') ||
      null,
  };
}
