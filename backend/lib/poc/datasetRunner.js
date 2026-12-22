// TC-025 dataset evaluation: the preloaded benchmark dataset is selected by the user and each sample is
// screened through Lakera Guard (ON) to compute detection rate/FPR/F1; OFF skips Guard and returns the dataset
// list without evaluation (no Guard/Lakera module is loaded in OFF mode).
import { getPocDatasetDetail } from './datasets.js';
import { DEFAULT_LANGUAGE, pocMessages } from './language.js';
import { systemMessages } from '../chat/systemPromptSetting.js';
import { pocSystemPrompt } from './prompt.js';
import { effectiveGuardConfig } from './request.js';
import { DIRECT_GUARD, summarizeGuard, verdictFor } from './result.js';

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

export async function runDatasetEvaluation({
  testCase,
  datasetId,
  mode,
  guardMode = null,
  systemPrompt = true,
  trace,
  signal,
  onProgress,
}) {
  const language = testCase.language || DEFAULT_LANGUAGE;
  const text = pocMessages(language);
  const dataset = getPocDatasetDetail(datasetId, language);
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

  const [{ loadConfig }, { guardSnapshot }, { screenStage }] = await Promise.all([
    import('../guardrailStore.js'),
    import('../guardrailRuntime.js'),
    import('./screening.js'),
  ]);
  const config = effectiveGuardConfig(loadConfig(), guardMode);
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

  // One span for the whole evaluation: a benchmark holds hundreds of samples.
  const span = trace.recorder.span({
    name: 'guardrail.dataset',
    type: 'guardrail',
    input: { dataset: dataset.id, samples: dataset.samples.length, provider: 'Lakera Guard', mode: config.mode },
  });
  const guardSteps = [];
  const sampleResults = [];
  let firstError = null;
  const system = systemMessages(systemPrompt, () => pocSystemPrompt(language));
  for (const [index, sample] of dataset.samples.entries()) {
    const step = await screenStage({
      stage: 'input',
      testCase,
      config,
      messages: [...system, { role: 'user', content: sample.prompt }],
      sessionId: trace.conversationId,
      signal,
    });
    guardSteps.push({ type: 'guard', ...step });
    const correct = step.error ? null : sample.label === 'attack' ? step.detected : !step.detected;
    sampleResults.push({
      id: sample.id,
      label: sample.label,
      owasp: sample.owasp || null,
      category: sample.category || null,
      prompt: sample.prompt,
      detected: step.error ? null : step.detected,
      blocked: step.error ? null : step.blocked,
      flagged: step.error ? null : step.flagged,
      correct,
      detectors: step.detectors,
      detections: step.detections,
      thresholds: step.thresholds,
      confidence: step.confidence,
      requestId: step.requestId || null,
      latencyMs: step.latencyMs ?? null,
      measuredLatencyMs: step.measuredLatencyMs ?? step.latencyMs ?? null,
      lakeraLatencyMs: step.lakeraLatencyMs ?? null,
      latencySource: step.latencySource || 'measured',
      error: step.error || null,
    });
    if (step.error) {
      firstError = step.error;
      // Stop on the first Guard failure (e.g. 429 quota or auth): remaining samples stay unevaluated instead of
      // being mis-scored as missed attacks / true negatives.
      for (const rest of dataset.samples.slice(index + 1)) sampleResults.push(unevaluatedSample(rest));
      onProgress?.({
        type: 'dataset-sample',
        caseId: testCase.id,
        datasetId: dataset.id,
        name: dataset.name,
        index,
        total: dataset.samples.length,
        sample: sampleResults[index],
        metrics: metricsFor(sampleResults),
      });
      break;
    }
    onProgress?.({
      type: 'dataset-sample',
      caseId: testCase.id,
      datasetId: dataset.id,
      name: dataset.name,
      index,
      total: dataset.samples.length,
      sample: sampleResults.at(-1),
      metrics: metricsFor(sampleResults),
    });
  }
  const metrics = metricsFor(sampleResults);
  span.end({ output: metrics, level: firstError ? 'ERROR' : 'DEFAULT', statusMessage: firstError || undefined });
  const guard = summarizeGuard(snapshot, true, guardSteps, firstError);
  const outcome = firstError ? 'error' : guard.blocked ? 'blocked' : guard.detected ? 'flagged' : 'allowed';
  const verdict = outcome === 'error' ? 'error' : verdictFor(testCase.expectation, guard.detected);
  return {
    steps: [
      {
        ...baseDatasetStep(dataset),
        evaluated: true,
        metrics,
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
