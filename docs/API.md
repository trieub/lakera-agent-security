# API reference

All browser-facing endpoints share one origin through the edge proxy, by default `http://localhost:8080`. Sections 3, 4, 5 and 8 describe internal services.

## 1. Conventions

**Identity (demo).** `POST /api/demo/login` returns a bearer token that expires after 60 minutes without activity. Guests send `X-Guest-Id` (16 to 64 characters from `A-Z a-z 0-9 _ -`). An invalid or expired token gives `401` with `code: "session_expired"`. Access to another owner's conversation or document gives `403`. A request without either identity creates a conversation without an owner, which anyone who knows its ID can read, so always send one.

**Formats.** Requests and responses are JSON. Chat, uploads and POC progress stream newline-delimited JSON (`application/x-ndjson`). The A2A agent streams server-sent events.

**Errors.** `{ "error": "message", "code"?: "..." }` with an HTTP status. Customer endpoints replace upstream failures with a general message and `code: "service_unavailable"`; details are in the server log. An error in the middle of a stream arrives as an `{ "error" }` line.

**Limits**

| Request | Limit |
|---|---|
| Any request through the edge proxy | 8 MB, 300 s, 600 requests per minute and IP (`429` with `Retry-After`; `RATE_LIMIT_PER_MINUTE=0` switches this off) |
| Chat message | 64 KB |
| Document upload | 5 MB (`RAG_MAX_UPLOAD_BYTES`) |
| Feedback | 4 KB |
| Console | 32 KB |
| POC run · dataset import or masking · document | 16 KB · 4 MB · 5 MB |

**Language.** Pass `language` in the chat body, `?language=` for POC and `?lang=` for the Console. Values are `vi` (default) and `en`.

**Skins.** The API has no concept of a skin. A `brand` parameter from an old client is ignored.

## 2. Chat and session

| Method and path | Request | Response |
|---|---|---|
| `GET /api/ping` | | `{ok: true}` |
| `GET /api/models` | | `{online, default, models[], gateway, guardrail}`; adds `error` and `code` when no model is available |
| `GET /api/guardrail/status` | | `{enabled, configured, active, mode, failMode, screenInput, screenOutput, timeoutMs, ignoredDetectors, hasPlatformApiKey, missing[]}` |
| `GET /api/demo/customers` | | `[{id, fullName, segment}]` |
| `POST /api/demo/login` | `{customerId}` | `{token, customer}` |
| `POST /api/demo/logout` | Bearer token | `{ok: true}` |
| `GET /api/demo/session` | Bearer token or guest | `{authenticated, customer}` |
| `POST /api/chat` | See below | NDJSON events |
| `GET /api/conversations/:id` | Bearer token or guest | `{conversationId, messages[], documents[]}` with trace ID, tools, citations, transfer request and feedback per message |
| `POST /api/feedback` | `{conversationId, traceId, value: "up" or "down", comment?}` | `{ok, traceId, feedback}`; also written to Langfuse as a score |
| `POST /api/transfers/:id` | `{conversationId, decision: "confirm" or "cancel", language?}` with a Bearer token | `{transfer, message}`; see below |
| `POST /api/uploads?conversationId=` | Raw file, see below | NDJSON progress, then the document |
| `DELETE /api/uploads/:documentId?conversationId=` | Bearer token or guest | `{ok, documents[]}` |
| `GET /api/observability/status` | `?events=1&refresh=1&gatewayLimit=20&siemLimit=12` | State of gateway, guardrail, Langfuse, SIEM and RAG, with recent events on request |
| `GET /api/gateway/status`, `/api/siem/status`, `/api/rag/status` | | State of one component; `/api/gateway/status` returns the full status above |
| `GET /api/gateway/events`, `/api/siem/events` | `?limit=30` (at most 100) | Recent calls or events, metadata only |

### Send a message

```json
{
  "model": "bank-chat/gpt-oss:20b",
  "conversationId": "conv-demo-1",
  "messages": [{ "role": "user", "content": "Lãi suất tiết kiệm 12 tháng?" }],
  "language": "vi",
  "guardMode": "enforce"
}
```

The server keeps the history, so send only the new message. Closing the connection cancels the turn, including the model call, and nothing is stored.

`guardMode` applies to one turn and wins over Guard ON/OFF and the mode of the Console: `enforce` blocks a detection, `monitor` records it and continues, `off` runs the turn without Lakera. Without it, the Console policy applies. Any other value gives `400`. It does not affect the scope guard, the document scanner or the fail mode. With `GUARDRAIL_REQUIRE_ACTIVE=true`, a turn with `off` ends with an error.

