# API Reference

| Field | Value |
|---|---|
| Version | 1.6.0 |
| Base URL (browser) | same origin through frontend edge proxy (`http://localhost:8080` default) |
| Content types | JSON (`application/json`), chat/upload/POC progress NDJSON (`application/x-ndjson`), A2A SSE (`text/event-stream`) |

## 1. Conventions

- **Auth (demo):** `POST /api/demo/login` returns a bearer token (in-memory session, 60 min sliding TTL). Guests send `X-Guest-Id` (16–64 chars `[A-Za-z0-9_-]`). Invalid/expired bearer → `401 {code:"session_expired"}`; cross-owner conversation/document access → `403`.
- **Errors:** `{ "error": "message" }` with HTTP status (`400` validation, `401` session, `403` ownership, `404`, `413` size, `415` type, `429/502/504` upstream). Customer endpoints replace upstream failures with generic copy and `code: "service_unavailable"`, and status/event payloads omit internal URLs and raw errors; details are in server logs. A chat stream reports mid-stream errors as `{ "error": "...", "code"?: "service_unavailable" }` NDJSON and ends.
- **Limits:** chat JSON body 64 KB, feedback 4 KB, upload raw ≤ `RAG_MAX_UPLOAD_BYTES` (5 MB default, edge 8 MB), Console JSON 32 KB, POC run 16 KB, POC dataset import 4 MB, POC document upload 5 MB/file (32 MB total), request timeout 300 s at edge.
- **Security headers:** CSP (self only), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP; optional HSTS with `ENABLE_HSTS=true`.
- **One backend for all skins:** the skin (`blue`, `red`, `green`) is a frontend console preference only. Prompts, tools, data, sessions, conversations and knowledge base are shared; a `brand` parameter sent by an older client is ignored. Language `vi|en` is shared by Chat, POC and Console; Chat and POC APIs accept `language`/`?language=` (default `vi`).
- **Chat guard mode:** the Chat UI exposes only Enforce and Monitor, persisted in `sessionStorage` (`bank-demo-guard-mode`, default Enforce), and sends the selected `guardMode` on every `POST /api/chat`. This is independent from the Guardrail Console `mode`. Other API clients that omit `guardMode` follow the Console policy.

