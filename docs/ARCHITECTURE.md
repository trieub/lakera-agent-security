# Architecture

The reasons behind these choices are recorded as [decisions](adr/README.md).

## 1. Goals and constraints

| Goal | Approach |
|---|---|
| Safe | Lakera Guard plus deterministic controls that stay active when Lakera is down |
| One control plane | LiteLLM is the only path to models, tools and agents; browsers never see its keys |
| Grounded | Answers about terms and documents cite passages found by the RAG service |
| Traceable | One trace ID through the backend, LiteLLM, MCP, RAG, Langfuse and the SIEM |
| Simple to run | Compose for one host, Helm for Kubernetes, the same images for both |

Three constraints shape everything else: Ollama runs outside the stack, on the same or another machine, sign-in is a demo, and state lives in files and memory, so each component runs as a single instance.

## 2. Containers

```mermaid
flowchart TB
  user[Browser] -->|HTTP| fe[Edge proxy<br/>frontend/server.mjs]
  fe -->|/api · /console · /poc/api| be[Backend<br/>backend/server.js]
  be -->|Guard API v2| lk[(Lakera Guard)]
  be -->|chat · MCP| gw[LiteLLM gateway]
  be -->|upload · delete| rag[RAG service<br/>backend/rag.js]
  gw -->|chat · embeddings| ol[(Ollama)]
  gw -->|MCP| mcp[MCP server<br/>mcp/server.js]
  gw -->|MCP| rag
  gw -->|A2A 0.3| ag[Agent<br/>backend/agent.js]
  ag -->|chat · MCP| gw
  ag -->|attachments| rag
  ag --> lk
  rag -->|embeddings| gw
  rag --> lk
  be & ag & rag -.->|traces| lf[(Langfuse)]
  gw -.->|traces| lf
  be & ag -.->|repeated attacks| tg[(Telegram<br/>optional)]
  be & ag & rag & staff -.->|audit events| es[(Elasticsearch)]
  staff[Staff API<br/>backend/staff.js]
```

| Container | Responsibility |
|---|---|
| Edge proxy | Static files, security headers, streaming proxy for `/api`, `/console` and `/poc/api`, upload limit, rate limit, optional Basic auth for `/console` and `/poc` |
| Backend | Chat, conversations, uploads, demo sign-in, Console, POC API, status |
| LiteLLM gateway | Model routing, address of Ollama, virtual keys, MCP and agent gateway, Lakera policy for the public `ollama/*` models |
| RAG service | Text extraction, screening, embeddings, search, document ownership |
| MCP server | Public bank tools, and customer tools that require a signed token, including `prepare_transfer` |
| Agent | The chat pipeline offered over A2A |
| Staff API | Internal notes; not reachable from chat, RAG or tools |

The backend, RAG service, agent, staff API and setup job run the same image with different commands.

RAG, Langfuse and Elasticsearch/Kibana are optional in Compose. Without RAG the gateway has no `rag` tools and uploads are refused with `409 rag_disabled`. Helm always deploys everything.

## 3. Code map

| Module (`backend/lib/`) | Responsibility |
|---|---|
| `chat/` | System prompt, scope guard, model and tool loop, conversation store, transfer requests of a conversation |
| `ai/` | LiteLLM and MCP clients, list of allowed tools (`toolPolicy.js`), bounded stream reader, signed tokens, recent calls |
| `tools.js`, `bankData.js`, `transfers.js` | Bank tools and their sample data, rules and limit for simulated transfers |
| `guardrail.js`, `guardrailRuntime.js`, `guardrailStore.js` | Lakera client, policy decision, saved configuration and event log |
| `conversationScreening.js` | What Lakera receives of a conversation, and which detection belongs to which message |
| `lakeraConnection.js` | Lakera project and key of Chat, of POC, and of the POC cases chosen in the Console |
| `rag/` | Extraction, injection scanner, chunking, vector store, service and client |
| `observability/` | Trace context, audit events, Telegram alert, SIEM queue, Langfuse spans, trace masking, status probes |
| `poc/`, `pocServer.js` | Case catalog, runner, run traces, datasets, latency, Lakera Platform API |
| `consoleServer.js`, `factoryReset.js` | Console UI and API, restore defaults |
| `sharedSetting.js` | One-value settings on the shared volume: default model, reasoning effort, system prompt switch, POC mode, POC cases on the Console connection |
| `sessions.js`, `internal.js`, `publicErrors.js` | Demo sessions, staff API, customer-safe errors |

