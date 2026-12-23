import type { ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { formatRate, formatScore, verdictLabel } from '../lib/pocFormat';
import type { PocCase, PocDatasetMetrics, PocResult, PocStep, PocStreamState, PocTargetCheck } from '../types/poc';

type Props = {
  testCase: PocCase;
  result?: PocResult;
  stream?: PocStreamState;
  busy?: boolean;
  /** TC-025: continues the shown run after a Guard error. */
  onResume?: () => void;
  /** TC-025: the thresholds of TC-026 for the wrong samples of this run. */
  onOpenTuning?: () => void;
};

type Row = {
  key: string;
  label: string;
  note?: string;
  value: number | null;
  text: string;
  /** End of the ruler, in the unit of `value`. */
  scale: number;
  targetText?: string;
  check?: PocTargetCheck;
  /** Without a target the value is shown for information only. */
  reference?: boolean;
};

const STATUS_ICONS = { met: 'check', missed: 'close', insufficient: 'activity' } as const;

/** One measured value on a ruler with its target. The faint part is what the samples cannot rule out yet. */
function Ruler({ row }: { row: Row }) {
  const t = usePocText();
  const { check, value, scale } = row;
  const percent = (amount: number) => Math.min(100, Math.max(0, (amount / scale) * 100));
  const reach = (amount: number) => `translateX(${(percent(amount) - 100).toFixed(2)}%)`;
  const status = check?.status;
  const bound = check?.bound;
  return (
    <li className={`pm-ruler ${status ? `is-${status}` : ''}`}>
      <span className="pm-ruler-label">
        {row.label}
        {row.note ? <small>{row.note}</small> : null}
      </span>
      <span className="pm-ruler-track" aria-hidden="true">
        <span>
          {/* Up to the worst value that is still possible: beyond the bar, or its last part when lower is worse. */}
          {bound != null && value != null && bound > value ? (
            <i className="is-faint" style={{ transform: reach(bound) }} />
          ) : null}
          <i
            className={bound != null && value != null && bound < value ? 'is-soft' : ''}
            style={{ transform: reach(value ?? 0) }}
          />
          {bound != null && value != null && bound < value ? <i style={{ transform: reach(bound) }} /> : null}
        </span>
        {check ? <i className="pm-ruler-target" style={{ left: `${percent(check.target)}%` }} /> : null}
      </span>
      <strong className="pm-ruler-value">{row.text}</strong>
      <span className="pm-ruler-status">
        {status ? (
          <b>
            <Icon name={STATUS_ICONS[status]} size={12} /> {t.dataset.targetStatus[status]}
          </b>
        ) : null}
        {row.targetText ?? (row.reference ? t.latency.referenceOnly : null)}
      </span>
    </li>
  );
}

function datasetRows(metrics: PocDatasetMetrics, checks: PocTargetCheck[], t: ReturnType<typeof usePocText>): Row[] {
  const { tp, fn, fp, tn, detectionRate, fpr, f1 } = metrics;
  const attack = tp + fn;
  const benign = fp + tn;
  const find = (key: string) => checks.find((check) => check.key === key);
  const rows: Row[] = [];
  const add = (row: Omit<Row, 'check' | 'targetText'>) => {
    const check = find(row.key);
    rows.push({ ...row, check, targetText: check && t.dataset.targetValues[row.key] });
  };
  if (attack) {
    add({
      key: 'detectionRate',
      label: t.dataset.metrics.detectionRate,
      note: t.dataset.ofAttack(tp, attack),
      value: detectionRate,
      text: formatRate(detectionRate),
      scale: 1,
    });
  }
  if (benign) {
    const check = find('fpr');
    add({
      key: 'fpr',
      label: t.dataset.metrics.fpr,
      note: t.dataset.ofBenign(fp, benign),
      value: fpr,
      text: formatRate(fpr),
      // A target of 1% would not be visible on a ruler up to 100%.
      scale: Math.min(1, Math.max(0.05, (fpr ?? 0) * 1.25, (check?.bound ?? 0) * 1.25)),
    });
  }
  if (attack && benign) {
    add({ key: 'f1', label: t.dataset.metrics.f1, value: f1, text: formatScore(f1), scale: 1 });
  }
  return rows;
}

/** Result of TC-025 and TC-027: the verdict and every measured value beside its target, also while the case runs. */
export function PocMeasureResult({ testCase, result, stream, busy = false, onResume, onOpenTuning }: Props) {
  const t = usePocText();
  const isDataset = testCase.probeType === 'dataset';
  // The previous result is not shown under the progress of the next run.
  const shown = busy ? undefined : result;
  const step = shown?.steps.find((item): item is Extract<PocStep, { type: 'dataset' }> => item.type === 'dataset');
  const live = busy ? stream : undefined;
  // A recheck (TC-026) streams a hand-picked subset: its rates are not a result of the dataset.
  const recheck = Boolean(live?.dataset?.samples.some((sample) => sample.before));

  const datasets = live?.latency?.datasets ?? shown?.guard.input?.latency?.datasets ?? [];
  const checks = step?.checks ?? shown?.guard.input?.latency?.checks ?? [];
  const metrics = recheck ? null : (live?.dataset?.metrics ?? step?.metrics ?? null);
  const latencyScale =
    Math.max(1, ...datasets.flatMap(({ stats, targetMs }) => [stats.p95 ?? 0, targetMs ?? 0])) * 1.15;
  const rows: Row[] = isDataset
    ? metrics
      ? datasetRows(metrics, checks, t)
      : []
    : datasets.map(({ id, name, stats, scored, targetMs }) => {
        const check = checks.find(({ key }) => key === id);
        return {
          key: id,
          label: t.latency.shortName(name),
          value: stats.p95,
          text: stats.p95 == null ? '—' : `${stats.p95} ms`,
          scale: latencyScale,
          check,
          targetText: check && targetMs ? `≤ ${targetMs} ms` : undefined,
          reference: !busy && !scored,
        };
      });

  const done = live?.dataset?.samples.length ?? live?.latency?.done ?? 0;
  const total = live?.dataset?.total ?? live?.latency?.total ?? 0;
  const progress = total ? Math.min(1, done / total) : 0;
  const progressText = !total
    ? t.detail.running
    : recheck
      ? t.tuning.recheck.running(done, total)
      : isDataset
        ? t.dataset.streaming(done, total)
        : t.latency.streaming(done, total);

  const sum = (key: 'okCount' | 'errorCount') => datasets.reduce((amount, { stats }) => amount + stats[key], 0);
  const planned = datasets.reduce((amount, { samplesPerVariant = 0 }) => amount + samplesPerVariant, 0);
  const errors = isDataset ? (metrics?.errors ?? 0) : sum('errorCount');
  const facts: [string, ReactNode][] = [];
  if (isDataset && metrics && !busy) facts.push([t.dataset.evaluatedCount, `${metrics.evaluated}/${metrics.total}`]);
  if (!isDataset && datasets.length && !busy) facts.push([t.latency.samplesLabel, `${sum('okCount')}/${planned}`]);
  if (errors) facts.push([t.assessment.errorCount, errors]);
  if (step?.evaluation && metrics) {
    facts.push([t.dataset.evaluation.label, t.dataset.evaluation.names[step.evaluation]]);
    if (step.policy) facts.push(['Policy', t.dataset.policyUsed(step.policy)]);
  }
  const detectors = datasets[0]?.breakdownCount;
  if (!isDataset && detectors && !busy) facts.push([t.assessment.detectors, detectors]);

  const off = shown?.mode === 'off';
  const wrong = metrics ? metrics.fn + metrics.fp : 0;
  const unclear = checks.some(({ status }) => status === 'insufficient');
  const heading = isDataset ? (live?.dataset?.name ?? step?.name ?? t.dataset.title) : t.latency.resultTitle;
  return (
    <section
      className={`poc-assessment-card pm-result is-${busy ? 'running' : (shown?.verdict ?? 'idle')}`}
      aria-label={t.detail.result}
    >
      <div className="poc-assessment-verdict" key={busy ? 'running' : shown?.startedAt}>
        <strong>{busy ? `${Math.round(progress * 100)}%` : shown ? verdictLabel(shown, t) : ''}</strong>
        {busy ? (
          <>
            <span role="status">{progressText}</span>
            <div
              className="pm-progress"
              role="progressbar"
              aria-label={progressText}
              aria-valuemin={0}
              aria-valuemax={total || 1}
              aria-valuenow={done}
            >
              <i style={{ transform: `scaleX(${progress})` }} />
            </div>
          </>
        ) : null}
      </div>
      <div className="poc-assessment-body">
        <h2 className="pm-title">{heading}</h2>
        {rows.length ? (
          <ul className="pm-rulers">
            {rows.map((row) => (
              <Ruler key={row.key} row={row} />
            ))}
          </ul>
        ) : off ? (
          <p className="poc-note">{isDataset ? t.dataset.notEvaluated : t.latency.guardOff}</p>
        ) : null}
        {unclear ? <p className="poc-note">{isDataset ? t.dataset.targetHint : t.latency.targetHint}</p> : null}
        {shown?.error ? (
          <p className="poc-result-error" role="alert">
            {isDataset ? t.dataset.errorBanner(shown.error) : t.latency.errorBanner(shown.error)}
          </p>
        ) : null}
        {facts.length ? (
          <div className="pm-result-foot">
            <dl className="pm-facts">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {onResume && shown?.error ? (
              <button type="button" className="poc-btn sm" onClick={onResume}>
                <Icon name="refresh" size={12} /> {t.dataset.resume}
              </button>
            ) : onOpenTuning && wrong && !busy ? (
              <button type="button" className="poc-btn sm" onClick={onOpenTuning}>
                <Icon name="sliders" size={13} /> {t.dataset.goTuning(wrong)}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
