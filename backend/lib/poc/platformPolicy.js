// Lakera Platform API (Policies V2 + Projects beta) integration for TC-026.
// Reads the live project's assigned policy/threshold and can create a policy at L1–L4 and optionally apply it.
// Secrets stay server-side; only sanitized policy/project metadata is returned to the POC UI.
import { loadConfig } from '../guardrailStore.js';
import { withTimeout } from '../http.js';
import { auditLakeraPolicyChange } from '../observability/audit.js';

const PLATFORM_DOCS_URL = 'https://docs.lakera.ai/docs/policies';
const PLATFORM_THRESHOLDS = {
  1: 'l1_confident',
  2: 'l2_very_likely',
  3: 'l3_likely',
  4: 'l4_less_likely',
};
const LEVEL_BY_THRESHOLD = Object.fromEntries(
  Object.entries(PLATFORM_THRESHOLDS).map(([level, threshold]) => [threshold, Number(level)])
);
const TIMEOUT_MS = () => Number(process.env.LAKERA_PLATFORM_TIMEOUT_MS) || 8000;
// Conservative detector set used only when cloning a project that currently uses the Default Policy (no
// custom policy/detectors to copy). Mirrors the managed prompt/content/PII/link defenses in the dashboard.
const DEFAULT_POLICY_DETECTORS = [
  { type: 'prompt_attack', location: 'user::content' },
  { type: 'prompt_attack', location: 'assistant::content' },
  ...['hate', 'sexual', 'profanity', 'violence', 'weapons', 'crime', 'self_harm'].flatMap((kind) => [
    { type: `moderated_content/${kind}`, location: 'user::content' },
    { type: `moderated_content/${kind}`, location: 'assistant::content' },
  ]),
  ...['address', 'credit_card', 'email', 'ip_address', 'name', 'phone_number'].map((kind) => ({
    type: `pii/${kind}`,
    location: 'user::content',
  })),
  { type: 'unknown_links', location: 'user::content' },
  { type: 'unknown_links', location: 'assistant::content' },
];

// The policy that this process replaced last, so TC-026 can put it back. `policyId` is null for the Default Policy, which
// the Platform API cannot assign; that one is restored in the Lakera dashboard. Lost on restart; the backend log keeps both IDs.
let replaced = null;

class PlatformPolicyError extends Error {
  constructor(message, { status = 502, code = 'platform_error', details = null } = {}) {
    super(message);
    this.name = 'PlatformPolicyError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function platformBaseUrl() {
  const raw = String(process.env.LAKERA_PLATFORM_URL || 'https://platform.lakera.ai').trim();
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new PlatformPolicyError('LAKERA_PLATFORM_URL không hợp lệ.', { status: 503, code: 'config' });
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new PlatformPolicyError('LAKERA_PLATFORM_URL chỉ hỗ trợ http/https.', { status: 503, code: 'config' });
  }
  if (url.username || url.password) {
    throw new PlatformPolicyError('LAKERA_PLATFORM_URL không được chứa thông tin đăng nhập.', {
      status: 503,
      code: 'config',
    });
  }
  if (process.env.NODE_ENV === 'production') {
    const host = url.hostname.toLowerCase();
    const extra = String(process.env.LAKERA_PLATFORM_ALLOWED_HOSTS || process.env.LAKERA_ALLOWED_HOSTS || '')
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
    const allowed = host === 'platform.lakera.ai' || extra.includes(host);
    if (!allowed) {
      throw new PlatformPolicyError(
        'LAKERA_PLATFORM_URL không nằm trong danh sách cho phép (platform.lakera.ai hoặc LAKERA_PLATFORM_ALLOWED_HOSTS).',
        { status: 503, code: 'config' }
      );
    }
    if (url.protocol !== 'https:' && process.env.LAKERA_ALLOW_HTTP_BASE_URL !== 'true') {
      throw new PlatformPolicyError('Production yêu cầu HTTPS cho Lakera Platform URL.', {
        status: 503,
        code: 'config',
      });
    }
  }
  return url.origin;
}

function platformConfig() {
  const guard = loadConfig();
  const apiKey = String(guard.platformApiKey || process.env.LAKERA_PLATFORM_API_KEY || guard.apiKey || '').trim();
  const projectId = String(process.env.LAKERA_PLATFORM_PROJECT_ID || guard.projectId || '').trim();
  return {
    apiKey,
    projectId,
    configured: Boolean(apiKey && projectId),
    baseUrl: (() => {
      try {
        return platformBaseUrl();
      } catch {
        return null;
      }
    })(),
  };
}

function sanitizeMessage(value, fallback) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  return text || fallback;
}

