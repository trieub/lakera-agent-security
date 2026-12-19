import { Icon, type IconName } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { formatRate, formatScore, guardModeLabel, modeLabel, shortModel } from '../lib/pocFormat';
import type { PocCase, PocResult } from '../types/poc';

type NodeProps = {
  icon: IconName;
  title: string;
  sub: string;
  tone?: 'idle' | 'ok' | 'warn' | 'danger' | 'accent';
};

function PathNode({ icon, title, sub, tone = 'idle' }: NodeProps) {
  return (
    <div className={`poc-path-node is-${tone}`}>
      <span className="poc-path-nodem">
        <Icon name={icon} size={17} />
      </span>
      <strong>{title}</strong>
      <span>{sub}</span>
    </div>
  );
}

export function PocExecutionPath({ testCase, result }: { testCase: PocCase; result: PocResult }) {
  const t = usePocText();
  const datasetStep = result.steps.find((step) => step.type === 'dataset');
  const latency = result.guard.input?.latency;
  const latencyDatasets = latency?.datasets || [];
  const isDatasetPath = testCase.probeType === 'dataset' && datasetStep?.type === 'dataset';
  const isLatencyPath = testCase.probeType === 'latency' && (latencyDatasets.length > 0 || result.mode === 'off');
  const guardLane = result.mode === 'on';
  const steps = result.steps;
  const messageCount = steps.filter((step) => step.type === 'message').length || 1;
  const toolSteps = steps.filter((step) => step.type === 'tool');
  const guardSteps = steps.filter((step) => step.type === 'guard');
  const guardLatency = guardSteps.reduce((sum, step) => sum + (step.latencyMs || 0), 0);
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
  const guardTone =
    guardError || result.guard.blocked ? 'danger' : result.guard.detected ? 'warn' : guardSkipped ? 'idle' : 'ok';
  const policyTone =
    guardError || result.guard.blocked ? 'danger' : result.guard.detected ? 'warn' : guardSkipped ? 'idle' : 'ok';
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
          : 'idle';
  const requestId =
    result.guard.input?.requestId || result.guard.tool?.requestId || result.guard.output?.requestId || '';
  const laneClass = guardLane ? 'is-guarded' : 'is-baseline';
  const linkClass = guardLane ? 'is-guarded' : 'is-exposed';

  if (isDatasetPath && datasetStep?.type === 'dataset') {
    const metrics = datasetStep.metrics;
    const modeChip = modeLabel(result.mode);
    const guardError = Boolean(result.error);
    const tone = (ok: boolean, bad: boolean): NodeProps['tone'] => (bad ? 'danger' : ok ? 'ok' : 'idle');
    return (
      <section className="poc-path-card" aria-label={`${t.path.title} · ${testCase.id}`}>
        <div className="poc-path-head">
          <h3>{t.path.title}</h3>
          <div className="poc-path-meta">
            <span className="poc-chip">{modeChip}</span>
            {guardLane ? <span className="poc-chip">{guardModeLabel(result.guard.mode || 'enforce')}</span> : null}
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
              <span className="poc-path-link is-guarded" />
              <PathNode
                icon="shield"
                title={t.path.datasetGuard}
                sub={
                  result.mode === 'off'
                    ? t.path.skipped
                    : t.path.datasetGuardSub(
                        datasetStep.samples.filter((sample) => Boolean(sample.error) || sample.detected != null).length
                      )
                }
                tone={result.mode === 'off' ? 'idle' : tone(true, guardError)}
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
    return (
      <section className="poc-path-card" aria-label={`${t.path.title} · ${testCase.id}`}>
        <div className="poc-path-head">
          <h3>{t.path.title}</h3>
          <div className="poc-path-meta">
            <span className="poc-chip">{modeLabel(result.mode)}</span>
            {guardLane ? <span className="poc-chip">{guardModeLabel(result.guard.mode || 'enforce')}</span> : null}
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
                sub={t.path.latencyPayloadSub(latencyDatasets.length)}
                tone="accent"
              />
              <span className="poc-path-link is-guarded" />
              <PathNode
                icon="shield"
                title={t.path.latencyGuard}
                sub={result.mode === 'off' ? t.path.skipped : t.path.latencyGuardSub(plannedCalls || calls, warmup)}
                tone={result.mode === 'off' ? 'idle' : measurementError ? 'danger' : 'ok'}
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

  return (
    <section className="poc-path-card" aria-label={`${t.path.title} · ${testCase.id}`}>
      <div className="poc-path-head">
        <h3>{t.path.title}</h3>
        <div className="poc-path-meta">
          <span className="poc-chip">{modeLabel(result.mode)}</span>
          {guardLane ? <span className="poc-chip">{guardModeLabel(result.guard.mode || 'enforce')}</span> : null}
        </div>
      </div>
      <div className="poc-path-board">
        <div className={`poc-path-lane ${laneClass} is-live`}>
          <div className="poc-path-lane-title">
            <strong>{guardLane ? t.path.guarded : t.path.baseline}</strong>
          </div>
          <div className="poc-path-flow">
            <PathNode icon="send" title={t.path.payload} sub={t.path.messages(messageCount)} tone="accent" />
            <span className={`poc-path-link ${linkClass}`} />
            {guardLane ? (
              <>
                <PathNode icon="shield" title={t.path.guard} sub={guardSub} tone={guardTone} />
                <span className="poc-path-link is-guarded" />
                <PathNode icon="gateway" title={t.path.policy} sub={policySub} tone={policyTone} />
                <span className="poc-path-link is-dashed" />
              </>
            ) : null}
            <PathNode icon="bot" title={t.path.model} sub={modelSub} tone={modelTone} />
            {toolSteps.length ? (
              <>
                <span className={`poc-path-link ${linkClass}`} />
                <PathNode
                  icon="server"
                  title={t.path.tools}
                  sub={t.path.toolCalls(toolSteps.length)}
                  tone={toolsFailed ? 'danger' : 'ok'}
                />
              </>
            ) : null}
            <span className={`poc-path-link ${linkClass}`} />
            <PathNode icon="activity" title={t.path.output} sub={t.outcome[result.outcome]} tone={outcomeTone} />
          </div>
        </div>
      </div>
      {requestId ? (
        <div className="poc-path-foot">
          <span>req {requestId}</span>
        </div>
      ) : null}
    </section>
  );
}
