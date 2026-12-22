# Architecture

Version 1.6.0 · C4 and arc42 structure · Decisions: [`adr/`](adr/README.md)

## 1. Goals and constraints

| Goal | How |
|---|---|
| Safe | Lakera Guard plus deterministic scope and document controls that stay active when Lakera is down. Fail mode is configurable: demo `open`, production `closed`. |
| One control plane | LiteLLM is the only path to models, tools and agents. Browsers never see its keys. |
| Grounded | Answers about terms and documents cite passages found by the RAG service. |
| Traceable | One trace ID through backend, LiteLLM, MCP, RAG, Langfuse and the SIEM. |
| Simple to run | Docker Compose for one host, Helm for Kubernetes, the same images for both. |

Constraints: Ollama runs outside the stack; sign-in is demo only; state is kept in files and memory, so each component runs as a single instance.

## 2. Containers

```mermaid
flowchart TB
  user[Browser] -->|HTTP| fe[Edge proxy<br/>frontend/server.mjs]
  fe -->|/api · /console · /poc/api| be[Backend<br/>backend/server.js]
  be -->|Guard API v2| lk[(Lakera Guard)]
  be -->|chat · MCP| gw[LiteLLM gateway]
  be -->|upload · delete| rag[RAG service<br/>backend/rag.js]
  gw -->|chat · embeddings| ol[(Ollama)]
  gw -->|JSON-RPC| mcp[MCP server<br/>mcp/server.js]
  gw -->|JSON-RPC| rag
  gw -->|A2A 0.3| ag[Agent<br/>backend/agent.js]
  ag -->|chat · MCP| gw
  ag --> rag
  rag -->|embeddings| gw
  rag --> lk
  be & ag & rag -.->|traces| lf[(Langfuse)]
  be & ag & rag & staff -.->|audit events| es[(Elasticsearch)]
  staff[Staff API<br/>backend/staff.js]
```

| Container | Responsibility |
|---|---|
| Edge proxy | Static files (Brotli/gzip written at build time, ETag, route preload hints), security headers, streaming API proxy for `/api`, `/console`, `/poc/api`, upload limit, per-IP rate limit, optional Basic auth for `/console` and `/poc` |
| Backend | Chat, conversations, uploads, demo sign-in, Guardrail Console, POC API, observability status |
| LiteLLM gateway | Model routing, virtual keys, MCP and agent gateway, optional Lakera policy for public `ollama/*` models |
| RAG service | Extraction, one-time screening, embeddings, search, document ownership. Optional in Compose: the minimal bootstrap runs without it (`RAG_ENABLED=false`, ADR 0014); Helm always runs it |
| MCP server | Public bank tools, and customer tools that require a signed token |
| Agent | The chat pipeline offered over A2A |
| Staff API | Internal notes. Isolated: never reachable from chat, RAG or tools |

## 3. Backend modules

| Module (`backend/lib/`) | Responsibility |
|---|---|
| `chat/` | Prompt (with an internal, never-to-disclose system information block: app version, default model, AI Gateway), scope guard, model rounds, tool loop, guardrail stages, conversation store |
| `ai/` | LiteLLM and MCP clients, stream reader with limits, scoped tokens, recent-call list |
| `guardrail*.js` | Lakera client, policy decision, configuration store, POC guardrail runtime |
| `rag/` | Extraction limits, injection scanner, chunking, vector store, service/client |
| `observability/` | Trace context, audit events, SIEM queue, Langfuse spans, status probes |
| `poc/`, `pocServer.js` | Case catalog, runner, datasets, latency, Lakera Platform API |
| `consoleServer.js`, `factoryReset.js` | Embedded Console UI/API and restore defaults |
| `sessions.js`, `internal.js`, `publicErrors.js` | Demo sessions, Staff API, customer-safe errors and status payloads |

The frontend is one React application with two lazily loaded routes (`/` and `/poc`) that use separate route CSS bundles. The Console is plain HTML, CSS and JavaScript served by the backend.

## 4. Main flows

**Chat turn**

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Backend
  participant L as Lakera Guard
  participant G as LiteLLM
  B->>S: POST /api/chat (guardMode from Chat switch, or Console default)
  S->>S: check owner and conversation
  S->>L: screen input
  S->>S: scope guard
  loop up to the tool-round limit
    S->>G: chat completion (stream)
    G-->>S: text or tool calls
    S->>G: call tools through MCP
    S->>L: screen tool results (except prescreened RAG)
  end
  S->>L: screen output (if enabled)
  S-->>B: NDJSON events
  S->>S: store turn, emit trace and audit event
