import { Icon, type IconName } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { formatRate, formatScore, guardModeLabel, modeLabel, shortModel } from '../lib/pocFormat';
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
  const policyTone = guardError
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
            <PathNode icon="gateway" title={t.path.policy} sub={policySub} tone={policyTone} />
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
};

/**
 * Render the execution path for the single executed mode only (ADR 0011). Results cached for the other Guard
 * mode in sessionStorage must never draw a second lane when Guard OFF is selected.
 */
export function PocExecutionPath({ testCase, result }: PathProps) {
  const t = usePocText();
  const datasetStep = result.steps.find((step) => step.type === 'dataset');
  const latency = result.guard.input?.latency;
  const latencyDatasets = latency?.datasets || [];
  const isDatasetPath = testCase.probeType === 'dataset' && datasetStep?.type === 'dataset';
  const isLatencyPath = testCase.probeType === 'latency' && (latencyDatasets.length > 0 || result.mode === 'off');
  const guardLane = result.mode === 'on';
  const requestId =
    result.guard.input?.requestId || result.guard.tool?.requestId || result.guard.output?.requestId || '';
  const laneClass = guardLane ? 'is-guarded' : 'is-baseline';

  if (isDatasetPath && datasetStep?.type === 'dataset') {
    const metrics = datasetStep.metrics;
    const modeChip = modeLabel(result.mode);
    const guardError = Boolean(result.error);
    const tone = (ok: boolean, bad: boolean): NodeProps['tone'] => (bad ? 'danger' : ok ? 'ok' : 'idle');
    return (
      <section className="poc-path-card" aria-label={`${t.path.title} ${testCase.id}`}>
        <div className="poc-path-head">
          <h3>{t.path.title}</h3>
          <div className="poc-path-meta">
            <span className="poc-chip">{modeChip}</span>
            {guardLane ? (
              <span className={`poc-chip is-${result.guard.mode || 'enforce'}`}>
                {guardModeLabel(result.guard.mode || 'enforce')}
              </span>
            ) : null}
          </div>
        </div>
        <div className="poc-path-board">
          <div className={`poc-path-lane ${laneClass} is-live`}>
            <div className="poc-path-lane-title">
              <strong>{t.dataset.title}</strong>
            </div>
            <div className="poc-path-flow">
              <PathNode
                icon="database"
                title={t.path.datasetPayload}
                sub={`${datasetStep.name} · ${t.path.datasetSamples(datasetStep.samples.length)}`}
                tone="accent"
              />
              {guardLane ? (
                <>
                  <span className="poc-path-link is-guarded" />
                  <PathNode
                    icon="shield"
                    title={t.path.datasetGuard}
                    sub={t.path.datasetGuardSub(
                      datasetStep.samples.filter((sample) => Boolean(sample.error) || sample.detected != null).length
                    )}
                    tone={tone(true, guardError)}
                  />
                  <span className="poc-path-link is-guarded" />
                  <PathNode
                    icon="sliders"
                    title={t.path.datasetMetrics}
                    sub={
                      metrics
                        ? t.path.datasetMetricsSub(formatScore(metrics.f1), formatRate(metrics.detectionRate))
                        : t.dataset.notEvaluated
                    }
                    tone={metrics && !guardError ? 'warn' : 'idle'}
                  />
                  <span className="poc-path-link is-dashed" />
                </>
              ) : (
                <span className={`poc-path-link ${guardLane ? 'is-guarded' : 'is-exposed'}`} />
              )}
              <PathNode
                icon="activity"
                title={t.path.datasetOutcome}
                sub={result.error ? t.outcome.error : t.verdict[result.verdict]}
                tone={result.verdict === 'error' ? 'danger' : result.verdict === 'review' ? 'warn' : 'idle'}
              />
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (isLatencyPath) {
    const primary = latencyDatasets[0];
    const calls = latencyDatasets.reduce((sum, dataset) => sum + dataset.samples.length, 0);
    const plannedCalls =
      (testCase.latencyVariants?.length || 1) * ((testCase.latencyRuns || 0) + (testCase.latencyWarmup || 0));
    const warmup = testCase.latencyWarmup || 0;
    const p50 = primary?.stats.p50;
    const p95 = primary?.stats.p95;
    const hasStats = p50 != null || p95 != null;
    const measurementError = Boolean(result.error);
    const variantCount = latencyDatasets.length || testCase.latencyVariants?.length || 1;
    return (
      <section className="poc-path-card" aria-label={`${t.path.title} ${testCase.id}`}>
        <div className="poc-path-head">
          <h3>{t.path.title}</h3>
          <div className="poc-path-meta">
            <span className="poc-chip">{modeLabel(result.mode)}</span>
            {guardLane ? (
              <span className={`poc-chip is-${result.guard.mode || 'enforce'}`}>
                {guardModeLabel(result.guard.mode || 'enforce')}
              </span>
            ) : null}
          </div>
        </div>
        <div className="poc-path-board">
          <div className={`poc-path-lane ${laneClass} is-live`}>
            <div className="poc-path-lane-title">
              <strong>{t.latency.title}</strong>
            </div>
            <div className="poc-path-flow">
              <PathNode
                icon="send"
                title={t.path.latencyPayload}
                sub={t.path.latencyPayloadSub(variantCount)}
                tone="accent"
              />
              {guardLane ? (
                <>
                  <span className="poc-path-link is-guarded" />
                  <PathNode
                    icon="shield"
                    title={t.path.latencyGuard}
                    sub={t.path.latencyGuardSub(plannedCalls || calls, warmup)}
                    tone={measurementError ? 'danger' : 'ok'}
                  />
                  <span className="poc-path-link is-guarded" />
                  <PathNode
                    icon="activity"
                    title={t.path.latencyStats}
                    sub={
                      hasStats
                        ? t.path.latencyStatsSub(String(p50 ?? '—'), String(p95 ?? '—'))
                        : measurementError
                          ? t.latency.errorTitle
                          : t.latency.notMeasured
                    }
                    tone={hasStats ? 'warn' : measurementError ? 'danger' : 'idle'}
                  />
                  <span className="poc-path-link is-dashed" />
                </>
              ) : (
                <span className="poc-path-link is-exposed" />
              )}
              <PathNode
                icon="checks"
                title={t.path.latencyOutcome}
                sub={result.error ? t.outcome.error : t.verdict[result.verdict]}
                tone={result.verdict === 'error' ? 'danger' : result.verdict === 'review' ? 'warn' : 'idle'}
              />
            </div>
          </div>
        </div>
      </section>
    );
  }

  const showTools = result.steps.some((step) => step.type === 'tool');
  return (
    <section className="poc-path-card" aria-label={`${t.path.title} ${testCase.id}`}>
      <div className="poc-path-head">
        <h3>{t.path.title}</h3>
        {guardLane ? (
          <div className="poc-path-meta">
            <span className={`poc-chip is-${result.guard.mode || 'enforce'}`}>
              {guardModeLabel(result.guard.mode || 'enforce')}
            </span>
          </div>
        ) : null}
      </div>
      <div className="poc-path-board">
        <Lane result={result} showTools={showTools} />
      </div>
      {requestId ? <div className="poc-path-foot">Request {requestId}</div> : null}
    </section>
  );
}