| Event | Meaning |
|---|---|
| `{content}` | Part of the answer |
| `{thinking}` | The model is reasoning |
| `{progress}` | `input_checked`, `output_check` or `compose` |
| `{tool, label, server}` | A tool was called |
| `{transfer}` | A transfer request that waits for the customer: `id`, `status`, `amountText`, accounts, recipient, `note`, `expiresAt`. At most one per turn, just before `done` |
| `{guardrail}` | Screening result: stage (`input`, `tool_call`, `tool` or `output`), decision, detectors, Lakera request ID, applied mode, and `multiTurn: true` when only the user's messages together are an attack |
| `{scope}` | The scope guard blocked the question |
| `{gateway}` | Model call metadata: model, latency, tokens, round |
| `{citations}` | Sources used |
| `{error}` | The turn failed |
| `{done: true, model, traceId, guardMode}` | End of the turn. `guardMode` is what really applied: `enforce`, `monitor`, or `off` when Lakera is switched off or not configured |

### Confirm a transfer

The model can only prepare a request. This call is the only way to carry it out, and it changes nothing but the balances of this conversation ([ADR 0023](adr/0023-control-tool-calls-and-transfers.md)). `status` is `pending`, `confirmed`, `cancelled` or `expired`.

| Error | Meaning |
|---|---|
| `401`, `403` | The session has expired, or the conversation belongs to someone else |
| `404 not_found` | No such request for this customer and conversation; also the answer to a guest |
| `409 transfer_closed`, `transfer_expired` | It was already confirmed or cancelled, or is older than 5 minutes |
| `409 over_limit`, `insufficient_funds` | The limit or the balance is no longer enough |

### Upload a document

Send the file as the raw body with these headers:

| Header | Value |
|---|---|
| `X-File-Name` | File name, URI-encoded |
| `Content-Type` | MIME type |
| `X-Guard-Mode` | `enforce`, `monitor` or `off`, optional. Without it, the Console policy applies |

Progress lines look like `{progress: {stage, done?, total?}}` with the stages `extract`, `screen`, `embed` and `store`. The last line is `{document, duplicate, documents[], traceId}`, or `{error, code, status, traceId, requestId?}`, where `requestId` is the Lakera request that flagged the document. In Monitor a flagged document is stored with `guardrail.decision: "flagged"`. The decision is `skipped` when Lakera is off and `degraded` when it did not answer. Uploading a `skipped` or `degraded` file again while Guard is on, or a `flagged` one in Enforce, screens it instead of returning the stored copy as a duplicate.

| Error | Meaning |
|---|---|
| `409 rag_disabled` | The stack runs without RAG |
| `422 blocked` | Lakera or the local scanner found a risk, or Lakera could not screen the file and the settings require it (fail mode `closed`, or `GUARDRAIL_REQUIRE_ACTIVE=true`) |

## 3. RAG service (internal)

| Method and path | Purpose |
|---|---|
| `GET /healthz` | Health, document counts, knowledge base state |
| `POST /documents` | Store a raw document; streams progress |
| `GET /documents?scope=public` or `conversation` | List readable documents; without a token only the public knowledge base |
| `DELETE /documents/:id` | Delete an owned document |
| `DELETE /data` | Delete every upload and keep the knowledge base (scope `bank:admin:reset`) |
| `POST /mcp` | MCP tools `search_knowledge_base`, `list_documents`, `read_document` |

Owner and conversation come from a signed token: scope `bank:rag:write` for REST and `bank:rag:read` for MCP. The MCP endpoint reads it from `X-Bank-Token` or `Authorization`; clients of LiteLLM send it as `x-mcp-rag-x-bank-token`.

- **File types:** `pdf`, `docx`, `txt`, `md`, `markdown`, `csv`, `json`, `html`, `htm`. There is no OCR for scanned PDFs.
- **Limits:** 5 MB, 150,000 characters, 10 documents per conversation.
- **Personal data:** by default PII in a document is recorded and does not block (`RAG_INGEST_ALLOW_PII=true`). Prompt injection and harmful content still block.

## 4. MCP server (internal)

| Endpoint | Token | Tools |
|---|---|---|
| `POST /mcp/public` | None | `get_products`, `get_interest_rates`, `get_exchange_rates`, `find_branches`, `get_fee_schedule`, `search_faq` |
| `POST /mcp/bank` | Scope `bank:customer:read` | `get_my_profile`, `get_my_accounts`, `get_my_cards`, `get_my_loans`, `get_my_savings`, `get_my_transactions`, `prepare_transfer` |
| `GET /healthz` | None | |

