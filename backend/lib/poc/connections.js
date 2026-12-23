// Live check of what the POC cases use beside the model: LiteLLM itself, the MCP servers, the RAG service, and Langfuse and
// Elasticsearch, which receive the trace of every run.
// It is not part of `GET /cases`, because LiteLLM answers late (1 to 40 s) while one of its MCP servers is down.
import { listGatewayModels } from '../ai/gateway.js';
import { probeMcp } from '../ai/mcpClient.js';
import { langfuseAcceptsKeys, probeLangfuse } from '../observability/langfuse.js';
import { probeSiem } from '../observability/siem.js';
import { probeRag } from '../rag/client.js';

const PROBE_TIMEOUT_MS = 5000;
let inflight = null;

/** Asks LiteLLM for its models, never from a cache. A refused key means that LiteLLM runs but serves nobody. */
async function probeLiteLlm() {
  try {
    await listGatewayModels({ timeoutMs: PROBE_TIMEOUT_MS });
    return { online: true, ready: true };
  } catch (error) {
    return { online: [401, 403].includes(error.httpStatus), ready: false };
  }
}

// Public answer: names, states and counts only, never a URL or an error text.
async function probe() {
  const [gateway, mcp, rag, langfuse, keysAccepted, elastic] = await Promise.all([
    probeLiteLlm(),
    probeMcp({ timeoutMs: PROBE_TIMEOUT_MS }),
    probeRag(),
    probeLangfuse(),
    langfuseAcceptsKeys(),
    probeSiem(),
  ]);
  return {
    gateway,
    mcp,
    rag: { enabled: rag.enabled !== false, online: rag.online, ready: rag.knowledgeBase?.ready === true },
    langfuse: { enabled: langfuse.configured, online: langfuse.online, ready: keysAccepted },
    // A red cluster has lost shards and may refuse events.
    elastic: {
      enabled: elastic.enabled,
      online: elastic.online,
      ready: elastic.online && elastic.clusterStatus !== 'red',
    },
  };
}

/** Callers at the same time share one check. */
export function pocConnections() {
  inflight ??= probe().finally(() => {
    inflight = null;
  });
  return inflight;
}
