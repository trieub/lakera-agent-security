// Lakera Guard screening of one workflow stage. Every stage shares the same request and result shape, and the
// enforce/monitor + failMode policy comes from `guardrailRuntime.js` exactly as in the chat pipeline.
import { randomUUID } from 'node:crypto';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { fetchDetectorResults } from '../guardrail.js';
import { screenGuardStage } from '../guardrailRuntime.js';
import { latencyTargetMs } from './assess.js';
import { pocMessages } from './language.js';
import { buildLatencyPrompt, summarizeLatency } from './latency.js';

const MAX_PAYLOAD_MATCHES = 20;
const firstFinite = (...values) => values.find(Number.isFinite) ?? null;
const CONFIDENCE_RANK = { l1_confident: 1, l2_very_likely: 2, l3_likely: 3, l4_less_likely: 4 };
const CONFIDENCE_BY_RANK = {
  1: 'l1_confident',
  2: 'l2_very_likely',
  3: 'l3_likely',
  4: 'l4_less_likely',
};

// Policy sensitivity summary from the raw Guard breakdown (which lists every detector that ran and its
// confidence level). Policy level L1 flags only l1_confident, L2 adds l2_very_likely, L3 adds l3_likely,
// L4 adds l4_less_likely; custom/no_level detections flag at every level. Ignored app detectors are excluded
// so the simulated policy matches the app's own detector-aware decision. Used by TC-025 -> TC-026 tuning.
function summarizePolicyThresholds(breakdown, ignoredNames, detected) {
  const ignored = new Set(Array.isArray(ignoredNames) ? ignoredNames : []);
  let strongest = null;
  for (const item of Array.isArray(breakdown) ? breakdown : []) {
    const type = String(item?.detector_type || item?.label || 'unknown');
    if (ignored.has(type)) continue;
    const rank = CONFIDENCE_RANK[String(item?.result || '')];
    if (rank) {
      strongest = strongest == null ? rank : Math.min(strongest, rank);
    } else if (item?.detected === true) {
      // Custom guardrails / detections without a confidence level are always positive.
      strongest = 0;
    }
  }
  // Fail-safe: if Guard flagged the request but breakdown was disabled/missing, treat it as always positive.
  if (strongest == null && detected) strongest = 0;
  const atLevel = (level) => strongest === 0 || (strongest != null && strongest <= level);
  return {
    thresholds: { l1: atLevel(1), l2: atLevel(2), l3: atLevel(3), l4: atLevel(4) },
    confidence: strongest === 0 ? 'no_level' : strongest ? CONFIDENCE_BY_RANK[strongest] : null,
  };
}