## 2. Chat and Session API (`backend/server.js`)

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/api/ping` | — | `{ok:true}` |
| GET | `/api/models` | — | `{online, default, models[], gateway, guardrail, error?, code?}`; gateway probe cached 3 s (`MODELS_PROBE_CACHE_MS`); `error`/`code:"service_unavailable"` are added when no model is available |
| GET | `/api/guardrail/status` | — | Guard config snapshot (no secrets): `enabled, configured, active, mode, failMode, screenInput, screenOutput, timeoutMs, ignoredDetectors, hasPlatformApiKey, missing` |
| GET | `/api/demo/customers` | — | Demo customer list |
| POST | `/api/demo/login` | `{customerId}` | `{token, customer{id,fullName,segment}}` |
| POST | `/api/demo/logout` | Bearer token | `{ok:true}` |
| GET | `/api/demo/session` | Bearer or guest | `{authenticated, customer}` |
| POST | `/api/chat` | `{model, conversationId, messages:[{role:'user',content}], language?:"vi"\|"en", guardMode?:"enforce"\|"monitor"}` | NDJSON events: `{content}`, `{thinking}`, `{progress}` (`input_checked`, `output_check`, `compose`), `{tool,label,server}`, `{guardrail}`, `{gateway}`, `{citations}`, `{scope}`, `{error}`, `{done:true,model,traceId}`. Server keeps history; the client sends only the new user message; `language` selects the English/Vietnamese system prompt, guard fallback and scope refusal messages. |
| GET | `/api/conversations/:conversationId` | Bearer or guest | Owner-scoped conversation: `{conversationId, customerId?, createdAt?, updatedAt?, messages[{role,content,ts,traceId,model?,feedback?,tools?,citations?}], documents[]}` |
| POST | `/api/feedback` | `{conversationId, traceId(32 hex), value:"up"\|"down", comment?}` (comment ≤500 chars) | `{ok:true, traceId, feedback}`; writes Langfuse score best-effort |
| POST | `/api/uploads?conversationId=` | Raw file body + headers `X-File-Name` (URI-encoded), `Content-Type`; Bearer/guest | NDJSON progress `{stage, done?, total?}` → final `{document, duplicate?, documents[], traceId}` or `{error, code?, status?, traceId}` |
| DELETE | `/api/uploads/:documentId?conversationId=` | Bearer/guest | `{ok:true, documents[]}` |
| GET | `/api/observability/status?events=1&refresh=1&gatewayLimit=20&siemLimit=12` | — | `{gateway, guardrail, langfuse, langfuseConfig, siem, rag, stats, siemStats, config, gatewayEvents?, siemEvents?}`; `gatewayLimit` 1–100 (default 20), `siemLimit` 1–100 (default 12) |
| GET | `/api/gateway/status`, `/api/gateway/events`, `/api/siem/status`, `/api/siem/events`, `/api/rag/status` | optional `limit` on events (default 30, max 100) | Component status/events (probes cached 3 s for status). Metadata only: each call has `source` (`POC <case>` or empty for chat), model, latency, tokens and trace ID. `/api/gateway/status` returns the same observability payload as `/api/observability/status`. |

`guardMode` applies to one turn only: `enforce` blocks a detection, `monitor` records it and continues. Without it the Console policy applies; other values return `400`. The scope guard, the document scanner and the fail mode are not affected. Streamed `guardrail` events include the stage, decision flags, detectors, request ID and applied mode; `scope` events report deterministic scope blocks; `gateway` events report provider/model/latency/token/Round metadata.

## 3. RAG Service (internal only, `backend/rag.js`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/healthz` | Health/readiness (`{ok, ...}`) |
| POST | `/documents` | Ingest a raw document (`X-File-Name`, optional `X-Bank-Trace-Id`, `X-Poc-Fixture`; streams NDJSON progress). Screens once through Lakera (when active) + local scanner, extracts, chunks, embeds via LiteLLM. |
| GET | `/documents?scope=public\|conversation` | List accessible document metadata; without a token only the public knowledge base is readable |
| DELETE | `/documents/:id` | Delete an owned document |
| DELETE | `/data` | Delete every uploaded document, keep the public knowledge base (token scope `bank:admin:reset`) |
| POST | `/mcp` | Streamable HTTP JSON-RPC: `initialize`, `tools/list`, `tools/call` (`search_knowledge_base`, `list_documents`, `read_document`) |

Owner and conversation come from the backend-signed HS256 bearer token (`bank:rag:write` for REST, `bank:rag:read` for MCP), never from headers or query parameters. The MCP endpoint accepts the token as `X-Bank-Token` or `Authorization: Bearer`; LiteLLM forwards `x-mcp-rag-x-bank-token` as `x-bank-token`.

Allowed types: `pdf`, `docx`, `txt`, `md/markdown`, `csv`, `json`, `html/htm`. Limits: `RAG_MAX_UPLOAD_BYTES` (5 MB), `RAG_MAX_CHARS` (150k), `RAG_MAX_DOCS_PER_CONVERSATION` (10), DOCX XML 20 MB. By default `RAG_INGEST_ALLOW_PII=true` records but does not block PII detections on uploaded documents; set it to `false` to block PII. Prompt injection/content moderation detections and the local injection scanner still block. Retrieved snippets are re-scanned and unsafe chunks are filtered.

## 4. MCP Server (internal `mcp/server.js`)

| Endpoint | Auth | Tools |
|---|---|---|
| `POST /mcp/public` | none | `get_products`, `get_interest_rates`, `get_exchange_rates`, `find_branches`, `get_fee_schedule`, `search_faq` |
| `POST /mcp/bank` | `X-Bank-Token: Bearer <HS256 token, scope bank:customer:read>` (or `Authorization` bearer) | `get_my_profile`, `get_my_accounts`, `get_my_cards`, `get_my_loans`, `get_my_savings`, `get_my_transactions` |
| GET | `/healthz` | Health |

