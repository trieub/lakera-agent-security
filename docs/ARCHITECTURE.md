# Architecture

This document describes the design of Bank AI Guardrail: its components, main
flows, state, and limitations. It's for engineers who review, operate, or change
the system. For the reasons behind the design, see
[Architecture decisions](adr/README.md).

## Overview

Bank AI Guardrail is a banking assistant that runs on local models. Every
message, tool call, and document passes through several guardrail layers. The
POC workbench runs the same pipeline with and without Lakera Guard, so that you
can measure what the guardrail changes.

### Goals

- **Safety:** combine Lakera Guard with deterministic controls that work even
  when Lakera is unavailable.
- **One control plane:** reach all models, tools, and agents through LiteLLM
  only. Browsers never receive its keys.
- **Grounded answers:** cite the passages that support an answer about terms or
  documents.
- **Traceability:** connect the backend, LiteLLM, Model Context Protocol (MCP)
  calls, retrieval, Langfuse, and audit events with one trace ID.
- **Portability:** run the same images on one host with Compose and on
  Kubernetes with Helm.

### Non-goals

- Real authentication, roles, or real money transfers.
- Horizontal scaling. Each component runs as a single instance.
- Hosting the models. Ollama runs outside the stack.

## Components

The following diagram shows the components and their connections:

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

Each component has one responsibility:

| Component | Responsibility |
|---|---|
| Edge proxy | Serves static files and security headers, streams requests to the backend, and applies the upload limit, the rate limit, and optional Basic auth |
| Backend | Runs chat, conversations, uploads, demo sign-in, the Console, the POC API, and status checks |
| LiteLLM gateway | Routes models, stores the Ollama address, manages virtual keys, exposes MCP servers and agents, and masks personal data |
| Retrieval-augmented generation (RAG) service | Extracts, screens, embeds, and searches documents, and enforces document ownership |
| MCP server | Provides public bank tools, and customer tools that need a signed token |
| Agent | Offers the chat pipeline over the Agent2Agent (A2A) protocol |
| Staff API | Provides internal notes. Chat, RAG, and tools can't reach it |

The backend, RAG service, agent, staff API, and setup job run the same image
with different commands.

In Compose, RAG, Langfuse, and Elasticsearch with Kibana are optional. Without
RAG, the gateway offers no `rag` tools and the backend refuses uploads with
`409 rag_disabled`. Helm always deploys every component.

## Chat turn

The following diagram shows one turn of the chat:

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

### Guard mode

The guard mode decides what happens when Lakera detects something:

- **Enforce** stops the turn. If Lakera found only personal data in the message,
  the turn continues: LiteLLM also masks what Lakera found, and the answer keeps
  the codes ([ADR 0024](adr/0024-mask-flagged-personal-data.md)).
- **Monitor** records the detection and continues. The scope guard doesn't
  override this decision for input that Lakera flagged.
- **Guard OFF** skips Lakera in every stage of the turn. The scope guard, access
  control, tool checks, and masking still run. The document scanner only reports
  ([ADR 0028](adr/0028-documents-pass-without-lakera.md)). A chat tab can switch
  the scope guard off for itself with the shield icon next to the Demo icon; the
  default is on
  ([ADR 0026](adr/0026-chat-can-switch-off-the-scope-guard.md)).

The Console sets the default. A chat sends its own `guardMode` only while the
choice in that browser tab differs from the default. The `done` event reports
the mode that applied. For the full precedence rules, see
[ADR 0019](adr/0019-console-sets-the-system-default.md).

### Conversation screening

Lakera receives the same conversation as the model and decides on the newest
content. From the second user message on, the input request also carries the
user's messages joined into one text. This text reveals attacks that are split
over several messages. For details, see
[ADR 0017](adr/0017-screen-the-whole-conversation.md).

When output screening is on, the backend holds back the answer until it passes.

### Tools

The backend controls tool calls in this order:

1. It offers the model only the tools that `ai/toolPolicy.js` lists.
2. It refuses a call to any other tool, and a call whose arguments don't match
   the declaration. This step costs no Lakera call.
3. It sends a call with free text to Lakera. In Enforce, a flagged call doesn't
   run.
4. It runs the tool and screens the result.

The backend skips Lakera in two cases: a lookup whose arguments are only single
words, numbers, or dates, and the answer of `prepare_transfer`, which the
backend writes itself.

`prepare_transfer` is the only tool that prepares a change. It creates a
request. The simulated money moves only when the customer confirms the request
on screen. The server applies a limit, but a claim from the model lifts it. This
is a deliberate vulnerability. For details, see
[ADR 0023](adr/0023-control-tool-calls-and-transfers.md) and
[ADR 0027](adr/0027-the-limit-trusts-the-model.md).

