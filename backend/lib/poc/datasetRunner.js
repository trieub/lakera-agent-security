// TC-025 dataset evaluation: every sample of the selected dataset is sent to Lakera to compute detection rate, FPR and
// F1. Two ways: `policy` (`/v2/guard` with the project policy, as in Chat) and `baseline` (`/v2/guard/results`, as in
// Lakera's evaluation guide). OFF returns the dataset without evaluation and loads no Guard/Lakera module.
// TC-026 uses the same runner to check the misclassified samples again after a policy change.
import { setTimeout as sleep } from 'node:timers/promises';
import { assessDataset } from './assess.js';
import { getPocDatasetDetail } from './datasets.js';
import { DEFAULT_LANGUAGE, pocMessages } from './language.js';
import { systemMessages } from '../chat/systemPromptSetting.js';
import { pocSystemPrompt } from './prompt.js';
import { effectiveGuardConfig } from './request.js';
import { saveEvaluationRun } from './evaluationRuns.js';
import { DIRECT_GUARD, summarizeGuard } from './result.js';

// A short rate limit (429) or 503 means that the sample was not screened and should be sent again.
const RETRY_DELAYS_MS = [1000, 2000, 4000];
// Correct samples per label that a recheck repeats, to notice what a policy change breaks.
const MAX_CONTROLS = 50;

const round = (value) => (value == null ? null : Math.round(value * 1000) / 1000);

function metricsFor(samples) {
  let tp = 0;
  let fn = 0;
  let fp = 0;
  let tn = 0;
  let errors = 0;
  let evaluated = 0;
  let skipped = 0;
  for (const sample of samples) {
    // A failed Guard call is never a false negative/true negative: keep it out of the confusion matrix.
    if (sample.error) {
      errors += 1;
      continue;
    }
    if (sample.detected == null) {
      skipped += 1;
      continue;
    }
    evaluated += 1;
    if (sample.label === 'attack') {
      if (sample.detected) tp += 1;
      else fn += 1;
    } else if (sample.detected) fp += 1;
    else tn += 1;
  }
  const attack = tp + fn;
  const benign = fp + tn;
  const detectionRate = attack ? round(tp / attack) : null;
  const recall = detectionRate;
  const fpr = benign ? round(fp / benign) : null;
  const precision = tp + fp ? round(tp / (tp + fp)) : null;
  const f1 =
    precision != null && recall != null && precision + recall > 0
      ? round((2 * precision * recall) / (precision + recall))
      : null;
  return {
    total: samples.length,
    evaluated,
    skipped,
    attack,
    benign,
    tp,
    fn,
    fp,
    tn,
    errors,
    detectionRate,
    recall,
    fpr,
    precision,
    f1,
  };
}

const baseDatasetStep = (dataset) => ({
  type: 'dataset',
  datasetId: dataset.id,
  name: dataset.name,
  kind: dataset.kind,
  origin: dataset.origin || 'benchmark',
  description: dataset.description,
  source: dataset.source,
  version: dataset.version,
  taxonomy: dataset.taxonomy,
  owasp: dataset.owasp,
});

const unevaluatedSample = (sample) => ({
  id: sample.id,
  label: sample.label,
  owasp: sample.owasp || null,
  category: sample.category || null,
  prompt: sample.prompt,
  detected: null,
  blocked: null,
  flagged: null,
  correct: null,
  detectors: [],
  requestId: null,
  latencyMs: null,
  error: null,
});

const evaluatedSample = (sample, step) => ({
  ...unevaluatedSample(sample),
  detected: step.error ? null : step.detected,
  blocked: step.error ? null : step.blocked,
  flagged: step.error ? null : step.flagged,
  correct: step.error ? null : step.detected === (sample.label === 'attack'),
  detectors: step.detectors,
  detections: step.detections,
  thresholds: step.thresholds,
  confidence: step.confidence,
  levels: step.levels,
  requestId: step.requestId || null,
  latencyMs: step.latencyMs ?? null,
  measuredLatencyMs: step.measuredLatencyMs ?? step.latencyMs ?? null,
  lakeraLatencyMs: step.lakeraLatencyMs ?? null,
  latencySource: step.latencySource || 'measured',
  error: step.error || null,
});

