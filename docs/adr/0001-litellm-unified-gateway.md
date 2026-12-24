# ADR 0001: LiteLLM as the single gateway for models, tools and agents

- **Status:** Accepted
- **Date:** 2026-12-18
- **Code:** `gateway/`, `backend/lib/ai/`, `backend/setup.js`

## Context

The assistant needs chat and embedding models from Ollama, bank and RAG tools,
an A2A agent, scoped keys, guardrail policies and tracing. Separate gateways for
each would duplicate key management, limits and logging.

## Decision

Run one LiteLLM Proxy next to the application. It is:

- the AI Gateway for chat and embeddings,
- the MCP Gateway for the servers `public`, `bank` and `rag`,
- the Agent Gateway for A2A 0.3 (`/a2a/bank-agent`),
- the place where virtual keys, guardrail policies and Langfuse tracing are
  configured.

The backend, RAG service and agent never call Ollama or an MCP server directly.

## Consequences

- There is one control plane, one Admin UI and one trace pipeline.
- The backend and agent have separate keys, limited to the models, tools and
  agents they need.
- LiteLLM is a critical dependency. Test upgrades before rolling them out.
- Tool names are prefixed with the server name, so clients map them back.
- The Lakera policy in LiteLLM must cover only the public `ollama/*` models.
  Otherwise, traffic that the backend already screens is sent to Lakera twice.

## Alternatives

- **Direct clients in the backend:** fewer parts, but no central keys, tool
  aggregation or shared tracing.
- **One gateway per concern:** more to operate, with inconsistent credentials
  and telemetry.