The sample data in `backend/data` describes one bank. The same fact can appear in the catalog (`public/`), the customer records (`bank/`), the knowledge base (`knowledge/`) and the internal notes (`internal/`), and tests check that they agree.

The frontend is one React application with two lazily loaded routes, `/` and `/poc`, each with its own style sheets. The Console is plain HTML, CSS and JavaScript served by the backend.

The three surfaces are separate documents that share `frontend/public/boot.js`. It applies the skin before the first paint, clears the browser data after *Restore defaults*, and carries the transition from one surface to the next. The old page stays visible until the new one calls `window.__guardlabRevealPage()`, for at most 2.5 seconds.

## 4. Main flows

### Chat turn

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Backend
  participant L as Lakera Guard
  participant G as LiteLLM
  B->>S: POST /api/chat
  S->>S: check owner and conversation
  S->>L: screen input with the conversation
  S->>S: scope guard
  loop until the model answers, at most 4 tool rounds
    S->>G: chat completion (stream)
    G->>G: mask personal data, call the model, restore the values
    G-->>S: text or tool calls
    S->>S: check the tool and its arguments
    S->>L: screen the call, if it holds free text
    S->>G: call tools through MCP
    S->>L: screen tool results
  end
  S->>L: screen output, if enabled
  S-->>B: NDJSON events
  S->>S: store the turn, emit trace and audit event