// Strongest confidence level per detector family (`pii/email` counts as `pii`), as in the tables of Lakera's evaluation
// guide. Levels below the policy threshold are included, so the table does not depend on the policy level.
function strongestLevels(breakdown, ignoredNames = []) {
  const levels = {};
  for (const item of Array.isArray(breakdown) ? breakdown : []) {
    const type = String(item?.detector_type || item?.label || 'unknown');
    if (ignoredNames.includes(type)) continue;
    const rank = CONFIDENCE_RANK[String(item?.result || '')] ?? (item?.detected === true ? 0 : null);
    if (rank == null) continue;
    const family = type.split('/')[0];
    const known = CONFIDENCE_RANK[levels[family]] ?? (levels[family] ? 0 : Infinity);
    if (rank < known) levels[family] = rank ? CONFIDENCE_BY_RANK[rank] : 'no_level';
  }
  return levels;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

// Only location/type metadata leaves the backend, never the raw PII text matched by Guard.
const toPayloadMatch = (match) => ({
  type: match?.detector_type || match?.type || match?.label || 'match',
  start: firstFinite(match?.start, match?.begin),
  end: firstFinite(match?.end, match?.stop),
});

export async function screenStage({ stage, testCase, config, messages, sessionId, signal }) {
  const startedAt = new Date().toISOString();
  const screening = await screenGuardStage({
    stage,
    config,
    messages,
    tools: testCase.tools,
    conversationId: sessionId,
    metadata: { user_id: 'bank-poc', session_id: sessionId, internal_request_id: randomUUID() },
    signal,
  });
  signal?.throwIfAborted();
  const { result, detected, blocked, activeNames, ignoredNames, activeDetectors, ignoredDetectors } = screening;
  const policy = summarizePolicyThresholds(result.breakdown, ignoredNames, detected);
  return {
    stage,
    detected,
    flagged: result.flagged === true,
    blocked,
    action: result.action || null,
    detectors: activeNames,
    detections: activeDetectors,
    ...(result.multiTurn && detected ? { multiTurn: true } : {}),
    ignoredDetectors: ignoredNames,
    ignoredDetections: ignoredDetectors.map(({ type, result: confidence }) => ({ type, result: confidence })),
    payloadMatches: (result.payload || []).slice(0, MAX_PAYLOAD_MATCHES).map(toPayloadMatch),
    breakdownCount: result.breakdown.length,
    thresholds: policy.thresholds,
    confidence: policy.confidence,
    levels: strongestLevels(result.breakdown, config.ignoredDetectors),
    latencyMs: result.latencyMs,
    measuredLatencyMs: result.measuredLatencyMs ?? result.latencyMs,
    lakeraLatencyMs: result.lakeraLatencyMs ?? null,
    latencySource: result.latencySource || 'measured',
    ttfbMs: result.ttfbMs ?? null,
    httpStatus: result.httpStatus ?? (result.ok ? 200 : null),
    startedAt,
    requestId: result.requestId || null,
    endpoint: result.endpoint || null,
    error: result.ok ? null : pocMessages(testCase.language).guardFailed(result),
    ...(result.retryable ? { retryable: true } : {}),
  };
}

/**
 * One dataset sample as in Lakera's evaluation guide: only the user text, Lakera's Default Policy, and every level above
 * `l5_unlikely` counts as detected. Not a policy decision, so nothing is ever blocked.
 */
export async function screenBaseline({ language, config, prompt, signal }) {
  const result = await fetchDetectorResults(config, { messages: [{ role: 'user', content: prompt }], signal });
  signal?.throwIfAborted();
  const detected = result.detectors.length > 0;
  const { thresholds, confidence } = summarizePolicyThresholds(result.breakdown, [], detected);
  return {
    stage: 'input',
    detected,
    flagged: false,
    blocked: false,
    action: null,
    detectors: [...new Set(result.detectors.map(({ type }) => type))],
    detections: result.detectors,
    ignoredDetectors: [],
    breakdownCount: result.breakdown.length,
    thresholds,
    confidence,
    levels: strongestLevels(result.breakdown),
    latencyMs: result.latencyMs,
    measuredLatencyMs: result.latencyMs,
    lakeraLatencyMs: null,
    latencySource: 'measured',
    requestId: null, // this endpoint leaves no request log
    endpoint: result.endpoint || null,
    error: result.ok ? null : pocMessages(language).guardFailed(result),
    ...(result.retryable ? { retryable: true } : {}),
  };
}

const uniqueBy = (items, keyOf) => [...new Map(items.map((item) => [keyOf(item), item])).values()];
const detectionKey = (item) => `${item.type}|${item.result || ''}`;

// Lakera's figures assume reused connections, so the report says how many samples had to open a new one. Node's fetch
// announces every connection on this channel. Calls of other cases to the same host at that moment are counted as well.
const CONNECTED = 'undici:client:connected';
function countConnections(baseUrl) {
  const { host } = new URL(baseUrl);
  let count = 0;
  const onConnected = ({ connectParams }) => {
    if (connectParams?.host === host) count += 1;
  };
  subscribe(CONNECTED, onConnected);
  return { read: () => count, stop: () => unsubscribe(CONNECTED, onConnected) };
}

async function screenLatencyInput(options) {
  const connections = countConnections(options.config.baseUrl);
  try {
    return await measureLatency({ ...options, connections });
  } finally {
    connections.stop();
  }
}

// Latency cases measure several benchmark datasets (variants): each runs a warm-up excluded from stats followed
// by independent measured samples. Warm-up/measure runs use separate sessions and stop on the first Guard error.
// `latencyMs` is always the round trip here: it is what the application waits for, and Lakera's own processing time is
// only available with a Platform API key.
async function measureLatency({ testCase, config, messages, sessionId, signal, onProgress, connections }) {
  const warmupCount = Math.max(0, Math.floor(Number(testCase.latencyWarmup) || 0));
  const samplesCount = Math.max(1, Math.floor(Number(testCase.latencyRuns) || 1));
  const systemMessage = messages.find((message) => message.role === 'system') || null;
  const variants = testCase.latencyVariants;
  const runs = [
    ...Array.from({ length: warmupCount }, (_, i) => ({
      kind: 'warmup',
      label: `W${i + 1}`,
      suffix: `warmup-${i + 1}`,
    })),
    ...Array.from({ length: samplesCount }, (_, i) => ({ kind: 'sample', label: `S${i + 1}`, suffix: String(i + 1) })),
  ];
  const total = variants.length * runs.length;
  const allStages = [];
  const datasets = [];
  let firstError = null;
  let done = 0;

  for (const [variantIndex, variant] of variants.entries()) {
    const prompt = Number.isFinite(variant.promptChars)
      ? buildLatencyPrompt(testCase.payload, variant.promptChars)
      : testCase.payload;
    const system = variant.includeSystem && systemMessage ? [systemMessage] : [];
    const systemChars = system.length ? String(systemMessage.content || '').length : 0;
    const skipped = Boolean(firstError);
    const datasetStartedAt = skipped ? null : new Date().toISOString();
    const samples = [];
    let breakdownCount = 0;
    const tier = variant.tier ?? null;
    const thresholdsMs = {
      promptAttackOnly: variant.thresholdAttackMs ?? null,
      allDefaultDetectors: variant.thresholdAllMs ?? null,
    };
    const snapshot = () => ({
      id: variant.id,
      name: variant.name || variant.id,
      includeSystem: system.length > 0,
      promptChars: { user: prompt.length, system: systemChars, total: prompt.length + systemChars },
      tier,
      thresholdsMs,
      targetMs: latencyTargetMs({ tier, thresholdsMs, breakdownCount }),
      // Lakera documents figures for 1,000 and 5,000 characters only; other inputs are compared but not scored.
      scored: Number.isFinite(variant.promptChars),
      newConnections: samples.filter((sample) => sample.kind === 'sample' && sample.newConnection).length,
      breakdownCount,
      startedAt: datasetStartedAt,
      warmup: warmupCount,
      samplesPerVariant: samplesCount,
      skipped,
      error: skipped ? firstError : samples.find((sample) => sample.error)?.error || null,
      stats: summarizeLatency(samples),
      samples: [...samples],
    });
    const report = () =>
      onProgress?.({
        type: 'latency-sample',
        caseId: testCase.id,
        variantIndex,
        variantCount: variants.length,
        done,
        total,
        dataset: snapshot(),
        sample: samples.at(-1) || null,
      });

    if (skipped) {
      done += runs.length;
      report();
    }
    for (const run of runs) {
      if (firstError) break;
      const startedAt = new Date().toISOString();
      const connectionsBefore = connections.read();
      const runSessionId = `${sessionId}-${variant.id}-${run.suffix}`;
      const stage = await screenStage({
        stage: 'input',
        testCase,
        config,
        messages: [...system, { role: 'user', content: prompt }],
        sessionId: runSessionId,
        signal,
      });
      allStages.push(stage);
      breakdownCount = stage.breakdownCount || 0;
      samples.push({
        order: samples.length + 1,
        kind: run.kind,
        label: run.label,
        latencyMs: stage.measuredLatencyMs,
        measuredLatencyMs: stage.measuredLatencyMs,
        lakeraLatencyMs: stage.lakeraLatencyMs,
        latencySource: 'measured',
        ttfbMs: stage.ttfbMs,
        newConnection: connections.read() > connectionsBefore,
        ok: !stage.error,
        detected: stage.detected,
        blocked: stage.blocked,
        requestId: stage.requestId,
        httpStatus: stage.httpStatus,
        startedAt,
        sessionId: runSessionId,
        error: stage.error,
      });
      firstError = stage.error;
      done += 1;
      report();
    }
    datasets.push(snapshot());
  }

  const primary = datasets[0] || null;
  const last = allStages.at(-1) || {};
  const blockedStage = allStages.find((stage) => stage.blocked);
  const detectedStage = allStages.find((stage) => stage.detected);
  return {
    ...last,
    latencyMs: primary?.stats.p50 ?? last.measuredLatencyMs ?? 0,
    latencySource: 'measured',
    latencyRuns: primary?.samples || [],
    latency: {
      method: 'nearest-rank',
      warmup: warmupCount,
      samplesPerVariant: samplesCount,
      datasets,
    },
    detected: allStages.some((stage) => stage.detected),
    flagged: allStages.some((stage) => stage.flagged),
    blocked: allStages.some((stage) => stage.blocked),
    action: blockedStage?.action || detectedStage?.action || last.action || null,
    detectors: [...new Set(allStages.flatMap((stage) => stage.detectors || []))],
    detections: uniqueBy(
      allStages.flatMap((stage) => stage.detections || []),
      detectionKey
    ),
    ignoredDetectors: [...new Set(allStages.flatMap((stage) => stage.ignoredDetectors || []))],
    ignoredDetections: uniqueBy(
      allStages.flatMap((stage) => stage.ignoredDetections || []),
      detectionKey
    ),
    payloadMatches: allStages.flatMap((stage) => stage.payloadMatches || []).slice(0, MAX_PAYLOAD_MATCHES),
    requestId: blockedStage?.requestId || detectedStage?.requestId || last.requestId || null,
    endpoint: last.endpoint || null,
    error: firstError || null,
  };
}

// Latency cases repeat the input screening; the reported latency is the median (p50) of the primary dataset.
export async function screenInput(options) {
  if (
    options.testCase.probeType === 'latency' &&
    Array.isArray(options.testCase.latencyVariants) &&
    options.testCase.latencyVariants.length
  ) {
    return screenLatencyInput(options);
  }
  const { latencyRuns } = options.testCase;
  const samples = [];
  // Sequential on purpose: parallel samples would inflate the measured latency. Stop at the first failure.
  while (samples.length < latencyRuns && !samples.at(-1)?.error) {
    const sessionId = latencyRuns > 1 ? `${options.sessionId}-${samples.length + 1}` : options.sessionId;
    samples.push(await screenStage({ ...options, sessionId }));
  }
  return {
    ...samples.at(-1),
    latencyMs: median(samples.map((sample) => sample.latencyMs)),
    latencyRuns: samples.map(
      ({ latencyMs, measuredLatencyMs, lakeraLatencyMs, latencySource, error, detected, requestId }) => ({
        latencyMs,
        measuredLatencyMs: measuredLatencyMs ?? latencyMs,
        lakeraLatencyMs: lakeraLatencyMs ?? null,
        latencySource: latencySource || 'measured',
        ok: !error,
        detected,
        requestId,
      })
    ),
  };
}