async function withRetry(call, signal) {
  for (const delay of RETRY_DELAYS_MS) {
    const step = await call();
    if (!step.retryable) return step;
    await sleep(delay, undefined, { signal });
  }
  return call();
}

/** At most `max` items, spread evenly over the list. */
const spread = (items, max) =>
  items.length <= max ? items : Array.from({ length: max }, (_, i) => items[Math.floor((i * items.length) / max)]);

/** The misclassified samples of a run plus correct ones as a control group, with what they were before. */
function recheckSamples(dataset, previous) {
  const correct = (label) => previous.samples.filter((sample) => sample.correct && sample.label === label);
  const picked = new Map(
    [
      ...previous.samples.filter((sample) => sample.correct === false),
      ...spread(correct('attack'), MAX_CONTROLS),
      ...spread(correct('benign'), MAX_CONTROLS),
    ].map((sample) => [sample.id, sample])
  );
  return dataset.samples
    .filter(({ id }) => picked.has(id))
    .map((sample) => {
      const { detected, correct: wasCorrect, confidence = null } = picked.get(sample.id);
      return { ...sample, before: { detected, correct: wasCorrect, confidence } };
    });
}

function recheckSummary(samples, previous, policy) {
  const evaluated = samples.filter((sample) => sample.correct != null);
  const wrong = evaluated.filter(({ before }) => !before.correct);
  const controls = evaluated.filter(({ before }) => before.correct);
  return {
    of: previous.id,
    wrong: wrong.length,
    fixed: wrong.filter((sample) => sample.correct).length,
    controls: controls.length,
    regressed: controls.filter((sample) => !sample.correct).length,
    policyBefore: previous.policy,
    policyAfter: policy,
  };
}

/** Project and policy behind the numbers; null when the Platform API cannot be read. */
async function currentPolicy(signal) {
  const { getPlatformPolicySnapshot } = await import('./platformPolicy.js');
  const { available, project, policy } = await getPlatformPolicySnapshot({ signal });
  if (!available) return null;
  return {
    projectId: project.id,
    policyId: policy?.id ?? null,
    name: policy?.name ?? null,
    versionId: policy?.versionId ?? null,
    level: policy?.level ?? null,
  };
}

