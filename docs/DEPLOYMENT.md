# Deployment

| Field | Value |
|---|---|
| Version | 1.6.0 (release candidate; current branch also includes Unreleased changes from [`CHANGELOG.md`](../CHANGELOG.md)) |
| Targets | Docker Compose (local/demo/single host) · Helm chart (`charts/bank-ai-guardrail`) |
| Status | Reference implementation — apply [`SECURITY.md`](SECURITY.md) hardening before production |

## 1. Prerequisites

- Docker Engine 24+ with Compose v2 (or Kubernetes 1.27+ + Helm 3.14+).
- **Ollama** reachable from containers/pods (`OLLAMA_BASE_URL`, default `http://host.docker.internal:11434`) with `bge-m3` for embeddings and at least one chat model: `gpt-oss:20b` (default), `qwen3.8:27b` or `qwen3.5:9b` (6.6 GB, the lightest). Pull each model you want to offer (`ollama pull qwen3.5:9b`); the selectors in Chat and `/poc` list every chat model configured in the gateway, pulled or not.
- Node.js **>= 22.18** for local tooling/tests (`npm`, `node --test`); application images use `NODE_IMAGE=node:22-alpine` by default.
- Lakera Guard SaaS API key + Project ID (configure in `/console/` after start, or seed `LAKERA_API_KEY`/`LAKERA_PROJECT_ID` in `.env`). Configure the project policy and detectors in Lakera as needed; the app does not create detectors.

## 2. Configuration

`.env.example` is the authoritative annotated list. Key groups:

| Group | Variables |
|---|---|
| Publishing / edge | `APP_PORT=8080`, `APP_BIND=127.0.0.1` (set `0.0.0.0` only behind a trusted proxy), `BIND_ADDRESS=127.0.0.1`, `PUBLIC_SCHEME/HOST`, `NODE_IMAGE=node:22-alpine`, `FRONTEND_MAX_UPLOAD_BYTES=8388608`, `PROXY_TIMEOUT_MS=300000`, `ENABLE_HSTS=false`, **`ADMIN_BASIC_AUTH=user:pass`** (protects `/console` + `/poc`), `RATE_LIMIT_PER_MINUTE=600` (per-IP edge limit for `/api`, `/poc/api`, `/console/api`) |
| Gateway / models | `LITELLM_MASTER_KEY` (required), `LITELLM_BACKEND_KEY`, `LITELLM_AGENT_KEY`, `AI_GATEWAY_PORT`, `AI_GATEWAY_TIMEOUT_MS`, `OLLAMA_BASE_URL`, `OLLAMA_API_KEY`, `OLLAMA_MODEL`, `OLLAMA_THINK`, `CHAT_MODEL_PREFIX`, `RAG_MODEL_PREFIX`, `LITELLM_UI_USERNAME/PASSWORD`, `LITELLM_POSTGRES_*`, `LITELLM_SALT_KEY`, `MODELS_PROBE_CACHE_MS`, `POC_GATEWAY_CACHE_MS` |
| Guardrails | `LAKERA_API_KEY`, `LAKERA_PROJECT_ID`, `LAKERA_BASE_URL` (backend/Console Guard endpoint, `*.api.lakera.ai`), `LAKERA_API_BASE` (LiteLLM policy endpoint, appends `/v2/guard`), `GUARDRAIL_MODE`, `GUARDRAIL_FAIL_MODE` (demo default `open`; production `closed`), `GUARDRAIL_TIMEOUT_MS`, `GUARDRAIL_IGNORED_DETECTORS` (default `pii/name`), **`GUARDRAIL_REQUIRE_ACTIVE=true`** (production), `LAKERA_ALLOWED_HOSTS` + `LAKERA_ALLOW_HTTP_BASE_URL=true` only for self-hosted Lakera, `SYSTEM_PROMPT`, `LAKERA_PLATFORM_URL`/`LAKERA_PLATFORM_API_KEY` (TC-026 Platform API and POC per-request Lakera latency; use a Platform API key from Dashboard → API Access; also configurable masked in `/console`; Guard-key fallback is kept for compatibility) |
| RAG | `RAG_EMBEDDING_MODEL`, `RAG_EMBED_BATCH`, `RAG_EMBED_TIMEOUT_MS`, `RAG_MAX_UPLOAD_BYTES`, `RAG_MAX_CHARS`, `RAG_MAX_DOCS_PER_CONVERSATION`, `RAG_MIN_SCORE`, `RAG_INGEST_ALLOW_PII` (`true` default: PII recorded, not blocked), `RAG_SEED_KNOWLEDGE` |
| MCP / A2A | `BANK_MCP_TOKEN_SECRET` (required, ≥16 chars), `MCP_SERVERS`, `MCP_GATEWAY_TIMEOUT_MS`, `MCP_TOOLS_CACHE_TTL_MS`, `AGENT_MODEL`, `AGENT_TIMEOUT_MS`, `POC_MODEL_TIMEOUT_MS` (one POC model call, default 90 s), `CONVERSATION_MAX_MESSAGES`, `CONVERSATION_MAX_CHARS`, `CONVERSATION_TTL_MS` |
| Observability | `LANGFUSE_*` (`HOST`, `PUBLIC_URL`, `PROJECT_ID`, `PUBLIC_KEY`, `SECRET_KEY`, `ENVIRONMENT`, image/database/init settings), `SIEM_ENABLED`, `SIEM_INDEX`, `SIEM_TIMEOUT_MS`, `ELASTICSEARCH_URL`, `ELASTICSEARCH_PUBLIC_URL`, `KIBANA_PUBLIC_URL`, `STATUS_CACHE_TTL_MS` |
| Staff API / setup | `STAFF_API_KEY` (≥16 chars; missing/too short disables the Staff API and its process exits), `STAFF_PORT=3002`, `SETUP_WAIT_TIMEOUT_MS` |
| Demo only | Demo login passwords/DB defaults in `.env.example`; `scripts/bootstrap.sh` rotates generated secrets. Never reuse demo defaults in a shared environment. |

