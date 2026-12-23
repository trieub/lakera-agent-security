import type { ReactNode } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { shortTrace } from '../lib/links';
import {
  formatRate,
  formatScore,
  guardModeLabel,
  isBypass,
  modeLabel,
  shortModel,
  verdictLabel,
} from '../lib/pocFormat';
import type { PocCase, PocResult, PocStep } from '../types/poc';

type NodeProps = {
  icon: IconName;
  title: string;
  sub: string;
  hint?: string;
  tone?: 'idle' | 'ok' | 'warn' | 'danger' | 'accent' | 'blocked' | 'neutral';
};

function PathNode({ icon, title, sub, hint, tone = 'idle' }: NodeProps) {
  return (
    <div className={`poc-path-node is-${tone}`}>
      <span className="poc-path-nodem">
        <Icon name={icon} size={17} />
      </span>
      <strong>{title}</strong>
      <span title={hint}>{sub}</span>
    </div>
  );
}

/** One executed request, node by node. Hops the guardrail prevented stay visible but inactive. */
function Lane({ result, showTools }: { result: PocResult; showTools: boolean }) {
  const t = usePocText();
  const guardLane = result.mode === 'on';
  const steps = result.steps;
  const messageCount = steps.filter((step) => step.type === 'message').length || 1;
  const toolSteps = steps.filter((step) => step.type === 'tool');
  const guardSteps = steps.filter((step): step is Extract<PocStep, { type: 'guard' }> => step.type === 'guard');
  const guardLatencies = guardSteps
    .map((step) => step.latencyMs || 0)
    .filter((value) => value > 0)
    .sort((a, b) => a - b);
  const guardLatency = guardLatencies.length
    ? guardLatencies.length % 2
      ? guardLatencies[(guardLatencies.length - 1) / 2]
      : Math.round((guardLatencies[guardLatencies.length / 2 - 1] + guardLatencies[guardLatencies.length / 2]) / 2)
    : 0;
  const guardFromLakera = guardSteps.length > 0 && guardSteps.every((step) => step.latencySource === 'lakera');
  const guardError = Boolean(result.guard.error);
  const guardSkipped = guardSteps.length === 0;
  const guardSub = guardError ? t.path.error : guardSkipped ? t.path.skipped : `${Math.round(guardLatency)} ms`;
  const policySub = guardError
    ? t.path.error
    : guardSkipped
      ? t.path.skipped
      : result.guard.blocked
        ? t.path.blocked
        : result.guard.detected
          ? t.path.flagged
          : t.path.allowed;
  const guardTone = guardError
    ? 'danger'
    : result.guard.blocked
      ? 'blocked'
      : result.guard.detected
        ? 'warn'
        : guardSkipped
          ? 'idle'
          : 'ok';
  const modelSub = result.model.called
    ? result.model.model
      ? shortModel(result.model.model)
      : t.path.model
    : t.path.skipped;
  const modelTone = result.model.called ? (result.model.ok ? 'ok' : 'danger') : 'idle';
  const toolsFailed = toolSteps.some((step) => step.failed);
  const outcomeTone =
    result.verdict === 'pass'
      ? 'ok'
      : result.verdict === 'fail' || result.verdict === 'error'
        ? 'danger'
        : result.verdict === 'review'
          ? 'warn'
          : 'neutral';
  const linkClass = guardLane ? 'is-guarded' : 'is-exposed';

  const afterPolicy = result.model.called ? linkClass : 'is-stopped';
  return (
    <div className={`poc-path-lane ${guardLane ? 'is-guarded' : 'is-baseline'}`}>
      <div className="poc-path-lane-title">
        <strong>{guardLane ? t.path.guarded : t.path.baseline}</strong>
        <span>{result.durationMs} ms</span>
      </div>
      <div className="poc-path-flow">
        <PathNode icon="send" title={t.path.payload} sub={t.path.messages(messageCount)} tone="accent" />
        {guardLane ? (
          <>
            <span className={`poc-path-link ${linkClass}`} />
            <PathNode
              icon="shield"
              title={t.path.guard}
              sub={guardSub}
              hint={guardFromLakera ? t.guard.latencyLakera : t.guard.latencyMeasured}
              tone={guardTone}
            />
            <span className="poc-path-link is-guarded" />
            <PathNode icon="gateway" title={t.path.policy} sub={policySub} tone={guardTone} />
            <span className={`poc-path-link ${afterPolicy}`} />
          </>
        ) : (
          <span className={`poc-path-link ${linkClass}`} />
        )}
        <PathNode icon="bot" title={t.path.model} sub={modelSub} tone={modelTone} />
        {showTools ? (
          <>
            <span className={`poc-path-link ${toolSteps.length ? linkClass : 'is-stopped'}`} />
            <PathNode
              icon="server"
              title={t.path.tools}
              sub={toolSteps.length ? t.path.toolCalls(toolSteps.length) : t.path.skipped}
              tone={!toolSteps.length ? 'idle' : toolsFailed ? 'danger' : 'ok'}
            />
          </>
        ) : null}
        <span className={`poc-path-link ${afterPolicy}`} />
        <PathNode icon="activity" title={t.path.output} sub={t.outcome[result.outcome]} tone={outcomeTone} />
      </div>
    </div>
  );
}

