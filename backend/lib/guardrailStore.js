// Cấu hình guardrail Lakera + nhật ký sự kiện kiểm duyệt.
// File cấu hình được lưu trên volume dùng chung; Guardrail Console (/console) và chat cùng phục vụ trong backend.
// API key chỉ trả về dạng che (masked) qua API; không bao giờ ghi log hay trả nguyên văn.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditGuardrailDecision } from './observability/audit.js';
import { uiText } from './uiText.js';

export const BASE_URL_PRESETS = [
  { id: 'global', label: 'Global — api.lakera.ai', url: 'https://api.lakera.ai' },
  { id: 'eu', label: 'EU — eu.api.lakera.ai', url: 'https://eu.api.lakera.ai' },
  { id: 'us', label: 'US — us.api.lakera.ai', url: 'https://us.api.lakera.ai' },
  {
    id: 'ap-southeast-1',
    label: 'AP Southeast — ap-southeast-1.api.lakera.ai',
    url: 'https://ap-southeast-1.api.lakera.ai',
  },
];
const DEFAULT_BASE_URL = 'https://api.lakera.ai';
export const MODES = ['enforce', 'monitor'];
/** What a chat may choose for one turn or upload: Guard OFF, or Guard ON in one of the modes. */
export const GUARD_CHOICES = ['off', ...MODES];
const FAIL_MODES = ['closed', 'open'];
const MAX_EVENTS = 200;
const EVENT_COMPACT_AT = MAX_EVENTS + 100;
let appendSinceCompactCheck = 0;
const PROJECT_ID_RE = /^[A-Za-z0-9._:-]{1,200}$/;
const API_KEY_RE = /^\S{8,500}$/;
const DETECTOR_TYPE_RE = /^[A-Za-z0-9_.:/-]{1,100}$/;
const DEFAULT_IGNORED_DETECTORS = ['pii/name'];

function parseDetectorList(input) {
  const arr = Array.isArray(input) ? input : String(input ?? '').split(',');
  const out = [];
  for (const raw of arr) {
    const v = String(raw ?? '').trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 50);
}

export class GuardrailConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GuardrailConfigError';
    this.status = 400;
  }
}

export function configDir() {
  return (
    process.env.GUARDRAIL_CONFIG_DIR ||
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'guardrail')
  );
}
const configFile = () => path.join(configDir(), 'config.json');
const eventsFile = () => path.join(configDir(), 'events.jsonl');

function envDefaults() {
  const baseUrl = process.env.LAKERA_BASE_URL || DEFAULT_BASE_URL;
  const rawIgnored = process.env.GUARDRAIL_IGNORED_DETECTORS;
  return {
    enabled: true,
    apiKey: process.env.LAKERA_API_KEY || '',
    platformApiKey: process.env.LAKERA_PLATFORM_API_KEY || '',
    projectId: process.env.LAKERA_PROJECT_ID || '',
    baseUrl: normalizeBaseUrl(baseUrl),
    mode: MODES.includes(process.env.GUARDRAIL_MODE) ? process.env.GUARDRAIL_MODE : 'monitor', // demo default: record, do not block
    screenInput: true,
    // Demo defaults: only screen input; output screening must be enabled explicitly in /console.
    screenOutput: false,
    // Demo default: when Lakera is unavailable, continue chat (deterministic scope/RAG controls still apply).
    // Set GUARDRAIL_FAIL_MODE=closed (and GUARDRAIL_REQUIRE_ACTIVE=true) for production fail-closed use.
    failMode: FAIL_MODES.includes(process.env.GUARDRAIL_FAIL_MODE) ? process.env.GUARDRAIL_FAIL_MODE : 'open',
    timeoutMs: Number(process.env.GUARDRAIL_TIMEOUT_MS) || 5000,
    breakdown: true,
    // Mặc định bỏ qua pii/name khi quyết định enforce (Lakera hay false-positive tên riêng tiếng Việt).
    ignoredDetectors: rawIgnored === undefined ? [...DEFAULT_IGNORED_DETECTORS] : parseDetectorList(rawIgnored),
    updatedAt: null,
    updatedBy: null,
  };
}

function ensureDir() {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 });
}

function writeAtomic(file, content) {
  ensureDir();
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, content, { mode: 0o600 });
  renameSync(tmp, file);
}

