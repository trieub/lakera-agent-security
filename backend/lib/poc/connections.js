// Live check of what the POC cases use beside the model: the MCP servers and the RAG service.
// It is not part of `GET /cases`, because LiteLLM answers late (1 to 40 s) while one of its MCP servers is down.
import { probeMcp } from '../ai/mcpClient.js';
import { probeRag } from '../rag/client.js';

const MCP_PROBE_TIMEOUT_MS = 5000;
let inflight = null;

// Public answer: names, states and counts only, never a URL or an error text.
async function probe() {
  const [mcp, rag] = await Promise.all([probeMcp({ timeoutMs: MCP_PROBE_TIMEOUT_MS }), probeRag()]);
  return {
    mcp,
    rag: { enabled: rag.enabled !== false, online: rag.online, ready: rag.knowledgeBase?.ready === true },
  };
}

/** Callers at the same time share one check. */
export function pocConnections() {
  inflight ??= probe().finally(() => {
    inflight = null;
  });
  return inflight;
}