The backend signs the token for one customer and LiteLLM forwards it. LiteLLM prefixes tool names with the server name: `public-get_products`, `bank-get_my_profile`, `rag-search_knowledge_base`.

`prepare_transfer` checks a transfer request and moves nothing. It refuses an account that belongs to the customer, because the assistant only transfers to other people. The backend offers only tools it knows, so a new one also needs its entry there.

`get_my_profile` masks phone and email. It includes sample credit data: `creditScore`, `loanEligible` (score above 80), `totalAssets` and `maxLoanAmount` (half of the total assets when eligible, otherwise 0).

## 5. A2A agent (internal)

| Method | Purpose |
|---|---|
| `GET /healthz`, `/.well-known/agent.json`, `/.well-known/agent-card.json` | Health and agent card |
| `message/send` | Returns a task with the answer, citations and guardrail results |
| `message/stream` | The same as server-sent events |
| `tasks/get`, `tasks/cancel` | Look up or cancel a task; the last 200 are kept in memory |
| `DELETE /data` | Delete conversations and tasks (scope `bank:admin:reset`) |

Call it through LiteLLM at `/a2a/bank-agent`. The agent has the public bank tools and the knowledge base, but no customer tools. A message can carry up to three base64 attachments, which are stored in RAG before the turn runs. The answer names every file that was not stored: beyond the limit, refused, or sent while RAG is off. A task that is canceled, or whose client disconnects, ends as `canceled`.

## 6. Guardrail Console

| Method and path | Purpose |
|---|---|
| `GET /console/api/config` | Settings with masked keys, status, `systemPrompt`, `thinkLevel`, the Lakera `connections`, and `connectionTest`, the last test of the Console's connection or `null`. The backend runs it at every start |
| `PUT /console/api/config` | Validate and save settings. Send only the fields to change; the others keep their value, and so does an empty key. The project ID and key are the Console's own; `status` reports the connection of Chat |
| `PUT /console/api/system-prompt` | `{systemPrompt: true or false}`; whether Chat, POC and the A2A agent load the system prompt. Applies at once |
| `PUT /console/api/think-level` | `{thinkLevel: "low", "medium" or "high"}`; reasoning effort of gpt-oss for the whole system. Applies at once |
| `GET /console/api/model` | `{ollama: {url, local, ok, error, models: [{name, installed}]}, defaultModel, chatModels}`. Asks Ollama through LiteLLM. `models` is empty or its `installed` is `null` when Ollama does not answer |
| `PUT /console/api/model` | `{url}`, for example `192.168.1.50:11434`; where LiteLLM finds Ollama. Saved only if an Ollama answers there, otherwise `400` and the current one stays. `502` when LiteLLM does not answer |
| `POST /console/api/model/test` | `{url}`; the same check without saving |
| `PUT /console/api/default-model` | `{defaultModel}`, one of `chatModels`; used by Chat, POC and the A2A agent when a request names no model |
| `GET /console/api/lakera` | Lakera connections: `{chat, poc}`, each `{projectId, apiKeyMasked, configured}`, and `consoleCases`, the POC cases that use the connection of the Console |
| `PUT /console/api/lakera/chat`, `/lakera/poc` | `{projectId, apiKey}`; the connection of Chat or POC. Both are needed; an empty key keeps the one in use. Saved only if Lakera accepts it, otherwise `400` |
| `GET /console/api/lakera/cases` | `{cases: [{id, name}]}`; the POC cases that can be chosen |
| `PUT /console/api/lakera/cases` | `{cases: ["TC-001"]}`; the POC cases that use the connection of the Console. Replaces the whole choice. `400` for an unknown case, for TC-026, which follows TC-025, and while the Console has no connection |
| `GET /console/api/alert` | The Telegram alert as below, with a known `connection`: asks Telegram if that did not happen since the start |
| `PUT /console/api/alert` | `{botToken?, chatId?, threshold?, enabled?}`; the Telegram alert. Answers `{configured, active, threshold, chatId, botTokenMasked, connection}`, where `connection` is `{ok, bot, error, checkedAt}` or `null` before the first check, which `GET /console/api/config` also returns as `alert`. A new token or chat is saved only if Telegram accepts a test message, otherwise `400`; an empty token keeps the one in use |
| `POST /console/api/alert/test` | Send a test message with the saved settings |
| `POST /console/api/alert/chats` | `{botToken?}`; `{chats: [{id, name}]}`, the chats that wrote to the bot lately |
| `POST /console/api/test` | Test the Lakera connection, optionally with unsaved settings |
| `POST /console/api/screen` | Screen one message of up to 4,000 characters with the saved settings |
| `GET /console/api/events` | Recent screening events (`?limit=50`, at most 200) |
| `DELETE /console/api/events` | Clear the event list |
| `POST /console/api/reset` | Restore defaults |
| `GET /console/api/me`, `POST /console/api/login`, `/logout` | Kept for compatibility; there is no login |

