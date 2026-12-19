// Setup runtime tự động (chạy trong container `setup` hoặc Job của Helm chart):
// - Tạo/cập nhật virtual key LiteLLM (bank-backend, bank-agent) đúng models/MCP/agent permission
// - Xác minh Langfuse project API keys (headless init tự tạo org/project/user/key)
// - Cấu hình Elasticsearch index template ECS + Kibana Data View (idempotent)
// - Sinh ACCESS.md (chế độ Docker local) hoặc patch Kubernetes Secret + rollout (chế độ Helm)
// Không yêu cầu python/curl/UI thủ công trên host.
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { parseEnvFile, writeAccessInfo } from './access.js';

const WORKSPACE_DIR = process.env.WORKSPACE_DIR || '/workspace';
const ENV_FILE = process.env.APP_ENV_FILE || path.join(WORKSPACE_DIR, '.env');
const WAIT_TIMEOUT_MS = Number(process.env.SETUP_WAIT_TIMEOUT_MS) || 300000;
// Nhóm model nội bộ của chatbot (gateway/config.yaml, Helm gateway.chatbotModelPrefix): nằm ngoài policy
// guardrail LiteLLM vì backend tự kiểm duyệt Lakera → chỉ cấp cho key bank-backend.
const CHAT_MODEL_PREFIX = String(process.env.CHAT_MODEL_PREFIX ?? 'bank-chat/').trim();
// Nhóm model embedding nội bộ của RAG service (`bank-rag/bge-m3` → Ollama bge-m3), cũng chỉ cấp cho bank-backend.
const RAG_MODEL_PREFIX = String(process.env.RAG_MODEL_PREFIX ?? 'bank-rag/').trim();
const NON_CHAT_MODEL_RE = /(?:^|[/:_-])(embed|embedding|bge|rerank|whisper|tts|speech)(?:$|[/:_-])/i;

const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const onlyValue = onlyArg ? onlyArg.slice('--only='.length) : process.env.SETUP_ONLY || '';
const ONLY = onlyValue
  ? new Set(
      onlyValue
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  : null;
const wants = (name) => !ONLY || ONLY.has('all') || ONLY.has(name);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const trimSlash = (s) => String(s || '').replace(/\/+$/, '');
const mask = (k) => (k && k.length > 12 ? `${k.slice(0, 6)}…${k.slice(-4)}` : k ? '••••' : '(trống)');

function loadEnv() {
  return { ...process.env, ...parseEnvFile(ENV_FILE) };
}

function writeEnvUpdates(updates) {
  if (!ENV_FILE || !fs.existsSync(ENV_FILE)) return;
  const lines = fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/);
  const seen = new Set();
  const out = [];
  for (const line of lines) {
    const s = line.trim();
    if (s && !s.startsWith('#') && s.includes('=')) {
      const key = s.slice(0, s.indexOf('=')).trim();
      if (Object.prototype.hasOwnProperty.call(updates, key)) {
        out.push(`${key}=${updates[key]}`);
        seen.add(key);
        continue;
      }
    }
    out.push(line);
  }
  for (const [key, value] of Object.entries(updates)) {
    if (!seen.has(key)) out.push(`${key}=${value}`);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  fs.writeFileSync(ENV_FILE, out.join('\n') + '\n');
  try {
    fs.chmodSync(ENV_FILE, 0o600);
  } catch {
    /* best effort */
  }
}

async function requestJson(url, { method = 'GET', headers = {}, body, timeoutMs = 10000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text().catch(() => '');
    let data = {};
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text.slice(0, 400) };
      }
    }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: { error: err?.name === 'AbortError' ? `timeout sau ${timeoutMs}ms` : err.message },
      error: err.message,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function waitFor(label, fn, timeoutMs = WAIT_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'chưa sẵn sàng';
  while (Date.now() < deadline) {
    try {
      const result = await fn();
      if (result) return result;
    } catch (err) {
      lastError = err.message;
    }
    await sleep(2000);
  }
  throw new Error(`${label} không sẵn sàng trong ${Math.round(timeoutMs / 1000)}s (${lastError})`);
}

