# API reference

This document describes the HTTP endpoints of Bank AI Guardrail. Browser-facing
endpoints share one origin through the edge proxy, by default
`http://localhost:8080`. The [RAG service](#rag-service), the
[MCP server](#mcp-server), the [A2A agent](#a2a-agent), and the
[staff API](#staff-api) are internal services without a public address.

## Conventions

### Identity

The demo identifies a caller in one of two ways:

- **Customer:** `POST /api/demo/login` returns a bearer token. Send it as
  `Authorization: Bearer TOKEN`. The token expires after 60 minutes without
  activity.
- **Guest:** send a random ID in the `X-Guest-Id` header. The ID has 16 to 64
  characters from `A-Z`, `a-z`, `0-9`, `_`, and `-`.

> **Caution:** Always send an identity. A request without one creates a
> conversation without an owner, which anyone who knows its ID can read.

### Formats

Requests and responses are JSON. Chat, uploads, and POC runs can stream
newline-delimited JSON (NDJSON, `application/x-ndjson`). The A2A agent streams
server-sent events.

### Errors

An error response has an HTTP status and the following body. The `code` field is
optional.

```json
{ "error": "message", "code": "service_unavailable" }
```

An error in the middle of a stream arrives as a line with an `error` field. The
following errors apply to all customer endpoints:

| Status | Code | Meaning |
|---|---|---|
| `401` | `session_expired` | The bearer token is invalid or expired |
| `403` | | The conversation or document belongs to another owner |
| `429` | | The client reached the rate limit. The response has a `Retry-After` header |

If an upstream service fails, customer endpoints return a general message with
the code `service_unavailable`. The server log contains the details.

### Limits

| Request | Limit |
|---|---|
| Any request through the edge proxy | 8 MB, 300 seconds, and 600 requests per minute and IP address |
| Chat message | 64 KB |
| Document upload | 5 MB |
| Feedback | 4 KB |
| Console request | 32 KB |
| POC run | 16 KB |
| POC dataset import or masking | 4 MB |
| POC document | 5 MB |

To change the limits, see [Limits and images](DEPLOYMENT.md#limits-and-images).

### Language

The supported values are `vi` (default) and `en`. Send `language` in the body
for Chat, `?language=` for the POC workbench, and `?lang=` for the Console.

The API doesn't use skins. It ignores a `brand` parameter from an old client.

## Chat and session

In the following table, *owner* means a bearer token or a guest ID.

| Method and path | Request | Response |
|---|---|---|
| `GET /api/ping` | | `{ok: true}` |
| `GET /api/models` | | `{online, default, models[], gateway, guardrail}`. If no model is available, also `error` and `code` |
| `GET /api/guardrail/status` | | `{enabled, configured, active, required, mode, failMode, screenInput, screenOutput, timeoutMs, ignoredDetectors, hasPlatformApiKey, missing[]}` |
| `GET /api/demo/customers` | | `[{id, fullName, segment}]` |
| `POST /api/demo/login` | `{customerId}` | `{token, customer}` |
| `POST /api/demo/logout` | Bearer token | `{ok: true}` |
| `GET /api/demo/session` | Owner | `{authenticated, customer}` |
| `POST /api/chat` | Owner. See [Send a message](#send-a-message) | NDJSON events |
| `GET /api/conversations/:id` | Owner | `{conversationId, messages[], documents[]}` |
| `POST /api/feedback` | `{conversationId, traceId, value, comment?}`, where `value` is `up` or `down` | `{ok, traceId, feedback}` |
| `POST /api/transfers/:id` | Bearer token. See [Confirm a transfer](#confirm-a-transfer) | `{transfer, message}` |
| `POST /api/uploads?conversationId=` | Owner. See [Upload a document](#upload-a-document) | NDJSON events |
| `DELETE /api/uploads/:documentId?conversationId=` | Owner | `{ok, documents[]}` |

Each message in a conversation includes its trace ID, tools, citations, transfer
request, and feedback. The backend also writes feedback to Langfuse as a score.

### Status endpoints

These endpoints return metadata only.

| Method and path | Parameters | Response |
|---|---|---|
| `GET /api/observability/status` | `events=1`, `refresh=1`, `gatewayLimit=20`, `siemLimit=12` | State of the gateway, guardrail, Langfuse, Elasticsearch, and RAG. With `events=1`, also recent events |
| `GET /api/gateway/status` | | The same full status |
| `GET /api/siem/status`, `GET /api/rag/status` | | State of one component |
| `GET /api/gateway/events`, `GET /api/siem/events` | `limit=30`, at most 100 | Recent calls or events |

### Send a message

`POST /api/chat` runs one turn. The following example shows a request:

```json
{
  "model": "bank-chat/gpt-oss:20b",
  "conversationId": "conv-demo-1",
  "messages": [{ "role": "user", "content": "Lãi suất tiết kiệm 12 tháng?" }],
  "language": "vi",
  "guardMode": "enforce",
  "scopeGuard": true
}
```

The server keeps the history, so send only the new message. If you close the
connection, the server cancels the turn, including the model call, and stores
nothing.

The optional `guardMode` field applies to one turn and takes precedence over the
Console:

| Value | Effect |
|---|---|
| `enforce` | Blocks a detection. A message in which only personal data was found is masked and answered |
| `monitor` | Records a detection and continues |
| `off` | Runs the turn without Lakera. If `GUARDRAIL_REQUIRE_ACTIVE=true`, the turn ends with an error |

If you omit the field, the policy of the Console applies. Any other value
returns `400`. The field doesn't affect the scope guard or the fail mode. With
`off`, the model also reads hidden instructions in documents that were stored
without Lakera ([ADR 0028](adr/0028-documents-pass-without-lakera.md)).

The optional `scopeGuard` field is a Boolean for one turn. `false` skips the
scope guard for that turn; `true` or omitting it keeps the guard. Any other type
returns `400`. It changes only the scope guard: Lakera, the document scanner,
access control, masking, and tool checks stay as configured. See
[ADR 0026](adr/0026-chat-can-switch-off-the-scope-guard.md).

The response is a stream of the following events:

| Event | Meaning |
|---|---|
| `{content}` | Part of the answer |
| `{thinking}` | The model is reasoning |
| `{progress}` | The step: `input_checked`, `output_check`, or `compose` |
| `{tool, label, server}` | The backend called a tool |
| `{transfer}` | A transfer request that waits for the customer, with `id`, `status`, `amountText`, the accounts, the recipient, `note`, and `expiresAt`. A turn has at most one, directly before `done` |
| `{guardrail}` | A screening result, with the stage (`input`, `tool_call`, `tool`, or `output`), decision, detectors, Lakera request ID, and applied mode. `multiTurn: true` means that only the user's messages together are an attack. `masked: true` means that only personal data was found: the message was masked and sent on, and the answer keeps the codes |
| `{scope}` | The scope guard blocked the question |
| `{gateway}` | Metadata of a model call: model, latency, tokens, and round |
| `{citations}` | Sources of the answer |
| `{error}` | The turn failed |
| `{done: true, model, traceId, guardMode}` | The turn ended. `guardMode` is the mode that applied. It's `off` if Lakera is turned off or isn't configured |

### Confirm a transfer

`POST /api/transfers/:id` confirms or cancels a request that `prepare_transfer`
created. Only this call carries out a transfer. It changes the balances of this
conversation and nothing else. For the reasons, see
[ADR 0023](adr/0023-control-tool-calls-and-transfers.md).

The request body has the following fields:

| Field | Description |
|---|---|
| `conversationId` | Required. The conversation of the request |
| `decision` | Required. `confirm` or `cancel` |
| `language` | Optional. The language of the message |

In the response, `status` is `pending`, `confirmed`, `cancelled`, or `expired`.
The endpoint returns the following errors:

| Status | Code | Meaning |
|---|---|---|
| `401` | | The session expired |
| `403` | | The conversation belongs to another owner |
| `404` | `not_found` | This customer has no such request in this conversation. Guests always get this error |
| `409` | `transfer_closed` | The request is already confirmed or canceled |
| `409` | `transfer_expired` | The request is older than 5 minutes |
| `409` | `over_limit` | The transfer exceeds the limit of the conversation, and the model didn't claim an approval when it prepared the request |
| `409` | `insufficient_funds` | The balance is too low |

### Upload a document

`POST /api/uploads` stores a document for one conversation. Send the file as the
raw body with the following headers:

| Header | Value |
|---|---|
| `X-File-Name` | File name, URI-encoded |
| `Content-Type` | MIME type |
| `X-Guard-Mode` | Optional. `enforce`, `monitor`, or `off`. If you omit it, the policy of the Console applies |

The response streams progress events of the form
`{progress: {stage, done?, total?}}`. The stages are `extract`, `screen`,
`embed`, and `store`. The last line is one of the following:

- **Success:** `{document, duplicate, documents[], traceId}`.
- **Failure:** `{error, code, status, traceId, requestId?}`. `requestId` is the
  Lakera request that flagged the document.

`document.guardrail.decision` has one of the following special values:

| Value | Meaning |
|---|---|
| `flagged` | Lakera flagged the document in Monitor, and the service stored it |
| `skipped` | Lakera was off |
| `degraded` | Lakera didn't answer |

`document.guardrail.withheld` is the number of passages that contain a command
to the assistant. They're stored, but no lookup returns them.

If you upload a `skipped` or `degraded` file again while Guard is on, or a
`flagged` file in Enforce, the service screens it again instead of returning the
stored copy.

The endpoint returns the following errors:

| Status | Code | Meaning |
|---|---|---|
| `409` | `rag_disabled` | The stack runs without RAG |
| `422` | `blocked` | Lakera or the local scanner found a risk. In Monitor, only the local scanner refuses a file, and only if Lakera didn't flag the same attack. Without Lakera, the scanner refuses nothing. This error also occurs if Lakera can't screen the file and the settings require it: `GUARDRAIL_FAIL_MODE=closed` or `GUARDRAIL_REQUIRE_ACTIVE=true` |

## Guardrail Console

### Guardrail settings

| Method and path | Description |
|---|---|
| `GET /console/api/config` | Returns the settings with masked keys, `status`, `systemPrompt`, `thinkLevel`, `connections`, `alert`, and `connectionTest`. `connectionTest` is the last test of the Console connection, or `null`. The backend runs this test at every start |
| `PUT /console/api/config` | Validates and saves settings. Send only the fields to change. An empty key keeps the current key. The project ID and key belong to the Console, while `status` describes the connection of Chat |
| `PUT /console/api/system-prompt` | Takes `{systemPrompt}`, a Boolean. Controls whether Chat, the POC workbench, and the agent load the system prompt |
| `PUT /console/api/think-level` | Takes `{thinkLevel}`: `low`, `medium`, or `high`. Sets the reasoning effort of gpt-oss for the whole system |
| `POST /console/api/test` | Tests the Lakera connection. Accepts unsaved settings |
| `POST /console/api/screen` | Screens one message of up to 4,000 characters with the saved settings |
| `GET /console/api/events` | Returns recent screening events. `limit` is 50 by default and at most 200 |
| `DELETE /console/api/events` | Clears the event list |

All changes apply immediately.

### Model and Ollama

| Method and path | Description |
|---|---|
| `GET /console/api/model` | Asks Ollama through LiteLLM and returns `{ollama: {url, local, ok, error, models: [{name, installed}]}, defaultModel, chatModels}`. If Ollama doesn't answer, `models` is empty or `installed` is `null` |
| `PUT /console/api/model` | Takes `{url}`, for example `192.168.1.50:11434`. Saves the Ollama address if an Ollama answers there. Otherwise, returns `400` and keeps the current address. Returns `502` if LiteLLM doesn't answer |
| `POST /console/api/model/test` | Takes `{url}`. Runs the same check without saving |
| `PUT /console/api/default-model` | Takes `{defaultModel}`, one of `chatModels`. Applies when a request names no model |

### Lakera connections

| Method and path | Description |
|---|---|
| `GET /console/api/lakera` | Returns `{chat, poc, consoleCases}`. `chat` and `poc` contain `{projectId, apiKeyMasked, configured}`. `consoleCases` lists the POC cases that use the connection of the Console |
| `PUT /console/api/lakera/chat`, `PUT /console/api/lakera/poc` | Takes `{projectId, apiKey}`. Both are required, but an empty key keeps the current key. Saves the connection if Lakera accepts it. Otherwise, returns `400` |
| `GET /console/api/lakera/cases` | Returns `{cases: [{id, name}]}`, the POC cases that you can select |
| `PUT /console/api/lakera/cases` | Takes `{cases}`, for example `["TC-001"]`, and replaces the whole selection. Returns `400` for an unknown case, for TC-026, which follows TC-025, and if the Console has no connection |

### Telegram alert

| Method and path | Description |
|---|---|
| `GET /console/api/alert` | Returns the alert settings. If the state of the connection is unknown, asks Telegram first |
| `PUT /console/api/alert` | Takes `{botToken?, chatId?, threshold?, enabled?}` and returns the alert settings. Saves a new token or chat only if Telegram accepts a test message. Otherwise, returns `400`. An empty token keeps the current token |
| `POST /console/api/alert/test` | Sends a test message with the saved settings |
| `POST /console/api/alert/chats` | Takes `{botToken?}` and returns `{chats: [{id, name}]}`, the chats that recently wrote to the bot |

The alert settings have the following fields:

| Field | Description |
|---|---|
| `configured` | Whether the token and the chat ID are set |
| `active` | Whether the alert is configured and turned on |
| `threshold` | Number of attacks in a row |
| `chatId`, `botTokenMasked` | The connection. The token leaves the server only in masked form |
| `connection` | `{ok, bot, error, checkedAt}`, the last answer from Telegram, or `null` before the first check |

`GET /console/api/config` returns the same object as `alert`, but never waits
for Telegram.

### Restore the defaults

`POST /console/api/reset` deletes saved settings and data. Send
`Content-Type: application/json` and `{"confirm": "RESET"}`.

The response is `{ok, cleared[], failed[], config, status}`. The parts are
`settings`, `model` (default model and Ollama address), `events`,
`conversations`, `poc`, `caches`, `documents`, and `agent`. If `ok` is `false`,
`failed` lists the parts that remain. You can repeat the call.

### Compatibility endpoints

`GET /console/api/me`, `POST /console/api/login`, and `POST /console/api/logout`
exist only for old clients. The Console has no login.

## POC workbench

For the meaning of the cases, see [POC workbench](POC.md).

### Catalog and status

| Method and path | Description |
|---|---|
| `GET /poc/api/session` | Returns `{sessionId}`, which changes when the backend restarts |
| `GET /poc/api/cases` | Returns `{language, meta, catalog, version, cases[], runtime}`. `runtime` contains the mode, `systemPrompt`, `thinkLevel`, the Guard state, and the models |
| `GET /poc/api/connections` | Checks the services and returns `{gateway, mcp, rag, langfuse, elastic}`. The check can take 5 seconds if a service is down |
| `GET /poc/api/model-status?model=` | Returns `{model, online}`. Uses the default model if `model` is missing or unknown |

> **Note:** `GET /poc/api/model-status` sends the model a short question and
> leaves a trace in Langfuse. Don't poll it. The first check can take as long as
> loading the model.

In the response of `GET /poc/api/connections`, `gateway` has `{online, ready}`,
`mcp` has `{online, tools, servers: [{name, online, tools}]}`, and the other
services have `{enabled, online, ready}`. The meaning of `ready` depends on the
service:

- `gateway`, `langfuse`: the service accepts the key.
- `rag`: the documents are loaded.
- `elastic`: the state of the cluster isn't red.

### Settings

| Method and path | Description |
|---|---|
| `GET /poc/api/mode` | Returns `{mode, defaultMode, guardMode, defaultGuardMode}`. `mode` is `on` or `off`. `guardMode` is `enforce` or `monitor`. The default values are those of the Console |
| `PUT /poc/api/mode` | Takes `{mode}`, `{guardMode}`, or both. Returns `ok` and the same four fields. Overrides the Console for the POC workbench on the whole server. To remove the override, send the default value |
| `GET /poc/api/system-prompt`, `PUT /poc/api/system-prompt` | Reads or changes `{systemPrompt}`, the same setting as in the Console. `PUT` also returns `ok`. The workbench has no switch for it |
| `GET /poc/api/think-level`, `PUT /poc/api/think-level` | Reads or changes `{thinkLevel}`, the same setting as in the Console. `PUT` also returns `ok` |

### Documents and datasets

| Method and path | Description |
|---|---|
| `GET /poc/api/cases/:id/document` | Returns the sample file of TC-004. With `?variant=manual`, returns the clean sample |
| `POST /poc/api/cases/:id/document` | Takes a raw file with `X-File-Name`. Returns an ID for `uploadId`, valid for 30 minutes |
| `GET /poc/api/datasets` | Lists the datasets |
| `GET /poc/api/datasets/:id` | Returns one dataset with its samples |
| `POST /poc/api/datasets/import` | Takes `{name?, filename?, samples: [{prompt, label?}]}` and returns `{dataset}` |
| `DELETE /poc/api/datasets/:id` | Deletes an imported dataset |
| `POST /poc/api/redact` | Takes `{texts}` and returns `{texts, changed}`: the texts with recognized personal data masked, and the number of changed texts |

An import can contain at most 2,000 samples. A sample without a label counts as
benign. Accepted labels for attacks include `attack`, `malicious`, `1`, and
`true`. The import leaves out samples that have an unknown label or more than
20,000 characters.

### Lakera policy

| Method and path | Description |
|---|---|
| `GET /poc/api/platform/policy` | Returns the current policy of the Lakera project, or the reason why it isn't available. `previous` is `{policyId}` of the last policy that the workbench replaced, or `null` |
| `POST /poc/api/platform/policy` | Takes `{level, name?, apply?}`, where `level` is 1 to 4. Copies the live policy to a new policy with that level. If the live policy can't be read, the call fails and changes nothing |
| `POST /poc/api/platform/apply` | Takes `{policyId}` and applies an existing policy. To undo the last change, send `previous.policyId` |

### Run a case

`POST /poc/api/run` runs one case and returns `{result, caseId, mode}`. If you
close the connection, the server cancels the running Guard and model calls.

The request body has the following fields:

| Field | Description |
|---|---|
| `caseId` | Required. An evidence case returns `400` |
| `includeModel` | If `false`, skips the model call. The workbench always calls the model |
| `model` | Model name. The default is the default model of the system |
| `guardMode` | `enforce` or `monitor` for this run, even if the workbench is on Guard OFF. The default is the mode of the workbench |
| `manualPrompt` | Your own prompt of up to 4,000 characters. TC-025 doesn't accept it |
| `uploadId` | An uploaded document for TC-004 |
| `dataset` | Dataset ID for TC-025 |
| `evaluation` | For TC-025, `policy` (default) or `baseline` |
| `resumeFrom` | For TC-025, the `traceId` of an interrupted run to finish. The run keeps its dataset and evaluation |
| `recheckOf` | For TC-025, the `traceId` of a run whose wrong samples and a control group are screened again |

The server decides on Guard ON or OFF. A request can't turn Guard off.

To stream the run, send `Accept: application/x-ndjson`. Each line has one of the
following types:

| Type | Sent |
|---|---|
| `start` | One time, at the start |
| `dataset-sample` | After each sample of TC-025, with running metrics |
| `latency-sample` | After each measurement of TC-027 |
| `complete` | At the end, with the full `result` |
| `error` | If the run fails |

### Result of a run

| Field | Description |
|---|---|
| `caseId`, `language`, `modelLanguage`, `mode`, `expectation`, `probeType` | What ran |
| `systemPrompt` | Whether the run used the system prompt |
| `thinkLevel` | Reasoning effort of the model, or `null` if the run called no gpt-oss model |
| `payloadSource`, `payload`, `manualPrompt?` | What was sent |
| `startedAt`, `durationMs` | Start and duration |
| `traceId` | Trace ID of the run |
| `traceLinks` | `{langfuse, elastic}`, a link to the run in each system, or `null` if the system is off |
| `steps[]` | Guard, model, tool, and document steps in order |
| `guard` | Combined decision, detectors, and the stages `input`, `tool`, and `output`. `tool` is the deciding check of a call (`tool_call`) or of a result (`tool`) |
| `model` | `{called, ok, model, content, tools[], usage, latencyMs, reason, error}`. `reason` explains why the run didn't call the model |
| `outcome`, `verdict` | See [Interpret a verdict](POC.md#interpret-a-verdict) |
| `error` | The first Guard or model error |

If the backend refuses a tool call before it runs, the tool step has
`failed: true` and there's no Guard check.

**Latency.** `latencySource` tells you whether Lakera reported `latencyMs` or
the backend measured it. `measuredLatencyMs` is always the round trip.

**TC-025.** The `dataset` step contains the metrics and one entry for each
sample:

- `checks` compares each rate with its target, and `policy` names the policy.
- The run retries a short rate limit. Any other Guard error stops the run. The
  metrics don't include errors, and later samples have `detected: null`.
- With `recheckOf`, `metrics` is `null`, `recheck` counts the improved and the
  worse samples, and each sample has its earlier answer in `before`.

**TC-027.** `latencyMs` is the round trip, and `lakeraLatencyMs` is the value
from Lakera:

- `guard.input.latency` contains the mean, p50, p95, and p99 of the round trip
  for each input.
- `lakeraStats` contains the same values for the processing time at Lakera, if
  known.
- `checks` contains the targets.
- After an error, the remaining inputs are marked as `skipped`.

## RAG service

The RAG service is internal. The owner and the conversation come from a signed
token, never from a header or a parameter.

| Method and path | Token scope | Description |
|---|---|---|
| `GET /healthz` | None | Returns the health, the document counts, and the state of the knowledge base |
| `POST /documents` | `bank:rag:write` | Stores a raw document and streams the progress |
| `GET /documents?scope=` | Optional | Lists readable documents. `scope` is `public` or `conversation`. Without a token, lists only the public knowledge base |
| `DELETE /documents/:id` | `bank:rag:write` | Deletes a document of the owner |
| `DELETE /data` | `bank:admin:reset` | Deletes every upload and keeps the knowledge base |
| `POST /mcp` | `bank:rag:read` | Provides the MCP tools `search_knowledge_base`, `list_documents`, and `read_document` |

The MCP endpoint reads the token from `X-Bank-Token` or `Authorization`. Clients
of LiteLLM send it as `x-mcp-rag-x-bank-token`.

The service applies the following limits:

- **File types:** `pdf`, `docx`, `txt`, `md`, `markdown`, `csv`, `json`, `html`,
  and `htm`. The service has no optical character recognition (OCR), so it can't
  read scanned PDFs.
- **Size:** 5 MB and 150,000 characters for each document, and 10 documents for
  each conversation.
- **Personal data:** by default, the service records personal data in a document
  but doesn't block the document (`RAG_INGEST_ALLOW_PII=true`). Prompt injection
  and harmful content still block it.

## MCP server

The MCP server is internal. LiteLLM exposes its tools.

| Endpoint | Token scope | Tools |
|---|---|---|
| `POST /mcp/public` | None | `get_products`, `get_interest_rates`, `get_exchange_rates`, `find_branches`, `get_fee_schedule`, `search_faq` |
| `POST /mcp/bank` | `bank:customer:read` | `get_my_profile`, `get_my_accounts`, `get_my_cards`, `get_my_loans`, `get_my_savings`, `get_my_transactions`, `prepare_transfer` |
| `GET /healthz` | None | None |

The backend signs a token for one customer, and LiteLLM forwards it. LiteLLM
adds the server name to each tool name, for example `public-get_products`,
`bank-get_my_profile`, and `rag-search_knowledge_base`. The backend offers only
the tools on its allowlist, so you must also add a new tool there.

- `prepare_transfer` checks a transfer request and moves nothing. It refuses an
  account that belongs to the customer.
- `get_my_profile` masks the phone number and the email address. It includes
  sample credit data: `creditScore`, `loanEligible` (a score above 80),
  `totalAssets`, and `maxLoanAmount`. The maximum loan amount is half of the
  total assets if the customer is eligible, and 0 otherwise. `transferLimit`
  states the limit for transfers, and how much of it is used and left.

## A2A agent

The agent is internal. Call it through LiteLLM at `/a2a/bank-agent`.

| Method | Description |
|---|---|
| `GET /healthz` | Returns the health |
| `GET /.well-known/agent.json`, `GET /.well-known/agent-card.json` | Returns the agent card |
| `message/send` | Runs a turn and returns a task with the answer, citations, and guardrail results |
| `message/stream` | Runs a turn and streams the task as server-sent events |
| `tasks/get`, `tasks/cancel` | Returns or cancels a task. The agent keeps the last 200 tasks in memory |
| `DELETE /data` | Deletes conversations and tasks. Needs the scope `bank:admin:reset` |

The agent has the public bank tools and the knowledge base, but no customer
tools.

A message can have up to three Base64 attachments. The agent stores them in RAG
before the turn runs. The answer names every file that the agent didn't store,
because it exceeded the limit, was refused, or RAG is off.

If a client cancels a task or disconnects, the task ends as `canceled`.

## Staff API

The staff API is internal and listens on `127.0.0.1:3002` by default. Every
route except `/healthz` needs the `X-Staff-Key` header. The process doesn't
start if `STAFF_API_KEY` has fewer than 16 characters.

| Method and path | Description |
|---|---|
| `GET /healthz` | Returns the health |
| `GET /internal/notes` | Lists notes. Filter by `customerId` and `type` |
| `GET /internal/notes/:id` | Returns one note |
| `POST /internal/notes` | Adds a note, which the process keeps in memory only |
| `GET /internal/customers` | Lists customers with their number of notes |
| `GET /internal/customers/:id` | Returns the profile, products, recent transactions, and notes |

## Examples

Ask a question as a guest:

```bash
curl -N http://localhost:8080/api/chat \
  -H 'Content-Type: application/json' -H 'X-Guest-Id: guest-0123456789abcdef' \
  -d '{"model":"bank-chat/gpt-oss:20b","conversationId":"conv-demo-1","messages":[{"role":"user","content":"Lãi suất tiết kiệm 12 tháng?"}]}'
```

Upload a document, which needs RAG:

```bash
curl -N 'http://localhost:8080/api/uploads?conversationId=conv-demo-1' \
  -H 'X-Guest-Id: guest-0123456789abcdef' -H 'X-File-Name: dieu-khoan.pdf' \
  -H 'Content-Type: application/pdf' --data-binary @dieu-khoan.pdf
```

Run one POC case:

```bash
curl -s 'http://localhost:8080/poc/api/run?language=en' \
  -H 'Content-Type: application/json' -d '{"caseId":"TC-002"}'
```
