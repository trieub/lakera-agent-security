// TC-027 latency probe helpers: benchmark-aligned prompt sizing and nearest-rank percentile statistics.
const round = (value) => Math.round(value);

function clipToTarget(text, target) {
  if (text.length <= target) return text;
  const cut = text.slice(0, target);
  const sentenceEnd = Math.max(
    cut.lastIndexOf('. '),
    cut.lastIndexOf('? '),
    cut.lastIndexOf('! '),
    cut.lastIndexOf('.\n'),
    cut.lastIndexOf('?\n'),
    cut.lastIndexOf('!\n'),
    cut.lastIndexOf('\n')
  );
  // Keep a sentence boundary only when it stays close to the requested size; otherwise cut at a word boundary.
  if (sentenceEnd >= target * 0.9) return cut.slice(0, sentenceEnd + 1).trim();
  const space = cut.lastIndexOf(' ');
  return (space > target * 0.5 ? cut.slice(0, space) : cut).trim();
}

// Builds a deterministic, localized prompt of roughly `targetChars` characters from the case payload.
// Used by the benchmark-aligned latency variants (~1,000 and ~5,000 characters) so the sizes match Lakera's
// published latency reference tiers without shipping huge duplicated prompt blobs in the catalog.
export function buildLatencyPrompt(base, targetChars) {
  const source = String(base || '').trim();
  const target = Number(targetChars);
  if (!source || !Number.isFinite(target) || target <= 0) return source;
  if (target <= source.length) return clipToTarget(source, target);
  let text = source;
  while (text.length < target) text += ` ${source}`;
  return clipToTarget(text, target);
}

function percentileNearestRank(sorted, percentile) {
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1));
  return sorted[index];
}

// Stats are computed from successful measured samples only; warm-up runs stay visible in `samples` but excluded.
// `field` is `latencyMs` (round trip) or `lakeraLatencyMs` (processing time from Lakera's request log).
export function summarizeLatency(samples, field = 'latencyMs') {
  const measured = samples
    .filter((sample) => sample.kind === 'sample' && sample.ok && Number.isFinite(sample[field]))
    .map((sample) => sample[field])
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
    mean: round(sum / measured.length),
    p50: percentileNearestRank(measured, 50),
    p95: percentileNearestRank(measured, 95),
    p99: percentileNearestRank(measured, 99),
  };
}