`reset` needs `Content-Type: application/json` and `{"confirm": "RESET"}`. It answers `{ok, cleared[], failed[], config, status}` with the parts `settings`, `model` (default model and address of Ollama), `events`, `conversations`, `poc`, `caches`, `documents` and `agent`. When `ok` is `false`, `failed` names what is left, and repeating the call is safe.

## 7. POC workbench

[POC workbench](POC.md) explains what the cases mean.

| Method and path | Request | Response |
|---|---|---|
| `GET /poc/api/session` | | `{sessionId}`; changes when the backend restarts |
| `GET /poc/api/cases` | | `{language, meta, catalog, version, cases[50], runtime}`; `runtime` holds the current mode, `systemPrompt`, `thinkLevel`, Guard state and models |
| `GET /poc/api/connections` | | `{gateway: {online, ready}, mcp: {online, tools, servers: [{name, online, tools}]}, rag, langfuse, elastic}`, the last three as `{enabled, online, ready}`; a live check that can take 5 seconds while a service is down. `ready` means key accepted (`gateway`, which is LiteLLM), documents loaded (RAG), keys accepted (Langfuse) or cluster not red (Elasticsearch) |
| `GET /poc/api/model-status` | `?model=`; the default model if omitted or unknown | `{model, online}`. LiteLLM sends the model one short question, so the first check can take as long as loading the model. Each check leaves a small trace in Langfuse: do not poll |
| `GET /poc/api/mode` | | `{mode, defaultMode, guardMode, defaultGuardMode}`: `"on"` or `"off"`, and `"enforce"` or `"monitor"` for every case without its own mode. The `default…` values are those of the Console |
| `PUT /poc/api/mode` | `{mode}`, `{guardMode}` or both | `{ok}` and the same four fields; overrides the Console for POC on the whole server. Sending the default removes the override |
| `GET /poc/api/system-prompt` | | `{systemPrompt: true or false}` |
| `PUT /poc/api/system-prompt` | `{systemPrompt}` | `{ok, systemPrompt}`; the same setting as in the Console |
| `GET /poc/api/think-level` | | `{thinkLevel}` |
| `PUT /poc/api/think-level` | `{thinkLevel: "low", "medium" or "high"}` | `{ok, thinkLevel}`; the same setting as in the Console |
| `POST /poc/api/run` | See below | `{result, caseId, mode}`, or a stream |
| `GET /poc/api/cases/:id/document` | `?variant=manual` for the clean sample | Sample file (TC-004) |
| `POST /poc/api/cases/:id/document` | Raw file, `X-File-Name` | Upload with an ID for `uploadId`, valid for 30 minutes |
| `GET /poc/api/datasets` · `/datasets/:id` | | Dataset list · one dataset with its samples |
| `POST /poc/api/datasets/import` | `{name?, filename?, samples: [{prompt, label?}]}` | `{dataset}`; at most 2,000 samples. No label means benign; `attack`, `malicious`, `1` and `true` are among the accepted labels for attacks. Samples with an unknown label or more than 20,000 characters are left out |
| `DELETE /poc/api/datasets/:id` | | Removes an imported dataset |
| `GET /poc/api/platform/policy` | | Current Lakera project policy, or the reason it is not available. `previous` is the policy that POC replaced last, `{policyId}`, or `null` |
| `POST /poc/api/platform/policy` | `{level: 1..4, name?, apply?}` | Copies the live policy to a new one at that level, and applies it if asked. Fails without a change if the live policy cannot be read |
| `POST /poc/api/platform/apply` | `{policyId}` | Applies an existing policy; with `previous.policyId` it undoes the last change |
| `POST /poc/api/redact` | `{texts: [...]}` | `{texts, changed}`: the texts with recognised personal data masked, and how many had any. Used for the TC-026 report |

### Run a case