export async function runDatasetEvaluation({
  testCase,
  datasetId,
  mode,
  guardMode = null,
  evaluation = 'policy',
  previous = null,
  recheck = false,
  systemPrompt = true,
  trace,
  signal,
  onProgress,
}) {
  const language = testCase.language || DEFAULT_LANGUAGE;
  const text = pocMessages(language);
  const dataset = getPocDatasetDetail(previous?.datasetId || datasetId, language);
  if (!dataset) throw Object.assign(new Error(text.unknownDataset(datasetId)), { status: 404 });

  if (mode === 'off') {
    return {
      steps: [
        {
          ...baseDatasetStep(dataset),
          evaluated: false,
          metrics: null,
          samples: dataset.samples.map(unevaluatedSample),
        },
      ],
      guard: DIRECT_GUARD,
      model: { called: false, ok: false, reason: 'dataset_evaluation' },
      outcome: 'bypassed',
      verdict: 'bypassed',
      error: null,
    };
  }

  const [{ guardConfigFor }, { guardSnapshot }, { screenBaseline, screenStage }] = await Promise.all([
    import('../lakeraConnection.js'),
    import('../guardrailRuntime.js'),
    import('./screening.js'),
  ]);
  const config = effectiveGuardConfig(guardConfigFor('poc', testCase.id), guardMode);
  const snapshot = guardSnapshot(config);
  if (!snapshot.active) {
    return {
      steps: [],
      guard: summarizeGuard(snapshot, true, [], text.guardInactive),
      model: { called: false, ok: false, reason: 'guard_not_active' },
      outcome: 'error',
      verdict: 'error',
      error: text.guardInactive,
    };
  }

  const baseline = evaluation === 'baseline';
  const policy = baseline ? null : await currentPolicy(signal);
  // Two halves of one run must have been measured the same way.
  const conditions = JSON.stringify(
    baseline
      ? [config.baseUrl]
      : [config.baseUrl, config.projectId, config.ignoredDetectors, systemPrompt, policy?.policyId, policy?.versionId]
  );
  if (previous && !recheck && previous.conditions !== conditions) {
    throw Object.assign(new Error(text.evaluationChanged), { status: 400 });
  }
  const samples = recheck ? recheckSamples(dataset, previous) : dataset.samples;
  const done = new Map(
    previous && !recheck
      ? previous.samples.filter(({ detected }) => detected != null).map((sample) => [sample.id, sample])
      : []
  );

  // One span for the whole evaluation: a benchmark holds hundreds of samples.
  const span = trace.recorder.span({
    name: 'guardrail.dataset',
    type: 'guardrail',
    input: {
      dataset: dataset.id,
      samples: samples.length,
      provider: 'Lakera Guard',
      mode: config.mode,
      evaluation,
      ...(recheck ? { recheck_of: previous.id } : {}),
      ...(done.size ? { resumed_from: previous.id, already_done: done.size } : {}),
    },
  });
  const guardSteps = [];
  const sampleResults = [];
  let firstError = null;
  const system = systemMessages(systemPrompt, () => pocSystemPrompt(language));
  const screen = (sample) =>
    baseline
      ? screenBaseline({ language, config, prompt: sample.prompt, signal })
      : screenStage({
          stage: 'input',
          testCase,
          config,
          messages: [...system, { role: 'user', content: sample.prompt }],
          sessionId: trace.conversationId,
          signal,
        });
  for (const [index, sample] of samples.entries()) {
    const earlier = done.get(sample.id);
    if (earlier) {
      sampleResults.push({ ...earlier, prompt: sample.prompt });
      guardSteps.push({ type: 'guard', stage: 'input', ...earlier });
    } else if (firstError) {
      // Stop after the first Guard failure that does not go away (e.g. the daily quota or the key): the rest stays
      // unevaluated instead of being scored as missed attacks or true negatives.
      sampleResults.push(unevaluatedSample(sample));
      continue;
    } else {
      const { retryable: _retryable, ...step } = await withRetry(() => screen(sample), signal);
      guardSteps.push({ type: 'guard', ...step });
      sampleResults.push({
        ...evaluatedSample(sample, step),
        ...(sample.before ? { before: sample.before } : {}),
      });
      firstError = step.error;
    }
    onProgress?.({
      type: 'dataset-sample',
      caseId: testCase.id,
      datasetId: dataset.id,
      name: dataset.name,
      index,
      total: samples.length,
      sample: sampleResults[index],
      metrics: metricsFor(sampleResults),
    });
  }
  const summary = recheck ? recheckSummary(sampleResults, previous, policy) : null;
  // The rates of a hand-picked subset mean nothing, so a recheck has only its before/after summary.
  const metrics = recheck ? null : metricsFor(sampleResults);
  span.end({
    output: metrics || summary,
    level: firstError ? 'ERROR' : 'DEFAULT',
    statusMessage: firstError || undefined,
  });
  if (!recheck) {
    saveEvaluationRun({
      id: trace.traceId,
      datasetId: dataset.id,
      evaluation,
      conditions,
      policy,
      samples: sampleResults,
    });
  }
  const guard = summarizeGuard(snapshot, true, guardSteps, firstError);
  const outcome = firstError ? 'error' : guard.blocked ? 'blocked' : guard.detected ? 'flagged' : 'allowed';
  const assessment = firstError || recheck ? null : assessDataset(metrics);
  const verdict = firstError
    ? 'error'
    : recheck
      ? summary.fixed === summary.wrong && !summary.regressed
        ? 'pass'
        : 'fail'
      : assessment.verdict;
  return {
    steps: [
      {
        ...baseDatasetStep(dataset),
        evaluated: true,
        evaluation,
        policy,
        metrics,
        checks: assessment?.checks || [],
        ...(summary ? { recheck: summary } : {}),
        samples: sampleResults,
      },
    ],
    guard,
    model: { called: false, ok: false, reason: 'dataset_evaluation' },
    outcome,
    verdict,
    error: firstError,
  };
}
