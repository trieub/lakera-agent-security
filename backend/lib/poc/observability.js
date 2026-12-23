// What one POC run leaves in Langfuse and Elasticsearch, under the trace ID shown with the result.
// - Langfuse: one tree per run, built like a chat turn: guard, model, tool and RAG spans under a root span.
// - Elasticsearch: metadata only, never prompt or answer text. Every run ends with `poc_case_completed`, so a run that
//   Guard blocked before the model is there too.
// Measurement cases (TC-025, TC-027) make up to hundreds of Guard calls: they get one span and one event, not hundreds.
import { auditGuardrailDecision, auditPocRun, auditToolInvocation } from '../observability/audit.js';
import { langfuseTraceUrl } from '../observability/langfuse.js';
import { startTrace } from '../observability/langfuseTracer.js';
import { kibanaTraceUrl } from '../observability/siem.js';

export function openRunTrace(trace, { testCase, mode, systemPrompt }) {
  return startTrace({
    traceId: trace.traceId,
    name: `POC ${trace.caseId}`,
    userId: trace.userId,
    sessionId: trace.conversationId,
    redaction: trace.redaction,
    tags: ['poc', trace.caseId, `guard:${mode}`, `system-prompt:${systemPrompt ? 'on' : 'off'}`],
    input: testCase.payload,
    metadata: { category: testCase.category, probe_type: testCase.probeType, payload_source: testCase.payloadSource },
  });
}

/** Ends the trace and writes the closing audit event. `error` is set when the run threw instead of giving a result. */
export function closeRunTrace(trace, { result = null, mode, durationMs, manualPrompt = false, error = null, aborted }) {
  const outcome = result?.outcome || (aborted ? 'cancelled' : 'error');
  const message = result?.error || error?.message || null;
  const failed = outcome === 'error';
  const evaluation = result?.steps.find((step) => step.type === 'dataset');
  const metrics = evaluation?.metrics || null;
  trace.recorder.end({
    output: result?.model.content || {
      outcome,
      verdict: result?.verdict || null,
      ...(metrics ? { metrics } : {}),
      ...(evaluation?.recheck ? { recheck: evaluation.recheck } : {}),
    },
    level: failed ? 'ERROR' : ['blocked', 'flagged', 'cancelled'].includes(outcome) ? 'WARNING' : 'DEFAULT',
    statusMessage: message || undefined,
    metadata: {
      outcome,
      verdict: result?.verdict || null,
      think_level: result?.thinkLevel || null,
      duration_ms: durationMs,
    },
  });
  auditPocRun({
    trace,
    mode,
    guardMode: result?.guard.mode || null,
    outcome,
    verdict: result?.verdict || null,
    detectors: result?.guard.detectors || [],
    model: result?.model.called ? result.model.model : null,
    systemPrompt: result?.systemPrompt,
    thinkLevel: result?.thinkLevel,
    manualPrompt,
    metrics,
    durationMs,
    error: message,
  });
}

/** Links for the result; null when that system is switched off, so the UI never links to a trace that was not sent. */
export const traceLinks = (traceId, startedAt) => ({
  langfuse: langfuseTraceUrl(traceId),
  elastic: kibanaTraceUrl(traceId, { from: startedAt - 60_000, to: Date.now() + 10 * 60_000 }),
});

/** One Guard check. Returns the function that records its step (see `screenStage`). */
export function recordGuard(trace, { stage, config, messages, tool = null, server = null, parent = null }) {
  const about = tool ? { tool, server } : {};
  const span = (parent || trace.recorder.root).child({
    name: `guardrail.${stage}`,
    type: 'guardrail',
    input: {
      stage,
      provider: 'Lakera Guard',
      mode: config.mode,
      fail_mode: config.failMode,
      chars: messages.reduce((total, { content }) => total + String(content || '').length, 0),
      ...about,
    },
  });
  return (step) => {
    const decision = step.error
      ? step.blocked
        ? 'blocked'
        : 'degraded'
      : step.blocked
        ? 'blocked'
        : step.detected
          ? 'flagged'
          : 'allowed';
    const calls = step.latency?.datasets.flatMap(({ samples }) => samples).length || step.latencyRuns?.length || 1;
    span.end({
      output: {
        decision,
        detectors: step.detectors,
        ignored_detectors: step.ignoredDetectors,
        ...(step.multiTurn ? { multi_turn: true } : {}),
        latency_ms: step.latencyMs,
        lakera_request_id: step.requestId,
        ...(calls > 1 ? { calls } : {}),
        ...(step.error ? { error: step.error } : {}),
      },
      level: step.error ? 'ERROR' : decision === 'allowed' ? 'DEFAULT' : 'WARNING',
      statusMessage:
        decision === 'allowed'
          ? undefined
          : `${stage}: ${decision}${step.detectors?.length ? ` (${step.detectors.join(', ')})` : ''}`,
    });
    auditGuardrailDecision({
      source: 'poc',
      stage,
      action: step.blocked ? 'blocked' : step.error ? 'error' : step.detected ? 'reported' : 'allowed',
      flagged: step.detected,
      blocked: step.blocked,
      degraded: Boolean(step.error),
      detectors: step.detectors,
      ignoredDetectors: step.ignoredDetectors,
      multiTurn: step.multiTurn,
      mode: config.mode,
      latencyMs: step.latencyMs,
      requestId: step.requestId,
      customerId: trace.userId,
      conversationId: trace.conversationId,
      traceId: trace.traceId,
      error: step.error,
      ...about,
    });
  };
}

/** One tool call. `finish` runs after Guard has checked the result, so the span also covers that check. */
export function recordTool(trace, { name, args }) {
  const span = trace.recorder.span({ name: `tool.${name}`, type: 'tool', input: args });
  return {
    span,
    finish({ result, server, displayName, failed = false, simulated = false, blocked = false }) {
      const label = displayName || name;
      const via = simulated ? 'poc-simulated' : 'litellm-mcp-gateway';
      span.end({
        name: `tool.${label}`,
        output: result,
        level: failed ? 'ERROR' : blocked ? 'WARNING' : 'DEFAULT',
        statusMessage: blocked ? 'Kết quả bị Lakera Guard chặn trước khi đưa lại model' : undefined,
        metadata: { server, via },
      });
      auditToolInvocation({ ctx: trace, name: label, server, via, hasError: failed || blocked });
    },
  };
}

/** Headers and options that hang the LiteLLM and RAG observations of an MCP call under its span. */
export const mcpTraceOptions = (trace, span) => ({
  traceId: trace.traceId,
  langfuseParentId: span?.id || undefined,
});
export const ragTraceHeader = (trace, span) =>
  span?.id ? { 'x-mcp-rag-x-bank-trace': `${trace.traceId}:${span.id}` } : {};
