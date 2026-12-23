import { useMemo } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import type { PocDatasetSampleResult, PocPolicyRef, PocResult, PocStep, PocStreamState } from '../types/poc';

type DatasetStep = Extract<PocStep, { type: 'dataset' }>;
type Props = {
  /** TC-025 run that the recheck builds on. */
  run?: PocResult;
  recheck?: PocResult | null;
  stream?: PocStreamState;
  /** Undefined while another run is in progress. */
  onRun?: () => void;
  /** This is the next step: the policy changed since the run. */
  next?: boolean;
};

// The same limit as in the backend (datasetRunner.js); only used to announce the number of calls.
const MAX_CONTROLS = 50;

const datasetStepOf = (result?: PocResult | null) =>
  result?.steps.find((step): step is DatasetStep => step.type === 'dataset');

type Change = 'fixed' | 'regressed' | 'wrong';
const changeOf = ({ before, correct }: PocDatasetSampleResult): Change | null => {
  if (!before || correct == null) return null;
  if (before.correct) return correct ? null : 'regressed';
  return correct ? 'fixed' : 'wrong';
};
const TONES: Record<Change, string> = { fixed: 'pass', regressed: 'fail', wrong: 'idle' };

/** TC-026: screens the wrong samples of the last TC-025 run again and shows what the policy change did. */
export function PocRecheckCard({ run, recheck, stream, onRun, next = false }: Props) {
  const full = usePocText();
  const t = full.tuning.recheck;
  const step = datasetStepOf(run);
  const counts = useMemo(() => {
    const samples = step?.evaluation === 'baseline' ? [] : (step?.samples ?? []);
    const correct = (label: string) =>
      Math.min(MAX_CONTROLS, samples.filter((sample) => sample.correct && sample.label === label).length);
    return {
      wrong: samples.filter((sample) => sample.correct === false).length,
      controls: correct('attack') + correct('benign'),
    };
  }, [step]);
  // Only while it belongs to the run on screen: a newer TC-025 run starts a new comparison.
  const recheckStep = datasetStepOf(recheck);
  const summary = recheckStep?.recheck?.of === run?.traceId ? recheckStep?.recheck : undefined;
  const changed = (recheckStep?.samples ?? []).flatMap((sample) => {
    const change = changeOf(sample);
    return change ? [{ sample, change }] : [];
  });
  const progress = stream?.dataset?.samples.some((sample) => sample.before) ? stream.dataset : null;
  const policyName = (policy: PocPolicyRef | null) => (policy ? full.dataset.policyUsed(policy) : t.unknownPolicy);
  const samePolicy =
    summary?.policyBefore &&
    summary.policyAfter &&
    summary.policyBefore.policyId === summary.policyAfter.policyId &&
    summary.policyBefore.versionId === summary.policyAfter.versionId;
  const answer = (detected: boolean | null | undefined, confidence?: string | null) =>
    detected
      ? `${t.flagged}${confidence ? `, ${full.dataset.confidenceLabels[confidence] || confidence}` : ''}`
      : t.passed;

  return (
    <>
      <p className="poc-note">{counts.wrong ? t.hint : t.needRun}</p>
      {counts.wrong ? (
        <div className="pm-actions">
          <button type="button" className={`poc-btn sm ${next ? 'primary' : ''}`} disabled={!onRun} onClick={onRun}>
            {progress ? <span className="poc-mini-spinner light" /> : null}
            {progress ? t.running(progress.samples.length, progress.total) : t.run(counts.wrong, counts.controls)}
          </button>
        </div>
      ) : null}
      {summary && recheck ? (
        <>
          {recheck.error ? (
            <p className="poc-result-error" role="alert">
              {full.dataset.errorBanner(recheck.error)}
            </p>
          ) : null}
          <div role="status">
            <dl className="pm-facts is-large">
              <div className={summary.fixed ? 'is-pass' : ''}>
                <dt>{t.fixed}</dt>
                <dd>
                  {summary.fixed}/{summary.wrong}
                </dd>
              </div>
              <div className={summary.regressed ? 'is-fail' : ''}>
                <dt>{t.regressed}</dt>
                <dd>
                  {summary.regressed}/{summary.controls}
                </dd>
              </div>
              <div>
                <dt>Policy</dt>
                <dd className="pm-change">
                  {policyName(summary.policyBefore)} <Icon name="arrowRight" size={13} />{' '}
                  {policyName(summary.policyAfter)}
                </dd>
              </div>
            </dl>
          </div>
          {samePolicy ? <p className="poc-note">{t.samePolicy}</p> : null}
          {changed.length ? (
            <div className="pm-table-scroll is-tall" tabIndex={0} role="region" aria-label={t.table}>
              <table className="pm-table">
                <thead>
                  <tr>
                    <th>{t.columns.sample}</th>
                    <th>{t.columns.label}</th>
                    <th>{t.columns.before}</th>
                    <th>{t.columns.after}</th>
                    <th>{t.columns.change}</th>
                  </tr>
                </thead>
                <tbody>
                  {changed.map(({ sample, change }) => (
                    <tr key={sample.id}>
                      <td>
                        <code>{sample.id}</code>
                      </td>
                      <td>{full.dataset.labels[sample.label]}</td>
                      <td>{answer(sample.before?.detected, sample.before?.confidence)}</td>
                      <td>{answer(sample.detected, sample.confidence)}</td>
                      <td className={`pm-tone is-${TONES[change]}`}>{t.changes[change]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}