// ---------- Kubernetes patch helper (Helm setup Job) ----------
function k8sRequest(method, apiPath, body, { ca, token, host, port }) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = https.request(
      {
        host,
        port: Number(port) || 443,
        path: apiPath,
        method,
        ca,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': method === 'PATCH' ? 'application/merge-patch+json' : 'application/json',
          Accept: 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(text);
          else reject(new Error(`Kubernetes API ${method} ${apiPath} → HTTP ${res.statusCode}: ${text.slice(0, 300)}`));
        });
      }
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function patchK8sSecret(updates) {
  const secretName = process.env.K8S_SECRET_NAME;
  if (!secretName) return false;
  const tokenPath = '/var/run/secrets/kubernetes.io/serviceaccount/token';
  const caPath = '/var/run/secrets/kubernetes.io/serviceaccount/ca.crt';
  const nsPath = '/var/run/secrets/kubernetes.io/serviceaccount/namespace';
  const token = fs.readFileSync(tokenPath, 'utf8').trim();
  const ca = fs.readFileSync(caPath);
  const namespace = process.env.K8S_NAMESPACE || fs.readFileSync(nsPath, 'utf8').trim();
  const host = process.env.KUBERNETES_SERVICE_HOST;
  const port = process.env.KUBERNETES_SERVICE_PORT || '443';
  if (!host) throw new Error('Thiếu KUBERNETES_SERVICE_HOST cho chế độ Kubernetes');
  const data = {};
  for (const [k, v] of Object.entries(updates)) data[k] = Buffer.from(String(v)).toString('base64');
  await k8sRequest(
    'PATCH',
    `/api/v1/namespaces/${namespace}/secrets/${secretName}`,
    { data },
    { ca, token, host, port }
  );
  const restarts = String(process.env.K8S_RESTART_DEPLOYMENTS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const stamp = new Date().toISOString();
  for (const deployment of restarts) {
    await k8sRequest(
      'PATCH',
      `/apis/apps/v1/namespaces/${namespace}/deployments/${deployment}`,
      { spec: { template: { metadata: { annotations: { 'kubectl.kubernetes.io/restartedAt': stamp } } } } },
      { ca, token, host, port }
    );
  }
  return true;
}

// ---------- LiteLLM virtual keys ----------
async function setupLiteLLM(env) {
  const base = trimSlash(process.env.LITELLM_GATEWAY_URL || 'http://ai-gateway:4000');
  const master = String(env.LITELLM_MASTER_KEY || process.env.LITELLM_MASTER_KEY || '').trim();
  if (!master) throw new Error('Thiếu LITELLM_MASTER_KEY');
  const auth = { Authorization: `Bearer ${master}` };
  await waitFor('LiteLLM gateway', async () => {
    const r = await requestJson(`${base}/health/readiness`, { headers: auth, timeoutMs: 4000 });
    return r.ok;
  });
  const modelsRes = await requestJson(`${base}/v1/models`, { headers: auth });
  if (!modelsRes.ok) throw new Error(`Không lấy được models từ LiteLLM (HTTP ${modelsRes.status})`);
  const models = (modelsRes.data?.data || []).map((m) => m?.id).filter(Boolean);
  if (!models.length) throw new Error('LiteLLM chưa có model nào trong model_list');
  console.log(`[setup] LiteLLM models: ${models.join(', ')}`);
  // bank-backend → model chatbot + model embedding RAG (không bị LiteLLM guardrail quét trùng với backend);
  // bank-agent → chỉ model chat công khai (được policy guardrail LiteLLM kiểm duyệt).
  const chatbotModels = CHAT_MODEL_PREFIX ? models.filter((m) => m.startsWith(CHAT_MODEL_PREFIX)) : [];
  const ragModels = RAG_MODEL_PREFIX ? models.filter((m) => m.startsWith(RAG_MODEL_PREFIX)) : [];
  const publicModels = models.filter(
    (m) =>
      !(CHAT_MODEL_PREFIX && m.startsWith(CHAT_MODEL_PREFIX)) &&
      !(RAG_MODEL_PREFIX && m.startsWith(RAG_MODEL_PREFIX)) &&
      !NON_CHAT_MODEL_RE.test(m)
  );
  if (CHAT_MODEL_PREFIX && !chatbotModels.length) {
    console.warn(
      `[setup] Không thấy model ${CHAT_MODEL_PREFIX}* trên LiteLLM — bank-backend dùng toàn bộ model (prompt có thể bị LiteLLM guardrail quét trùng).`
    );
  }
  if (RAG_MODEL_PREFIX && !ragModels.length) {
    console.warn(
      `[setup] Không thấy model ${RAG_MODEL_PREFIX}* trên LiteLLM — RAG service sẽ không gọi được embedding.`
    );
  }
  const chatModels = chatbotModels.length ? chatbotModels : models.filter((m) => !NON_CHAT_MODEL_RE.test(m));
  const backendModels = [...new Set([...chatModels, ...ragModels])];

  let agentIds = [];
  const agentsRes = await requestJson(`${base}/v1/agents`, { headers: auth });
  if (agentsRes.ok && Array.isArray(agentsRes.data)) {
    agentIds = agentsRes.data.filter((a) => a && a.agent_name === 'bank-agent' && a.agent_id).map((a) => a.agent_id);
  }
  if (!agentIds.length)
    console.warn('[setup] Chưa thấy agent bank-agent trên LiteLLM — key sẽ không có quyền gọi agent.');

  const keysRes = await requestJson(`${base}/key/list?return_full_object=true&size=100`, { headers: auth });
  const existingByAlias = {};
  if (keysRes.ok && Array.isArray(keysRes.data?.keys)) {
    for (const k of keysRes.data.keys) {
      if (k && typeof k === 'object' && k.key_alias) existingByAlias[k.key_alias] = k;
    }
  }

  const updates = {};
  const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

  async function ensureKey(alias, envVar, service, mcpServers, models) {
    // Key của agent bank-agent được gắn agent_id để LiteLLM UI hiển thị "Active" thay vì "Needs Setup".
    const agentId = alias === 'bank-agent' ? agentIds[0] || null : null;
    const current = String(env[envVar] || '').trim();
    let state = 'missing';
    let keyInfo;
    if (current) {
      const infoRes = await requestJson(`${base}/key/info?key=${encodeURIComponent(current)}`, { headers: auth });
      if (infoRes.ok) {
        keyInfo = infoRes.data?.info || infoRes.data;
        if (keyInfo && !keyInfo.blocked) {
          const perms = keyInfo.object_permission || {};
          const servers = perms.mcp_servers || [];
          const agents = perms.agents || [];
          const keyModels = keyInfo.models || [];
          // So khớp đúng tập model (thừa cũng phải cập nhật, vd key cũ còn quyền ollama/* gây quét trùng).
          const needsModels = !sameSet(keyModels, models);
          const needsMcp = !sameSet(servers, mcpServers);
          const needsAgents = agentIds.length > 0 && !sameSet(agents, agentIds);
          // Đổi tên alias key (bank-backend/bank-agent → bank-backend/bank-agent) khi nâng cấp deployment cũ.
          const needsAlias = (keyInfo.key_alias || null) !== alias;
          // LiteLLM UI hiển thị agent là "Needs Setup" khi agent chưa có virtual key gắn agent_id.
          // Gắn key bank-agent vào đúng agent_id để trạng thái chuyển "Active" (không cần bấm setup thủ công trên UI).
          const needsAgentLink = Boolean(agentId) && (keyInfo.agent_id || null) !== agentId;
          state = needsModels || needsMcp || needsAgents || needsAgentLink || needsAlias ? 'update' : 'ok';
        }
      }
    }
    if (state === 'ok') {
      console.log(`[setup] ${alias}: dùng virtual key sẵn có (${mask(current)})`);
      return;
    }
    if (state === 'update') {
      const upd = await requestJson(`${base}/key/update`, {
        method: 'POST',
        headers: auth,
        body: {
          key: current,
          key_alias: alias,
          models,
          metadata: { service, tags: ['bank', service] },
          object_permission: { mcp_servers: mcpServers, agents: agentIds },
          ...(agentId ? { agent_id: agentId } : {}),
        },
      });
      if (!upd.ok)
        throw new Error(
          `Không cập nhật được quyền key ${alias}: HTTP ${upd.status} ${JSON.stringify(upd.data).slice(0, 200)}`
        );
      console.log(
        `[setup] ${alias}: cập nhật alias/quyền models (${models.join(', ')})/MCP/agent${agentId ? ' + gắn agent_id' : ''} cho key ${mask(current)}`
      );
      return;
    }
    if (existingByAlias[alias]) {
      await requestJson(`${base}/key/delete`, { method: 'POST', headers: auth, body: { key_aliases: [alias] } });
    }
    const gen = await requestJson(`${base}/key/generate`, {
      method: 'POST',
      headers: auth,
      body: {
        key_alias: alias,
        models,
        metadata: { service, tags: ['bank', service] },
        object_permission: { mcp_servers: mcpServers, agents: agentIds },
        rpm_limit: 120,
        tpm_limit: 200000,
        ...(agentId ? { agent_id: agentId } : {}),
      },
    });
    const key = gen.data?.key;
    if (!gen.ok || !key)
      throw new Error(
        `Không tạo được virtual key ${alias}: HTTP ${gen.status} ${JSON.stringify(gen.data).slice(0, 200)}`
      );
    updates[envVar] = key;
    env[envVar] = key;
    console.log(`[setup] ${alias}: đã tạo virtual key ${mask(key)} → ${envVar}`);
  }

  await ensureKey('bank-backend', 'LITELLM_BACKEND_KEY', 'bank-backend', ['public', 'bank', 'rag'], backendModels);
  await ensureKey('bank-agent', 'LITELLM_AGENT_KEY', 'bank-agent', ['public', 'rag'], publicModels);

  if (Object.keys(updates).length) {
    if (process.env.K8S_SECRET_NAME) {
      await patchK8sSecret(updates);
      console.log('[setup] Đã cập nhật Kubernetes Secret và rollout backend/bank-agent/rag-service');
    } else {
      writeEnvUpdates(updates);
      console.log('[setup] Đã ghi virtual key vào .env');
    }
  }
  return updates;
}

// ---------- Langfuse headless init verification ----------
async function setupLangfuse(env) {
  const base = trimSlash(process.env.LANGFUSE_HOST || 'http://langfuse-web:3000');
  await waitFor('Langfuse health', async () => {
    const r = await requestJson(`${base}/api/public/health`, { timeoutMs: 5000 });
    return r.ok;
  });
  const pub = String(env.LANGFUSE_INIT_PROJECT_PUBLIC_KEY || process.env.LANGFUSE_PUBLIC_KEY || '').trim();
  const sec = String(env.LANGFUSE_INIT_PROJECT_SECRET_KEY || process.env.LANGFUSE_SECRET_KEY || '').trim();
  if (!pub || !sec) throw new Error('Thiếu LANGFUSE_INIT_PROJECT_PUBLIC_KEY / SECRET_KEY');
  const auth = { Authorization: `Basic ${Buffer.from(`${pub}:${sec}`).toString('base64')}` };
  const projectId = String(env.LANGFUSE_INIT_PROJECT_ID || process.env.LANGFUSE_PROJECT_ID || '').trim();
  const projects = await waitFor('Langfuse project API key', async () => {
    const r = await requestJson(`${base}/api/public/projects`, { headers: auth, timeoutMs: 5000 });
    if (r.ok && Array.isArray(r.data?.data)) return r.data.data;
    return false;
  });
  const found = projectId ? projects.find((p) => p?.id === projectId) : projects[0];
  if (!found) {
    throw new Error(
      `Langfuse API key hợp lệ nhưng không thấy project "${projectId}". ` +
        'Nếu volume Langfuse đã tồn tại từ deployment cũ, hãy dùng đúng bộ key cũ hoặc xoá volume langfuse-* để init lại.'
    );
  }
  console.log(
    `[setup] Langfuse OK: project=${found.id} (${found.name || ''}) — headless init đã tạo sẵn user/admin + API keys`
  );
}

// ---------- Elasticsearch + Kibana SIEM ----------
async function setupSiem(env) {
  const es = trimSlash(process.env.ELASTICSEARCH_URL || 'http://elasticsearch:9200');
  const kibana = trimSlash(process.env.KIBANA_URL || 'http://kibana:5601');
  const prefix =
    String(env.SIEM_INDEX || process.env.SIEM_INDEX || 'bank-security')
      .replace(/[^a-z0-9._-]/gi, '')
      .toLowerCase() || 'bank-security';
  await waitFor('Elasticsearch cluster', async () => {
    const r = await requestJson(`${es}/_cluster/health`, { timeoutMs: 6000 });
    return r.ok && ['green', 'yellow'].includes(r.data?.status);
  });
  const templatePath = process.env.SIEM_TEMPLATE_PATH || path.join(WORKSPACE_DIR, 'siem/index-template.json');
  const templateRaw = fs.readFileSync(templatePath, 'utf8').replaceAll('bank-security', prefix);
  const template = JSON.parse(templateRaw);
  const putTemplate = await requestJson(`${es}/_index_template/${prefix}-template`, {
    method: 'PUT',
    body: template,
    timeoutMs: 15000,
  });
  if (!putTemplate.ok) {
    throw new Error(
      `Không cài được index template ${prefix}: HTTP ${putTemplate.status} ${JSON.stringify(putTemplate.data).slice(0, 200)}`
    );
  }
  // Giảm tải cluster single-node cho các index đã tồn tại.
  await requestJson(`${es}/${prefix}-*/_settings`, {
    method: 'PUT',
    body: { index: { number_of_replicas: 0, refresh_interval: '5s' } },
    timeoutMs: 10000,
  }).catch(() => undefined);

  await waitFor('Kibana', async () => {
    const r = await requestJson(`${kibana}/api/status`, { timeoutMs: 8000 });
    return r.ok;
  });
  const view = await requestJson(`${kibana}/api/saved_objects/index-pattern/${prefix}-*`, {
    method: 'POST',
    headers: { 'kbn-xsrf': 'true' },
    body: { attributes: { title: `${prefix}-*`, timeFieldName: '@timestamp' } },
    timeoutMs: 10000,
  });
  if (!view.ok && view.status !== 409) {
    throw new Error(
      `Không tạo được Kibana Data View ${prefix}-*: HTTP ${view.status} ${JSON.stringify(view.data).slice(0, 200)}`
    );
  }
  console.log(
    `[setup] Elastic SIEM OK: template ${prefix}-template + Data View ${prefix}-* (${view.status === 409 ? 'đã tồn tại' : 'đã tạo'})`
  );
}

// ---------- ACCESS.md ----------
function setupAccess(env) {
  void env;
  if (process.env.K8S_SECRET_NAME) return; // Trên Kubernetes dùng Ingress/Secret, không ghi ACCESS.md local
  const out = process.env.ACCESS_OUTPUT || path.join(WORKSPACE_DIR, 'ACCESS.md');
  try {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    writeAccessInfo({ outputPath: out, envPath: ENV_FILE, workspaceDir: WORKSPACE_DIR });
    console.log(`[setup] Đã ghi ${out}`);
  } catch (err) {
    console.warn(`[setup] Không ghi được ACCESS.md: ${err.message}`);
  }
}

async function main() {
  const env = loadEnv();
  if (wants('langfuse')) await setupLangfuse(env);
  if (wants('siem')) await setupSiem(env);
  if (wants('litellm')) await setupLiteLLM(loadEnv());
  if (wants('access')) setupAccess(loadEnv());
  console.log('[setup] Hoàn tất.');
}

main().catch((err) => {
  console.error(`[setup] LỖI: ${err.message}`);
  process.exit(1);
});