Advanced limits have safe built-in defaults and are read directly by the Node services. They are not wired into Compose or Helm; add them to the service environment only when needed:

| Service | Variable (default) |
|---|---|
| Backend, agent | `AI_GATEWAY_STREAM_IDLE_TIMEOUT_MS` (60000), `AI_GATEWAY_MAX_STREAM_BYTES` (2 MB), `AI_GATEWAY_MAX_OUTPUT_CHARS` (100000), `AI_GATEWAY_MAX_TOOL_CALLS` (8), `RAG_UPLOAD_TIMEOUT_MS` (180000), `RAG_DELETE_TIMEOUT_MS` (10000), `AGENT_MAX_BODY_BYTES` (8 MB) |
| POC | `POC_IMPORT_MAX_BYTES` (4 MB), `POC_ORG_MAX_DATASETS` (5), `POC_ORG_MAX_SAMPLES` (2000), `POC_ORG_MAX_PROMPT_CHARS` (4000), `POC_ORG_TTL_MS` (4 h), `POC_UPLOAD_MAX_TOTAL_BYTES` (32 MB) |
| Lakera Platform | `LAKERA_PLATFORM_PROJECT_ID` (Guard project), `LAKERA_PLATFORM_ALLOWED_HOSTS`, `LAKERA_PLATFORM_TIMEOUT_MS` (8000), `LAKERA_PLATFORM_LOGS_TIMEOUT_MS` (4000), `LAKERA_PLATFORM_LOGS_RETRY_MS` |

`NODE_ENV=production` (set in backend and frontend images) enforces the Lakera endpoint allowlist/HTTPS; local non-production runs/tests can target mock `http://127.0.0.1`.

## 3. Docker Compose

```bash
cp .env.example .env
# Edit required secrets/keys: LITELLM_MASTER_KEY, BANK_MCP_TOKEN_SECRET, STAFF_API_KEY, LAKERA_*; set ADMIN_BASIC_AUTH for admin UIs
./scripts/bootstrap.sh          # builds/pulls, starts stack, runs setup container, writes ACCESS.md
```