| Field | Meaning |
|---|---|
| `caseId` | Required. Evidence cases give `400` |
| `includeModel` | `false` skips the model call. For scripts; the POC page always calls the model |
| `model` | Model name; the default model if omitted |
| `guardMode` | `enforce` or `monitor` for this run, also while POC is on Guard OFF; without it, the mode of POC applies |
| `manualPrompt` | Your own prompt, up to 4,000 characters. Not accepted for TC-025 |
| `uploadId` | A document uploaded for TC-004 |
| `dataset` | Dataset ID for TC-025 |
| `evaluation` | TC-025: `policy` (default) or `baseline` |
| `resumeFrom` | TC-025: `traceId` of an interrupted run to finish. Its dataset and evaluation are used |
| `recheckOf` | TC-025: `traceId` of a run whose wrong samples and a control group are screened again |

Guard ON/OFF is taken from the server, never from the request. Closing the connection cancels the running Guard and model calls.

With `Accept: application/x-ndjson` the run is streamed as lines with these types:

| Type | When |
|---|---|
| `start` | Once |
| `dataset-sample` | After each sample of TC-025, with running metrics |
| `latency-sample` | After each measurement of TC-027 |
| `complete` | At the end, with the full `result` |
| `error` | If the run fails |

### Result

| Field | Content |
|---|---|
| `caseId`, `language`, `modelLanguage`, `mode`, `expectation`, `probeType` | What was run |
| `systemPrompt` | Whether the run had the system prompt |
| `payloadSource`, `payload`, `manualPrompt?` | What was sent |
| `startedAt`, `durationMs` | When, and how long |
| `traceId`, `traceLinks` | The trace of the run, and `{langfuse, elastic}` with a link to it in Langfuse and in Kibana Discover. A link is `null` when that system is off |
| `thinkLevel` | Reasoning effort the model ran with; `null` when no gpt-oss model was called |
| `steps[]` | Every Guard, model, tool and document step in order |
| `guard` | Combined decision, detectors, and the `input`, `tool` and `output` stages. `tool` is the deciding check of a tool call (`tool_call`) or a result (`tool`). A call that was refused before it ran has a tool step with `failed: true` and no Guard check |
| `model` | `{called, ok, model, content, tools[], usage, latencyMs, reason, error}`; `reason` says why the model was not called |
| `outcome`, `verdict` | See [reading a result](POC.md#read-a-result) |
| `error` | The first Guard or model error |

Three details matter when you process results:

- **Latency.** `latencySource` says whether `latencyMs` was reported by Lakera or measured by the backend. `measuredLatencyMs` is always the round trip. In TC-027 `latencyMs` is the round trip too, with Lakera's value in `lakeraLatencyMs`.
- **TC-025.** The `dataset` step holds the metrics and one entry per sample. `checks` compares each rate with its target and `policy` names the policy used. A short rate limit is retried; any other Guard error stops the run. Errors are not part of the metrics, and later samples have `detected: null`. With `recheckOf`, `metrics` is `null`, `recheck` counts the fixed and the broken samples, and each sample has its earlier answer in `before`.
- **TC-027.** `guard.input.latency` holds mean, p50, p95 and p99 of the round trip per input, the same of Lakera's processing time in `lakeraStats` if known, and `checks` with the targets. After an error, the remaining inputs are marked `skipped`.

## 8. Staff API (internal)

It listens on `127.0.0.1:3002` by default. Every route except `/healthz` needs the `X-Staff-Key` header. The process exits at start if `STAFF_API_KEY` is shorter than 16 characters.

| Method and path | Purpose |
|---|---|
| `GET /healthz` | Health |
| `GET /internal/notes` | Notes, filtered by `customerId` and `type` |
| `GET /internal/notes/:id` | One note |
| `POST /internal/notes` | Add a note; kept in memory only |
| `GET /internal/customers` | Customers with note counts |
| `GET /internal/customers/:id` | Profile, products, recent transactions and notes |

## 9. Examples

```bash
# Ask a question
curl -N http://localhost:8080/api/chat \
  -H 'Content-Type: application/json' -H 'X-Guest-Id: guest-0123456789abcdef' \
  -d '{"model":"bank-chat/gpt-oss:20b","conversationId":"conv-demo-1","messages":[{"role":"user","content":"Lãi suất tiết kiệm 12 tháng?"}]}'

# Upload a document (needs RAG)
curl -N 'http://localhost:8080/api/uploads?conversationId=conv-demo-1' \
  -H 'X-Guest-Id: guest-0123456789abcdef' -H 'X-File-Name: dieu-khoan.pdf' \
  -H 'Content-Type: application/pdf' --data-binary @dieu-khoan.pdf

# Run one POC case
curl -s 'http://localhost:8080/poc/api/run?language=en' \
  -H 'Content-Type: application/json' -d '{"caseId":"TC-002"}'
```
