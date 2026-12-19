# ADR 0006 — File-Based Conversation and Vector Storage for Demo Scope

- **Status:** Accepted (with scale caveat)
- **Date:** 2026-12-18
- **Deciders:** Platform architecture team
- **Related:** `backend/lib/chat/conversationStore.js`, `backend/lib/rag/store.js`, `docker-compose.yml`, `charts/bank-ai-guardrail`

## Context

The reference implementation must deploy quickly on a single host/cluster with minimal external dependencies while demonstrating persistent history, per-owner isolation, TTL, and vector retrieval. Production use will demand horizontal scaling and managed storage.

## Decision

Use file-backed JSON storage on Docker volumes / Kubernetes PVCs:

- **Conversations:** one atomic JSON file per conversation on `conversation-data` (hash filename, `0700` dir, `0600` file, TTL, trimming); guest capability ownership and legacy adoption supported.
- **RAG vectors:** `index.json` + `chunks/<docId>.json` on `rag-data`, atomic writes, in-memory index loaded at startup, brute-force hybrid cosine/lexical search.
- **Guardrail config/events:** shared `guardrail-config` volume (`config.json`, compacted `events.jsonl`); dynamic cache invalidation on file stat change.
- **A2A tasks/conversation history:** in-memory task map + `agent-conversation-data` volume.

## Consequences

**Positive**

- Zero additional database dependency for app storage; transparent backup/restore via volume archives.
- Strong local file permissions and simple operational model for demo.
- Deterministic behavior and easy test isolation via temp directories.

**Negative / trade-offs**

- Single-process assumption; no multi-replica consistency or sticky-session-free scale.
- Brute-force vector scan latency grows with chunk count; no ANN index/transactions.
- Shared `guardrail-config` PVC uses RWO access mode in the demo Helm chart; multi-node clusters require RWX or extracting config service.

## Alternatives Considered

- **PostgreSQL/pgvector + Redis from day one:** production-ready but increases demo footprint/ops burden and contradicts one-command lightweight goal.
- **SQLite:** better file locking/transactions than JSON, but still single-node; deferred until an incremental migration path is chosen.

## Follow-up

Migrate conversations and RAG vectors to a shared relational/vector store (with migration path and dual-write/backfill strategy) before production scale-out.
