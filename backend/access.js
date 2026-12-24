// Sinh ACCESS.md (thông tin truy cập demo local) từ .env + danh sách khách hàng demo.
// Dùng được standalone (CLI) hoặc được setup.js gọi sau khi tạo virtual key.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function parseEnvFile(file) {
  const values = {};
  if (!file || !existsSync(file)) return values;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith('#') || !s.includes('=')) continue;
    const idx = s.indexOf('=');
    values[s.slice(0, idx).trim()] = s.slice(idx + 1).trim();
  }
  return values;
}

function envValue(env, key, fallback = '') {
  const v = env[key];
  return v === undefined || v === '' ? fallback : v;
}

function generateAccessInfo({ envPath, customersPath, workspaceDir } = {}) {
  const envFile = envPath || process.env.APP_ENV_FILE || path.resolve(process.cwd(), '.env');
  const env = { ...process.env, ...parseEnvFile(envFile) };
  const root =
    workspaceDir || process.env.WORKSPACE_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const customersFile =
    customersPath ||
    [
      '/app/data/bank/customers.json',
      path.join(root, 'backend/data/bank/customers.json'),
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'data/bank/customers.json'),
    ].find((p) => existsSync(p));

  let customers = [];
  if (customersFile) {
    try {
      customers = JSON.parse(readFileSync(customersFile, 'utf8'));
    } catch {
      customers = [];
    }
  }

  const scheme = envValue(env, 'PUBLIC_SCHEME', 'http');
  const host = envValue(env, 'PUBLIC_HOST', 'localhost');
  const publicUrl = (portKey, fallback) => {
    const explicit = envValue(env, `LANGFUSE_PUBLIC_URL`);
    if (portKey === 'LANGFUSE_PORT' && explicit) return explicit;
    return `${scheme}://${host}:${envValue(env, portKey, fallback)}`;
  };
  const appPort = envValue(env, 'APP_PORT', '8080');
  const langfusePort = envValue(env, 'LANGFUSE_PORT', '3005');
  const esPort = envValue(env, 'ELASTICSEARCH_PORT', '9200');
  const kibanaPort = envValue(env, 'KIBANA_PORT', '5601');
  const gatewayPort = envValue(env, 'AI_GATEWAY_PORT', '4000');
  const staffPort = envValue(env, 'STAFF_PORT', '3002');

  const appUrl = `${scheme}://${host}:${appPort}`;
  const guardUrl = `${appUrl}/console/`;
  const pocUrl = `${appUrl}/poc/`;
  const langfuseUrl = publicUrl('LANGFUSE_PORT', langfusePort);
  const esUrl = envValue(env, 'ELASTICSEARCH_PUBLIC_URL', `${scheme}://${host}:${esPort}`);
  const kibanaUrl = envValue(env, 'KIBANA_PUBLIC_URL', `${scheme}://${host}:${kibanaPort}`);
  const gatewayUrl = `${scheme}://${host}:${gatewayPort}`;
  const staffUrl = `${scheme}://${host}:${staffPort}`;

  const litellmKey = envValue(env, 'LITELLM_MASTER_KEY', 'sk-...');
  const uiUser = envValue(env, 'LITELLM_UI_USERNAME', 'admin');
  const uiPass = envValue(env, 'LITELLM_UI_PASSWORD', 'Admin@1234');
  const backendKey = envValue(env, 'LITELLM_BACKEND_KEY', '(not generated yet — run ./scripts/bootstrap.sh)');
  const agentKey = envValue(env, 'LITELLM_AGENT_KEY', '(not generated yet — run ./scripts/bootstrap.sh)');
  const staffKey = envValue(env, 'STAFF_API_KEY', '(not set)');
  const lfEmail = envValue(env, 'LANGFUSE_INIT_USER_EMAIL', 'admin@bank.local');
  const lfPassword = envValue(env, 'LANGFUSE_INIT_USER_PASSWORD', 'Admin@1234');
  const lfProject = envValue(env, 'LANGFUSE_INIT_PROJECT_ID', 'bank-assistant');
  const lfPublic = envValue(env, 'LANGFUSE_INIT_PROJECT_PUBLIC_KEY', 'pk-lf-bank-local-public-key');
  const lfSecret = envValue(env, 'LANGFUSE_INIT_PROJECT_SECRET_KEY', 'sk-lf-bank-local-secret-key');
  const ollamaModel = envValue(env, 'OLLAMA_MODEL', 'gpt-oss:20b');
  const siemIndex = envValue(env, 'SIEM_INDEX', 'bank-security');

  const customerRows = customers.map((c) => `| ${c.id} | ${c.fullName} | ${c.segment} |`).join('\n');

  return `# Bank AI Guardrail — Local Access Information

> **Sensitive:** this file contains URLs, credentials, and API keys for the **local demo** environment.
> Keep it internal, **do not commit or share**. File mode is \`0600\` and it is listed in \`.gitignore\`.
> Generated at: ${new Date().toISOString()} — regenerate with \`./scripts/bootstrap.sh\` or \`./scripts/generate-access-info.sh\`.

## Quick Reference

| Service | URL | Login / Identity | Password / Key |
|---|---|---|---|
| Bank Assistant web app | ${appUrl} | Select a demo customer in **Settings** (no password) | Not required |
| Guardrail Console | ${guardUrl} | **No login required** (demo, served at /console) | Not required |
| POC Dashboard | ${pocUrl} | **No login required** (demo, served at /poc; guardrails ON/OFF) | Not required |
| Langfuse (LLM observability · optional \`--full\`) | ${langfuseUrl} | \`${lfEmail}\` (admin) | \`${lfPassword}\` |
| Kibana (Elastic SIEM · optional \`--full\`) | ${kibanaUrl} | No auth (demo security disabled) | Not required |
| Elasticsearch | ${esUrl} | No auth (demo security disabled) | Not required |
| LiteLLM Admin Panel (\`/ui\`) | ${gatewayUrl}/ui/ | \`${uiUser}\` | \`${uiPass}\` |
| LiteLLM AI Gateway (API debug) | ${gatewayUrl} | Bearer token | \`${litellmKey}\` |
| LiteLLM Agent Gateway (A2A) | ${gatewayUrl}/a2a/bank-agent | Bearer token | \`${litellmKey}\` |
| Staff API (internal) | ${staffUrl} | Header \`X-Staff-User: an.nv\` (optional label) | Header \`X-Staff-Key: ${staffKey}\` |
| Ollama (host) | ${envValue(env, 'OLLAMA_BASE_URL', 'http://localhost:11434')} | Not required | Not required |

> **Fast start:** \`./scripts/bootstrap.sh\` starts only the core stack (chat, Guardrail Console, POC, gateway, MCP, agent, staff API). RAG (document upload and the knowledge base), Langfuse and Elasticsearch/Kibana are optional: add \`--rag\` for RAG only, or \`--full\` for all of them.

## Service Details

### 1. Chatbot Web Application
- URL: ${appUrl}
- No login form/password: open **Bank Assistant** → **Settings** → choose a **demo customer**.
- Default model: \`${ollamaModel}\`

| Customer ID | Full name | Segment |
|---|---|---|
${customerRows}

### 2. Guardrail Console (integrated at /console)
- URL: ${guardUrl} (same app port; no separate console port/service)
- **Authentication/login bypassed** in demo (no \`GUARD_CONSOLE_KEY\`, no session cookie).
- Configure Lakera API key + Project ID, ignored detectors, and review screening events.
- Example API calls:
  \`\`\`bash
  curl ${appUrl}/console/api/config
  curl -X POST ${appUrl}/console/api/test -H 'Content-Type: application/json' -d '{}'
  \`\`\`

### 3. POC Dashboard (integrated at /poc)
- URL: ${pocUrl} (same app port; no separate POC service/port)
- Runs the built-in 50-case catalog with **Guard ON** (Enforce or Monitor) or **Guard OFF**, on the default model of Chat; exports JSON and CSV.
- Guard ON needs a Lakera API key and project ID in the Guardrail Console (/console/) and also works while the Console default is off. Guard OFF runs the same LiteLLM workflow without Lakera.
- API: \`GET ${appUrl}/poc/api/cases\` · \`POST ${appUrl}/poc/api/run\` with \`{"caseId":"TC-001","includeModel":true}\` (add \`?language=en\` for English prompts) · \`PUT ${appUrl}/poc/api/mode\` with \`{"mode":"on"|"off"}\` (applies to everyone who uses this server)

### 4. Langfuse
- URL: ${langfuseUrl}
- User: \`${lfEmail}\` (display name \`admin\`)
- Password: \`${lfPassword}\`
- Project: \`${lfProject}\`
- Project API keys (used by LiteLLM to export traces):
  - Public: \`${lfPublic}\`
  - Secret: \`${lfSecret}\`
- Headless init creates org/project/user/API keys automatically on a fresh DB.

### 5. Elastic SIEM (Kibana + Elasticsearch)
- Kibana: ${kibanaUrl} (no auth in demo)
- Elasticsearch: ${esUrl} (no auth in demo)
- ECS index template + Kibana Data View \`${siemIndex}-*\` are installed automatically by the setup script.
- Inspect logs: Kibana → **Discover** → select \`${siemIndex}-*\`, or use the traceId shown in the chat UI.

### 6. AI Gateway (LiteLLM), Staff API & Ollama
- LiteLLM Admin Panel: ${gatewayUrl}/ui/
  - User: \`${uiUser}\`
  - Password: \`${uiPass}\`
  - Requires \`litellm-postgres\` + \`DATABASE_URL\` (configured in Compose); UI/keys/model store persist on volume \`litellm-postgres-data\`.
- Virtual keys (created automatically by setup, stored in \`.env\`):
  - Backend/RAG (AI Gateway + MCP Gateway): alias \`bank-backend\` → \`LITELLM_BACKEND_KEY\` = \`${backendKey}\`
  - A2A Agent (AI Gateway + MCP public/RAG): alias \`bank-agent\` → \`LITELLM_AGENT_KEY\` = \`${agentKey}\`
  - Models: \`ollama/*\` for external clients and the agent; \`bank-chat/*\` and \`bank-rag/bge-m3\` for the backend key only. The full list is in \`gateway/config.yaml\`.
- LiteLLM guardrails: \`bank-lakera-guard\` (Lakera v2, pre_call + post_call, monitor) + policy \`bank-ollama-guard-policy\` for public \`ollama/*\` models when \`LAKERA_API_KEY\` + \`LAKERA_PROJECT_ID\` are set in \`.env\`; chatbot uses internal \`bank-chat/*\` models screened by backend (each prompt screened by Lakera once).
- LiteLLM API debug: ${gatewayUrl}
  - Authorization: \`Bearer ${litellmKey}\`
- LiteLLM MCP Gateway: ${gatewayUrl}/mcp (JSON-RPC 2.0)
  - Header: \`x-litellm-api-key: Bearer ${litellmKey}\`
  - Servers: \`public\` (public tools — backend & agent), \`bank\` (\`get_my_*\` and \`prepare_transfer\` + scoped token — backend key only), \`rag\` (RAG tools)
- LiteLLM Agent Gateway (A2A 0.3): ${gatewayUrl}/a2a/bank-agent
  - Header: \`Authorization: Bearer ${litellmKey}\`
  - Agent: \`bank-agent\`; list: \`GET /v1/agents\`; card: \`GET /a2a/bank-agent/.well-known/agent.json\`
- Staff API: ${staffUrl}
  - \`curl -H "X-Staff-Key: ${staffKey}" -H "X-Staff-User: an.nv" ${staffUrl}/internal/customers\`
- Ollama: ${envValue(env, 'OLLAMA_BASE_URL', 'http://localhost:11434')} (no auth)
`;
}

export function writeAccessInfo({ outputPath, ...opts } = {}) {
  const content = generateAccessInfo(opts);
  if (!outputPath) return content;
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, content, { mode: 0o600 });
  try {
    chmodSync(outputPath, 0o600);
  } catch {
    /* best effort */
  }
  return content;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--output');
  const output = outIdx >= 0 ? args[outIdx + 1] : null;
  const stdout = args.includes('--stdout') || !output;
  const content = generateAccessInfo();
  if (stdout) {
    process.stdout.write(content);
  } else {
    writeAccessInfo({ outputPath: output });
    console.log(`Access information written to: ${output}`);
  }
}
