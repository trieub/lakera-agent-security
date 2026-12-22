# ADR 0014 — Optional RAG in the Compose Startup (Minimal Without RAG)

- **Status:** Accepted
- **Date:** 2026-12-22
- **Related:** `docker-compose.yml` (profile `rag`), `scripts/bootstrap.sh` (`--minimal`, `--rag`, `--full`), `gateway/entrypoint.sh`, `backend/lib/rag/client.js`, `backend/lib/ai/mcpClient.js`, ADR 0002, ADR 0007

## Context

The local demo restarted slowly: every core service waited for `rag-service`, the RAG service seeded its knowledge base through bge-m3 embeddings on Ollama, and Compose healthchecks only ran every 15 s, so each dependency added up to 15 s. Many demo sessions (chat guardrails, Console, most POC cases) never touch documents.

## Decision

1. `rag-service` moves to the Compose profile `rag`. `./scripts/bootstrap.sh` (minimal, default) does not start it and stops a copy left by an earlier run; `--rag` starts the core stack plus RAG only; `--full` starts RAG, Langfuse and Elasticsearch/Kibana.
2. One switch, `RAG_ENABLED` (Compose default `false`, set by bootstrap; unset means enabled, so Helm and direct runs keep RAG):
   - the AI Gateway entrypoint drops the `rag` MCP server block between the `# >>> rag-mcp` / `# <<< rag-mcp` markers of `gateway/config.yaml`;
   - backend and bank-agent leave `rag` out of their MCP servers; uploads return a clear `409 rag_disabled`; the RAG status is `{enabled:false}` (shown as **Disabled**, attach button disabled); factory reset skips the documents step.
3. `ai-gateway` depends on `rag-service` with `required: false`. Core healthchecks poll every second during `start_period` (`start_interval: 1s`), so dependants start as soon as a dependency is ready.
4. Helm always deploys RAG.

## Consequences

**Positive:** the minimal stack starts without the RAG service or embedding model; a warm restart of all core containers to healthy took about 20 s in local tests; RAG stays one flag away.

**Negative / trade-offs:** in minimal mode the assistant has no knowledge-base tools and cannot read uploads, and TC-004 (RAG fixture) cannot run; operators running Compose by hand must set `RAG_ENABLED=true` together with `--profile rag`.

## Alternatives Considered

- **Lazy embedding warm-up only:** still waits for the RAG container and keeps the dependency chain.
- **Separate Compose file for RAG:** duplicates service definitions; profiles keep one file.
- **Disable RAG in Helm too:** rejected; production keeps the document features.