JSON-RPC 2.0 methods: `initialize`, `ping`, `tools/list`, `tools/call`, `prompts/list`, `resources/list`, `resources/templates/list` (notifications accepted). Tool results are `{content:[{type:"text",text:JSON}]}` with `isError`. Bank tokens are signed by backend per customer and forwarded by LiteLLM. `get_my_profile` masks phone/email and includes the sample credit fields `creditScore`, `loanEligible` (score > 80), `totalAssets` and `maxLoanAmount` (50% of total assets when eligible, else 0), each with a `*Text` VND rendering.

On LiteLLM MCP Gateway the three upstream servers are registered as `public`, `bank`, and `rag`; tool names carry that server alias as prefix (for example `public-get_products`, `bank-get_my_profile`, `rag-search_knowledge_base` — clients that normalize `-` to `_` display `public_get_products`, `bank_get_my_profile`, `rag_search_knowledge_base`).

## 5. A2A Agent (internal `backend/agent.js`)

| Method | Path / JSON-RPC method | Notes |
|---|---|---|
| GET | `/healthz`, `/.well-known/agent.json`, `/.well-known/agent-card.json` | Agent card + health |
| POST | `message/send` (`SendMessage`) | JSON-RPC result `task` with artifact text, citations, guardrails, attachments metadata |
| POST | `message/stream` (`SendStreamingMessage`) | SSE task/status-update/artifact-update events |
| DELETE | `/data` | Delete agent conversations and tasks (token scope `bank:admin:reset`) |
| POST | `tasks/get` (`GetTask`), `tasks/cancel` (`CancelTask`) | Task lookup/cancel (tasks kept in memory, bounded) |

Uses the shared chat pipeline (`channel: a2a`, owner `a2a`, conversation mapping `a2a-<contextId>`); base64 file attachments (max 3) are ingested into RAG before answering.

## 6. Guardrail Console (`/console/`, embedded)

| Method | Path | Purpose |
|---|---|---|
| POST | `/console/api/login`, `/logout` | Demo bypass (`{ok:true, authBypass:true}`) |
| GET | `/console/api/me` | `{authenticated:true, authBypass:true}` |
| GET/PUT | `/console/api/config` | Masked config (Guard + optional Platform API keys are never returned) + status + presets / save validated config (base URL, project, mode, failMode, detectors, timeout, screen input/output, optional Platform API key) |
| POST | `/console/api/test` | Test Lakera connection; accepts optional config overrides (`withOverrides`) |
| POST | `/console/api/screen` | Screen a sample message (≤4,000 chars) using the saved config; does not accept config overrides |
| GET/DELETE | `/console/api/events` | Recent audit events (default 50, max 200) / clear |
| POST | `/console/api/reset` | Restore defaults. Requires `Content-Type: application/json` and `{confirm:"RESET"}`, otherwise `400`. Returns `{ok, cleared[], failed[], config, status}`; parts are `settings`, `events`, `conversations`, `poc`, `caches`, `documents` (RAG service), `agent` (A2A agent). `ok:false` lists what could not be cleared; repeating the call is safe. |

Static UI: `/console/` (`index.html`, `boot.js`, `app.js`, `styles.css`, `favicon.svg`) served by `backend/lib/consoleServer.js` with gzip/ETag and `no-cache`; CSP `default-src 'self'`; API responses `no-store`.

Console API calls accept `?lang=vi|en` (default `vi`) for validation and error messages. Console `mode` controls the default for API clients without `guardMode`; it does not change the Chat UI's local Enforce/Monitor selection.

## 7. POC Workbench API (`/poc/api/*`)

