# Architecture

| Field | Value |
|---|---|
| System | Bank AI Guardrail — AI/Agent/MCP Gateway + guarded banking assistant |
| Version | 1.4.0 (release candidate) |
| Status | Reference implementation; single-instance demo topology unless scaled per Operations |
| Patterns | C4 + arc42, ADR (Nygard) |

## 1. Goals and Constraints

- **Safety:** guard every model interaction with Lakera Guard plus deterministic scope/RAG controls; fail closed by default.
- **Single control plane:** LiteLLM is the only path to Ollama and exposes MCP + A2A gateways; browser never sees master keys.
- **Grounded answers:** isolated RAG service with brand-isolated knowledge bases and per-conversation document ownership.
- **Observability:** one trace/conversation ID flows through backend, LiteLLM, MCP, RAG, Langfuse and Elastic SIEM.
- **Operable packaging:** Docker Compose for local/demo; Helm chart for Kubernetes; no extra runtime images (Node.js edge proxy replaces nginx).
- **Constraints:** Node.js >= 22.18 tooling; Ollama runs outside Compose; demo auth (passwordless customer login, guest capability, unauthenticated `/console` and `/poc`) is not internet-safe; stateful stores are single-instance file/in-memory stores.

## 2. Context and Container View

```mermaid
flowchart TB
  user[Customer / POC operator<br/>browser] -->|HTTPSameOrigin| fe[Frontend edge proxy<br/>server.mjs + static SPA]
  fe -->|/api, /console, /poc/api| be[Backend<br/>server.js: chat, uploads, feedback, console, POC]
  fe -->|/console UI assets| be

  be -->|OpenAI-compatible| gw[LiteLLM AI/Agent/MCP Gateway]
  be -->|Guard API v2| lk[(Lakera Guard SaaS)]
  be -->|REST ingest/search| rag[RAG service]
  be -->|OTLP traces| lf[(Langfuse)]
  be -->|ECS bulk| es[(Elasticsearch + Kibana)]

  gw -->|chat + embeddings| ollama[(Ollama on host)]
  gw -->|JSON-RPC /mcp| mcp[MCP server<br/>public + bank tools]
  gw -->|A2A 0.3| agent[bank-agent]
  agent -->|shared chat pipeline| be
  agent -->|documents| rag
  rag -->|embeddings| gw
  rag -->|guard ingest| lk
  rag -->|traces / SIEM| lf
  rag -->|traces / SIEM| es
  gw -->|traces| lf
  staff[Staff API<br/>isolated container] -->|ECS| es
```

| Container | Code | Responsibility |
|---|---|---|
| Frontend | `frontend/` | Vite/React SPA (chat site + `/poc`), Node edge proxy (`server.mjs`): static gzip/ETag caching, CSP/security headers, API proxy with streaming passthrough, JSON gzip, upload limit 8 MB. |
| Backend | `backend/server.js`, `backend/lib/` | Chat stream + persistence, Lakera guardrails, RAG upload/delete proxies, demo auth, feedback, Guardrail Console, POC API, observability aggregation. |
| Guardrails | `backend/lib/guardrail*.js` | Lakera `/v2/guard` client, policy evaluation (enforce/monitor, fail-closed/open, ignored detectors), config store on volume, POC runtime thresholds. |
| RAG | `backend/lib/rag/*`, `rag.js` | Extract (PDF/DOCX/text/HTML), one-time Lakera ingest screening, chunking, bge-m3 embeddings via LiteLLM, hybrid retrieval, REST + MCP tools, conversation ownership. |
| MCP server | `mcp/server.js` | Streamable-HTTP JSON-RPC tools: public banking tools + `get_my_*` scoped by HS256 MCP token. |
| A2A agent | `backend/agent.js` | A2A 0.3 `message/send` + `message/stream`, reuses chat pipeline (guardrails + RAG + MCP). |
| Staff API | `backend/staff.js` | Internal notes API on private network, `X-Staff-Key`, never reaches chat/RAG prompts. |
| Frontend UI | `frontend/src/components`, `frontend/src/poc` | Chat widget + observability panel; POC workbench lazy-loaded with its own CSS bundle. |
| Gateway config | `gateway/` | LiteLLM model/MCP/agent config, optional Lakera proxy guardrails, entrypoint templating. |

## 3. Solution Strategy