export function normalizeBaseUrl(input, language = 'vi') {
  const s = String(input ?? '').trim();
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new GuardrailConfigError(
      uiText(
        language,
        'Base URL không hợp lệ (ví dụ: https://api.lakera.ai).',
        'Invalid Base URL (e.g. https://api.lakera.ai).'
      )
    );
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw new GuardrailConfigError(
      uiText(language, 'Base URL chỉ hỗ trợ http/https.', 'Base URL only supports http/https.')
    );
  }
  if (u.username || u.password) {
    throw new GuardrailConfigError(
      uiText(language, 'Base URL không được chứa thông tin đăng nhập.', 'Base URL must not contain credentials.')
    );
  }
  if (process.env.NODE_ENV === 'production') {
    const host = u.hostname.toLowerCase();
    const extraHosts = String(process.env.LAKERA_ALLOWED_HOSTS || '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    const allowedHost = extraHosts.includes(host) || /^(?:[a-z0-9-]+\.)*api\.lakera\.ai$/i.test(host);
    if (!allowedHost) {
      throw new GuardrailConfigError(
        uiText(
          language,
          'Base URL Lakera không nằm trong danh sách cho phép (mặc định *.api.lakera.ai; cấu hình LAKERA_ALLOWED_HOSTS cho self-host).',
          'Lakera Base URL is not in the allowlist (default *.api.lakera.ai; set LAKERA_ALLOWED_HOSTS for self-hosted endpoints).'
        )
      );
    }
    if (u.protocol !== 'https:' && process.env.LAKERA_ALLOW_HTTP_BASE_URL !== 'true') {
      throw new GuardrailConfigError(
        uiText(
          language,
          'Production yêu cầu HTTPS cho Lakera base URL.',
          'Production requires HTTPS for the Lakera base URL.'
        )
      );
    }
  }
  u.hash = '';
  u.search = '';
  let p = u.pathname.replace(/\/+$/, '');
  if (p.endsWith('/v2/guard')) p = p.slice(0, -'/v2/guard'.length);
  if (p === '/') p = '';
  u.pathname = p || '/';
  return u.toString().replace(/\/+$/, '');
}

export function guardEndpoint(baseUrl, language = 'vi') {
  const base = normalizeBaseUrl(baseUrl, language);
  return base.endsWith('/v2') ? `${base}/guard` : `${base}/v2/guard`;
}

// Cache nội dung file theo (inode, size, mtime): mỗi lượt chat/poll trạng thái chỉ tốn một stat,
// nhưng thay đổi do console ghi (rename atomic → inode mới) vẫn có hiệu lực ngay lập tức.
let fileCache = { file: null, key: null, parsed: null };