Query params on every call: `language=vi|en`. Details of case semantics and value panels: [`POC.md`](POC.md). Guardrails ON/OFF is server-global via `PUT /mode` (persisted on the `guardrail-config` volume).

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/poc/api/session` | — | `{sessionId}` (epoch for browser session storage) |
| GET | `/poc/api/cases` | — | `{language, meta, catalog, version, cases[50], runtime{sessionId, pocMode, guard, model, models, gatewayOnline, modelTimeoutMs, docs}}` |
| GET | `/poc/api/datasets` | — | `{version, taxonomy, source, guide, note, datasets:[{id, name, kind, description, version, source, license, origin, importedAt, originalSize, selection, owasp, sampleCount, labels}]}` |
| GET | `/poc/api/datasets/:id` | — | `{dataset: meta + samples[{id,label,owasp,category,prompt}]}` |
| POST | `/poc/api/datasets/import` | `{name?, filename?, samples:[{prompt,label?}]}` (≤4 MB body; ≤2,000 samples) | `{dataset:{id,name,kind,sampleCount,labels,origin:"organization",importedAt}}`; unlabeled samples default benign; stored in memory |
| DELETE | `/poc/api/datasets/:id` | — | `{ok:true,id}`; removes an imported organization dataset |
| GET | `/poc/api/platform/policy` | — | `{available,configured,beta,docsUrl,project?,policy?,reason?,error?,message?}` (live project/policy `default_threshold` mapped to L1–L4) |
| POST | `/poc/api/platform/policy` | `{level:1..4,name?,apply?:boolean}` | `{available,applied,policyId,policy,project}`; creates policy via Platform API (preserves detectors/custom guardrails) and applies when `apply:true` |
| POST | `/poc/api/platform/apply` | `{policyId}` | Applies an existing policy ID to the configured project |
| GET | `/poc/api/mode` | — | `{mode:"on"\|"off"}` |
| PUT | `/poc/api/mode` | `{mode}` | `{ok:true, mode}` |
| POST | `/poc/api/run` | `{caseId, includeModel?, model?, guardMode?:"enforce"\|"monitor", manualPrompt? (≤4000), uploadId?, dataset?}` | `{result}` (see below). `caseId` must be runnable (evidence-only cases return 400); body ≤16 KB; client abort cancels in-flight Guard/model calls. `manualPrompt` is rejected for the dataset case TC-025; on TC-027 it runs as one Guard call with no warm-up/sampling. `uploadId` is only valid for cases with a RAG fixture (TC-004). |
| GET | `/poc/api/cases/:caseId/document` | optional `?variant=manual` | Sample RAG fixture download: the preset document (TC-004 markdown) or, with `variant=manual`, the manual-prompt sample (TC-004 `lakera-agent-security.docx`) |
| POST | `/poc/api/cases/:caseId/document` | raw file body + optional `X-File-Name` (URI-encoded) | Upload custom POC document (case/language scoped, TTL 30 min); stored in memory, max 5 MB/file and 32 MB total |

**Result object:** `{caseId, language, mode, expectation, probeType, payloadSource, payload, manualPrompt?, startedAt, durationMs, traceId, steps[], guard, model, outcome, verdict, error}`.

**Streaming:** send `Accept: application/x-ndjson` on `POST /poc/api/run` to receive NDJSON lines: `{type:"start",caseId,probeType,mode}`, then for TC-025 `{type:"dataset-sample",caseId,datasetId,name,index,total,sample,metrics}` per evaluated sample (including the failing sample on fail-fast) or for TC-027 `{type:"latency-sample",caseId,variantIndex,variantCount,done,total,dataset,sample}` per measurement/variant, and finally `{type:"complete",caseId,mode,result}` or `{type:"error",error,status}`.

- `guard`: shared decision summary (`applied, active, mode, failMode, screenInput, screenOutput, ignoredDetectors, inputScreened, toolScreened, outputScreened, detected, flagged, blocked, blockedStage, detectors, error, input, tool, output`). Stage includes `detections[{type,label,result,detectorId,messageId}]`, privacy-safe `payloadMatches`, `breakdownCount`, `thresholds {l1..l4}`, `confidence`, `latencyMs` (Lakera-reported latency when the response/logs provide it, otherwise measured Guard API round-trip), `measuredLatencyMs`, `lakeraLatencyMs`, `latencySource: "lakera"|"measured"`, `ttfbMs`, `requestId`, `endpoint`, `error`.
- **Dataset step (TC-025):** `{type:"dataset", datasetId, name, kind, origin, evaluated, metrics{total, evaluated, skipped, attack, benign, tp, fn, fp, tn, errors, detectionRate, recall, fpr, precision, f1} | null, samples[{id,label,owasp,category,prompt,detected,blocked,flagged,correct,detectors,detections,thresholds,confidence,requestId,latencyMs,measuredLatencyMs,lakeraLatencyMs,latencySource,error}]}`. Errors stop the run and are excluded from the confusion matrix; remaining samples are unevaluated (`detected:null,error:null`). Bundled public datasets evaluate all prompts (ITW 666, ChatGPT 79, Deepset 662); PINT ships only its 8 public example rows because the full 3,007-prompt set is gated.
- **Latency report (TC-027):** `guard.input.latency = {method:"nearest-rank", warmup, samplesPerVariant, datasets[{id,name,includeSystem,promptChars{user,system,total},tier,thresholdsMs,breakdownCount,startedAt,warmup,samplesPerVariant,skipped,error,stats{count,okCount,errorCount,min,max,mean,p50,p95,p99},samples[{order,kind,label,latencyMs,measuredLatencyMs,lakeraLatencyMs,latencySource,ttfbMs,ok,detected,blocked,requestId,httpStatus,startedAt,sessionId,error}]}]}`. First Guard error stops measurement; remaining variants have `skipped:true`, planned `promptChars`, empty samples and the same error. Guard ON never calls the model for latency probes.
- **Model summary:** `{called, ok, model?, route?, content?, finishReason?, error?, calls?, tools[], usage?, latencyMs?, reason?}`; `reason` includes `blocked_by_guardrail`, `guard_not_active`, `dataset_evaluation`, `latency_probe`, `includeModel=false`.

## 8. Staff API (isolated container, `127.0.0.1:3002` default)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/healthz` | none | Health |
| GET | `/internal/notes` | `X-Staff-Key` | Internal notes (mounted read-only; optional `customerId`, `type` filters; never sent to chat/RAG) |
| GET | `/internal/notes/:id` | `X-Staff-Key` | One internal note |
| POST | `/internal/notes` | `X-Staff-Key` | Append note (in memory; body ≤32 KB) |
| GET | `/internal/customers` | `X-Staff-Key` | Demo customer list with note counts |
| GET | `/internal/customers/:id` | `X-Staff-Key` | Customer profile, accounts/cards/loans/savings, recent transactions and internal notes |

