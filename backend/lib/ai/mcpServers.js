// MCP servers whose content was screened at ingestion (RAG ingest screens each document with Lakera once; the
// knowledge base is trusted internal content). Their tool results are not screened again on every retrieval, so each
// piece of content reaches Lakera only once. Dependency-free so the POC Guard OFF path does not load the chat pipeline.
export const PRESCREENED_SERVERS = new Set(['rag']);
