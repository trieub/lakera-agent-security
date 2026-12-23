// MCP servers whose content was screened at ingestion (RAG ingest screens each document with Lakera once; the
// knowledge base is trusted internal content). Their tool results are not screened again on every retrieval, so each
// piece of content reaches Lakera only once. Dependency-free so the POC Guard OFF path does not load the chat pipeline.
export const PRESCREENED_SERVERS = new Set(['rag']);

// The exceptions, whose content is screened like any tool result when it is read:
// - Lakera never judged the document: it was stored while the guardrail was off (`skipped`) or Lakera did not answer
//   (`degraded`);
// - Lakera flagged it in Monitor, which stores it, and the turn now runs in Enforce, which would have refused it.
const JUDGED = new Set(['allowed', 'trusted']);
export const needsScreening = (document, mode) => {
  const decision = document?.guardrail?.decision;
  return !(JUDGED.has(decision) || (decision === 'flagged' && mode !== 'enforce'));
};
