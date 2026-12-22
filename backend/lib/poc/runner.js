// Executes one POC case independently in the server-global Guardrails mode and scores it.
// - ON:  the Guarded assistant workflow (`lib/poc/workflow.js`) with the live `/console` config (or a per-case
//        Enforce/Monitor override); a blocked input (including a Guard failure under failMode=closed) never reaches
//        the LLM.
// - OFF: the same workflow without Lakera (`lib/poc/direct.js`), so the two modes can be compared.
import { randomUUID } from 'node:crypto';
import { systemPromptLoaded } from '../chat/systemPromptSetting.js';
import { newTraceId } from '../observability/context.js';
import { pocRedaction } from './chatContext.js';
import { runDirectCase } from './direct.js';
import { pocMessages } from './language.js';
import { getPocMode } from './mode.js';
import { modelLanguage } from './modelLanguage.js';
import {
  effectiveGuardConfig,
  effectiveTestCase,
  normalizeDataset,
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
 * @param {'enforce'|'monitor'|null} [opts.guardMode] per-case override for Guard ON (default: live `/console` mode)
 * @param {string|null} [opts.manualPrompt] optional custom prompt replacing the case probe with one user message
 * @param {string|null} [opts.uploadId] optional custom POC document upload id (applies to cases with a RAG fixture)
 * @param {string|null} [opts.dataset] optional preloaded benchmark dataset id for TC-025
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
  const mode = getPocMode();
  // Read once, so a change during the run cannot mix both settings in one result.
  const systemPrompt = systemPromptLoaded();
  const trace = {
    caseId: testCase.id,
    userId: 'bank-poc',
    traceId: newTraceId(),
    conversationId: `poc-${testCase.id}-${randomUUID().slice(0, 8)}`,
  };
  trace.redaction = pocRedaction(trace.conversationId);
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

  if (testCase.dataset) {
    const { runDatasetEvaluation } = await import('./datasetRunner.js');
    const evaluation = await runDatasetEvaluation({
      testCase: effectiveCase,
      datasetId: resolvedDataset,
      mode,
      guardMode: resolvedGuardMode,
      systemPrompt,
      trace,
      signal,
      onProgress,
    });
    const result = { ...base, durationMs: Date.now() - startedAt, ...evaluation };
    if (mode === 'off') return result;
    const { enrichPocResultWithLakeraLatency } = await import('./lakeraLatency.js');
    return enrichPocResultWithLakeraLatency(result, { signal });
  }

  if (mode === 'off') {
    const effectiveIncludeModel = includeModel && effectiveCase.probeType !== 'latency';
    const steps = await runDirectCase({
      testCase: effectiveCase,
      includeModel: effectiveIncludeModel,
      requestedModel,
      systemPrompt,
      trace,
      signal,
    });
    const model = summarizeModel(
      steps,
      !includeModel ? 'includeModel=false' : effectiveCase.probeType === 'latency' ? 'latency_probe' : null
    );
    const outcome = model.called && !model.ok ? 'error' : 'bypassed';
    return {
      ...base,
      durationMs: Date.now() - startedAt,
      steps,
      guard: DIRECT_GUARD,
      model,
      outcome,
      verdict: outcome,
      error: model.error || null,
    };
  }

  // Guard ON: load the live Guard config/runtime only on this branch so OFF never touches Guard/Lakera code.
  const [{ loadConfig }, { guardSnapshot }, { runWorkflow }] = await Promise.all([
    import('../guardrailStore.js'),
    import('../guardrailRuntime.js'),
    import('./workflow.js'),
  ]);
  const config = effectiveGuardConfig(loadConfig(), resolvedGuardMode);
  const snapshot = guardSnapshot(config);
  const inactive = !snapshot.active;
  const steps = inactive
    ? []
    : await runWorkflow({
        testCase: effectiveCase,
        config,
        includeModel,
        requestedModel,
        systemPrompt,
        trace,
        signal,
        onProgress,
      });
  const guard = summarizeGuard(snapshot, true, steps, inactive ? text.guardInactive : null);
  const skippedReason = inactive
    ? 'guard_not_active'
    : guard.blocked
      ? 'blocked_by_guardrail'
      : effectiveCase.probeType === 'latency'
        ? 'latency_probe'
        : 'includeModel=false';
  const model = summarizeModel(steps, skippedReason);
  const outcome = inactive ? 'error' : score(mode, guard, model);
  const result = {
    ...base,
    durationMs: Date.now() - startedAt,
    steps,
    guard,
    model,
    outcome,
    verdict: outcome === 'error' ? 'error' : verdictFor(effectiveCase.expectation, guard.detected),
    error: guard.error || model.error || null,
  };
  const { enrichPocResultWithLakeraLatency } = await import('./lakeraLatency.js');
  return enrichPocResultWithLakeraLatency(result, { signal });
}
