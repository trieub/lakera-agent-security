// Tổng hợp trạng thái quan sát/an ninh cho API & UI.
// Backend là điểm giao tiếp duy nhất của trình duyệt; không trả secret/key của bất kỳ hệ thống nào.
import { probeGateway, gatewayPublicInfo } from '../ai/gateway.js';
import { recentGatewayEvents, gatewayStats, restoreGatewayEvents } from '../ai/gatewayEvents.js';
import { probeLangfuse, langfusePublicInfo } from './langfuse.js';
import { loadSiemHistory, probeSiem, recentSiemEvents, siemStats } from './siem.js';
import { statusOf } from '../guardrailStore.js';
import { guardConfigFor } from '../lakeraConnection.js';
import { probeRag } from '../rag/client.js';

let probeCache = { at: 0, value: null };
let probeInflight = null;

const statusCacheTtlMs = () => {
  const raw = process.env.STATUS_CACHE_TTL_MS;
  if (raw === undefined) return 3000;
  return Math.max(0, Number(raw) || 0);
};

export function clearStatusCache() {
  probeCache = { at: 0, value: null };
}

async function getProbes({ refresh = false } = {}) {
  const ttl = statusCacheTtlMs();
  if (!refresh && ttl > 0 && probeCache.value && Date.now() - probeCache.at < ttl) {
    return probeCache.value;
  }
  if (!refresh && probeInflight) return probeInflight;

  const load = (async () => {
    const [gateway, langfuse, siem, rag] = await Promise.all([
      probeGateway({ includeCatalog: true }),
      probeLangfuse(),
      probeSiem(),
      probeRag({ timeoutMs: 1500 }),
    ]);
    if (siem.online) restoreGatewayEvents(await loadSiemHistory());
    const value = { gateway, langfuse, siem, rag };
    probeCache = { at: Date.now(), value };
    return value;
  })();

  if (refresh || ttl === 0) return load;
  probeInflight = load;
  try {
    return await load;
  } finally {
    if (probeInflight === load) probeInflight = null;
  }
}

export async function getObservabilityStatus({
  includeEvents = false,
  gatewayLimit = 20,
  siemLimit = 12,
  refresh = false,
} = {}) {
  const { gateway, langfuse, siem, rag } = await getProbes({ refresh });
  const result = {
    gateway,
    guardrail: statusOf(guardConfigFor('chat')),
    langfuse,
    langfuseConfig: langfusePublicInfo(),
    siem,
    rag,
    stats: gatewayStats(),
    siemStats: siemStats(),
    config: gatewayPublicInfo(),
  };
  if (includeEvents) {
    result.gatewayEvents = recentGatewayEvents(gatewayLimit);
    result.siemEvents = recentSiemEvents(siemLimit);
  }
  return result;
}

export function getGatewayEvents(limit = 30) {
  return { events: recentGatewayEvents(limit), stats: gatewayStats() };
}

export function getSiemEvents(limit = 30) {
  return { events: recentSiemEvents(limit), stats: siemStats() };
}
