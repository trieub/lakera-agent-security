# ADR 0002 — Dedicated RAG Service with File Vector Store and MCP/REST Split

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Platform architecture team
- **Related:** `backend/rag.js`, `backend/lib/rag/*`, `gateway/config.yaml`, `backend/Dockerfile`

## Context

RAG needs document extraction/chunking/embedding/vector storage, ingestion progress streaming, per-conversation access control, and model tool access. Embedding models must come from Ollama via LiteLLM (`bank-rag/bge-m3`). Uploading documents is an untrusted-content ingress point requiring screening and isolation.

## Decision

Implement an internal **`rag-service`** container:

- **MCP interface** `POST /mcp` (registered in LiteLLM as `bank_rag`) exposes `search_knowledge_base`, `list_documents`, `read_document` to models.
- **Internal REST interface** `POST/GET/DELETE /documents` receives uploads from backend/A2A agent and streams NDJSON progress; auth uses short-lived HS256 `blue:rag:write` tokens scoped by owner + `conversationId`.
- **MCP read auth** uses `blue:rag:read` token forwarded by LiteLLM via `x-mcp-bank_rag-x-bank-token` → `x-bank-token`.
- **Storage** is a file-based vector store on the `rag-data` volume (`index.json` + per-document chunk JSON, atomic writes, `0700/0600` permissions) with hybrid cosine + lexical scoring.
- **Shared backend image** includes `rag.js`, `lib/rag`, `pdfjs-dist`, and `data/knowledge`; knowledge base seed is trusted, uploads are untrusted and screened.
- **Scale:** brute-force retrieval is accepted for demo corpora; production should migrate to pgvector/ANN index.

## Consequences

**Positive**

- Clear separation between untrusted ingestion (REST) and model retrieval (MCP).
- Per-conversation document lifecycle independent of chat history TTL; delete support.
- Local deterministic ingestion/retrieval security remains active even without Lakera.
- Re-indexing on embedding model change replaces the same document ID instead of leaving stale vectors.

**Negative / trade-offs**

- In-memory vector store + file persistence is single-process and not horizontally scalable.
- Custom DOCX ZIP parser and PDF extraction have bounded formats (no OCR for image-only PDFs).
- Additional service/volume and health dependency in Compose/Helm.

## Alternatives Considered

- **External managed vector DB (Pinecone/Weaviate):** stronger scale/features but adds external SaaS/dependency for demo and contradicts local-first demo packaging.
- **Backend-local RAG:** simpler deployment, but couples untrusted document parsing/vector store to chat API and complicates independent scaling/health.
