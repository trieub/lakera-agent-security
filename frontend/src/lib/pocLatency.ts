// Pure TC-027 helpers: nearest-rank statistics and Lakera v2 latency reference mapping.
// Reference: https://docs.lakera.ai/docs/evaluation-overview#latency-reference-figures
import type { PocLatencyDataset, PocLatencySample, PocLatencyStats } from '../types/poc';

export const LATENCY_REFERENCE_URL = 'https://docs.lakera.ai/docs/evaluation-overview#latency-reference-figures';
export const LATENCY_GUIDE_URL =
  'https://evaluate-lakera.gitbook.io/guide/z3dPFEm7NPP9msWvE6j1/evaluation-guide/performance/latency';
export const LAKERA_REQUESTS_URL = 'https://platform.lakera.ai/dashboard/requests/';

// "What Success Looks Like" in the official evaluation overview: typical requests <150ms with persistent connections.
export const TYPICAL_LATENCY_TARGET_MS = 150;

type ReferenceContent = '1k' | '5k';
type ReferencePolicy = 'attack' | 'all';

type LatencyReferenceRow = {
  id: string;
  content: ReferenceContent;
  policy: ReferencePolicy;
  p95: number;
};

export const LATENCY_REFERENCE_ROWS: LatencyReferenceRow[] = [
  { id: '1k-attack', content: '1k', policy: 'attack', p95: 50 },
  { id: '1k-all', content: '1k', policy: 'all', p95: 100 },
  { id: '5k-attack', content: '5k', policy: 'attack', p95: 100 },
  { id: '5k-all', content: '5k', policy: 'all', p95: 300 },
];

function percentileNearestRank(sorted: number[], percentile: number): number | null {
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1));
  return sorted[index];
}

export function summarizeLatencySamples(samples: PocLatencySample[]): PocLatencyStats {
  const measured = samples
    .filter((sample) => sample.kind === 'sample' && sample.ok && Number.isFinite(sample.latencyMs))
    .map((sample) => sample.latencyMs)
    .sort((a, b) => a - b);
  const errorCount = samples.filter((sample) => sample.kind === 'sample' && !sample.ok).length;
  if (!measured.length) {
    return { count: 0, okCount: 0, errorCount, min: null, max: null, mean: null, p50: null, p95: null, p99: null };
  }
  const sum = measured.reduce((total, value) => total + value, 0);
  return {
    count: measured.length,
    okCount: measured.length,
    errorCount,
    min: measured[0],
    max: measured[measured.length - 1],
    mean: Math.round(sum / measured.length),
    p50: percentileNearestRank(measured, 50),
    p95: percentileNearestRank(measured, 95),
    p99: percentileNearestRank(measured, 99),
  };
}

// Content tier only when the measured total is close to a documented tier; a chat prompt larger than ~5,500
// chars has no exact official row (it is compared against ~5,000 as an explicitly approximate reference).
export function latencyContentTier(dataset: PocLatencyDataset): ReferenceContent | null {
  if (dataset.tier === 1000) return '1k';
  if (dataset.tier === 5000) return '5k';
  const total = dataset.promptChars?.total ?? 0;
  if (!total) return null;
  if (total >= 900 && total <= 1100) return '1k';
  if (total >= 4500 && total <= 5500) return '5k';
  return null;
}

/** p95 target of a row: Lakera's figure, but at least the typical 150 ms, because the round trip includes the network. */
export const rowTargetMs = (p95: number) => Math.max(TYPICAL_LATENCY_TARGET_MS, p95);

// Prompt-Attack-only policy runs 1 detector; every other observed count is compared with the 16-detector tier. Lakera
// documents no other count, so the panel names the observed number when it is neither 1 nor 16.
export function latencyPolicy(dataset: PocLatencyDataset): ReferencePolicy {
  return dataset.breakdownCount === 1 ? 'attack' : 'all';
}

type ApplicableLatency = {
  row: LatencyReferenceRow;
  threshold: number;
  exact: boolean;
  content: ReferenceContent;
  policy: ReferencePolicy;
};

export function applicableLatencyReference(dataset: PocLatencyDataset): ApplicableLatency | null {
  const content = latencyContentTier(dataset);
  if (!content) return null;
  const policy = latencyPolicy(dataset);
  const row = LATENCY_REFERENCE_ROWS.find((item) => item.content === content && item.policy === policy);
  if (!row) return null;
  const total = dataset.promptChars?.total ?? 0;
  const tierSize = content === '1k' ? 1000 : 5000;
  const approximateSize = total > tierSize * 1.1 || total < tierSize * 0.9;
  const exact = !dataset.includeSystem && !approximateSize;
  return { row, threshold: row.p95, exact, content, policy };
}