- **Layered defense in depth:** Lakera Guard checks input/tool/output; deterministic scope guard blocks off-topic/injection patterns; local RAG scanner blocks indirect injection even when Guard is disabled/failing; retrieval re-scans chunks.
- **Server-owned state:** conversation history, ownership (`customerId`, `guest:<cap>`, `a2a`), feedback and uploads are validated server-side; client history is never trusted.
- **Streaming first:** chat returns NDJSON events (content, tools, guardrails, gateway metrics, citations, traceId, done); A2A streams SSE artifacts.
- **POC as an isolated evaluation harness:** ON path runs the real Guard + optional model; OFF path imports no Guard/Lakera modules and calls the gateway directly (latency probes skip the model entirely). Dataset evaluation stops on first Guard error and keeps errors out of metrics.
- **Lean frontend delivery:** route-level lazy chunks (`App` vs `PocApp`), lazy POC tabs (`PocDatasetPanel`, `PocLatencyPanel`, `PocTuningPanel`), self-hosted WOFF2 fonts, edge compression and immutable hashed assets.
- **Edge proxy only:** `frontend/server.mjs` uses Node built-ins; TLS/ingress termination is external.

## 4. Building Blocks

| Module | Key files | Notes |
|---|---|---|
| HTTP/runtime | `backend/server.js`, `backend/lib/http.js`, `sessions.js` | Route dispatch, body limits, timeout+abort linking, graceful shutdown; in-memory demo sessions with sliding TTL. |
| Chat pipeline | `backend/lib/chat/*` | Prompt assembly (brand + POC scenario), scope guard, sequential model rounds, MCP tool loop, guardrail stages, trace/SIEM audit, conversation persistence. |
| Gateway transport | `backend/lib/ai/*` | OpenAI-compatible HTTP + SSE reader, MCP JSON-RPC client with tool catalog cache/singleflight, MCP token signing, bounded gateway event ring buffer, short-TTL probe cache. |
| Guardrails | `guardrail.js`, `guardrailRuntime.js`, `guardrailStore.js`, `poc/screening.js` | Shared decision logic for chat and POC; breakdown confidence converted to L1–L4 threshold flags; atomic config writes. |
| Console | `backend/lib/consoleServer.js`, `console-ui/` | Embedded bilingual (VI/EN) UI (2 views: Configuration, Audit log), static assets cached + gzip/ETag, config/test/events APIs. |
| POC | `backend/lib/poc/*`, `pocServer.js` | 50-case catalog + probes, runner/engine/workflow/direct, dataset runner, latency runner, uploads TTL store, evidence checklists. |
| POC datasets/policy | `poc/orgDatasets.js`, `poc/platformPolicy.js` | Bounded in-memory organization imports; Lakera Platform API (Policies V2 beta) read/create/apply with confirmation + audit; NDJSON progress streaming for TC-025/TC-027. |
| Observability | `backend/lib/observability/*` | Correlation context, audit helpers, SIEM batch queue with retries+ring buffer, Langfuse tracer queue, status probes (3s cache, singleflight). |
| RAG | `backend/lib/rag/*`, `rag.js` | Extraction limits, zip-bomb guard, screen windows, batch embeddings, vector store JSON persistence, MCP/REST server, background knowledge seeding. |

## 5. Runtime Views

**Chat turn:** `POST /api/chat` → validate owner/conversation → Guard input (if active) → scope guard → LiteLLM stream → optional MCP tool calls (tool result screened unless prescreened RAG) → Guard output → NDJSON events → persist turn + audit/SIEM/Langfuse.

**Upload:** `POST /api/uploads` (raw body, `X-File-Name`) → owner/conversation check → RAG extract → Lakera/local screen once → chunk → embeddings via LiteLLM → store scoped `conversation` document → NDJSON progress.

**POC ON/OFF:** ON calls `screenStage` (Guard API) and workflow engine; OFF uses `direct.js` (no Guard imports) with the same system prompt. TC-025 screens every prompt of the bundled public datasets sequentially with NDJSON progress (ITW 666, ChatGPT 79, Deepset 662; PINT 8 public example rows, full PINT gated) and fail-fast on Guard errors; TC-026 is evidence-only and computes L1–L4 simulation + composition + Platform API policy comparison + misclassification report; TC-027 measures Guard API latency (2 warm-up + 20 samples × 3 datasets), skipping the model and returning skipped variants after an error. When a Platform API key is configured, POC results are enriched with the exact per-request latency from Lakera Guard logs (`GET /api/v1-beta/logs/{request_uuid}`, fallback `POST /api/v1-beta/logs`); otherwise the measured Guard API round-trip is kept.

