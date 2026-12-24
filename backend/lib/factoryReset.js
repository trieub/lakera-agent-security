// "Restore defaults": returns the whole demo stack to its first-start state. Every store is cleared independently, so
// one unreachable service never stops the rest, and the caller learns exactly what is still left.
import { clearGatewayEvents } from './ai/gatewayEvents.js';
import { clearGatewayCaches } from './ai/gateway.js';
import { resetModelSettings } from './ai/modelSettings.js';
import { invalidateMcpToolsCache } from './ai/mcpClient.js';
import { signMcpToken } from './ai/mcpToken.js';
import { resetConversationStore } from './chat/conversationStore.js';
import { resetSystemPromptSetting } from './chat/systemPromptSetting.js';
import { resetThinkLevelSetting } from './chat/thinkLevelSetting.js';
import { clearEvents, publicConfig, resetConfig, statusOf } from './guardrailStore.js';
import { guardConfigFor, resetConnections } from './lakeraConnection.js';
import { resetAlertSettings } from './observability/alertSettings.js';
import { clearAttackStreaks } from './observability/attackAlert.js';
import { auditFactoryReset } from './observability/audit.js';
import { withTimeout } from './http.js';
import { ragEnabled } from './rag/client.js';
import { clearRecentSiemEvents } from './observability/siem.js';
import { clearStatusCache } from './observability/status.js';
import { resetLakeraLatencyCache } from './poc/lakeraLatency.js';
import { resetPocMode } from './poc/mode.js';
import { clearOrgDatasets } from './poc/orgDatasets.js';
import { renewPocSession } from './poc/session.js';
import { clearPocUploads } from './poc/uploads.js';
import { clearSessions } from './sessions.js';

const SERVICE_TIMEOUT_MS = 10_000;
const serviceUrl = (value, fallback) => String(value || fallback).replace(/\/+$/, '');

/** RAG service and A2A agent keep their own volumes; both wipe them only for a token signed for this purpose. */
async function clearService(baseUrl) {
  const token = signMcpToken({ customerId: 'console', scope: 'bank:admin:reset', ttlSeconds: 60 });
  if (!token) throw new Error('BANK_MCP_TOKEN_SECRET is not configured');
  const link = withTimeout(undefined, SERVICE_TIMEOUT_MS);
  try {
    const res = await fetch(`${baseUrl}/data`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: link.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } finally {
    link.clear();
  }
}

const STEPS = {
  settings: () => {
    resetConfig();
    resetConnections();
    resetPocMode();
    resetSystemPromptSetting();
    resetThinkLevelSetting();
    resetAlertSettings();
  },
  model: resetModelSettings,
  events: () => {
    clearEvents({ strict: true });
    clearGatewayEvents();
    // Only the on-screen ring: events still queued for Elasticsearch are an audit trail and must be delivered.
    clearRecentSiemEvents();
  },
  conversations: () => {
    resetConversationStore();
    clearSessions();
    clearAttackStreaks();
  },
  poc: () => {
    clearOrgDatasets();
    clearPocUploads();
    renewPocSession(); // open workbenches drop their results when they see a new session id
  },
  caches: () => {
    clearGatewayCaches();
    invalidateMcpToolsCache();
    clearStatusCache();
    resetLakeraLatencyCache();
  },
  // Nothing to clear when RAG is off (minimal bootstrap): rag-service is not running.
  documents: () =>
    ragEnabled() ? clearService(serviceUrl(process.env.RAG_SERVICE_URL, 'http://rag-service:8301')) : undefined,
  agent: () => clearService(serviceUrl(process.env.AGENT_SERVICE_URL, 'http://bank-agent:8201')),
};

export async function restoreDefaults({ sourceIp = null } = {}) {
  const names = Object.keys(STEPS);
  const results = await Promise.allSettled(names.map(async (name) => STEPS[name]()));
  const cleared = [];
  const failed = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') return cleared.push(names[index]);
    console.error(`[reset] ${names[index]} failed:`, result.reason?.cause?.code || result.reason?.message);
    return failed.push(names[index]);
  });
  auditFactoryReset({ cleared, failed, sourceIp });
  return { ok: failed.length === 0, cleared, failed, config: publicConfig(), status: statusOf(guardConfigFor('chat')) };
}
