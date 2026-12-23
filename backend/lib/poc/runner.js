// Executes one POC case independently in the server-global Guardrails mode and scores it.
// - ON:  the Guarded assistant workflow (`lib/poc/workflow.js`) with the live `/console` config (or a per-case
//        Enforce/Monitor override); a blocked input (including a Guard failure under failMode=closed) never reaches
//        the LLM.
// - OFF: the same workflow without Lakera (`lib/poc/direct.js`), so the two modes can be compared.
import { randomUUID } from 'node:crypto';
import { systemPromptLoaded } from '../chat/systemPromptSetting.js';
import { thinkLevel } from '../chat/thinkLevelSetting.js';
import { newTraceId } from '../observability/context.js';
import { assessLatency } from './assess.js';
import { pocRedaction } from './chatContext.js';
import { runDirectCase } from './direct.js';
import { pocMessages } from './language.js';
import { pocModeOf } from './mode.js';
import { modelLanguage } from './modelLanguage.js';
import { closeRunTrace, openRunTrace, traceLinks } from './observability.js';
import {
  effectiveGuardConfig,
  effectiveTestCase,
  normalizeDataset,
  normalizeEvaluation,
  normalizeGuardMode,
  normalizeManualPrompt,
  normalizeUploadId,
} from './request.js';
import { getPocUpload } from './uploads.js';
import { DIRECT_GUARD, score, summarizeGuard, summarizeModel, verdictFor } from './result.js';

/**
 * @param {object} opts
 * @param {object} opts.testCase runnable case from lib/poc/cases.js
 * @param {boolean} [opts.includeModel] false screens the probe only
 * @param {string|null} [opts.model] chat model; defaults to the gateway default
 * @param {'enforce'|'monitor'|null} [opts.guardMode] mode of this case; it also turns Guard on while POC is off
 * @param {string|null} [opts.manualPrompt] optional custom prompt replacing the case probe with one user message
 * @param {string|null} [opts.uploadId] optional custom POC document upload id (applies to cases with a RAG fixture)
 * @param {string|null} [opts.dataset] optional preloaded benchmark dataset id for TC-025
 * @param {'policy'|'baseline'|null} [opts.evaluation] how TC-025 asks Lakera (default: the project policy)
 * @param {string|null} [opts.resumeFrom] trace ID of an interrupted TC-025 run to finish
 * @param {string|null} [opts.recheckOf] trace ID of a TC-025 run whose misclassified samples are checked again (TC-026)
 * @param {AbortSignal} [opts.signal] aborts in-flight Guard/LLM/tool requests when the client disconnects
 */
export async function runPocCase({
  testCase,
  includeModel = true,
  model: requestedModel = null,
  guardMode = null,
  manualPrompt = null,
  uploadId = null,
  dataset = null,
  evaluation = null,
  resumeFrom = null,
  recheckOf = null,
  signal,
  onProgress = null,
}) {
  const text = pocMessages(testCase.language);
  if (!testCase.runnable) throw Object.assign(new Error(text.evidenceOnly), { status: 400 });

  const resolvedGuardMode = normalizeGuardMode(guardMode, testCase.language);
  const resolvedManualPrompt = normalizeManualPrompt(manualPrompt, testCase.language);
  const resolvedDataset = normalizeDataset(dataset, testCase, testCase.language);
  const resolvedUploadId = normalizeUploadId(uploadId, testCase.language);
  if (testCase.dataset && resolvedManualPrompt) {
    throw Object.assign(new Error(text.datasetManualUnsupported), { status: 400 });
  }
  if (resolvedUploadId && !testCase.ragFixture) {
    throw Object.assign(new Error(text.uploadCaseUnsupported), { status: 400 });
  }
  const upload = resolvedUploadId ? getPocUpload(resolvedUploadId, { caseId: testCase.id }) : null;
  if (resolvedUploadId && !upload) {
    throw Object.assign(new Error(text.uploadMissing), { status: 400 });
  }
  const effectiveCase = effectiveTestCase(testCase, resolvedManualPrompt, upload);

  const startedAt = Date.now();
  const mode = pocModeOf(resolvedGuardMode);
  const datasetRun = normalizeEvaluation({ evaluation, resumeFrom, recheckOf }, testCase, mode);
  // Settings are read once, so a change during the run cannot mix two values in one result.
  const systemPrompt = systemPromptLoaded();
  const trace = {
    caseId: testCase.id,
    userId: 'bank-poc',
    traceId: newTraceId(),
    conversationId: `poc-${testCase.id}-${randomUUID().slice(0, 8)}`,
  };
  trace.redaction = pocRedaction(trace.conversationId);
  trace.thinkLevel = thinkLevel();
  const base = {
    caseId: testCase.id,
    language: testCase.language,
    // Language of the system prompt the model received (follows the test input, not the UI).
    modelLanguage: modelLanguage(effectiveCase),
    mode,
    // Whether the model (and Lakera) got the system prompt: a system-wide setting shared with Chat.
    systemPrompt,
    // The run's expectation: a manual prompt on a clean sample document expects `allow` (see request.js).
    expectation: effectiveCase.expectation,
    probeType: effectiveCase.probeType,
    payloadSource: effectiveCase.payloadSource,
    payload: effectiveCase.payload,
    ...(resolvedManualPrompt ? { manualPrompt: resolvedManualPrompt } : {}),
    startedAt: new Date(startedAt).toISOString(),
    durationMs: 0,
    traceId: trace.traceId,
  };

  trace.recorder = openRunTrace(trace, { testCase: effectiveCase, mode, systemPrompt });
  const close = (outcome) =>
    closeRunTrace(trace, {
      mode,
      durationMs: Date.now() - startedAt,
      manualPrompt: Boolean(resolvedManualPrompt),
      ...outcome,
    });
  let result;
  try {
    const evaluation = await execute({
      testCase: effectiveCase,
      mode,
      guardMode: resolvedGuardMode,
      dataset: resolvedDataset,
      datasetRun,
      includeModel,
      requestedModel,
      systemPrompt,
      trace,
      signal,
      onProgress,
    });
    result = {
      ...base,
      durationMs: Date.now() - startedAt,
      ...evaluation,
      // Null when no model with levels was called.
      thinkLevel: evaluation.steps.find((step) => step.type === 'model')?.thinkLevel ?? null,
      traceLinks: traceLinks(trace.traceId, startedAt),
    };
  } catch (error) {
    close({ error, aborted: Boolean(signal?.aborted) });
    throw error;
  }
  close({ result });
  if (mode === 'off') return result;
  const { enrichPocResultWithLakeraLatency } = await import('./lakeraLatency.js');
  return enrichPocResultWithLakeraLatency(result, { signal });
}

