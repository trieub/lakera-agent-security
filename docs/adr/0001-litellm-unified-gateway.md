# ADR 0001 — LiteLLM as Unified AI, Agent, and MCP Gateway

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Platform architecture team
- **Related:** `gateway/config.yaml`, `gateway/guardrails.yaml`, `scripts/setup-litellm-keys.sh`, `backend/lib/ai/*`

## Context

The assistant needs Ollama chat/embedding models, tools (banking data + RAG), an A2A agent, virtual keys, guardrail policies, and LLM observability. Maintaining separate gateways/proxies for chat, embeddings, MCP, and A2A would duplicate key management, rate limiting, logging, and observability.

## Decision

Use a single **LiteLLM Proxy** instance installed in the same Compose/Kubernetes environment as the application, acting as:

- **AI Gateway** (`/v1/chat/completions`, `/v1/embeddings`, `/v1/models`),
- **MCP Gateway** (`/mcp`, aggregating `bank_public`, `bank_private`, `bank_rag`),
- **Agent Gateway (A2A 0.3)** (`/a2a/bank-agent`),
- policy/admin plane for virtual keys, guardrails, and Langfuse callbacks.

Backend, RAG service, and A2A agent never call Ollama or upstream MCP servers directly.

## Consequences

**Positive**

- One control plane, Admin UI, key model, and log/trace pipeline.
- Least-privilege virtual keys (`bank-backend`, `bank-agent`) scoped by models, MCP servers, and agents.
- Model/MCP/agent changes are declarative in `gateway/config.yaml` and Helm values.

**Negative / trade-offs**

- LiteLLM becomes a critical shared dependency and configuration surface; upgrades require regression testing.
- MCP tool names are prefixed (`<server>-<tool>`), so clients must map raw vs. original names (handled in `mcpClient.js`/pipeline).
- LiteLLM guardrail policies must be carefully scoped (`policies` condition on public `ollama/*` models) to avoid double Lakera screening for backend-owned flows.

## Alternatives Considered

- **Direct Ollama + custom MCP/A2A clients in backend:** simpler dependency graph, but loses centralized key scoping, MCP aggregation, Admin UI, and unified observability.
- **Separate gateways per concern:** higher operational overhead and inconsistent credentials/telemetry.