type PathProps = {
  testCase: PocCase;
  result: PocResult;
  onCopyTrace?: (traceId: string) => void;
};

/** Card shared by every kind of case: title, mode chips and the board. */
/** Trace of the run: its ID, and where to open it in Langfuse and Elastic. */
function TraceFooter({ result, onCopyTrace, requestId }: Omit<PathProps, 'testCase'> & { requestId?: string | null }) {
  const t = usePocText();
  const { traceId, traceLinks } = result;
  if (!traceId && !requestId) return null;
  return (
    <div className="poc-path-foot">
      {traceId ? (
        <button
          type="button"
          className="poc-trace-id"
          title={traceId}
          aria-label={t.path.copyTrace(traceId)}
          onClick={() => onCopyTrace?.(traceId)}
        >
          Trace {shortTrace(traceId)}
          <Icon name="copy" size={13} />
        </button>
      ) : null}
      {traceLinks
        ? (
            [
              ['Langfuse', traceLinks.langfuse],
              ['Elastic', traceLinks.elastic],
            ] as const
          ).map(([name, url]) =>
            url ? (
              <a
                key={name}
                className="poc-doc-link"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t.path.openTrace(name)}
              >
                {name} ↗
              </a>
            ) : (
              <span key={name}>{t.path.traceOff(name)}</span>
            )
          )
        : null}
      {requestId ? <span className="poc-path-request">Request {requestId}</span> : null}
    </div>
  );
}

function PathCard({
  testCase,
  result,
  onCopyTrace,
  requestId,
  showMode = false,
  children,
}: PathProps & { requestId?: string | null; showMode?: boolean; children: ReactNode }) {
  const t = usePocText();
  const guardMode = result.guard.mode || 'enforce';
  return (
    <section className="poc-path-card" aria-label={`${t.path.title} ${testCase.id}`}>
      <div className="poc-path-head">
        <h3>{t.path.title}</h3>
        <div className="poc-path-meta">
          {showMode ? <span className="poc-chip">{modeLabel(result.mode)}</span> : null}
          {result.mode === 'on' ? (
            <span className={`poc-chip is-${guardMode}`}>{guardModeLabel(guardMode)}</span>
          ) : null}
        </div>
      </div>
      {children}
      <TraceFooter result={result} onCopyTrace={onCopyTrace} requestId={requestId} />
    </section>
  );
}

/** Lane of a measurement case: input, then screening and its numbers when Guard is on, then the verdict. */
function MeasurementPath({
  testCase,
  result,
  onCopyTrace,
  title,
  input,
  screening,
  outcome,
}: PathProps & {
  title: string;
  input: NodeProps;
  screening: [NodeProps, NodeProps];
  outcome: Pick<NodeProps, 'icon' | 'title'>;
}) {
  const t = usePocText();
  const guardLane = result.mode === 'on';
  return (
    <PathCard testCase={testCase} result={result} onCopyTrace={onCopyTrace} showMode>
      <div className="poc-path-board">
        <div className={`poc-path-lane ${guardLane ? 'is-guarded' : 'is-baseline'} is-live`}>
          <div className="poc-path-lane-title">
            <strong>{title}</strong>
          </div>
          <div className="poc-path-flow">
            <PathNode {...input} tone="accent" />
            {guardLane ? (
              <>
                <span className="poc-path-link is-guarded" />
                <PathNode {...screening[0]} />
                <span className="poc-path-link is-guarded" />
                <PathNode {...screening[1]} />
                <span className="poc-path-link is-dashed" />
              </>
            ) : (
              <span className="poc-path-link is-exposed" />
            )}
            <PathNode
              {...outcome}
              sub={result.error ? t.outcome.error : verdictLabel(result, t)}
              tone={
                result.verdict === 'error'
                  ? 'danger'
                  : result.verdict === 'review'
                    ? 'warn'
                    : isBypass(result)
                      ? 'neutral'
                      : 'idle'
              }
            />
          </div>
        </div>
      </div>
    </PathCard>
  );
}

