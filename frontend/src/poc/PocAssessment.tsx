import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { formatRate, formatScore, guardModeLabel, isBypass, modeLabel, verdictLabel } from '../lib/pocFormat';
import type { PocCase, PocResult, PocStep } from '../types/poc';

type Props = { testCase: PocCase; result?: PocResult; busy?: boolean };

function assessmentIcon(result: PocResult): 'checks' | 'shield' | 'activity' | 'close' | 'lock' {
  if (result.outcome === 'error' || result.verdict === 'fail' || isBypass(result)) return 'close';
  if (result.outcome === 'bypassed') return 'lock';
  if (result.outcome === 'flagged') return 'activity';
  if (result.outcome === 'blocked') return 'shield';
  return 'checks';
}

export function PocAssessment({ testCase, result, busy = false }: Props) {
  const t = usePocText();
  if (busy) {
    return (
      <section className="poc-assessment-empty is-scanning" role="status">
        <span className="poc-empty-icon">
          <span className="poc-mini-spinner" />
        </span>
        <strong>{t.detail.running}</strong>
      </section>
    );
  }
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

  const guardSteps = result.steps.filter((step): step is Extract<PocStep, { type: 'guard' }> => step.type === 'guard');
  const guardLatencies = guardSteps
    .map((step) => step.latencyMs)
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  const guardMedian = guardLatencies.length
    ? guardLatencies.length % 2
      ? guardLatencies[(guardLatencies.length - 1) / 2]
      : Math.round((guardLatencies[guardLatencies.length / 2 - 1] + guardLatencies[guardLatencies.length / 2]) / 2)
    : null;
  const guardFromLakera = guardSteps.length > 0 && guardSteps.every((step) => step.latencySource === 'lakera');
  const modelCalls = result.model.called ? (result.model.calls ?? 1) : 0;
  // The run's own expectation: a manual prompt on a clean sample (TC-004) expects `allow`.
  const expectedGot = `${t.assessment.expected[result.expectation ?? testCase.expectation]} → ${t.outcome[result.outcome]}`;
  const guardMode = result.guard.mode ? guardModeLabel(result.guard.mode) : modeLabel(result.mode);
  const datasetStep = result.steps.find((step) => step.type === 'dataset');
  const latencyDataset = result.guard.input?.latency?.datasets?.[0];
  const isDataset = testCase.probeType === 'dataset' && Boolean(datasetStep);
  const isLatency = testCase.probeType === 'latency' && Boolean(result.guard.input?.latency);
  let metrics = [
    [t.assessment.expectedToGot, expectedGot],
    [t.assessment.duration, `${result.durationMs} ms`],
    [t.assessment.modelCalls, String(modelCalls)],
    [
      guardFromLakera ? t.assessment.guardTimeLakera : t.assessment.guardTimeRoundTrip,
      guardMedian == null ? '—' : `${guardMedian} ms`,
    ],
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
        <strong>{verdictLabel(result, t)}</strong>
      </div>
      <div className="poc-assessment-body">
        <div className="poc-assessment-top">
          <h2>{heading}</h2>
          <div className="poc-result-chips">
            {result.payloadSource === 'manual' ? (
              <span className="poc-pill is-manual">{t.detail.payloadManual}</span>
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
      </div>
    </section>
  );
}
