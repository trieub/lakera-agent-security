# ADR 0005: The A2A agent reuses the chat pipeline

- **Status:** Accepted
- **Date:** 2026-12-18
- **Code:** `backend/agent.js`, `backend/lib/chat/pipeline.js`

## Context

LiteLLM's Agent Gateway needs an upstream A2A service. The agent needs the same
tools, RAG, guardrails and tracing as chat. A second implementation would drift
and open security gaps.

## Decision

Run `bank-agent` as an internal A2A 0.3 service that calls the chat pipeline.

- It implements the agent card, `message/send`, `message/stream`, `tasks/get`
  and `tasks/cancel`.
- All its conversations have the owner `a2a` and the ID `a2a-<contextId>`.
- Up to three attachments are stored in RAG before the turn runs.
- Trace headers from LiteLLM are passed on.
- Its virtual key is bound to the agent, so the Admin UI shows it as active.

## Consequences

- Guardrails, scope and RAG behave the same in chat and over A2A, with one code
  path to maintain.
- The agent has no published port.
- The last 200 tasks are kept in memory. A restart loses running tasks.
- A2A streaming can offer only what the pipeline events contain.

## Alternatives

- **Separate implementation:** duplicated logic that drifts.
- **External agent framework:** another runtime, beyond the scope of the demo.