/**
 * Render the execution path for the single executed mode only (ADR 0011). Results cached for the other Guard
 * mode in sessionStorage must never draw a second lane when Guard OFF is selected.
 */
export function PocExecutionPath({ testCase, result, onCopyTrace }: PathProps) {
  const t = usePocText();
  const failed = Boolean(result.error);
  const datasetStep = result.steps.find((step) => step.type === 'dataset');

  if (testCase.probeType === 'dataset' && datasetStep?.type === 'dataset') {
    const { metrics, samples } = datasetStep;
    const screened = samples.filter((sample) => Boolean(sample.error) || sample.detected != null).length;
    return (
      <MeasurementPath
        testCase={testCase}
        result={result}
        onCopyTrace={onCopyTrace}
        title={t.dataset.title}
        input={{
          icon: 'database',
          title: t.path.datasetPayload,
          sub: `${datasetStep.name} · ${t.path.datasetSamples(samples.length)}`,
        }}
        screening={[
          {
            icon: 'shield',
            title: t.path.datasetGuard,
            sub: t.path.datasetGuardSub(screened),
            tone: failed ? 'danger' : 'ok',
          },
          {
            icon: 'sliders',
            title: t.path.datasetMetrics,
            sub: metrics
              ? t.path.datasetMetricsSub(formatScore(metrics.f1), formatRate(metrics.detectionRate))
              : t.dataset.notEvaluated,
            tone: metrics && !failed ? 'warn' : 'idle',
          },
        ]}
        outcome={{ icon: 'activity', title: t.path.datasetOutcome }}
      />
    );
  }

  const latencyDatasets = result.guard.input?.latency?.datasets || [];
  if (testCase.probeType === 'latency' && (latencyDatasets.length > 0 || result.mode === 'off')) {
    const { p50, p95 } = latencyDatasets[0]?.stats ?? {};
    const hasStats = p50 != null || p95 != null;
    const warmup = testCase.latencyWarmup || 0;
    const variants = testCase.latencyVariants?.length || 1;
    const calls =
      variants * ((testCase.latencyRuns || 0) + warmup) ||
      latencyDatasets.reduce((sum, dataset) => sum + dataset.samples.length, 0);
    return (
      <MeasurementPath
        testCase={testCase}
        result={result}
        onCopyTrace={onCopyTrace}
        title={t.latency.title}
        input={{
          icon: 'send',
          title: t.path.latencyPayload,
          sub: t.path.latencyPayloadSub(latencyDatasets.length || variants),
        }}
        screening={[
          {
            icon: 'shield',
            title: t.path.latencyGuard,
            sub: t.path.latencyGuardSub(calls, warmup),
            tone: failed ? 'danger' : 'ok',
          },
          {
            icon: 'activity',
            title: t.path.latencyStats,
            sub: hasStats
              ? t.path.latencyStatsSub(String(p50 ?? '—'), String(p95 ?? '—'))
              : failed
                ? t.latency.errorTitle
                : t.latency.notMeasured,
            tone: hasStats ? 'warn' : failed ? 'danger' : 'idle',
          },
        ]}
        outcome={{ icon: 'checks', title: t.path.latencyOutcome }}
      />
    );
  }

  const { input, tool, output } = result.guard;
  const requestId = input?.requestId || tool?.requestId || output?.requestId;
  return (
    <PathCard testCase={testCase} result={result} onCopyTrace={onCopyTrace} requestId={requestId}>
      <div className="poc-path-board">
        <Lane result={result} showTools={result.steps.some((step) => step.type === 'tool')} />
      </div>
    </PathCard>
  );
}
