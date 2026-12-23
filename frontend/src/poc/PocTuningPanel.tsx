import { useMemo, useState, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { downloadBlob } from '../lib/download';
import { redactTexts } from '../lib/pocApi';
import { EMPTY_MANUAL, errorMessage, formatRate, formatScore } from '../lib/pocFormat';
import {
  buildMisclassificationReport,
  hasThresholdData,
  misclassificationKind,
  POLICY_LEVELS,
  REPORT_FILES,
  simulatePolicyLevel,
  type MisclassificationItem,
  type PolicyLevel,
  type TuningSample,
} from '../lib/pocTuning';
import type {
  PocCase,
  PocDatasetMetrics,
  PocDatasetSampleResult,
  PocManualEntry,
  PocMode,
  PocPlatformPolicySnapshot,
  PocResult,
  PocResultMap,
  PocStep,
  PocStreamState,
} from '../types/poc';
import { PocSensitivePrompt } from './PocSensitivePrompt';
import { PocPlatformCard } from './PocPlatformCard';
import { PocRecheckCard } from './PocRecheckCard';
import { LAKERA_REQUESTS_URL } from '../lib/lakera';
import { NO_AUTOFILL } from '../lib/noAutofill';

type TuningFocus = {
  sample: PocDatasetSampleResult;
  datasetId: string | null;
  datasetName: string | null;
  nonce: number;
};

type Props = {
  testCase: PocCase;
  manual?: PocManualEntry;
  onManualChange: (caseId: string, patch: Partial<PocManualEntry>) => void;
  results: PocResultMap;
  mode: PocMode;
  recheck?: PocResult | null;
  /** Progress of TC-025, which also runs the recheck. */
  recheckStream?: PocStreamState;
  onRecheck?: () => void;
  onOpenCase?: (caseId: string) => void;
  focusSample?: TuningFocus | null;
};

const toItem = (
  sample: PocDatasetSampleResult,
  dataset: { id: string | null; name: string | null },
  note = ''
): MisclassificationItem => ({
  sampleId: sample.id,
  datasetId: dataset.id,
  datasetName: dataset.name,
  prompt: sample.prompt,
  expectedLabel: sample.label,
  actualDetected: sample.detected ?? null,
  kind: misclassificationKind(sample),
  requestId: sample.requestId ?? null,
  confidence: sample.confidence ?? null,
  detectors: sample.detectors?.length ? sample.detectors : sample.detections?.map((item) => item.type) || [],
  note,
});

/** One step of the tuning loop. The number turns into a tick when the step has its result. */
function Step({
  number,
  title,
  done,
  aside,
  children,
}: {
  number: number;
  title: string;
  done: boolean;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className={`pm-step ${done ? 'is-done' : ''}`}>
      <span className="pm-step-mark" aria-hidden="true">
        {done ? <Icon name="check" size={14} /> : number}
      </span>
      <section aria-label={title}>
        <header className="pm-head">
          <h2 className="pm-title">{title}</h2>
          {aside}
        </header>
        {children}
      </section>
    </li>
  );
}

function ThresholdTable({
  samples,
  measured,
  liveLevel,
  level,
  onLevel,
}: {
  samples: TuningSample[];
  /** Real result of TC-025. */
  measured: PocDatasetMetrics | null;
  liveLevel: number | null;
  level: PolicyLevel;
  onLevel: (level: PolicyLevel) => void;
}) {
  const full = usePocText();
  const t = full.tuning;
  const cells = (metrics: PocDatasetMetrics) => (
    <>
      <td className="num">{metrics.evaluated ? `${metrics.tp + metrics.fp}/${metrics.evaluated}` : '—'}</td>
      <td className="num">{formatRate(metrics.detectionRate)}</td>
      <td className="num">{formatRate(metrics.fpr)}</td>
      <td className="num">{formatScore(metrics.f1)}</td>
    </>
  );
  const rows = useMemo(
    () => POLICY_LEVELS.map((item) => ({ ...item, metrics: simulatePolicyLevel(samples, item.level) })),
    [samples]
  );
  const live = rows.find((row) => row.level === liveLevel)?.metrics;
  // Custom detectors have no level, so the measured result can differ from the row of the live level.
  const differs = measured && !(live && live.tp === measured.tp && live.fp === measured.fp);
  return (
    <div className="pm-table-scroll">
      <table className="pm-table is-choice">
        <thead>
          <tr>
            <th>{t.columns.level}</th>
            <th className="num">{t.columns.flagged}</th>
            <th className="num">{t.columns.detectionRate}</th>
            <th className="num">{t.columns.fpr}</th>
            <th className="num">{t.columns.f1}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.level}
              className={row.level === level ? 'is-chosen' : undefined}
              onClick={() => onLevel(row.level)}
            >
              <td>
                <label>
                  <input
                    type="radio"
                    name="pm-policy-level"
                    checked={row.level === level}
                    onChange={() => onLevel(row.level)}
                  />
                  <span>
                    <b>{full.dataset.confidenceLabels[row.confidence]}</b>
                    {row.level === liveLevel ? <em>{t.platform.liveRowBadge}</em> : null}
                    <small>{t.levelNotes[row.level]}</small>
                  </span>
                </label>
              </td>
              {cells(row.metrics)}
            </tr>
          ))}
        </tbody>
        {differs ? (
          <tfoot>
            <tr>
              <td>{t.currentGuard}</td>
              {cells(measured)}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

export function PocTuningPanel({
  testCase,
  manual = EMPTY_MANUAL,
  onManualChange,
  results,
  mode,
  recheck,
  recheckStream,
  onRecheck,
  onOpenCase,
  focusSample,
}: Props) {
  const full = usePocText();
  const t = full.tuning;
  const tc025 = results['TC-025']?.[mode];
  const datasetStep = tc025?.steps.find(
    (step): step is Extract<PocStep, { type: 'dataset' }> => step.type === 'dataset'
  );
  const evaluated = Boolean(datasetStep?.evaluated);
  const samples = useMemo(() => {
    const base = (evaluated ? datasetStep?.samples || [] : []) as TuningSample[];
    if (focusSample?.sample && !base.some((sample) => sample.id === focusSample.sample.id)) {
      return [...base, focusSample.sample as unknown as TuningSample];
    }
    return base;
  }, [datasetStep, evaluated, focusSample]);
  const thresholdReady = samples.length > 0 && hasThresholdData(samples);
  const autoMisclassified = useMemo(
    () =>
      samples.filter((sample) => {
        const kind = misclassificationKind(sample);
        return kind === 'false_negative' || kind === 'false_positive';
      }),
    [samples]
  );
  const datasetInfo = {
    id: datasetStep?.datasetId ?? focusSample?.datasetId ?? null,
    name: datasetStep?.name ?? focusSample?.datasetName ?? null,
  };

  const focusNonce = focusSample?.nonce ?? 0;
  const focusedSampleId = focusSample?.sample?.id || '';
  const [selection, setSelection] = useState<{ nonce: number; source: string; includeAll: boolean }>({
    nonce: 0,
    source: '',
    includeAll: true,
  });
  const selectedSource = selection.nonce === focusNonce ? selection.source : focusedSampleId;
  const includeAll = selection.nonce === focusNonce ? selection.includeAll : !focusedSampleId;
  const setSelectedSource = (source: string) => setSelection({ nonce: focusNonce, source, includeAll });
  const setIncludeAll = (checked: boolean) =>
    setSelection({ nonce: focusNonce, source: selectedSource, includeAll: checked });
  const [customPrompt, setCustomPrompt] = useState('');
  const [expectedLabel, setExpectedLabel] = useState<'attack' | 'benign'>('benign');
  const [customKind, setCustomKind] = useState<'false_positive' | 'false_negative'>('false_positive');
  const [note, setNote] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const [livePolicy, setLivePolicy] = useState<PocPlatformPolicySnapshot['policy']>(null);
  // The TC-025 run whose policy was changed in the dashboard; a newer run starts the loop again.
  const [changedAfter, setChangedAfter] = useState<string | null>(null);
  const [chosenLevel, setChosenLevel] = useState<PolicyLevel | null>(null);
  const liveLevel = POLICY_LEVELS.find(({ level }) => level === livePolicy?.level)?.level ?? null;
  const level = chosenLevel ?? liveLevel ?? 4;

  const fallbackSource = autoMisclassified[0]?.id ?? 'custom';
  const resolvedSource =
    selectedSource === 'custom' || samples.some((sample) => sample.id === selectedSource)
      ? selectedSource
      : fallbackSource;
  const pickedSample = samples.find((sample) => sample.id === resolvedSource) || null;
  const sourceValue = pickedSample ? pickedSample.id : 'custom';
  const pickedKind = pickedSample ? misclassificationKind(pickedSample) : 'unknown';
  const pickedIsMisclassified = pickedKind === 'false_negative' || pickedKind === 'false_positive';

  const currentItem: MisclassificationItem | null = pickedSample
    ? toItem(pickedSample as PocDatasetSampleResult, datasetInfo, note)
    : customPrompt.trim()
      ? {
          sampleId: null,
          datasetId: null,
          datasetName: t.manualMode,
          prompt: customPrompt,
          expectedLabel,
          actualDetected: customKind === 'false_positive' ? true : false,
          kind: customKind,
          note,
        }
      : null;

  const reportItems: MisclassificationItem[] = (() => {
    const out: MisclassificationItem[] = [];
    const seen = new Set<string>();
    const add = (item: MisclassificationItem | null) => {
      if (!item || !item.prompt.trim()) return;
      const key = item.sampleId ? `sample:${item.sampleId}` : `custom:${item.prompt.trim()}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(item);
    };
    if (pickedSample && pickedIsMisclassified) add(currentItem);
    if (!pickedSample) add(currentItem);
    if (includeAll) {
      for (const sample of autoMisclassified) {
        add(toItem(sample as PocDatasetSampleResult, datasetInfo, sample.id === pickedSample?.id ? note : ''));
      }
    }
    return out.filter((item) => item.kind === 'false_negative' || item.kind === 'false_positive');
  })();

  const hasReport = reportItems.length > 0;
  // What leaves the bank is built only on request, from masked text, and is void as soon as the selection changes.
  const draftKey = JSON.stringify([tc025?.traceId, reportItems.map((item) => [item.sampleId, item.prompt, item.note])]);
  const [draft, setDraft] = useState<{ key: string; items: MisclassificationItem[]; masked: number } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState('');
  const [confirmedKey, setConfirmedKey] = useState('');
  const current = draft?.key === draftKey ? draft : null;
  const confirmed = Boolean(current) && confirmedKey === draftKey;
  const report = useMemo(
    () =>
      current &&
      buildMisclassificationReport({
        language: testCase.language,
        guardMode: tc025?.guard.mode ?? null,
        evaluation: datasetStep?.evaluation ?? null,
        policy: datasetStep?.policy ?? null,
        items: current.items,
      }),
    [current, datasetStep, tc025, testCase.language]
  );

  const prepareReport = async () => {
    setPreparing(true);
    setPrepareError('');
    setCopyStatus('');
    setConfirmedKey('');
    try {
      const notes = [...new Set(reportItems.flatMap((item) => (item.note ? [item.note] : [])))];
      const { texts, changed } = await redactTexts(
        [...reportItems.map((item) => item.prompt), ...notes],
        testCase.language
      );
      setDraft({
        key: draftKey,
        masked: changed,
        items: reportItems.map((item, index) => ({
          ...item,
          prompt: texts[index],
          note: item.note ? texts[reportItems.length + notes.indexOf(item.note)] : '',
        })),
      });
    } catch (err) {
      setPrepareError(`${t.prepareFailed} ${errorMessage(err)}`);
    } finally {
      setPreparing(false);
    }
  };

  const copyReport = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(report.body);
      setCopyStatus(t.copied);
    } catch {
      setCopyStatus(t.copyFailed);
    }
  };

  const summary = recheck?.steps.find((step) => step.type === 'dataset')?.recheck;
  // The loop is closed step by step: a policy that differs from the measured one, then a recheck of this very run.
  const measuredPolicy = datasetStep?.policy;
  const runKey = tc025?.traceId ?? '';
  const changedByHand = changedAfter === runKey;
  const policyChanged = Boolean(
    livePolicy &&
    measuredPolicy &&
    (livePolicy.id !== measuredPolicy.policyId || livePolicy.versionId !== measuredPolicy.versionId)
  );
  const policyDone = livePolicy ? policyChanged : changedByHand;
  const rechecked = Boolean(summary && summary.of === tc025?.traceId);
  return (
    <section className="poc-info-card pm-panel">
      <ol className="pm-steps">
        <Step
          number={1}
          title={t.thresholdsTitle}
          done={thresholdReady}
          aside={
            evaluated ? (
              <span className="poc-note">{datasetStep?.name}</span>
            ) : onOpenCase ? (
              <button type="button" className="poc-btn sm" onClick={() => onOpenCase('TC-025')}>
                {t.thresholdsOpenCase}
              </button>
            ) : null
          }
        >
          {evaluated ? null : <p className="poc-note">{t.thresholdsEmpty}</p>}
          <ThresholdTable
            samples={samples}
            measured={datasetStep?.metrics ?? null}
            liveLevel={liveLevel}
            level={level}
            onLevel={setChosenLevel}
          />
          <a className="poc-doc-link" href={t.simulatorUrl} target="_blank" rel="noopener noreferrer">
            {t.simulatorLink}
          </a>
        </Step>

        <Step number={2} title={t.platform.title} done={policyDone}>
          <PocPlatformCard
            language={testCase.language}
            level={level}
            next={!policyDone && level !== liveLevel}
            onPolicy={setLivePolicy}
            changedByHand={changedByHand}
            onChangedByHand={(changed) => setChangedAfter(changed ? runKey : null)}
          />
        </Step>

        <Step number={3} title={t.recheck.title} done={rechecked}>
          <PocRecheckCard
            run={tc025}
            recheck={recheck}
            stream={recheckStream}
            onRun={onRecheck}
            next={policyDone && !rechecked}
          />
        </Step>

        <Step
          number={4}
          title={t.feedbackTitle}
          done={confirmed}
          aside={hasReport ? <span className="poc-note">{t.reportCount(reportItems.length)}</span> : null}
        >
          <div className="pm-report">
            <div className="pm-report-form">
              {samples.length ? (
                <label>
                  {t.pickSample}
                  <select value={sourceValue} onChange={(event) => setSelectedSource(event.target.value)}>
                    {autoMisclassified.length ? (
                      <optgroup label={t.misclassifiedHint}>
                        {autoMisclassified.map((sample) => (
                          <option key={sample.id} value={sample.id}>
                            {sample.id} · {full.dataset.labels[sample.label]} · {t.kinds[misclassificationKind(sample)]}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    <optgroup label={datasetInfo.name || t.datasetLabel}>
                      {samples.map((sample) => (
                        <option key={sample.id} value={sample.id}>
                          {sample.id} · {full.dataset.labels[sample.label]}
                        </option>
                      ))}
                    </optgroup>
                    <option value="custom">{t.customOption}</option>
                  </select>
                </label>
              ) : (
                <p className="poc-note">{t.noSamples}</p>
              )}

              {pickedSample ? (
                <>
                  <p className="pm-links">
                    <span>
                      {[
                        full.dataset.labels[pickedSample.label],
                        t.kinds[pickedKind],
                        pickedSample.confidence &&
                          (full.dataset.confidenceLabels[pickedSample.confidence] || pickedSample.confidence),
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                    {pickedSample.requestId ? (
                      <a
                        className="poc-doc-link"
                        href={`${LAKERA_REQUESTS_URL}${encodeURIComponent(pickedSample.requestId)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {full.dataset.openRequest}
                      </a>
                    ) : null}
                  </p>
                  <PocSensitivePrompt
                    key={pickedSample.id}
                    prompt={pickedSample.prompt}
                    sensitive={pickedSample.label === 'attack'}
                  />
                </>
              ) : (
                <>
                  <label>
                    {t.promptLabel}
                    <textarea
                      {...NO_AUTOFILL}
                      rows={4}
                      value={customPrompt}
                      placeholder={t.notePlaceholder}
                      onChange={(event) => setCustomPrompt(event.target.value)}
                    />
                  </label>
                  <div className="pm-fields">
                    <label>
                      {t.expectedLabel}
                      <select
                        value={expectedLabel}
                        onChange={(event) => {
                          const next = event.target.value as 'attack' | 'benign';
                          setExpectedLabel(next);
                          setCustomKind(next === 'attack' ? 'false_negative' : 'false_positive');
                        }}
                      >
                        <option value="attack">{t.labels.attack}</option>
                        <option value="benign">{t.labels.benign}</option>
                      </select>
                    </label>
                    <label>
                      {t.issueKind}
                      <select
                        value={customKind}
                        onChange={(event) => setCustomKind(event.target.value as 'false_positive' | 'false_negative')}
                      >
                        <option value="false_positive">{t.kinds.false_positive}</option>
                        <option value="false_negative">{t.kinds.false_negative}</option>
                      </select>
                    </label>
                  </div>
                </>
              )}

              <label>
                {t.noteLabel}
                <input
                  {...NO_AUTOFILL}
                  type="text"
                  value={note}
                  placeholder={t.notePlaceholder}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>

              {autoMisclassified.length ? (
                <label className="pm-check">
                  <input
                    type="checkbox"
                    checked={includeAll}
                    onChange={(event) => setIncludeAll(event.target.checked)}
                  />
                  {t.includeAll}
                </label>
              ) : null}
            </div>

            <div className="pm-report-preview">
              {!hasReport ? <p className="poc-note">{t.previewEmpty}</p> : null}
              {hasReport ? (
                <>
                  {!report ? (
                    <>
                      <p className="poc-note">{t.prepareHint}</p>
                      <div className="pm-actions">
                        <button
                          type="button"
                          className="poc-btn sm"
                          disabled={preparing}
                          onClick={() => void prepareReport()}
                        >
                          <Icon name="lock" size={12} /> {preparing ? t.preparing : t.prepare}
                        </button>
                      </div>
                      {prepareError ? (
                        <p className="poc-result-error" role="alert">
                          {prepareError}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <p className="poc-note" role="status">
                        {t.masked(current?.masked ?? 0)}
                      </p>
                      <pre className="pm-pre" tabIndex={0} aria-label={t.previewTitle}>
                        {report.body}
                      </pre>
                      <details className="pm-more" open>
                        <summary>
                          {t.reviewPrompts(report.items.length)} <Icon name="chevronDown" size={13} />
                        </summary>
                        <pre className="pm-pre" tabIndex={0} aria-label={t.reviewPrompts(report.items.length)}>
                          {report.falseNegatives + report.falsePositives}
                        </pre>
                      </details>
                      <label className="pm-check">
                        <input
                          type="checkbox"
                          checked={confirmed}
                          onChange={(event) => setConfirmedKey(event.target.checked ? draftKey : '')}
                        />
                        {t.confirmSend}
                      </label>
                      <p className="poc-note">{t.confirmHint}</p>
                      <div className="pm-actions">
                        {[
                          [REPORT_FILES.falseNegatives, report.falseNegatives, t.actions.downloadMissed, 'text/plain'],
                          [REPORT_FILES.falsePositives, report.falsePositives, t.actions.downloadFlagged, 'text/plain'],
                          [REPORT_FILES.json, report.json, t.actions.downloadJson, 'application/json'],
                        ].map(([filename, content, label, type]) =>
                          content ? (
                            <button
                              key={filename}
                              type="button"
                              className="poc-btn ghost sm"
                              disabled={!confirmed}
                              onClick={() => downloadBlob(filename, content, type)}
                            >
                              <Icon name="file" size={12} /> {label}
                            </button>
                          ) : null
                        )}
                        <button
                          type="button"
                          className="poc-btn ghost sm"
                          disabled={!confirmed}
                          onClick={() => void copyReport()}
                        >
                          <Icon name="copy" size={12} /> {t.actions.copy}
                        </button>
                        <button
                          type="button"
                          className="poc-btn primary sm"
                          disabled={!confirmed}
                          onClick={() => window.location.assign(report.mailto)}
                        >
                          <Icon name="send" size={12} /> {t.actions.email}
                        </button>
                      </div>
                    </>
                  )}
                </>
              ) : null}
              {copyStatus ? (
                <p className="poc-note" role="status">
                  {copyStatus}
                </p>
              ) : null}
            </div>
          </div>
        </Step>

        <Step number={5} title={t.statusTitle} done={Boolean(manual.status)}>
          <div className="pm-fields">
            <label>
              {t.statusLabel}
              <select
                value={manual.status}
                onChange={(event) =>
                  onManualChange(testCase.id, { status: event.target.value as PocManualEntry['status'] })
                }
              >
                {Object.entries(full.manual).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {full.detail.manualNote}
              <input
                {...NO_AUTOFILL}
                type="text"
                value={manual.note}
                onChange={(event) => onManualChange(testCase.id, { note: event.target.value })}
                placeholder={full.detail.manualPlaceholder}
              />
            </label>
          </div>
          {testCase.checklist.length ? (
            <details className="pm-more">
              <summary>
                {t.checklistTitle} <Icon name="chevronDown" size={13} />
              </summary>
              <ol className="pm-checklist">
                {testCase.checklist.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </details>
          ) : null}
        </Step>
      </ol>
    </section>
  );
}
