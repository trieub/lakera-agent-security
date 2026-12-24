# ADR 0006: State is stored in files

- **Status:** Accepted for demo scale
- **Date:** 2026-12-18
- **Code:** `backend/lib/chat/conversationStore.js`, `backend/lib/rag/store.js`,
  `backend/lib/guardrailStore.js`

## Context

The stack must start quickly on one host with few dependencies, and still show
persistent history, isolation per owner, expiry and vector search.

## Decision

Store application state as JSON files on volumes, written atomically with mode
`0600`:

- one file per conversation, with an expiry and a size limit,
- an index and one chunk file per document for RAG, loaded into memory at start,
- the guardrail configuration and event log on a volume shared by the backend,
  RAG service and agent.

A2A tasks stay in memory.

## Consequences

- No database is needed for the application, and a backup is a copy of the
  volumes.
- Tests use temporary folders and stay isolated.
- Each service can run only one instance.
- Search time grows with the number of chunks.
- In Helm, the shared guardrail volume uses `ReadWriteOnce`. Clusters with
  several nodes need `ReadWriteMany` or a configuration service.

Before scaling out, move conversations and vectors to a shared database, with a
migration path.

## Alternatives

- **PostgreSQL with pgvector and Redis:** ready for production, but heavier than
  the demo needs.
- **SQLite:** better transactions, but still one node.
