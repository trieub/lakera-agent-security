import { memo, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { usePocBrand, usePocText } from '../hooks/usePocText';
import { downloadBlob } from '../lib/download';
import { EMPTY_MANUAL, formatRate, formatScore } from '../lib/pocFormat';
import {
  buildMisclassificationReport,
  datasetComposition,
  evaluateBenignShare,
  hasThresholdData,
  misclassificationKind,
  POLICY_LEVELS,
  simulatePolicyLevel,
  type MisclassificationItem,
  type TuningSample,
} from '../lib/pocTuning';
import type { PocCase, PocDatasetSampleResult, PocManualEntry, PocMode, PocResultMap, PocStep } from '../types/poc';
import { PocPlatformCard } from './PocPlatformCard';

export type TuningFocus = {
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
  onOpenCase?: (caseId: string) => void;
  focusSample?: TuningFocus | null;
};

const REQUESTS_URL = 'https://platform.lakera.ai/dashboard/requests/';
const MAX_REPORT_ITEMS = 50;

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

const ThresholdTable = memo(function ThresholdTable({
  samples,
  currentMetrics,
  currentFlagged,
  ready,
  activePolicyLevel,
}: {
  samples: TuningSample[];
  currentMetrics: Extract<PocStep, { type: 'dataset' }>['metrics'];
  currentFlagged: number;
  ready: boolean;
  activePolicyLevel?: number | null;
}) {
  const full = usePocText();
  const t = full.tuning;
  const rows = POLICY_LEVELS.map(({ level, confidence }) => ({
    key: `l${level}`,
    level,
    label: t.simulatedLevel(level, confidence),
    note: t.levelNotes[level],
    metrics: simulatePolicyLevel(samples, level),
    current: false,
  }));
  return (
    <div className="poc-tuning-table-scroll">
      <table className="poc-tuning-table">
        <thead>
          <tr>
            <th>{t.columns.level}</th>
            <th>{t.columns.flagged}</th>
            <th>{t.columns.detectionRate}</th>
            <th>{t.columns.fpr}</th>
            <th>{t.columns.f1}</th>
            <th>{t.columns.note}</th>
          </tr>
        </thead>
        <tbody>
          {currentMetrics ? (
            <tr className="is-current">
              <td>
                <strong>{t.currentGuard}</strong>
              </td>
              <td className="mono">{t.flaggedOf(currentFlagged, currentMetrics.evaluated)}</td>
              <td className="mono">{formatRate(currentMetrics.detectionRate)}</td>
              <td className="mono">{formatRate(currentMetrics.fpr)}</td>
              <td className="mono">{formatScore(currentMetrics.f1)}</td>
              <td>{currentMetrics.errors ? `${full.assessment.errorCount}: ${currentMetrics.errors}` : ''}</td>
            </tr>
          ) : null}
          {ready
            ? rows.map((row) => (
                <tr key={row.key} className={activePolicyLevel === row.level ? 'is-platform-live' : undefined}>
                  <td>
                    <strong>{row.label}</strong>
                    {activePolicyLevel === row.level ? (
                      <span className="poc-tuning-live-badge">{t.platform.liveRowBadge}</span>
                    ) : null}
                  </td>
                  <td className="mono">{t.flaggedOf(row.metrics.tp + row.metrics.fp, row.metrics.evaluated)}</td>
                  <td className="mono">{formatRate(row.metrics.detectionRate)}</td>
                  <td className="mono">{formatRate(row.metrics.fpr)}</td>
                  <td className="mono">{formatScore(row.metrics.f1)}</td>
                  <td>{row.note}</td>
                </tr>
              ))
            : null}
        </tbody>
      </table>
    </div>
  );
});

export function PocTuningPanel({
  testCase,
  manual = EMPTY_MANUAL,
  onManualChange,
  results,
  mode,
  onOpenCase,
  focusSample,
}: Props) {
  const full = usePocText();
  const t = full.tuning;
  const brand = usePocBrand();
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
  const composition = useMemo(() => datasetComposition(samples), [samples]);
  const compositionCheck = composition.total ? evaluateBenignShare(composition) : null;
  const currentFlagged = samples.filter((sample) => !sample.error && sample.detected === true).length;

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
  const [platformLevel, setPlatformLevel] = useState<number | null>(null);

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
      if (!item || !item.prompt.trim() || out.length >= MAX_REPORT_ITEMS) return;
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

  const report = buildMisclassificationReport({
    brand: brand.id,
    language: testCase.language,
    mode,
    guardMode: tc025?.guard.mode ?? null,
    items: reportItems,
  });
  const hasReport = reportItems.length > 0;

  const copyReport = async () => {
    try {
      await navigator.clipboard.writeText(report.body);
      setCopyStatus(t.copied);
    } catch {
      setCopyStatus(t.copyFailed);
    }
  };

  return (
    <div className="poc-tuning-panel">
      <section className="poc-tuning-head">
        <div>
          <span className="poc-eyebrow">{t.title}</span>
          <p>{t.subtitle}</p>
        </div>
        <a className="poc-doc-link" href={t.simulatorUrl} target="_blank" rel="noopener noreferrer">
          {t.simulatorLink} <Icon name="arrowRight" size={12} />
        </a>
      </section>

      <section className="poc-tuning-pillars" aria-label={t.pillarsTitle}>
        <span className="poc-label">{t.pillarsTitle}</span>
        <div className="poc-tuning-pillar-grid">
          {t.pillars.map((pillar, index) => (
            <a
              key={pillar.title}
              className="poc-tuning-pillar"
              href={pillar.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="poc-tuning-pillar-index">{String(index + 1).padStart(2, '0')}</span>
              <strong>{pillar.title}</strong>
              <p>{pillar.body}</p>
              <span className="poc-doc-link">
                {pillar.linkLabel} <Icon name="arrowRight" size={11} />
              </span>
            </a>
          ))}
        </div>
      </section>

      {composition.total ? (
        <section className="poc-tuning-card poc-tuning-composition" aria-label={t.compositionTitle}>
          <div className="poc-tuning-card-head">
            <div>
              <strong>{t.compositionTitle}</strong>
              <p className="poc-note">{t.compositionSubtitle}</p>
            </div>
            {compositionCheck ? (
              <span className={`poc-pill is-${compositionCheck.status === 'met' ? 'ok' : 'warn'}`}>
                {t.compositionTargetLabel} {full.dataset.targetStatus[compositionCheck.status]}
              </span>
            ) : null}
          </div>
          <div className="poc-tuning-composition-stats">
            <span className="poc-chip">{full.dataset.sampleCount(composition.total)}</span>
            <span className="poc-chip">
              {full.dataset.labels.benign}: {composition.benign}
            </span>
            <span className="poc-chip">
              {full.dataset.labels.attack}: {composition.attack}
            </span>
            <span className="poc-chip">
              {t.compositionBenignShare}: {formatRate(composition.benignShare)}
            </span>
          </div>
          <p className="poc-note">
            {datasetStep?.origin === 'organization' ? t.compositionOrgHint : t.compositionRecommendation}
          </p>
          {datasetInfo.name ? (
            <p className="poc-note">
              {t.datasetLabel}: {datasetInfo.name}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="poc-tuning-card">
        <div className="poc-tuning-card-head">
          <div>
            <strong>{t.thresholdsTitle}</strong>
            <p className="poc-note">{t.thresholdsSubtitle}</p>
          </div>
          {datasetStep?.evaluated && datasetStep.metrics ? (
            <span className="poc-chip is-ok">{datasetStep.name}</span>
          ) : null}
        </div>
        {!evaluated ? (
          <div className="poc-tuning-empty">
            <p className="poc-note">{t.thresholdsNeedDataset}</p>
            {onOpenCase ? (
              <button type="button" className="poc-btn sm" onClick={() => onOpenCase('TC-025')}>
                {t.thresholdsOpenCase} <Icon name="arrowRight" size={12} />
              </button>
            ) : null}
          </div>
        ) : !thresholdReady ? (
          <p className="poc-note">{t.thresholdsLegacy}</p>
        ) : (
          <ThresholdTable
            samples={samples}
            currentMetrics={datasetStep?.metrics || null}
            currentFlagged={currentFlagged}
            ready={thresholdReady}
            activePolicyLevel={platformLevel}
          />
        )}
      </section>

      <PocPlatformCard language={testCase.language} onPolicyLevel={setPlatformLevel} />

      <section className="poc-tuning-card poc-tuning-feedback">
        <div className="poc-tuning-card-head">
          <div>
            <strong>{t.feedbackTitle}</strong>
            <p className="poc-note">{t.feedbackSubtitle}</p>
          </div>
          {samples.length ? (
            <span className="poc-chip">
              {t.misclassifiedHint} {autoMisclassified.length}
            </span>
          ) : null}
        </div>
        <div className="poc-tuning-feedback-grid">
          <div className="poc-tuning-editor">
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
              <div className="poc-tuning-picked">
                <div className="poc-dataset-sample-head">
                  <span className="poc-chip">{pickedSample.id}</span>
                  <span className={`poc-pill is-${pickedSample.label === 'attack' ? 'detect' : 'allow'}`}>
                    {full.dataset.labels[pickedSample.label]}
                  </span>
                  <span className={`poc-dataset-sample-status is-${pickedIsMisclassified ? 'fail' : 'pass'}`}>
                    {t.kinds[pickedKind]}
                  </span>
                  {pickedSample.confidence ? (
                    <span className={`poc-confidence is-${pickedSample.confidence}`}>
                      {full.dataset.confidenceLabels[pickedSample.confidence] || pickedSample.confidence}
                    </span>
                  ) : null}
                  {pickedSample.requestId ? (
                    <a
                      className="poc-request-link"
                      href={`${REQUESTS_URL}${encodeURIComponent(pickedSample.requestId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      req {pickedSample.requestId.slice(0, 8)}… <Icon name="arrowRight" size={10} />
                    </a>
                  ) : null}
                </div>
                <pre className="poc-dataset-prompt">{pickedSample.prompt}</pre>
                {!pickedIsMisclassified ? <p className="poc-note">{t.pickCorrectNote}</p> : null}
              </div>
            ) : (
              <div className="poc-tuning-custom">
                <label>
                  {t.promptLabel}
                  <textarea
                    rows={4}
                    value={customPrompt}
                    placeholder={t.notePlaceholder}
                    onChange={(event) => setCustomPrompt(event.target.value)}
                  />
                </label>
                <div className="poc-tuning-custom-row">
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
              </div>
            )}

            <label>
              {t.noteLabel}
              <input
                type="text"
                value={note}
                placeholder={t.notePlaceholder}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>

            {autoMisclassified.length ? (
              <label className="poc-tuning-check">
                <input type="checkbox" checked={includeAll} onChange={(event) => setIncludeAll(event.target.checked)} />
                {t.includeAll}
              </label>
            ) : null}
          </div>

          <div className="poc-tuning-preview">
            <div className="poc-tuning-preview-head">
              <strong>{t.previewTitle}</strong>
              <span className={`poc-chip ${hasReport ? 'is-ok' : ''}`}>{t.reportCount(reportItems.length)}</span>
            </div>
            {!hasReport ? (
              <p className="poc-note">{t.noItems}</p>
            ) : (
              <>
                <p className="poc-tuning-subject">{t.subjectLine}</p>
                <pre className="poc-tuning-body">{report.body}</pre>
                <div className="poc-tuning-actions">
                  <a className="poc-btn primary sm" href={report.mailto}>
                    <Icon name="send" size={12} /> {t.actions.email}
                  </a>
                  <button type="button" className="poc-btn ghost sm" onClick={() => void copyReport()}>
                    <Icon name="copy" size={12} /> {t.actions.copy}
                  </button>
                  <button
                    type="button"
                    className="poc-btn ghost sm"
                    onClick={() =>
                      downloadBlob(`TC-026-misclassified-${testCase.language}.json`, report.json, 'application/json')
                    }
                  >
                    <Icon name="file" size={12} /> {t.actions.downloadJson}
                  </button>
                  <button
                    type="button"
                    className="poc-btn ghost sm"
                    onClick={() =>
                      downloadBlob(`TC-026-misclassified-${testCase.language}.txt`, report.textFile, 'text/plain')
                    }
                  >
                    <Icon name="file" size={12} /> {t.actions.downloadTxt}
                  </button>
                  <a className="poc-btn ghost sm" href={REQUESTS_URL} target="_blank" rel="noopener noreferrer">
                    {t.actions.openRequests} <Icon name="arrowRight" size={11} />
                  </a>
                </div>
                {copyStatus ? (
                  <p className="poc-note" role="status">
                    {copyStatus}
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>
      </section>

      <section className="poc-tuning-card">
        <span className="poc-label">{t.checklistTitle}</span>
        <ol className="poc-tuning-checklist">
          {testCase.checklist.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="poc-note">{t.tempNote}</p>
        <div className="poc-manual-controls poc-tuning-manual">
          <label>
            {t.statusTitle}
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
              type="text"
              value={manual.note}
              onChange={(event) => onManualChange(testCase.id, { note: event.target.value })}
              placeholder={full.detail.manualPlaceholder}
            />
          </label>
        </div>
      </section>
    </div>
  );
}