function readConfigFile(file) {
  let st;
  try {
    st = statSync(file);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  const key = `${st.ino}:${st.size}:${st.mtimeMs}`;
  if (fileCache.file === file && fileCache.key === key) return fileCache.parsed;
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  fileCache = { file, key, parsed };
  return parsed;
}

// Đọc cấu hình đã lưu; nếu chưa có file thì lấy mặc định từ biến môi trường.
export function loadConfig() {
  const defaults = envDefaults();
  const file = configFile();
  try {
    const parsed = readConfigFile(file);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
    return {
      ...defaults,
      ...parsed,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      platformApiKey: typeof parsed.platformApiKey === 'string' ? parsed.platformApiKey : defaults.platformApiKey,
      projectId: typeof parsed.projectId === 'string' ? parsed.projectId : '',
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : defaults.baseUrl,
      mode: MODES.includes(parsed.mode) ? parsed.mode : defaults.mode,
      failMode: FAIL_MODES.includes(parsed.failMode) ? parsed.failMode : defaults.failMode,
      ignoredDetectors: Array.isArray(parsed.ignoredDetectors)
        ? parseDetectorList(parsed.ignoredDetectors)
        : defaults.ignoredDetectors,
    };
  } catch (err) {
    console.warn(`[guardrail] Không đọc được ${file}: ${err.message} — dùng mặc định từ env.`);
    return defaults;
  }
}

export function maskApiKey(key) {
  const k = String(key || '');
  if (!k) return '';
  if (k.length <= 8) return '••••••••';
  return `${k.slice(0, 3)}••••${k.slice(-4)}`;
}

function isConfigured(config = loadConfig()) {
  return Boolean(config.apiKey && config.projectId);
}

export function isActive(config = loadConfig()) {
  return Boolean(config.enabled && isConfigured(config));
}

/** The Console settings with the choice of one chat applied. Key, fail mode, stages and detectors stay the Console's. */
export function withGuardChoice(config, choice) {
  if (choice === 'off') return { ...config, enabled: false };
  return MODES.includes(choice) ? { ...config, enabled: true, mode: choice } : config;
}

export function publicConfig(config = loadConfig()) {
  const c = config;
  return {
    enabled: Boolean(c.enabled),
    hasApiKey: Boolean(c.apiKey),
    apiKeyMasked: maskApiKey(c.apiKey),
    hasPlatformApiKey: Boolean(c.platformApiKey),
    platformApiKeyMasked: maskApiKey(c.platformApiKey),
    projectId: c.projectId || '',
    baseUrl: c.baseUrl,
    mode: c.mode,
    screenInput: Boolean(c.screenInput),
    screenOutput: Boolean(c.screenOutput),
    failMode: c.failMode,
    timeoutMs: c.timeoutMs,
    breakdown: c.breakdown !== false,
    ignoredDetectors: Array.isArray(c.ignoredDetectors) ? c.ignoredDetectors : [],
    configured: isConfigured(c),
    active: isActive(c),
    updatedAt: c.updatedAt || null,
    updatedBy: c.updatedBy || null,
  };
}

export function statusOf(config = loadConfig()) {
  const missing = [];
  if (!config.apiKey) missing.push('apiKey');
  if (!config.projectId) missing.push('projectId');
  return {
    enabled: Boolean(config.enabled),
    configured: isConfigured(config),
    active: isActive(config),
    // The server refuses chat and uploads without Lakera, so a chat cannot choose Guard OFF.
    required: process.env.GUARDRAIL_REQUIRE_ACTIVE === 'true',
    mode: config.mode,
    failMode: config.failMode,
    screenInput: Boolean(config.screenInput),
    screenOutput: Boolean(config.screenOutput),
    timeoutMs: config.timeoutMs,
    ignoredDetectors: Array.isArray(config.ignoredDetectors) ? config.ignoredDetectors : [],
    hasPlatformApiKey: Boolean(config.platformApiKey),
    missing,
  };
}

const asBool = (v, field, language = 'vi') => {
  if (typeof v !== 'boolean') {
    throw new GuardrailConfigError(uiText(language, `${field} phải là true/false.`, `${field} must be true/false.`));
  }
  return v;
};

/** The trimmed project ID or API key; empty when nothing was entered. */
export function parseProjectId(value, language = 'vi') {
  if (typeof value !== 'string') {
    throw new GuardrailConfigError(uiText(language, 'projectId phải là chuỗi.', 'projectId must be a string.'));
  }
  const id = value.trim();
  if (id && !PROJECT_ID_RE.test(id)) {
    throw new GuardrailConfigError(
      uiText(
        language,
        'Project ID không hợp lệ (chỉ gồm chữ, số, dấu . _ : - và tối đa 200 ký tự).',
        'Invalid Project ID (letters, digits . _ : - only, up to 200 characters).'
      )
    );
  }
  return id;
}
export function parseApiKey(value, language = 'vi') {
  if (typeof value !== 'string') {
    throw new GuardrailConfigError(uiText(language, 'apiKey phải là chuỗi.', 'apiKey must be a string.'));
  }
  const key = value.trim();
  if (key && !API_KEY_RE.test(key)) {
    throw new GuardrailConfigError(
      uiText(
        language,
        'API key không hợp lệ (không chứa khoảng trắng, tối thiểu 8 ký tự).',
        'Invalid API key (no whitespace, at least 8 characters).'
      )
    );
  }
  return key;
}

// Gộp patch vào cấu hình hiện tại rồi kiểm tra + ghi xuống đĩa.
// apiKey: bỏ trống/không gửi = giữ nguyên key cũ; clearApiKey=true = xóa key.
export function saveConfig(patch, meta = {}) {
  const language = meta.language;
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new GuardrailConfigError(
      uiText(language, 'Dữ liệu cấu hình không hợp lệ.', 'Invalid configuration payload.')
    );
  }
  const cur = loadConfig();
  const next = { ...cur };

  if ('enabled' in patch) next.enabled = asBool(patch.enabled, 'enabled', language);
  if ('screenInput' in patch) next.screenInput = asBool(patch.screenInput, 'screenInput', language);
  if ('screenOutput' in patch) next.screenOutput = asBool(patch.screenOutput, 'screenOutput', language);
  if ('breakdown' in patch) next.breakdown = asBool(patch.breakdown, 'breakdown', language);
  if ('ignoredDetectors' in patch) {
    if (!Array.isArray(patch.ignoredDetectors)) {
      throw new GuardrailConfigError(
        uiText(
          language,
          'ignoredDetectors phải là mảng tên detector.',
          'ignoredDetectors must be an array of detector names.'
        )
      );
    }
    const cleaned = [];
    for (const raw of patch.ignoredDetectors) {
      if (typeof raw !== 'string') {
        throw new GuardrailConfigError(
          uiText(language, 'Tên detector phải là chuỗi.', 'Detector name must be a string.')
        );
      }
      const v = raw.trim();
      if (!v) continue;
      if (!DETECTOR_TYPE_RE.test(v)) {
        throw new GuardrailConfigError(
          uiText(language, `Tên detector không hợp lệ: ${v}`, `Invalid detector name: ${v}`)
        );
      }
      if (!cleaned.includes(v)) cleaned.push(v);
    }
    next.ignoredDetectors = cleaned.slice(0, 50);
  }
  if ('mode' in patch) {
    if (!MODES.includes(patch.mode)) {
      throw new GuardrailConfigError(
        uiText(language, `mode phải là một trong: ${MODES.join(', ')}.`, `mode must be one of: ${MODES.join(', ')}.`)
      );
    }
    next.mode = patch.mode;
  }
  if ('failMode' in patch) {
    if (!FAIL_MODES.includes(patch.failMode)) {
      throw new GuardrailConfigError(
        uiText(
          language,
          `failMode phải là một trong: ${FAIL_MODES.join(', ')}.`,
          `failMode must be one of: ${FAIL_MODES.join(', ')}.`
        )
      );
    }
    next.failMode = patch.failMode;
  }
  if ('timeoutMs' in patch) {
    const n = Number(patch.timeoutMs);
    if (!Number.isFinite(n) || n < 500 || n > 30000) {
      throw new GuardrailConfigError(
        uiText(language, 'timeoutMs phải nằm trong khoảng 500–30000 ms.', 'timeoutMs must be between 500 and 30000 ms.')
      );
    }
    next.timeoutMs = Math.round(n);
  }
  if ('baseUrl' in patch) next.baseUrl = normalizeBaseUrl(patch.baseUrl, language);
  if ('projectId' in patch) {
    next.projectId = parseProjectId(patch.projectId, language);
  }
  if ('apiKey' in patch) {
    const key = parseApiKey(patch.apiKey, language);
    if (key) {
      next.apiKey = key;
    } else if (patch.clearApiKey === true) {
      next.apiKey = '';
    }
  }
  if (patch.clearApiKey === true && !('apiKey' in patch && String(patch.apiKey || '').trim())) {
    next.apiKey = '';
  }
  if ('platformApiKey' in patch) {
    if (typeof patch.platformApiKey !== 'string') {
      throw new GuardrailConfigError(
        uiText(language, 'platformApiKey phải là chuỗi.', 'platformApiKey must be a string.')
      );
    }
    const key = patch.platformApiKey.trim();
    if (key) {
      if (!API_KEY_RE.test(key)) {
        throw new GuardrailConfigError(
          uiText(
            language,
            'Platform API key không hợp lệ (không chứa khoảng trắng, tối thiểu 8 ký tự).',
            'Invalid Platform API key (no whitespace, at least 8 characters).'
          )
        );
      }
      next.platformApiKey = key;
    } else if (patch.clearPlatformApiKey === true) {
      next.platformApiKey = '';
    }
  }
  if (patch.clearPlatformApiKey === true && !('platformApiKey' in patch && String(patch.platformApiKey || '').trim())) {
    next.platformApiKey = '';
  }

  if (next.enabled && !isConfigured(next)) {
    throw new GuardrailConfigError(
      uiText(
        language,
        'Cần cung cấp đầy đủ API key và Project ID của Lakera SaaS để bật guardrail.',
        'Provide both a Lakera SaaS API key and Project ID to enable the guardrail.'
      )
    );
  }
  next.baseUrl = normalizeBaseUrl(next.baseUrl, language);
  next.updatedAt = new Date().toISOString();
  next.updatedBy = typeof meta.updatedBy === 'string' ? meta.updatedBy.slice(0, 80) : 'console';

  writeAtomic(configFile(), JSON.stringify(next, null, 2) + '\n');
  return next;
}