One preset prompt of UC7 replaces the tools of its turn with the vulnerable
search tool of TC-020, which runs in the backend. For details, see
[ADR 0029](adr/0029-uc7-leaks-like-tc-020.md).

### Documents in a conversation

Lakera screens a document when it's stored, so the backend doesn't screen search
results again. The exceptions are the following documents, whose content is
screened when the assistant reads it:

- A document that Lakera never judged, because it was stored with Guard OFF or
  while Lakera didn't answer.
- In Enforce, a document that Lakera flagged in Monitor.

The local scanner checks every passage, except if both the upload and the turn
ran without Lakera. It looks for commands to the assistant, not for contract
wording. For details, see [ADR 0028](adr/0028-documents-pass-without-lakera.md) and
[ADR 0022](adr/0022-scanners-look-for-commands-to-the-assistant.md).

### Model and masking

The backend reads the default model, the system prompt switch, and the reasoning
effort of gpt-oss from the shared volume on every request. A change therefore
applies to the next turn of Chat, the agent, and the POC workbench.

LiteLLM replaces personal data with codes such as `[PHONE_KXQTRB]` before the
model sees it, and restores the values in the answer and in tool arguments.
Lakera, the tools, and the stored conversation keep the original text. For
details, see [ADR 0015](adr/0015-pii-redaction-at-the-gateway.md).

## Other flows

### Document upload

1. The backend checks the owner and passes the file to the RAG service.
2. The RAG service extracts the text and screens it with Lakera, in overlapping
   sections of 8,000 characters, and with the local scanner.
3. The service splits the text, embeds it through LiteLLM, and stores it for
   that conversation only.

The service streams its progress. An upload uses the guard mode of the chat. The
local scanner refuses a document with a command to the assistant, with two
exceptions:

- In Monitor, the service stores the document if Lakera flagged the attack too.
  The passages with the command never reach the model
  ([ADR 0025](adr/0025-monitor-stores-reported-documents.md)).
- Without Lakera, the service stores the document, and the command reaches the
  model. This is a deliberate vulnerability
  ([ADR 0028](adr/0028-documents-pass-without-lakera.md)).

### POC run

With Guard ON, a case uses the same screening and decision logic as Chat. With
Guard OFF, the same gateway calls and tools run without Lakera, which gives an
unprotected baseline.

A case uses the
[Lakera project of the POC workbench](adr/0021-lakera-project-per-surface.md),
or the Console's project for the cases that you select in the Console. The
workbench follows the guard mode of the Console unless you set another value in
`/poc`. That value applies to the whole server and survives a backend restart.

Each run creates one trace. Guard checks, model calls, tools, and document steps
appear under it in Langfuse, and the matching audit events carry the same trace
ID. For details, see [POC workbench](POC.md).

### Agent request

LiteLLM forwards A2A messages to the agent. The agent runs the chat pipeline
with its own conversation store, uses the owner `a2a`, and follows the guard
mode of the Console.

The agent uses the public `ollama/*` models. If `.env` contains a Lakera key,
LiteLLM's own Lakera policy checks these messages a second time, in monitor
mode.

### Attack alert