```

**Guard**

- **Enforce** stops the turn on a detection. **Monitor** records the detection and continues, and the scope guard does not override that for input Lakera flagged.
- The Console value is the default. Chat sends `guardMode` (`enforce`, `monitor` or `off`) only while the choice in that tab differs from it ([ADR 0019](adr/0019-console-sets-the-system-default.md)).
- With Guard OFF, no stage of a chat turn calls Lakera. The scope guard, the document scanner, access control, the tool checks and masking still run. The `done` event reports the mode that applied.
- Lakera gets the same conversation as the model and decides on the newest content. The input request also carries the user's messages joined into one text, which finds attacks split over several turns ([ADR 0017](adr/0017-screen-the-whole-conversation.md)).
- When output screening is on, the text is held back until it has passed.

**Tools** ([ADR 0023](adr/0023-control-tool-calls-and-transfers.md))

- The model is offered only the tools listed in `ai/toolPolicy.js`. A call that is not on the list, or whose arguments do not fit, is refused before Lakera is asked. A call that Lakera flags does not run in Enforce.
- Not every step needs Lakera: a look-up whose arguments are only single words, numbers or dates is not sent, and neither is the answer of `prepare_transfer`, which the backend writes itself.
- `prepare_transfer`, the one tool that prepares a change, only creates a request. The simulated money moves when the customer confirms it on screen, within a limit that the server applies.

**Documents**

- RAG results are not screened again by Lakera, because the documents were screened when they were stored. There are two exceptions: a document that Lakera never judged (stored with Guard OFF, or while Lakera did not answer), and, in Enforce, one that it flagged in Monitor. While a conversation holds such a document, its RAG results are screened.
- The local scanner always checks each passage. It looks for commands to the assistant, not for the wording of contracts ([ADR 0022](adr/0022-scanners-look-for-commands-to-the-assistant.md)).

**Model**

- The default model, the system prompt switch and the reasoning effort of gpt-oss are read from the shared volume on every request, so a change applies to the next turn of Chat, the agent and POC.
- LiteLLM replaces personal data with codes such as `[PHONE_KXQTRB]` before the model sees it, and restores the values in the answer and in tool arguments. Lakera, the tools and the stored conversation keep the original text ([ADR 0015](adr/0015-pii-redaction-at-the-gateway.md)).

### Upload

The backend checks the owner and passes the file to the RAG service. The service extracts the text, screens it with Lakera (in overlapping sections of 8,000 characters) and the local scanner, splits it, embeds it through LiteLLM and stores it for that conversation only. Progress is streamed. The upload follows the chat's Guard choice; the local scanner blocks in both modes.

### POC run

With Guard ON, a case runs through the same screening and decision logic as chat, using the Console settings and the [Lakera project of POC](adr/0021-lakera-project-per-surface.md), or that of the Console for the cases chosen there. With Guard OFF, the same gateway call and tools run without any Lakera screening, which gives an unprotected baseline to compare with. The run follows Guard ON/OFF and Enforce or Monitor of the Console unless POC has its own value, which is server-wide and survives a restart of the backend.

Each run opens one trace. Guard checks, model calls, tools and document steps are spans under it in Langfuse, and the matching audit events carry the same trace ID. The result links to both systems. See [POC workbench](POC.md).

### Agent

LiteLLM forwards A2A messages to the agent. It runs the chat pipeline with its own conversation store, under the owner `a2a`, and follows the Console mode. It uses the public `ollama/*` models, so LiteLLM's own Lakera policy, if a key is set in the environment, checks its messages a second time in monitor mode.

## 5. State

| State | Location | Lifetime |
|---|---|---|
| Guardrail settings, Lakera connections, POC cases on the Console connection, default model, reasoning effort, Telegram alert | Volume `guardrail-config` | Until changed |
| POC mode, system prompt switch, event log | Volume `guardrail-config` | Until changed, or until `bootstrap.sh` runs. The log keeps about 200 entries |
| Address of Ollama | Database of LiteLLM, volume `litellm-postgres-data` | Until changed |
| Conversations, with their transfer requests and confirmed transfers | Volumes `conversation-data`, `agent-conversation-data` | 7 days, 40 messages each |
| Documents and vectors | Volume `rag-data` | Until deleted; the knowledge base is seeded from `backend/data/knowledge` |
| Attacks in a row per user, for the Telegram alert | Memory of the backend and of the agent | 24 hours without an attack, or until a restart |
| Demo sign-in | Backend memory | 60 minutes without activity, or until a restart |
| POC uploads, imported datasets | Backend memory | 30 minutes, 4 hours |
| Recent calls and SIEM events in the status panel | Backend memory | Restored from Elasticsearch after a restart (last 24 hours) |
| Skin, language, POC settings, last connection test in the Console | Browser `localStorage` | Until cleared |
| Chat sign-in, conversation ID, guest ID, guard mode and Demo setting; POC results | Browser `sessionStorage` | Until the tab closes; POC results also end when the backend restarts |

## 6. Rules that apply everywhere

- **Ownership:** every conversation and document is bound to a customer, a guest ID or the agent, plus a conversation ID.
- **Bounded work:** external calls have timeouts; bodies, streams, queues and caches have limits. When the browser leaves, the proxy cancels the request, and with it the Lakera and model calls.
- **No content in the SIEM:** events carry metadata only. Langfuse traces contain prompts and answers with recognised personal data masked, so still restrict access to Langfuse.
- **Streaming:** NDJSON and SSE pass through the edge proxy without buffering or compression.

## 7. Known limitations

- There is no real authentication and there are no roles. A chat user can choose Monitor or Guard OFF for themselves.
- Conversations, the RAG index, sessions, imported datasets and rate limits are not shared between replicas.
- Transfers are simulated. The limit and the changed balances end with the conversation.
- There are no metrics, only health endpoints, logs, traces and audit events. The only alert is the Telegram message after repeated attacks, and its count is kept per process.
- Vector search compares every chunk in memory, which suits a demo corpus only.
- Third-party images are not all pinned to digests.
- Chat and POC share Lakera's daily quota, unless they use keys with separate quotas.
- Masking recognises names only from the customer profile and tool results. Addresses and dates of birth are not masked.

## 8. Glossary

| Term | Meaning |
|---|---|
| Guard ON / OFF | Whether Lakera screens. The Console sets it for the system; POC can override it for itself, and a chat for its browser tab |
| Enforce / Monitor | Block a detection, or only record it |
| Fail open / closed | Continue or block when Lakera does not answer |
| Scope guard | Deterministic check that blocks known attack patterns and restricted topics before the model is called |
| Transfer request | What `prepare_transfer` creates. Only the customer can confirm it, once and within 5 minutes |
| L1 to L4 | Lakera confidence thresholds, from least to most sensitive |
| Skin | One of three looks of fictional banks for the interface; it has no effect on the backend |