```

The Chat UI has its own Enforce/Monitor switch (`sessionStorage` `bank-demo-guard-mode`) and sends the selected `guardMode` on every request. The switch is independent from the Guardrail Console `mode`; Console remains the default for API clients that omit `guardMode`. In *enforce* mode a detection stops the turn; in *monitor* mode it is recorded and the turn continues. Text is held back until output screening has passed when output screening is enabled. The deterministic scope guard respects a Lakera monitor decision for flagged input, so Monitor remains a true monitor mode.

**Upload.** The backend checks the owner, the RAG service extracts the text, screens it once with Lakera (when active) and the local scanner, splits it, embeds it through LiteLLM and stores it for that conversation only. Progress is streamed.

**POC run.** **G1 Prompt Injection** cases (`category: prompt-injection`: TC-001–004, 020, 037, 038, 050) run in the Chat context: the exact `chatSystemPrompt` of the signed-in sample customer `POC_CHAT_CUSTOMER_ID` (`C002`, `backend/lib/poc/chatContext.js`) and the shared chat bank data through the real `bank` `get_my_*` MCP tools with a token signed for that customer (scripted tool cases such as TC-050 still use simulated tools). Other cases use the chat guest prompt plus the preloaded hypothetical Brian scenario. With Guard ON, a case uses the live Console policy (with optional per-case Enforce/Monitor override) and the chat pipeline's decision logic. With Guard OFF, the same LiteLLM AI Gateway model call and LiteLLM MCP Gateway tools run without any Lakera screen (`bank-chat/*` is outside LiteLLM's Lakera policy) as the unprotected baseline. The server-global mode is persisted on the `guardrail-config` volume, and the UI renders only the executed lane. See [`POC.md`](POC.md).

**Agent.** LiteLLM forwards A2A messages to the agent, which runs the same chat pipeline with its own conversation store.

## 5. State

| State | Location | Lifetime |
|---|---|---|
| Guardrail settings and log, POC mode | Volume `guardrail-config` (`config.json`, `events.jsonl`, `poc-mode.json`) | Until changed; event log compacted to about 200 entries |
| Conversations | Volumes `conversation-data`, `agent-conversation-data` | 7 days, 40 messages per conversation |
| Documents and vectors | Volume `rag-data` | Until deleted; knowledge base is seeded from `backend/data/knowledge` |
| Demo sign-in | Memory | 60 minutes sliding TTL, lost on restart |
| POC uploads · imported datasets | Memory | 30 minutes · 4 hours |
| Recent calls and SIEM events in the status panel | Memory | Restored from Elasticsearch after a restart (last 24 h, this service only) |
| Brand, language, POC/Console theme, POC settings | Browser `localStorage` | Until cleared |
| Chat guard mode | Browser `sessionStorage` (`bank-demo-guard-mode`) | Until the tab closes |
| POC results and notes | Browser `sessionStorage` (`bank-poc-session-v3`) | Until the tab closes or the backend restarts |

Files are written atomically with mode `0600`.

## 6. Cross-cutting rules

- **Ownership:** every conversation and document is bound to a customer, a guest capability or the agent, plus a conversation ID.
- **Bounded work:** timeouts, body limits, stream limits, capped queues and caches on every external call.
- **No content in telemetry to the SIEM:** events carry metadata only; keys and message text are stripped. Langfuse traces do contain prompts and answers, so restrict access to it.
- **Streaming:** NDJSON and SSE pass through the edge proxy without buffering or compression.
- **Motion and theme:** all surfaces respect `prefers-reduced-motion`.

## 7. Known limitations

- No real authentication or roles; Chat lets the user pick Monitor (non-blocking) for a turn and API clients may send `guardMode`.
- Single instance: conversations, RAG index, sessions, POC org datasets and rate limits are not shared between replicas.
- No Prometheus metrics or alerts, only health endpoints, logs, traces and audit events.
- Vector search compares every chunk in memory. Suitable for a demo corpus, not for a large one.
- Third-party images in Compose and Helm are not all pinned to digests.
- Lakera's daily quota is shared by chat and POC.

## 8. Glossary

| Term | Meaning |
|---|---|
| Guardrails ON / OFF | Server-wide POC switch: screened workflow or unprotected baseline |
| Enforce / Monitor | Block a detection, or only record it |
| Fail open / closed | Continue or block when Lakera does not answer |
| L1–L4 | Lakera confidence thresholds, from least to most sensitive |
| Skin | One of the three selectable bank looks of the interface (`blue`, `red`, `green`); no effect on the backend |