async function platformRequest(path, { method = 'GET', body, signal, apiKey } = {}) {
  const baseUrl = platformBaseUrl();
  const timeoutMs = TIMEOUT_MS();
  const link = withTimeout(signal, timeoutMs, () =>
    Object.assign(new Error(`Timeout sau ${timeoutMs}ms`), { name: 'TimeoutError' })
  );
  let res;
  let text;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method,
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: link.signal,
    });
    text = await res.text().catch(() => '');
  } catch (err) {
    if (signal?.aborted)
      throw new PlatformPolicyError('Yêu cầu Platform API đã bị huỷ.', { status: 499, code: 'aborted' });
    if (link.timedOut()) {
      throw new PlatformPolicyError(`Lakera Platform API không phản hồi trong ${timeoutMs}ms.`, {
        status: 504,
        code: 'timeout',
      });
    }
    const cause = err?.cause?.code || err?.cause?.message || err?.message || 'network error';
    throw new PlatformPolicyError(`Không kết nối được Lakera Platform API (${cause}).`, {
      status: 502,
      code: 'network',
    });
  } finally {
    link.clear();
  }
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = null;
  }
  if (!res.ok) {
    const upstream = data && typeof data === 'object' ? sanitizeMessage(data.message || data.error, '') : '';
    if (res.status === 401) {
      throw new PlatformPolicyError(
        `Platform API từ chối API key (HTTP 401). Cần API key từ AI Guardrails Dashboard → API Access (đặt LAKERA_PLATFORM_API_KEY nếu khác Guard API key)${upstream ? `: ${upstream}` : '.'}`,
        { status: 502, code: 'unauthorized' }
      );
    }
    if (res.status === 403) {
      throw new PlatformPolicyError(
        `Platform API từ chối thao tác (HTTP 403 — API key read-only, Policies V2 chưa bật hoặc hết quota policy)${upstream ? `: ${upstream}` : '.'}`,
        { status: 502, code: 'forbidden' }
      );
    }
    if (res.status === 410) {
      throw new PlatformPolicyError(
        `Endpoint Platform API đã ngừng hỗ trợ (HTTP 410)${upstream ? `: ${upstream}` : '.'}`,
        { status: 502, code: 'retired' }
      );
    }
    if (res.status === 404) {
      throw new PlatformPolicyError(
        `Không tìm thấy project/policy trên Platform API (HTTP 404)${upstream ? `: ${upstream}` : '.'}`,
        {
          status: 502,
          code: 'not_found',
        }
      );
    }
    throw new PlatformPolicyError(`Platform API trả về HTTP ${res.status}${upstream ? `: ${upstream}` : '.'}`, {
      status: 502,
      code: 'upstream',
    });
  }
  if (!data || typeof data !== 'object') {
    throw new PlatformPolicyError('Platform API trả về dữ liệu không phải JSON hợp lệ.', {
      status: 502,
      code: 'invalid_response',
    });
  }
  return data;
}

function levelFromThreshold(threshold) {
  return LEVEL_BY_THRESHOLD[threshold] || null;
}

function thresholdForLevel(level) {
  return PLATFORM_THRESHOLDS[Number(level)] || null;
}

function normalizePolicy(raw) {
  const policy = raw?.policy && typeof raw.policy === 'object' ? raw.policy : raw;
  if (!policy || typeof policy !== 'object') return null;
  const threshold = typeof policy.default_threshold === 'string' ? policy.default_threshold : null;
  const level = levelFromThreshold(threshold);
  const detectors = Array.isArray(policy.detectors)
    ? policy.detectors
        .map((item) => ({
          ...(item && typeof item === 'object' ? item : {}),
          type: typeof item?.type === 'string' ? item.type : null,
          location: typeof item?.location === 'string' ? item.location : null,
        }))
        .filter((item) => item.type && item.location)
    : [];
  return {
    id: typeof policy.policy_id === 'string' ? policy.policy_id : typeof policy.id === 'string' ? policy.id : null,
    name: typeof policy.name === 'string' ? policy.name : null,
    versionId: Number.isFinite(Number(policy.version_id)) ? Number(policy.version_id) : null,
    defaultThreshold: threshold,
    level,
    detectors,
    detectorsCount: detectors.length,
    customGuardrailIds: Array.isArray(policy.custom_guardrails)
      ? policy.custom_guardrails.map((item) => (typeof item?.id === 'string' ? item.id : null)).filter(Boolean)
      : [],
    updatedAt: typeof policy.updated_at === 'string' ? policy.updated_at : null,
    projects: Array.isArray(policy.projects)
      ? policy.projects.map((project) => ({
          id: typeof project?.id === 'string' ? project.id : null,
          name: typeof project?.name === 'string' ? project.name : null,
          action: project?.action === 'detect' || project?.action === 'enforce' ? project.action : null,
        }))
      : [],
  };
}