Bootstrap options: `--minimal`/`--fast` (default core stack without RAG: `rag-service` and bge-m3 embeddings are not run, `RAG_ENABLED=false`), `--rag` (core + RAG only, no Langfuse/SIEM), `--full` (adds RAG + Langfuse + Elasticsearch/Kibana), `--reset` (clean state; see [`OPERATIONS.md`](OPERATIONS.md#restore-defaults)), and `--init-env-only`. Set `BOOTSTRAP_SKIP_BUILD=1` when images are already built.

Manual equivalent: `docker compose up -d --build`, then `docker compose --profile tools run --rm setup` (creates LiteLLM virtual keys, Langfuse verification, SIEM index template/Data View, patches `.env`). Optional profiles: `rag` (`rag-service`; also set `RAG_ENABLED=true`, which Compose defaults to `false`), `observability` (Langfuse stack), `siem` (Elasticsearch + Kibana), `tools` (setup job). `bootstrap.sh --full` starts the first three and `--rag` only `rag`; without RAG the AI Gateway drops its `rag` MCP server, chat uploads are refused with a clear message and the attach button is disabled. Core healthchecks use `start_interval: 1s` during `start_period`, so dependent services start as soon as a dependency is ready instead of waiting for the 15 s interval. Helm always runs RAG. without it, integrations that are not running are switched off and those already running stay connected. Default `APP_BIND=127.0.0.1` binds localhost; set `APP_BIND=0.0.0.0` only behind a reverse proxy/ingress. `ADMIN_BASIC_AUTH` gates `/console` and `/poc`; `/api/*` remains open unless protected by ingress/auth.

Compose config check: `docker compose config -q`.

## 4. Container Images and Air-Gapped Deployments

Application images (`backend` shared by backend/rag/agent/staff/setup, `frontend`, `mcp-server`) build on one `NODE_IMAGE` (`node:22-alpine`). No nginx image. Build/push:

```bash
./scripts/build-images.sh registry.example.com/bank 1.6.0
docker push registry.example.com/bank/backend:1.6.0
docker push registry.example.com/bank/frontend:1.6.0
docker push registry.example.com/bank/mcp-server:1.6.0
```

Infrastructure images (LiteLLM, Postgres, Langfuse, ClickHouse, Redis, MinIO, Elasticsearch, Kibana) come from third-party registries. **Pin tags/digests (and mirror internally) before production**; the defaults in Compose/values are not fully pinned. Air-gapped flow:

```bash
docker compose config --images | sort -u > images.txt   # on connected host
docker pull $(cat images.txt) && docker save -o bank-images.tar $(cat images.txt)
docker load -i bank-images.tar                            # on air-gapped host
# or mirror images and point images.* / Compose image references to your registry
```

## 5. Kubernetes (Helm)

Chart path: `charts/bank-ai-guardrail` (see its README for values). Resource names follow `{{ include "bank.fullname" . }}` — default release `bank` yields `bank-bank-ai-guardrail-<component>` (or set `fullnameOverride: bank` for `bank-<component>`).

```bash
helm upgrade --install bank charts/bank-ai-guardrail \
  --namespace bank-ai-guardrail --create-namespace \
  --set images.backend.repository=registry.example.com/bank/backend --set images.backend.tag=1.6.0 \
  --set images.frontend.repository=registry.example.com/bank/frontend --set images.frontend.tag=1.6.0 \
  --set images.mcpServer.repository=registry.example.com/bank/mcp-server --set images.mcpServer.tag=1.6.0 \
  --set public.ollamaBaseUrl=http://ollama.example.internal:11434 \
  --set public.host=bank.example.com --set public.scheme=https
```

- Secrets: Chart generates random secrets on first install (retained on upgrade via `lookup`) or use `secrets.existingSecret` with the same keys (`LITELLM_MASTER_KEY`, `LITELLM_BACKEND_KEY`, `LITELLM_AGENT_KEY`, `BANK_MCP_TOKEN_SECRET`, `STAFF_API_KEY`, `LAKERA_*`, `GUARDRAIL_IGNORED_DETECTORS`, Postgres/Langfuse secrets). Set `secrets.lakeraApiKey`/`lakeraProjectId`/`lakeraApiBase` or configure via console after install.
- Setup Job (`setup.enabled=true`): post-install/post-upgrade hook creates virtual keys, verifies Langfuse, configures SIEM, patches the Secret and rolls backend, rag-service, bank-agent (RBAC allows all three Deployments).
- Persistence: PVCs for `guardrail`, `conversations`, `agent-conversations`, `rag` (plus infrastructure data volumes) when `persistence.enabled=true`; otherwise `emptyDir` (data lost on pod restart).
- Ingress: main `ingress.enabled`, separate `adminIngress` for LiteLLM/Langfuse/Kibana/Staff; restrict admin hosts to internal networks. Terminate TLS at ingress and enable HSTS (`frontendProxy.hsts: true`).
- Rollback: `helm rollback bank <revision> -n bank-ai-guardrail`; image tags should be immutable. `helm test` is not configured; use `/healthz` probes and post-deploy checks below.

## 6. TLS / Reverse Proxy

- Terminate TLS at ingress/LB; forward `X-Forwarded-Proto: https` (edge preserves it to backend).
- Body limit ≥ 8 MB for `/api/uploads`; timeouts ≥ 300 s for chat/upload (streaming responses).
- Keep `/console` and `/poc` private (SSO/IP allowlist or `ADMIN_BASIC_AUTH`); do not expose LiteLLM/Langfuse/ES/Kibana/Staff APIs publicly.
- Optional HSTS: set `ENABLE_HSTS=true` (Compose) / `frontendProxy.hsts: true` (Helm).

## 7. Post-Deploy Checklist

1. `curl -fsS http://<host>/healthz` and `/api/ping` return 200; backend `/api/guardrail/status` shows active after console configuration.
2. `docker compose ps` (or `kubectl get pods`) all healthy; RAG knowledge base seeded (`/api/rag/status` online; check logs `Kho kiến thức sẵn sàng`).
3. Configure Lakera in `/console/` (or env), test connection, verify the project policy/detectors (for example Prompt Attack and PII), verify `mode`/`failMode` and `GUARDRAIL_REQUIRE_ACTIVE=true` for production; enable **Screen output** explicitly if required (demo default only screens input).
4. Run one chat turn with a banking question and one upload (PDF/TXT) to verify Guard + RAG citations; check `/api/observability/status`. Verify Chat settings show only Enforce/Monitor and the footer reflects the mode sent (Chat does not follow Console mode).
5. Verify admin auth/ingress restriction on `/console`, `/poc`; confirm `.env`/secret files are 0600 and excluded from backups shared broadly.
6. Run `./scripts/verify.sh` on the release tag/commit before rollout.

### Upgrading from 1.5.0

1. Deploy all 1.6.0 images together (backend, frontend, mcp-server): chat uploads now send `X-Guard-Mode` to the RAG service and the POC Guard OFF path calls MCP tools through LiteLLM.
2. Compose: `./scripts/bootstrap.sh` now starts the minimal stack **without RAG** (`rag-service` stopped, `RAG_ENABLED=false`, ADR 0014). Use `--rag` (core + RAG) or `--full` when the demo needs document upload, the knowledge base or POC TC-004. A manual `docker compose up` needs `--profile rag` and `RAG_ENABLED=true` for RAG. Volumes, documents and keys are kept.
3. Helm: no value changes; the chart keeps RAG on (`RAG_ENABLED` unset).
4. Conversation documents stored before 1.6.0 have no screening summary (`guardrail: null`), so the chat shows no "flagged by Lakera" warning for them; re-upload to get it.

### Upgrading from 1.4.0

1. Back up the volumes ([`OPERATIONS.md`](OPERATIONS.md) §3), then deploy all 1.5.0 images together: internal headers and token scopes changed, so mixed versions reject each other's tokens.
2. Run the setup job again (`./scripts/bootstrap.sh`, or the Helm post-upgrade hook): LiteLLM key aliases, model groups and MCP server names changed to `bank-*` and `public`, `bank`, `rag`.
3. Existing Langfuse volumes keep their original project and keys; reset them or keep the old values in `.env`.
4. The RAG service re-seeds the knowledge base and removes the former per-bank copies on first start. A custom `RAG_KNOWLEDGE_DIR` must hold its files at the top level; subfolders are skipped with a warning.
5. Update saved Langfuse/Lakera/SIEM filters: traces are now `Bank Assistant Chat`, the POC user is `bank-poc`.
6. Browsers fall back to the default skin once, because the stored skin ids changed to neutral `blue` and `red` (1.6.0 adds the third skin `green`). POC preferences migrate from the legacy per-skin v5 key to the shared `bank-poc-dashboard-v6`; POC results are session-only in `bank-poc-session-v3`.

Operational procedures, monitoring gaps, backup/restore, secret rotation and troubleshooting: [`OPERATIONS.md`](OPERATIONS.md).
