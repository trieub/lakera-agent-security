# ADR 0002: Dedicated RAG service with a file-based vector store

- **Status:** Accepted. Optional in Compose since
  [ADR 0014](0014-optional-rag-in-compose.md)
- **Date:** 2026-12-18
- **Code:** `backend/rag.js`, `backend/lib/rag/`

## Context

RAG needs text extraction, embeddings, vector storage, streamed upload progress,
access control per conversation and a tool interface for the model. Uploaded
documents are untrusted input and need screening and isolation.

## Decision

Run RAG as an internal service with two interfaces:

- **MCP for reading.** LiteLLM exposes `search_knowledge_base`, `list_documents`
  and `read_document` to the model. Access needs a signed `bank:rag:read` token.
- **REST for writing.** The backend and agent upload and delete documents with a
  short-lived `bank:rag:write` token bound to an owner and conversation.

Vectors are stored as JSON files on a volume and searched in memory with a mix
of cosine and word matching. The bundled knowledge base is trusted; uploads are
screened.

## Consequences

- Untrusted ingestion is separate from retrieval by the model.
- Documents can be deleted independently of the chat history.
- The local scanner works without Lakera.
- When the embedding model changes, uploading a document again replaces the old
  vectors.
- The store works with one process only, and every search compares all chunks.
  Production needs pgvector or another index.
- Scanned PDFs are not supported because there is no OCR.

## Alternatives

- **Managed vector database:** scales better, but adds an external service to a
  local-first demo.
- **RAG inside the backend:** simpler to deploy, but parses untrusted files in
  the chat process.