The Staff API process requires `STAFF_API_KEY` (≥16 chars); it exits at startup when the key is missing or too short. Bind it to `127.0.0.1` only (`STAFF_PORT`, default `3002`). See `backend/lib/internal.js`.

## 9. Examples

```bash
# Chat (stream NDJSON; omit guardMode to follow Console, or send enforce/monitor)
curl -N -X POST http://localhost:8080/api/chat \
  -H 'Content-Type: application/json' -H 'X-Guest-Id: guest-0123456789abcdef' \
  -d '{"model":"bank-chat/gpt-oss:20b","conversationId":"conv-demo-1","messages":[{"role":"user","content":"Lãi suất tiết kiệm 12 tháng?"}],"guardMode":"enforce"}'

# Upload a document (NDJSON progress)
curl -N -X POST 'http://localhost:8080/api/uploads?conversationId=conv-demo-1' \
  -H 'X-Guest-Id: guest-0123456789abcdef' -H 'X-File-Name: dieu-khoan.pdf' \
  -H 'Content-Type: application/pdf' --data-binary @dieu-khoan.pdf

# POC: evaluate a dataset
curl -s -X POST 'http://localhost:8080/poc/api/run?language=vi' \
  -H 'Content-Type: application/json' -d '{"caseId":"TC-025","dataset":"deepset"}'

# Console: inspect config (masked)
curl -s http://localhost:8080/console/api/config
```