function normalizeProject(raw) {
  const project = raw?.project && typeof raw.project === 'object' ? raw.project : raw;
  if (!project || typeof project !== 'object') return null;
  return {
    id: typeof project.project_id === 'string' ? project.project_id : null,
    name: typeof project.name === 'string' ? project.name : null,
    policyId: typeof project.policy_id === 'string' && project.policy_id ? project.policy_id : null,
    action: project.action === 'detect' || project.action === 'enforce' ? project.action : null,
    projectMetadata:
      project.project_metadata &&
      typeof project.project_metadata === 'object' &&
      !Array.isArray(project.project_metadata)
        ? project.project_metadata
        : undefined,
  };
}

async function fetchProject(projectId, { apiKey, signal }) {
  const data = await platformRequest(`/api/v1-beta/projects/${encodeURIComponent(projectId)}`, { apiKey, signal });
  return normalizeProject(data);
}

async function fetchPolicy(policyId, { apiKey, signal }) {
  const data = await platformRequest(`/api/v1/policies/${encodeURIComponent(policyId)}`, { apiKey, signal });
  return normalizePolicy(data);
}

// Returns the live project + assigned policy threshold (or a clear unavailable snapshot; never throws for reads).
export async function getPlatformPolicySnapshot({ signal } = {}) {
  const config = platformConfig();
  if (!config.configured) {
    return {
      available: false,
      configured: false,
      beta: true,
      docsUrl: PLATFORM_DOCS_URL,
      reason: 'missing_config',
      error: null,
    };
  }
  try {
    const project = await fetchProject(config.projectId, { apiKey: config.apiKey, signal });
    if (!project) {
      return {
        available: false,
        configured: true,
        beta: true,
        docsUrl: PLATFORM_DOCS_URL,
        reason: 'invalid_project',
        error: 'Platform API không trả về thông tin project hợp lệ.',
      };
    }
    const policy = project.policyId
      ? await fetchPolicy(project.policyId, { apiKey: config.apiKey, signal })
      : {
          id: null,
          name: 'AI Guardrails Default Policy',
          versionId: null,
          defaultThreshold: 'l4_less_likely',
          level: 4,
          detectors: [],
          detectorsCount: null,
          customGuardrailIds: [],
          updatedAt: null,
          projects: [],
          isDefault: true,
        };
    return {
      available: true,
      configured: true,
      beta: true,
      docsUrl: PLATFORM_DOCS_URL,
      project: {
        id: config.projectId,
        name: project.name,
        policyId: project.policyId,
        action: project.action,
      },
      policy: policy ? { ...policy, isDefault: Boolean(policy.isDefault) } : null,
      // Only while the policy that replaced it is still the live one.
      previous:
        replaced && replaced.projectId === config.projectId && replaced.by === project.policyId ? replaced : null,
      error: null,
    };
  } catch (err) {
    return {
      available: false,
      configured: true,
      beta: true,
      docsUrl: PLATFORM_DOCS_URL,
      reason: err?.code || 'platform_error',
      error: err?.message || 'Không đọc được policy hiện tại từ Platform API.',
    };
  }
}

export async function applyPolicyToProject(policyId, { level = null, signal } = {}) {
  try {
    const result = await putPolicyOnProject(policyId, { signal });
    auditLakeraPolicyChange({ policyId: result.policyId, level: result.policy?.level ?? level, applied: true });
    return result;
  } catch (err) {
    // A request that was refused before it reached Lakera (4xx of our own) changed nothing.
    if (err.status >= 500)
      auditLakeraPolicyChange({ policyId: String(policyId), level, applied: false, error: err.message });
    throw err;
  }
}

