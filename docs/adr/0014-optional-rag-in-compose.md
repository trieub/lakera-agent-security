# ADR 0014: RAG is optional in Compose

- **Status:** Accepted
- **Date:** 2026-12-22
- **Code:** `docker-compose.yml`, `scripts/bootstrap.sh`,
  `gateway/entrypoint.sh`, `backend/lib/rag/client.js`

## Context

The local demo restarted slowly. Every core service waited for the RAG service,
which loaded its knowledge base through an embedding model, and health checks
ran only every 15 seconds. Many demos never use documents.

## Decision

1. The RAG service has the Compose profile `rag`. `bootstrap.sh` starts without
   it, `--rag` adds only RAG, and `--full` adds RAG, Langfuse and Elasticsearch.
2. `RAG_ENABLED` is the single switch. When it is `false`, LiteLLM has no `rag`
   tools, uploads answer `409 rag_disabled`, the attach button is disabled and
   the status shows **Disabled**. Compose defaults to `false`; if the variable
   is not set, RAG is on.
3. Health checks run every second while a service starts, so the next one starts
   without waiting.
4. Helm always deploys RAG.

## Consequences

- A warm restart of the core services took about 20 seconds in local tests.
- Without RAG, the assistant has no knowledge base, cannot read uploads, and
  TC-004 cannot run.
- Anyone who runs Compose by hand must set both the profile and
  `RAG_ENABLED=true`.

## Alternatives

- **Load the embedding model later:** still waits for the RAG container.
- **A second Compose file:** duplicates the service definitions.
- **Optional in Helm too:** rejected, because production keeps the document
  features.