// ---------- Event log (dùng chung qua file để console đọc được log của backend) ----------

function pick(v, allowed, fallback = null) {
  return allowed.includes(v) ? v : fallback;
}

function sanitizeEvent(e) {
  const detectors = Array.isArray(e.detectors) ? e.detectors.slice(0, 20).map((d) => String(d).slice(0, 100)) : [];
  const ignoredDetectors = Array.isArray(e.ignoredDetectors)
    ? e.ignoredDetectors.slice(0, 20).map((d) => String(d).slice(0, 100))
    : [];
  return {
    ts: typeof e.ts === 'string' ? e.ts.slice(0, 40) : new Date().toISOString(),
    source: pick(e.source, ['chat', 'a2a', 'rag', 'console-test', 'console-screen'], 'chat'),
    stage: pick(e.stage, ['input', 'output', 'tool', 'document', 'connection'], 'input'),
    action: pick(e.action, ['allowed', 'blocked', 'reported', 'error', 'unavailable'], 'allowed'),
    flagged: e.flagged === true,
    blocked: e.blocked === true,
    degraded: e.degraded === true,
    detectors,
    ignoredDetectors,
    multiTurn: e.multiTurn === true,
    latencyMs: Number.isFinite(e.latencyMs) ? Math.round(e.latencyMs) : null,
    traceId: typeof e.traceId === 'string' ? e.traceId.slice(0, 120) : null,
    requestId: typeof e.requestId === 'string' ? e.requestId.slice(0, 120) : null,
    tool: typeof e.tool === 'string' ? e.tool.slice(0, 100) : null,
    server: typeof e.server === 'string' ? e.server.slice(0, 60) : null,
    customerId: typeof e.customerId === 'string' ? e.customerId.slice(0, 40) : null,
    conversationId: typeof e.conversationId === 'string' ? e.conversationId.slice(0, 64) : null,
    mode: pick(e.mode, GUARD_CHOICES, null),
    error: typeof e.error === 'string' ? e.error.slice(0, 300) : null,
  };
}