**A2A:** LiteLLM posts `message/send` or `message/stream` to `bank-agent`; agent runs the shared pipeline with `owner: a2a`, ingests base64 files into RAG, streams artifact chunks/status events.

## 6. Data and State

| State | Location | Retention / bounds |
|---|---|---|
| Guardrail config/events | volume `guardrail-config` (`config.json`, `events.jsonl`) | Atomic config file; events capped (~200 readable, compacted) |
| Conversations | volume `conversation-data` JSON files (0600) | TTL 7d default, 40 messages / 40k chars, per-owner access |
| RAG index | volume `rag-data` JSON | Public KB seeded at start; conversation docs max 10; chunks/dims stored |
| POC uploads | backend memory | 30 min TTL, max 32 entries, 5 MB each |
| Demo sessions | backend memory | 60 min sliding TTL; lost on restart |
| POC browser state | `localStorage` settings per brand; `sessionStorage` results/manual/docUploads scoped to backend session epoch | Cleared on epoch change/tab close |
| Caches | Gateway tool catalog (60s), `/api/models` probe (3s), POC gateway probe (5s), observability probes (3s), RAG/POC caches | Singleflight; bounded |

## 7. Security Summary

Trust boundaries: browser ↔ edge proxy ↔ backend ↔ internal gateway/RAG/MCP/agent ↔ external Lakera/Ollama. Controls include CSP/security headers, body/upload limits, owner-scoped conversation/document access, scoped MCP tokens, SSRF-resistant fixed internal URLs, no content/secrets in SIEM, deterministic scope/RAG controls, configurable guardrail fail mode (demo default fail-open; production fail-closed), and secret masking. See [`SECURITY.md`](SECURITY.md) for threats and hardening.

## 8. Quality and Performance Choices

- Route-level code splitting + lazy POC tabs reduce initial JS/CSS on both routes; POC CSS is isolated from chat CSS.
- Self-hosted font files (no third-party font requests); tight CSP with only `'self'`.
- Edge gzip for static assets and proxied JSON ≥1 KB; NDJSON/SSE never buffered; immutable hashed asset caching with ETag/304.
- Guard API probes cached with TTL + singleflight; conversation read once per turn; atomic JSON writes with unique temp names; write debouncing for browser settings/session.
- Tests: backend `node:test` integration with mock Lakera/LiteLLM/RAG/Elasticsearch; frontend pure-module + edge proxy tests; lint/format/typecheck/build/compose/helm gates.

## 9. Known Limitations

- Demo authentication only: no SSO/OIDC/RBAC; `/console` and `/poc` are unauthenticated; demo login has no password. Put behind authenticated ingress/VPN.
- Single replica assumption for file-based conversations/RAG and in-memory sessions/POC uploads; multi-replica needs shared stores and sticky/stateless redesign.
- No `/metrics` Prometheus endpoint, no automated alerting/SLO dashboards; health endpoints only.
- Edge rate limiting is per-IP in memory (single instance); use ingress/service-mesh rate limiting when scaling.
- Third-party container image tags in Compose/Helm are partially floating; pin digests for regulated releases.
- Chroma/vector search is in-memory brute-force cosine + lexical scoring; suitable for demo/POC corpus sizes, not large RAG corpora.
- Bundled public TC-025 datasets are full for In-The-Wild (666), ChatGPT (79) and Deepset (662; train+test); Lakera PINT full 3,007 prompts are gated/not public, so only its 8 public example rows ship. Metrics are not a substitute for organization traffic (>95% benign); Lakera daily quota is shared with chat and full runs can take minutes/stop at the first 429.

## 10. Architecture Decisions

See [`adr/README.md`](adr/README.md) (0001–0012): unified LiteLLM gateway, dedicated RAG service, layered guardrails, guest capability isolation, shared pipeline for A2A, file-based demo storage, dual Compose/Helm packaging, Node edge proxy, embedded console, POC ON/OFF workbench, POC session UX, demo guardrail bootstrap defaults and Console key overwrite. ADR 0010 is amended by ADR 0011.

## 11. Glossary

- **POC Workbench:** React `/poc` route + `/poc/api/*` for Guard case evaluation.
- **Guardrails ON/OFF:** server-global mode switching Lakera screening on or bypassing it (direct model baseline).
- **Exact vs approximate latency tier:** official Lakera p95 reference row applies exactly to benchmark-sized user prompts; chat path (system+user >5k chars) is marked approximate.
- **L1–L4 thresholds:** policy confidence levels simulated locally from Guard breakdown for TC-026.
