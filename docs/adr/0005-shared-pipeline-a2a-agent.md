# ADR 0005 — Shared Chat Pipeline for the Internal A2A Agent

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** AI platform team
- **Related:** `backend/agent.js`, `backend/lib/chat/pipeline.js`, `gateway/config.yaml`

## Context

LiteLLM Agent Gateway (A2A 0.3) requires an upstream agent service. The agent needs banking tools, RAG, guardrails, observability, and file attachment support. Duplicating the chat pipeline would create behavioral drift and security gaps.

## Decision

Implement `bank-agent` (`backend/agent.js`) as an internal A2A 0.3 upstream that reuses `runChatPipeline`:

- Card endpoints `/.well-known/agent.json` and `/.well-known/agent-card.json`; JSON-RPC methods `message/send`, `message/stream`, `tasks/get`, `tasks/cancel`; SSE streaming translation.
- Owner namespace `a2a` and deterministic conversation mapping `a2a-<contextId>`.
- `FilePart` base64 attachments (max 3) ingested via RAG under the same owner/conversation before running the turn.
- Forwarded LiteLLM headers (`x-litellm-trace-id`, `x-litellm-agent-id`, `x-request-id`) propagate correlation into gateway/traces.
- LiteLLM config registers the agent; the `bank-agent` virtual key is bound to the agent `agent_id` so Admin UI shows **Active**.

## Consequences

**Positive**

- Identical guardrails/scope/RAG behavior across chat and A2A.
- Single maintenance path and test suite reuse; attachments/citations exposed in task metadata.
- Agent remains internal-network only; no host port.

**Negative / trade-offs**

- Agent throughput/in-memory task store shares process constraints; tasks map bounded (200) and loses in-flight tasks on restart.
- A2A streaming is translated over the backend NDJSON stream; feature set depends on pipeline events.

## Alternatives Considered

- **Separate agent implementation:** duplicates prompt/tool/guardrail logic and drift risk.
- **External agent framework:** adds runtime/dependency complexity beyond demo scope.