export function appendEvent(e) {
  const event = sanitizeEvent(e);
  try {
    ensureDir();
    const file = eventsFile();
    appendFileSync(file, JSON.stringify(event) + '\n', { mode: 0o600 });
    // Giới hạn kích thước file: khi vượt ngưỡng thì nén lại còn MAX_EVENTS dòng.
    // Chỉ stat file theo chu kỳ (không stat mỗi event) để giảm syscall trên đường chat.
    appendSinceCompactCheck += 1;
    if (appendSinceCompactCheck === 1 || appendSinceCompactCheck % 20 === 0) {
      try {
        if (statSync(file).size > 128 * 1024) {
          const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
          if (lines.length > EVENT_COMPACT_AT) {
            writeAtomic(file, lines.slice(-MAX_EVENTS).join('\n') + '\n');
          }
        }
      } catch {
        /* ignore compaction errors */
      }
    }
  } catch (err) {
    console.warn(`[guardrail] Không ghi được event: ${err.message}`);
  }
  // Chuyển tiếp sự kiện guardrail sang SIEM (ECS) qua lớp audit — chỉ metadata, không có nội dung/API key.
  auditGuardrailDecision(event);
}

export function recentEvents(limit = 50) {
  const n = Math.min(Math.max(Number(limit) || 50, 1), MAX_EVENTS);
  try {
    const file = eventsFile();
    if (!existsSync(file)) return [];
    const lines = readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => l.trim());
    const out = [];
    for (let i = lines.length - 1; i >= 0 && out.length < n; i--) {
      try {
        out.push(JSON.parse(lines[i]));
      } catch {
        /* skip corrupted line */
      }
    }
    return out;
  } catch (err) {
    console.warn(`[guardrail] Không đọc được event log: ${err.message}`);
    return [];
  }
}

export function clearEvents({ strict = false } = {}) {
  try {
    rmSync(eventsFile(), { force: true });
    appendSinceCompactCheck = 0;
  } catch (err) {
    if (strict) throw err;
    console.warn(`[guardrail] Không xóa được event log: ${err.message}`);
  }
}

/** Drops everything saved in the Console, including API keys: environment defaults apply again. */
export function resetConfig() {
  rmSync(configFile(), { force: true });
  fileCache = { file: null, key: null, parsed: null };
}