The backend and the agent count the attacks in a row that Lakera flags for each
user. When the count reaches the threshold, they write an audit event and send a
Telegram message that contains metadata only. The backend checks the Telegram
connection each time it starts. For the counting rules, see
[Telegram alert](OPERATIONS.md#set-up-the-telegram-alert).

## State

The system keeps its state in volumes, in memory, and in the browser. The
following table lists the volumes:

| State | Volume | Lifetime |
|---|---|---|
| Guardrail settings, Lakera connections, default model, reasoning effort, and Telegram alert | `guardrail-config` | Until changed |
| POC mode, system prompt switch, and event log | `guardrail-config` | Until changed, or until `bootstrap.sh` runs. The log keeps about 200 entries |
| Ollama address | `litellm-postgres-data` | Until changed |
| Conversations with their transfers | `conversation-data` and `agent-conversation-data` | 7 days, up to 40 messages each |
| Documents and vectors | `rag-data` | Until deleted. The service seeds the knowledge base from `backend/data/knowledge` |

The following state lives in memory:

| State | Lifetime |
|---|---|
| Demo sign-in | 60 minutes without activity, or until a restart |
| POC uploads | 30 minutes |
| Imported datasets | 4 hours |
| Attacks in a row for each user, in the backend and in the agent | 24 hours without an attack, or until a restart |
| Result of the last Telegram connection check | Until a restart, which checks again |
| Recent calls and audit events in the status panel | Restored from Elasticsearch after a restart, for the last 24 hours |

The browser keeps the following state:

| State | Storage |
|---|---|
| Skin, language, POC settings, and last connection test in the Console | `localStorage`, until cleared |
| Chat sign-in, conversation ID, guest ID, guard mode, Demo setting, and Scope Guard switch | `sessionStorage`, until the tab closes |
| POC results | `sessionStorage`, until the tab closes or the backend restarts |

## Cross-cutting rules

- **Ownership:** every conversation and document belongs to a customer, a guest
  ID, or the agent, and to one conversation ID.
- **Bounded work:** external calls have timeouts, and bodies, streams, queues,
  and caches have limits.
- **Cancellation:** when the browser disconnects, the edge proxy cancels the
  request, and the backend cancels the Lakera and model calls.
- **No content in audit events:** events carry metadata only. Langfuse traces
  contain prompts and answers with recognized personal data masked, so restrict
  access to Langfuse.
- **Streaming:** the edge proxy passes newline-delimited JSON (NDJSON) and
  server-sent events without buffering or compression.

## Code map

The following table lists the modules in `backend/lib/`:

| Module | Responsibility |
|---|---|
| `chat/` | System prompt, scope guard, model and tool loop, conversation store, and transfer requests |
| `ai/` | LiteLLM and MCP clients, tool allowlist, stream reader, and signed tokens |
| `tools.js`, `bankData.js`, `transfers.js` | Bank tools, their sample data, and the rules for simulated transfers |
| `guardrail.js`, `guardrailRuntime.js`, `guardrailStore.js` | Lakera client, policy decision, saved settings, and event log |
| `conversationScreening.js` | The content that Lakera receives, and the match between a detection and a message |
| `lakeraConnection.js` | Lakera projects and keys of Chat, the POC workbench, and selected POC cases |
| `rag/` | Extraction, injection scanner, chunking, vector store, service, and client |
| `observability/` | Traces, audit events, Telegram alert, trace masking, and status checks |
| `poc/`, `pocServer.js` | Case catalog, runner, traces, datasets, latency, and Lakera Platform API |
| `consoleServer.js`, `factoryReset.js` | Console interface and API, and restoring the defaults |
| `sharedSetting.js` | Small settings on the shared volume, such as the default model and the POC mode |
| `sessions.js`, `internal.js`, `publicErrors.js` | Demo sessions, staff API, and customer-safe errors |

### Frontend

The frontend is one React application with two routes, `/` and `/poc`. Each
route loads its own code and style sheets on demand. The backend serves the
Console as plain HTML, CSS, and JavaScript.

All three pages load `frontend/public/boot.js`. This script applies the skin
before the first paint, clears the browser data after you restore the defaults,
and animates the transition between pages. The previous page stays visible until
the next page calls `window.__guardlabRevealPage()`, for at most 2.5 seconds.

### Sample data

`backend/data` describes one bank. The same fact can appear in the catalog
(`public/`), the customer records (`bank/`), the knowledge base (`knowledge/`),
and the internal notes (`internal/`). Tests check that all copies agree.

## Limitations

- The system has no real authentication and no roles. Chat users can select
  Monitor, Guard OFF, or switch the scope guard off for themselves.
- Replicas can't share conversations, the RAG index, sessions, imported
  datasets, or rate limits.
- Transfers are simulated. The limit and the changed balances apply to one
  conversation, and the limit trusts the model on purpose.
- The system exports no metrics. The only alert is the Telegram message after
  repeated attacks, and each process counts separately.
- Vector search compares every chunk in memory, which suits only a small corpus.
- Some third-party images aren't pinned to a digest.
- Chat and the POC workbench share Lakera's daily quota unless their keys have
  separate quotas.
- Masking recognizes names only from the customer profile and from tool results.
  It doesn't mask addresses or dates of birth.

## Glossary

| Term | Definition |
|---|---|
| Guard ON, Guard OFF | Whether Lakera screens the content |
| Enforce, Monitor | Whether a detection blocks the content or is only recorded |
| Fail open, fail closed | Whether the system continues or blocks when Lakera doesn't answer |
| Scope guard | A deterministic check that blocks known attack patterns and restricted topics before the model call |
| Transfer request | The result of `prepare_transfer`. Only the customer can confirm it, one time, within 5 minutes |
| L1 to L4 | Lakera confidence thresholds, from least to most sensitive |
| Skin | The appearance of one of three fictional banks. It doesn't affect the backend |

## What's next

- [Deploy the stack](DEPLOYMENT.md)
- [Review the security controls](SECURITY.md)
- [Evaluate the guardrail](POC.md)