async function putPolicyOnProject(policyId, { signal }) {
  const config = platformConfig();
  if (!config.configured || !config.apiKey || !config.projectId) {
    throw new PlatformPolicyError('Chưa cấu hình API key / Project ID cho Lakera Platform API.', {
      status: 400,
      code: 'missing_config',
    });
  }
  const id = String(policyId || '').trim();
  if (!/^[A-Za-z0-9._:-]{3,120}$/.test(id)) {
    throw new PlatformPolicyError('Policy ID không hợp lệ.', { status: 400, code: 'invalid_policy' });
  }
  const project = await fetchProject(config.projectId, { apiKey: config.apiKey, signal });
  if (!project?.name) {
    throw new PlatformPolicyError('Không đọc được tên project trên Platform API để áp policy.', {
      status: 502,
      code: 'project_read',
    });
  }
  const updated = await platformRequest(`/api/v1-beta/projects/${encodeURIComponent(config.projectId)}`, {
    method: 'PUT',
    apiKey: config.apiKey,
    signal,
    body: {
      name: project.name,
      policy_id: id,
      ...(project.action ? { action: project.action } : {}),
      ...(project.projectMetadata ? { project_metadata: project.projectMetadata } : {}),
    },
  });
  const normalized = normalizeProject(updated) || project;
  if (project.policyId !== id) replaced = { projectId: config.projectId, policyId: project.policyId, by: id };
  console.log(`[poc] policy ${project.policyId || 'default'} -> ${id}`);
  const policy = await fetchPolicy(id, { apiKey: config.apiKey, signal }).catch(() => null);
  return {
    available: true,
    applied: true,
    policyId: id,
    policy,
    project: {
      id: config.projectId,
      name: normalized.name || project.name,
      policyId: id,
      action: normalized.action || project.action,
    },
  };
}

export async function createPlatformPolicy({ level, name, apply = false, signal } = {}) {
  const config = platformConfig();
  if (!config.configured || !config.apiKey || !config.projectId) {
    throw new PlatformPolicyError('Chưa cấu hình API key / Project ID cho Lakera Platform API.', {
      status: 400,
      code: 'missing_config',
    });
  }
  const numericLevel = Number(level);
  const threshold = thresholdForLevel(numericLevel);
  if (!threshold) {
    throw new PlatformPolicyError('Mức policy phải là L1, L2, L3 hoặc L4.', { status: 400, code: 'invalid_level' });
  }
  let cleanName = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  if (!cleanName) {
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    cleanName = `Bank AI Guardrail POC L${numericLevel} ${stamp}`;
  }
  if (cleanName.length < 2) {
    throw new PlatformPolicyError('Tên policy quá ngắn.', { status: 400, code: 'invalid_name' });
  }

  // Preserve the live detector/custom-guardrail configuration when cloning into a new policy version.
  let project = null;
  let existingPolicy = null;
  try {
    project = await fetchProject(config.projectId, { apiKey: config.apiKey, signal });
    if (project?.policyId) existingPolicy = await fetchPolicy(project.policyId, { apiKey: config.apiKey, signal });
  } catch (err) {
    // Only a project or policy that no longer exists has nothing to copy. After any other failure the new policy would
    // silently lose the detectors and custom guardrails of the live one.
    if (err?.code !== 'not_found') throw err;
  }
  const detectors = existingPolicy?.detectors?.length ? existingPolicy.detectors : DEFAULT_POLICY_DETECTORS;
  const cleanedDetectors = detectors.map((detector) =>
    Object.fromEntries(Object.entries(detector).filter(([, value]) => value !== null && value !== undefined))
  );
  const customGuardrailIds = existingPolicy?.customGuardrailIds || [];
  const created = await platformRequest('/api/v1/policies', {
    method: 'POST',
    apiKey: config.apiKey,
    signal,
    body: {
      name: cleanName,
      default_threshold: threshold,
      ...(cleanedDetectors.length ? { detectors: cleanedDetectors } : {}),
      ...(customGuardrailIds.length ? { custom_guardrail_ids: customGuardrailIds } : {}),
    },
  });
  const policyId =
    (typeof created.id === 'string' && created.id) ||
    (typeof created.policy_id === 'string' && created.policy_id) ||
    (typeof created.policy?.policy_id === 'string' && created.policy.policy_id) ||
    null;
  if (!policyId) {
    throw new PlatformPolicyError('Platform API đã tạo policy nhưng không trả về policy ID.', {
      status: 502,
      code: 'invalid_response',
    });
  }
  let applied = false;
  let projectResult = null;
  if (apply) {
    try {
      const appliedResult = await applyPolicyToProject(policyId, { level: numericLevel, signal });
      applied = true;
      projectResult = appliedResult.project;
    } catch (err) {
      throw new PlatformPolicyError(`Đã tạo policy ${policyId} nhưng chưa áp được vào project: ${err.message}`, {
        status: 502,
        code: 'apply_failed',
        details: { policyId, level: numericLevel },
      });
    }
  }
  if (!applied) auditLakeraPolicyChange({ policyId, level: numericLevel, applied: false });
  return {
    available: true,
    applied,
    policyId,
    policy: {
      id: policyId,
      name: cleanName,
      defaultThreshold: threshold,
      level: numericLevel,
      detectorsCount: detectors.length,
      detectors,
      customGuardrailIds,
    },
    project:
      projectResult ||
      (project
        ? { id: config.projectId, name: project.name, policyId: project.policyId, action: project.action }
        : null),
  };
}
