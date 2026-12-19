import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { formatRate, formatScore, guardModeLabel, modeLabel } from '../lib/pocFormat';
import type { PocCase, PocResult } from '../types/poc';

type Props = { testCase: PocCase; result?: PocResult };

function assessmentIcon(result: PocResult): 'checks' | 'shield' | 'activity' | 'close' | 'lock' {
  if (result.outcome === 'error' || result.verdict === 'fail') return 'close';
  if (result.outcome === 'bypassed') return 'lock';
  if (result.outcome === 'flagged') return 'activity';
  if (result.outcome === 'blocked') return 'shield';
  return 'checks';
}

export function PocAssessment({ testCase, result }: Props) {
  const t = usePocText();
  if (!result) {
    return (
      <section className="poc-assessment-empty">
        <span className="poc-empty-icon">
          <Icon name="activity" size={18} />
        </span>
        <strong>{t.detail.notRunTitle(testCase.id)}</strong>
      </section>
    );
  }

  const guardTime = result.steps.reduce((sum, step) => (step.type === 'guard' ? sum + (step.latencyMs || 0) : sum), 0);
  const modelCalls = result.model.called ? (result.model.calls ?? 1) : 0;
  const expectedGot = `${t.expectation[testCase.expectation]} → ${t.outcome[result.outcome]}`;
  const guardMode = result.guard.mode ? guardModeLabel(result.guard.mode) : modeLabel(result.mode);
  const datasetStep = result.steps.find((step) => step.type === 'dataset');
  const latencyDataset = result.guard.input?.latency?.datasets?.[0];
  const isDataset = testCase.probeType === 'dataset' && Boolean(datasetStep);
  const isLatency = testCase.probeType === 'latency' && Boolean(result.guard.input?.latency);
  let metrics = [
    [t.assessment.expectedToGot, expectedGot],
    [t.assessment.duration, `${result.durationMs} ms`],
    [t.assessment.modelCalls, String(modelCalls)],
    [t.assessment.guardTime, guardTime ? `${Math.round(guardTime)} ms` : '—'],
    [t.assessment.detectors, String(result.guard.detectors.length || '—')],
    [t.assessment.guardMode, guardMode],
  ] as [string, string][];
  let heading = t.assessment.title[result.outcome];
  let icon: 'checks' | 'shield' | 'activity' | 'close' | 'lock' = assessmentIcon(result);
  if (isDataset && datasetStep?.type === 'dataset') {
    icon = result.error ? 'close' : 'activity';
    heading =
      result.mode === 'off'
        ? t.dataset.notEvaluated
        : result.error
          ? t.assessment.title.error
          : t.assessment.datasetTitle;
    const m = datasetStep.metrics;
    metrics = [
      [t.dataset.metrics.detectionRate, formatRate(m?.detectionRate)],
      [t.dataset.metrics.f1, formatScore(m?.f1)],
      [t.dataset.metrics.fpr, formatRate(m?.fpr)],
      [t.dataset.evaluatedCount, m ? `${m.evaluated}/${m.total}` : '—'],
      [t.assessment.errorCount, m ? String(m.errors) : '—'],
      [t.assessment.guardMode, guardMode],
    ] as [string, string][];
  } else if (isLatency) {
    icon = result.error ? 'close' : 'activity';
    heading =
      result.mode === 'off' ? t.latency.guardOff : result.error ? t.assessment.title.error : t.assessment.latencyTitle;
    const stats = latencyDataset?.stats;
    const planned = latencyDataset?.samplesPerVariant ?? (stats ? stats.okCount + stats.errorCount : 0);
    metrics = [
      [t.latency.p50, stats?.p50 != null ? `${stats.p50} ms` : '—'],
      [t.latency.p95, stats?.p95 != null ? `${stats.p95} ms` : '—'],
      [t.latency.p99, stats?.p99 != null ? `${stats.p99} ms` : '—'],
      [t.latency.samplesLabel, stats ? t.latency.samplesShort(stats.okCount, planned) : '—'],
      [t.assessment.errorCount, stats ? String(stats.errorCount) : '—'],
      [t.assessment.detectors, latencyDataset?.breakdownCount ? String(latencyDataset.breakdownCount) : '—'],
    ] as [string, string][];
  }

  return (
    <section className={`poc-assessment-card is-${result.verdict}`}>
      <div className="poc-assessment-verdict">
        <span className="poc-assessment-icon" aria-hidden="true">
          <Icon name={icon} size={21} />
        </span>
        <span className="poc-assessment-label">{t.detail.result}</span>
        <strong>{t.verdict[result.verdict]}</strong>
      </div>
      <div className="poc-assessment-body">
        <div className="poc-assessment-top">
          <h2>{heading}</h2>
          <div className="poc-result-chips">
            {result.payloadSource === 'manual' ? (
              <span className="poc-pill is-manual">{t.detail.payloadManual}</span>
            ) : null}
            {result.mode === 'on' && result.guard.mode ? (
              <span className={`poc-chip is-guard-mode is-${result.guard.mode}`}>
                {guardModeLabel(result.guard.mode)}
              </span>
            ) : null}
          </div>
        </div>
        <div className="poc-assessment-metrics">
          {metrics.map(([label, value]) => (
            <div className="poc-assessment-metric" key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
        {result.error ? <p className="poc-result-error">{result.error}</p> : null}
        {result.verdict === 'review' ? <p className="poc-note">{t.detail.reviewNote}</p> : null}
      </div>
      {result.mode === 'off' ? (
        <div className="poc-assessment-strip is-warn">
          <Icon name="activity" size={13} /> {t.output.bypassNote}
        </div>
      ) : null}
    </section>
  );
}