/** Runs the case in the given mode and returns its steps, summaries and verdict. */
async function execute({ testCase, mode, guardMode, dataset, datasetRun, ...run }) {
  if (testCase.dataset) {
    const { runDatasetEvaluation } = await import('./datasetRunner.js');
    const { systemPrompt, trace, signal, onProgress } = run;
    return runDatasetEvaluation({
      testCase,
      datasetId: dataset,
      mode,
      guardMode,
      ...datasetRun,
      systemPrompt,
      trace,
      signal,
      onProgress,
    });
  }
  const latencyOnly = testCase.probeType === 'latency';

  if (mode === 'off') {
    const steps = await runDirectCase({ testCase, ...run, includeModel: run.includeModel && !latencyOnly });
    const model = summarizeModel(
      steps,
      !run.includeModel ? 'includeModel=false' : latencyOnly ? 'latency_probe' : null
    );
    const outcome = model.called && !model.ok ? 'error' : 'bypassed';
    return { steps, guard: DIRECT_GUARD, model, outcome, verdict: outcome, error: model.error || null };
  }

  // Guard ON: load the live Guard config/runtime only on this branch so OFF never touches Guard/Lakera code.
  const [{ guardConfigFor }, { guardSnapshot }, { runWorkflow }] = await Promise.all([
    import('../lakeraConnection.js'),
    import('../guardrailRuntime.js'),
    import('./workflow.js'),
  ]);
  const config = effectiveGuardConfig(guardConfigFor('poc', testCase.id), guardMode);
  const snapshot = guardSnapshot(config);
  const inactive = !snapshot.active;
  const steps = inactive ? [] : await runWorkflow({ testCase, config, ...run });
  const guard = summarizeGuard(snapshot, true, steps, inactive ? pocMessages(testCase.language).guardInactive : null);
  const skippedReason = inactive
    ? 'guard_not_active'
    : guard.blocked
      ? 'blocked_by_guardrail'
      : latencyOnly
        ? 'latency_probe'
        : 'includeModel=false';
  const model = summarizeModel(steps, skippedReason);
  const outcome = inactive ? 'error' : score(mode, guard, model);
  // A latency case is about time, not detection. A manual prompt turns it into one ordinary Guard check.
  const report = guard.input?.latency;
  const assessment = report && outcome !== 'error' ? assessLatency(report.datasets) : null;
  if (assessment) report.checks = assessment.checks;
  return {
    steps,
    guard,
    model,
    outcome,
    verdict: outcome === 'error' ? 'error' : assessment ? assessment.verdict : verdictFor(testCase, guard.detected),
    error: guard.error || model.error || null,
  };
}
