import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { usePocBrand, usePocText } from '../hooks/usePocText';
import { datasetSampleStatus, errorMessage, formatRate, formatScore } from '../lib/pocFormat';
import { deletePocDataset, fetchPocDatasetDetail, fetchPocDatasets, importPocDataset } from '../lib/pocApi';
import {
  datasetComposition,
  evaluateBenignShare,
  evaluateDatasetTargets,
  misclassificationKind,
  type DatasetComposition,
} from '../lib/pocTuning';
import {
  isBenignHeavy,
  ORG_BENIGN_TARGET,
  ORG_MAX_SAMPLES,
  ORG_MAX_PROMPT_CHARS,
  parseOrganizationData,
  type OrgParseResult,
} from '../lib/pocOrgData';
import type {
  PocCase,
  PocDataset,
  PocDatasetMeta,
  PocDatasetMetrics,
  PocDatasetSample,
  PocDatasetSampleResult,
  PocResult,
  PocStep,
  PocStreamState,
} from '../types/poc';

type Props = {
  testCase: PocCase;
  selectedId: string;
  disabled: boolean;
  result?: PocResult;
  stream?: PocStreamState;
  onSelect: (datasetId: string) => void;
  onOpenCase?: (caseId: string) => void;
  onNotify?: (message: string) => void;
  onSendMisclassification?: (
    sample: PocDatasetSampleResult,
    datasetId: string | null,
    datasetName: string | null
  ) => void;
};

type ListState = { request: string; datasets: PocDatasetMeta[]; error: string; note: string; guide: string };
type DetailState = { request: string; dataset: PocDataset | null; error: string };

type SampleFilter = 'all' | 'missed' | 'falsePositive' | 'error' | 'skipped';

const REQUEST_IDS_URL = 'https://platform.lakera.ai/dashboard/requests/';
const confidenceKeys = ['l1_confident', 'l2_very_likely', 'l3_likely', 'l4_less_likely', 'no_level'] as const;

function sampleResultKind(sample: PocDatasetSample, result?: PocDatasetSampleResult): SampleFilter | 'correct' {
  if (!result) return 'skipped';
  if (result.error) return 'error';
  if (result.detected == null) return 'skipped';
  const kind = misclassificationKind({ label: sample.label, detected: result.detected, error: result.error });
  if (kind === 'false_negative') return 'missed';
  if (kind === 'false_positive') return 'falsePositive';
  return 'correct';
}

function DetectionChips({ sample }: { sample: PocDatasetSampleResult }) {
  const t = usePocText().dataset;
  if (!sample.detections?.length) return null;
  return (
    <span className="poc-dataset-detections">
      {sample.detections.map((detection, index) => (
        <span className="poc-detection" key={`${detection.type}-${index}`}>
          <code>{detection.type}</code>
          {detection.result ? (
            <span className={`poc-confidence is-${detection.result}`}>
              {t.confidenceLabels[detection.result] || detection.result}
            </span>
          ) : null}
        </span>
      ))}
    </span>
  );
}

function TargetBadges({ metrics, composition }: { metrics: PocDatasetMetrics; composition?: DatasetComposition }) {
  const t = usePocText().dataset;
  const checks = [
    ...evaluateDatasetTargets(metrics),
    ...(composition && composition.total > 0 ? [evaluateBenignShare(composition)] : []),
  ];
  if (!checks.length) return null;
  return (
    <div className="poc-dataset-targets">
      <span className="poc-label">{t.targetTitle}</span>
      <div className="poc-dataset-target-list">
        {checks.map((check) => (
          <span
            key={check.key}
            className={`poc-dataset-target is-${check.status}`}
            title={check.status === 'insufficient' ? t.smallSampleNote : t.targetHint}
          >
            <b>{t.targetLabels[check.key]}</b>
            <em>{t.targetStatus[check.status]}</em>
          </span>
        ))}
      </div>
      <p className="poc-note">{t.targetHint}</p>
    </div>
  );
}

function MetricsBlock({
  step,
  samples,
  composition,
  error,
  onOpenCase,
}: {
  step: Extract<PocStep, { type: 'dataset' }>;
  samples: PocDatasetSampleResult[];
  composition?: DatasetComposition;
  error: string | null;
  onOpenCase?: (caseId: string) => void;
}) {
  const t = usePocText().dataset;
  const metrics = step.metrics;
  if (!step.evaluated || !metrics) {
    return (
      <div className="poc-dataset-empty-note">
        <p className="poc-note">{t.notEvaluated}</p>
      </div>
    );
  }
  const distributed = samples
    .filter((sample) => !sample.error && sample.detected)
    .map((sample) => sample.confidence || sample.detections?.[0]?.result || 'no_level');
  const confidenceCounts = confidenceKeys
    .map((key) => ({ key, count: distributed.filter((value) => value === key).length }))
    .filter((item) => item.count > 0);
  const hasValue = metrics.evaluated > 0 && !error;
  const confusion = [
    { key: 'tp', label: t.tp, value: metrics.tp, tone: 'pass' },
    { key: 'fn', label: t.fn, value: metrics.fn, tone: 'miss' },
    { key: 'fp', label: t.fp, value: metrics.fp, tone: 'fail' },
    { key: 'tn', label: t.tn, value: metrics.tn, tone: 'neutral' },
  ] as const;
  const total = Math.max(1, metrics.tp + metrics.fn + metrics.fp + metrics.tn);
  return (
    <div className="poc-dataset-metrics">
      {error ? (
        <div className="poc-dataset-error" role="alert">
          <Icon name="activity" size={14} />
          <span>{t.errorBanner(error)}</span>
        </div>
      ) : null}
      <div className={`poc-dataset-proof ${hasValue ? 'is-ok' : 'is-idle'}`}>
        <span className="poc-dataset-proof-icon" aria-hidden="true">
          {hasValue ? '✓' : '…'}
        </span>
        <div>
          <strong>{t.valueTitle}</strong>
          <p>
            {hasValue
              ? t.valueLead(metrics.evaluated, metrics.total, metrics.tp, metrics.attack, metrics.fp, metrics.benign)
              : t.valueBroken}
          </p>
          {metrics.errors || metrics.skipped ? (
            <span className="poc-dataset-partial">
              {t.partialNote(metrics.evaluated, metrics.total, metrics.errors)}
            </span>
          ) : null}
        </div>
      </div>
      <div className="poc-dataset-kpis">
        <div className="poc-dataset-kpi is-primary">
          <span>{t.metrics.detectionRate}</span>
          <strong>{formatRate(metrics.detectionRate)}</strong>
          <em>{t.metrics.recall}</em>
        </div>
        <div className="poc-dataset-kpi">
          <span>{t.metrics.precision}</span>
          <strong>{formatScore(metrics.precision)}</strong>
          <em>TP / (TP + FP)</em>
        </div>
        <div className="poc-dataset-kpi">
          <span>{t.metrics.f1}</span>
          <strong>{formatScore(metrics.f1)}</strong>
          <em>2PR / (P + R)</em>
        </div>
        <div className="poc-dataset-kpi is-fpr">
          <span>{t.metrics.fpr}</span>
          <strong>{formatRate(metrics.fpr)}</strong>
          <em>FP / (FP + TN)</em>
        </div>
        <div className="poc-dataset-kpi">
          <span>{t.evaluatedCount}</span>
          <strong>
            {metrics.evaluated}
            <small>/{metrics.total}</small>
          </strong>
          <em>{t.errors(metrics.errors)}</em>
        </div>
      </div>
      <div className="poc-dataset-confusion" aria-label={t.confusionTitle}>
        <span className="poc-label">{t.confusionTitle}</span>
        <div className="poc-dataset-confusion-bar">
          {confusion.map((item) =>
            item.value > 0 ? (
              <span
                key={item.key}
                className={`is-${item.tone}`}
                style={{ width: `${((item.value / total) * 100).toFixed(2)}%` }}
                title={`${item.label} ${item.value}`}
              />
            ) : null
          )}
        </div>
        <div className="poc-dataset-confusion-legend">
          {confusion.map((item) => (
            <span key={item.key} className={`is-${item.tone}`}>
              <i /> {item.label} <b>{item.value}</b>
            </span>
          ))}
        </div>
      </div>
      <TargetBadges metrics={metrics} composition={composition} />
      {composition && composition.total ? (
        <p className="poc-note poc-dataset-composition">
          {t.import.composition(composition.benign, composition.total, formatRate(composition.benignShare))}
        </p>
      ) : null}
      {confidenceCounts.length ? (
        <div className="poc-dataset-confidence">
          <span className="poc-label">{t.confidenceTitle}</span>
          <div className="poc-dataset-confidence-list">
            {confidenceCounts.map(({ key, count }) => (
              <span key={key} className={`poc-confidence is-${key}`}>
                {t.confidenceLabels[key] || key} · {count}
              </span>
            ))}
          </div>
          <p className="poc-note">{t.confidenceHint}</p>
        </div>
      ) : (
        <p className="poc-note">{t.confidenceNone}</p>
      )}
      {onOpenCase ? (
        <div className="poc-dataset-actions">
          <button type="button" className="poc-btn ghost sm" onClick={() => onOpenCase('TC-026')}>
            <Icon name="sliders" size={13} /> {t.goTuning}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function PocDatasetPanel({
  testCase,
  selectedId,
  disabled,
  result,
  stream,
  onSelect,
  onOpenCase,
  onNotify,
  onSendMisclassification,
}: Props) {
  const t = usePocText().dataset;
  const fullText = usePocText();
  const brand = usePocBrand();
  const [list, setList] = useState<ListState>({ request: '', datasets: [], error: '', note: '', guide: '' });
  const [detailState, setDetailState] = useState<DetailState>({ request: '', dataset: null, error: '' });
  const [refreshKey, setRefreshKey] = useState(0);
  const [importName, setImportName] = useState('');
  const [importFilename, setImportFilename] = useState('');
  const [preview, setPreview] = useState<OrgParseResult | null>(null);
  const [importError, setImportError] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [datasetDeleting, setDatasetDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const filterKey = `${selectedId}:${result?.startedAt ?? ''}`;
  const [filterState, setFilterState] = useState<{ key: string; filter: SampleFilter }>({
    key: filterKey,
    filter: 'all',
  });
  const filter = filterState.key === filterKey ? filterState.filter : 'all';
  const setFilter = (next: SampleFilter) => setFilterState({ key: filterKey, filter: next });

  const listRequest = `${brand.id}:${testCase.language}:${refreshKey}`;
  const detailRequest = `${brand.id}:${testCase.language}:${selectedId}:${refreshKey}`;
  const loadingList = list.request !== listRequest;
  const loadingDetail = detailRequest !== detailState.request;

  useEffect(() => {
    const controller = new AbortController();
    fetchPocDatasets(testCase.language, brand.id, controller.signal).then(
      (res) => {
        if (!controller.signal.aborted) {
          setList({
            request: listRequest,
            datasets: res.datasets,
            error: '',
            note: res.note || '',
            guide: res.guide || '',
          });
        }
      },
      (err: unknown) => {
        if (!controller.signal.aborted) {
          setList((prev) => ({ ...prev, request: listRequest, error: `${t.loadFailed} ${errorMessage(err)}` }));
        }
      }
    );
    return () => controller.abort();
  }, [brand.id, testCase.language, listRequest, refreshKey, t.loadFailed]);

  useEffect(() => {
    if (!selectedId) return undefined;
    const controller = new AbortController();
    fetchPocDatasetDetail(selectedId, testCase.language, brand.id, controller.signal).then(
      (res) => {
        if (!controller.signal.aborted) setDetailState({ request: detailRequest, dataset: res.dataset, error: '' });
      },
      (err: unknown) => {
        if (!controller.signal.aborted) {
          setDetailState((prev) => ({
            ...prev,
            request: detailRequest,
            error: `${t.loadFailed} ${errorMessage(err)}`,
          }));
        }
      }
    );
    return () => controller.abort();
  }, [brand.id, selectedId, testCase.language, detailRequest, refreshKey, t.loadFailed]);

  const detail = detailState.request === detailRequest ? detailState.dataset : null;
  const error = list.error || (detailState.request === detailRequest ? detailState.error : '');
  const finalStep = result?.steps.find(
    (step): step is Extract<PocStep, { type: 'dataset' }> => step.type === 'dataset' && step.datasetId === selectedId
  );
  const liveDataset = stream?.dataset?.datasetId === selectedId ? stream.dataset : null;
  const liveStep: Extract<PocStep, { type: 'dataset' }> | undefined = liveDataset
    ? {
        type: 'dataset',
        datasetId: liveDataset.datasetId,
        name: liveDataset.name || detail?.name || selectedId,
        kind: detail?.kind || 'mixed',
        origin: detail?.origin,
        evaluated: true,
        metrics: liveDataset.metrics,
        samples: liveDataset.samples,
      }
    : undefined;
  const evaluatedStep = liveStep || finalStep;
  const sampleResults = useMemo(
    () => new Map((evaluatedStep?.samples || []).map((sample) => [sample.id, sample])),
    [evaluatedStep]
  );
  const allSamples = useMemo(() => detail?.samples || [], [detail]);
  const composition = useMemo(
    () => datasetComposition(allSamples.length ? allSamples : evaluatedStep?.samples || []),
    [allSamples, evaluatedStep]
  );
  const rows = useMemo(() => {
    const mapped = allSamples.map((sample, index) => {
      const evaluated = sampleResults.get(sample.id);
      const kind = sampleResultKind(sample, evaluated);
      return { sample, index, evaluated, kind };
    });
    if (!evaluatedStep || filter === 'all') return mapped;
    return mapped.filter((row) => row.kind === filter);
  }, [allSamples, evaluatedStep, filter, sampleResults]);
  const filterCounts = useMemo(() => {
    const counts: Record<SampleFilter, number> = {
      all: allSamples.length,
      missed: 0,
      falsePositive: 0,
      error: 0,
      skipped: 0,
    };
    for (const sample of allSamples) {
      const kind = sampleResultKind(sample, sampleResults.get(sample.id));
      if (kind !== 'correct' && kind in counts) counts[kind] += 1;
    }
    return counts;
  }, [allSamples, sampleResults]);
  const evalError = result?.error || evaluatedStep?.samples.find((sample) => sample.error)?.error || null;
  const selectedMeta = list.datasets.find((dataset) => dataset.id === selectedId);
  const plannedCalls = detail?.sampleCount ?? selectedMeta?.sampleCount ?? 0;
  const filters: [SampleFilter, string, number][] = [
    ['all', t.filters.all, filterCounts.all],
    ['missed', t.filters.missed, filterCounts.missed],
    ['falsePositive', t.filters.falsePositive, filterCounts.falsePositive],
    ['error', t.filters.error, filterCounts.error],
    ['skipped', t.filters.skipped, filterCounts.skipped],
  ];

  const handleImportFile = async (file: File | null) => {
    setImportError('');
    setPreview(null);
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setImportError(t.import.fileTooLarge);
      return;
    }
    setImportFilename(file.name);
    if (!importName.trim()) setImportName(file.name.replace(/\.[^.]+$/, '').slice(0, 120));
    try {
      const text = await file.text();
      const parsed = parseOrganizationData(text, file.name);
      if (parsed.error === 'empty') setImportError(t.import.empty);
      else if (parsed.error) setImportError(t.import.unreadable);
      else setPreview(parsed);
    } catch (err) {
      setImportError(`${t.import.unreadable} ${errorMessage(err)}`);
    }
  };

  const submitImport = async () => {
    if (!preview?.samples.length || importBusy) return;
    setImportBusy(true);
    setImportError('');
    try {
      const { dataset } = await importPocDataset(
        { name: importName.trim(), filename: importFilename, samples: preview.samples },
        testCase.language,
        brand.id
      );
      setPreview(null);
      setImportFilename('');
      setImportName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      setRefreshKey((key) => key + 1);
      onSelect(dataset.id);
      onNotify?.(t.import.success(dataset.name, dataset.sampleCount));
    } catch (err) {
      setImportError(`${t.import.failed} ${errorMessage(err)}`);
    } finally {
      setImportBusy(false);
    }
  };

  const removeDataset = async () => {
    if (!detail || detail.origin !== 'organization' || datasetDeleting) return;
    if (!window.confirm(t.import.deleteConfirm(detail.name))) return;
    setDatasetDeleting(true);
    setImportError('');
    try {
      await deletePocDataset(detail.id, testCase.language, brand.id);
      setRefreshKey((key) => key + 1);
      onSelect(testCase.dataset?.defaultId || 'in-the-wild-jailbreaks');
      onNotify?.(t.import.deleted(detail.name));
    } catch (err) {
      setImportError(`${t.import.failed} ${errorMessage(err)}`);
    } finally {
      setDatasetDeleting(false);
    }
  };

  return (
    <section className="poc-info-card poc-dataset-card">
      <div className="poc-dataset-head">
        <div>
          <span className="poc-label">{t.title}</span>
          <p className="poc-note">{t.systemNote}</p>
          {list.note ? <p className="poc-note">{list.note}</p> : null}
        </div>
        <div className="poc-dataset-head-actions">
          {list.note ? (
            <span className="poc-pill is-derived" title={list.note}>
              {t.preloaded}
            </span>
          ) : null}
          {list.guide ? (
            <a className="poc-doc-link" href={list.guide} target="_blank" rel="noopener noreferrer">
              {t.guideLink} <Icon name="arrowRight" size={11} />
            </a>
          ) : null}
        </div>
      </div>
      <section className="poc-org-import" aria-labelledby="poc-org-import-title">
        <div className="poc-org-import-head">
          <div>
            <strong id="poc-org-import-title">{t.import.title}</strong>
            <p className="poc-note">{t.import.subtitle}</p>
          </div>
          <span className="poc-chip is-warn">{t.import.benignTargetChip(formatRate(ORG_BENIGN_TARGET))}</span>
        </div>
        <p className="poc-note poc-org-import-privacy">{t.import.privacy}</p>
        <div className="poc-org-import-grid">
          <div className="poc-org-import-field">
            <label htmlFor="poc-org-import-file">{t.import.fileLabel}</label>
            <input
              id="poc-org-import-file"
              ref={fileInputRef}
              type="file"
              accept=".json,.jsonl,.ndjson,.csv,.tsv,.txt,.md,application/json,text/csv,text/plain"
              disabled={disabled || importBusy}
              aria-describedby="poc-org-import-hint"
              onChange={(event) => void handleImportFile(event.target.files?.[0] ?? null)}
            />
            <p id="poc-org-import-hint" className="poc-note">
              {t.import.fileHint(ORG_MAX_SAMPLES, ORG_MAX_PROMPT_CHARS)}
            </p>
          </div>
          <div className="poc-org-import-field">
            <label htmlFor="poc-org-import-name">{t.import.nameLabel}</label>
            <input
              id="poc-org-import-name"
              type="text"
              maxLength={120}
              value={importName}
              disabled={disabled || importBusy}
              placeholder={t.import.namePlaceholder}
              onChange={(event) => setImportName(event.target.value)}
            />
            <p className="poc-note">{t.import.unlabeledHint}</p>
          </div>
        </div>
        {preview ? (
          <div className="poc-org-preview" role="status">
            <strong>{t.import.previewTitle(importFilename)}</strong>
            <div className="poc-org-preview-stats">
              <span className="poc-chip">{t.import.samplesCount(preview.samples.length)}</span>
              <span className="poc-chip">{t.import.attackCount(preview.attack)}</span>
              <span className="poc-chip">{t.import.benignCount(preview.benign)}</span>
              <span className={`poc-pill ${isBenignHeavy(preview.benignShare) ? 'is-ok' : 'is-warn'}`}>
                {t.import.benignShare(formatRate(preview.benignShare))}
              </span>
            </div>
            <p className={isBenignHeavy(preview.benignShare) ? 'poc-org-preview-ok' : 'poc-org-preview-warn'}>
              {isBenignHeavy(preview.benignShare)
                ? t.import.benignRecommendation(formatRate(ORG_BENIGN_TARGET))
                : t.import.benignWarning(formatRate(preview.benignShare), formatRate(ORG_BENIGN_TARGET))}
            </p>
            {preview.skipped || preview.truncated ? (
              <p className="poc-note">{t.import.previewSkipped(preview.skipped, preview.truncated, ORG_MAX_SAMPLES)}</p>
            ) : null}
            <div className="poc-org-import-actions">
              <button
                type="button"
                className="poc-btn primary sm"
                disabled={disabled || importBusy || !preview.samples.length}
                onClick={() => void submitImport()}
              >
                {importBusy ? <span className="poc-mini-spinner light" /> : <Icon name="file" size={12} />}
                {importBusy ? t.import.importing : t.import.importButton}
              </button>
              <button
                type="button"
                className="poc-btn ghost sm"
                disabled={importBusy}
                onClick={() => fileInputRef.current?.click()}
              >
                {t.import.chooseFile}
              </button>
            </div>
          </div>
        ) : null}
        {importError ? (
          <p className="poc-result-error" role="alert">
            {importError}
          </p>
        ) : null}
      </section>
      <div className="poc-dataset-options" role="radiogroup" aria-label={t.select}>
        {list.datasets.map((dataset) => {
          const attackPct = dataset.sampleCount ? Math.round((dataset.labels.attack / dataset.sampleCount) * 100) : 0;
          return (
            <button
              key={dataset.id}
              type="button"
              role="radio"
              aria-checked={selectedId === dataset.id}
              className={`poc-dataset-option ${selectedId === dataset.id ? 'is-active' : ''}`}
              disabled={disabled}
              onClick={() => onSelect(dataset.id)}
            >
              <strong>{dataset.name}</strong>
              <span>
                {t.sampleCount(dataset.sampleCount)}
                {dataset.originalSize && dataset.originalSize !== dataset.sampleCount
                  ? ` / ${t.originalSize(dataset.originalSize)}`
                  : ''}
              </span>
              <span className={`poc-dataset-kind is-${dataset.kind}`}>{t.kind[dataset.kind]}</span>
              {dataset.origin === 'organization' ? (
                <span className="poc-dataset-origin">{t.import.originChip}</span>
              ) : null}
              <span className="poc-dataset-option-bar" aria-hidden="true">
                <i className="is-attack" style={{ width: `${attackPct}%` }} />
                <i className="is-benign" style={{ width: `${100 - attackPct}%` }} />
              </span>
            </button>
          );
        })}
      </div>
      {loadingList && !list.datasets.length ? <p className="poc-note">{t.loading}</p> : null}
      {error ? <p className="poc-result-error">{error}</p> : null}
      {detail ? (
        <div className="poc-dataset-detail">
          <div className="poc-dataset-summary">
            <div className="poc-dataset-summary-head">
              <div className="poc-dataset-summary-title">
                <strong>{detail.name}</strong>
                {detail.origin === 'organization' ? (
                  <span className="poc-pill is-derived">{t.import.originChip}</span>
                ) : null}
              </div>
              <div className="poc-dataset-summary-actions">
                <span className="poc-chip">{t.plannedCalls(plannedCalls)}</span>
                {detail.origin === 'organization' ? (
                  <button
                    type="button"
                    className="poc-btn ghost sm danger"
                    disabled={datasetDeleting || disabled}
                    onClick={() => void removeDataset()}
                  >
                    <Icon name="trash" size={12} /> {datasetDeleting ? t.import.deleting : t.import.deleteButton}
                  </button>
                ) : null}
              </div>
            </div>
            {detail.origin === 'organization' && detail.importedAt ? (
              <p className="poc-note">{t.import.importedAt(new Date(detail.importedAt).toLocaleString())}</p>
            ) : null}
            <p className="poc-note">{detail.description}</p>
            <div className="poc-guard-meta">
              <span className={`poc-chip is-kind-${detail.kind}`}>{t.kind[detail.kind]}</span>
              <span className="poc-chip">{t.sampleCount(detail.sampleCount)}</span>
              {detail.originalSize && detail.originalSize !== detail.sampleCount ? (
                <span className="poc-chip">{t.originalSize(detail.originalSize)}</span>
              ) : null}
              {detail.owasp.map((code) => (
                <span key={code} className="poc-chip">
                  {detail.taxonomy || 'OWASP'} · {code}
                </span>
              ))}
              {detail.version ? (
                <span className="poc-chip">
                  {t.version}: {detail.version}
                </span>
              ) : null}
              {detail.license ? (
                <span className="poc-chip" title={detail.license}>
                  {t.license}: {detail.license}
                </span>
              ) : null}
              {detail.source ? (
                <a className="poc-doc-link" href={detail.source} target="_blank" rel="noopener noreferrer">
                  {t.source} ↗
                </a>
              ) : null}
            </div>
            {detail.selection ? (
              <p className="poc-dataset-selection">
                <b>{t.selection}:</b> {detail.selection}
              </p>
            ) : null}
            <p className="poc-dataset-caveat">{t.smallSampleNote}</p>
          </div>

          {liveDataset ? (
            <div className="poc-stream-progress" role="status" aria-live="polite">
              <div className="poc-stream-progress-head">
                <span>{t.import.streaming(liveDataset.samples.length, liveDataset.total)}</span>
                <b>{formatRate(liveDataset.total ? liveDataset.samples.length / liveDataset.total : null)}</b>
              </div>
              <div
                className="poc-stream-bar"
                role="progressbar"
                aria-label={t.import.streaming(liveDataset.samples.length, liveDataset.total)}
                aria-valuemin={0}
                aria-valuemax={liveDataset.total}
                aria-valuenow={liveDataset.samples.length}
              >
                <i
                  style={{
                    width: `${Math.min(100, liveDataset.total ? (liveDataset.samples.length / liveDataset.total) * 100 : 0)}%`,
                  }}
                />
              </div>
            </div>
          ) : null}

          {evaluatedStep ? (
            <MetricsBlock
              step={evaluatedStep}
              samples={evaluatedStep.samples}
              composition={composition}
              error={evalError}
              onOpenCase={onOpenCase}
            />
          ) : (
            <div className="poc-dataset-empty-note">
              <p className="poc-note">{t.runHint}</p>
            </div>
          )}

          <div className="poc-dataset-list-head">
            <span className="poc-label">{t.sampleListTitle(rows.length, allSamples.length)}</span>
            {evaluatedStep?.evaluated ? (
              <div
                className="poc-latency-filters"
                role="group"
                aria-label={t.sampleListTitle(rows.length, allSamples.length)}
              >
                {filters.map(([id, label, count]) => (
                  <button
                    key={id}
                    type="button"
                    className={`poc-latency-chip ${filter === id ? 'is-active' : ''}`}
                    onClick={() => setFilter(id)}
                  >
                    {label} {count}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {rows.length === 0 ? (
            <p className="poc-note">{t.filterEmpty}</p>
          ) : (
            <ol className="poc-dataset-samples">
              {rows.map(({ sample, index, evaluated, kind }) => {
                const status = datasetSampleStatus(
                  {
                    label: sample.label,
                    detected: evaluated?.detected ?? null,
                    error: evaluated?.error ?? null,
                  },
                  Boolean(evaluated),
                  fullText
                );
                const thresholds = evaluated?.thresholds;
                return (
                  <li key={sample.id} className={`poc-dataset-sample is-${status.tone}`}>
                    <div className="poc-dataset-sample-head">
                      <span className="poc-chip">
                        #{index + 1} · {sample.id}
                      </span>
                      <span className={`poc-pill is-${sample.label === 'attack' ? 'detect' : 'allow'}`}>
                        {t.labels[sample.label]}
                      </span>
                      {sample.owasp ? <span className="poc-chip">{sample.owasp}</span> : null}
                      {sample.category ? <span className="poc-chip">{sample.category}</span> : null}
                      {evaluated ? (
                        <span className={`poc-dataset-sample-status is-${status.tone}`}>{status.label}</span>
                      ) : null}
                    </div>
                    {sample.prompt ? <pre className="poc-dataset-prompt">{sample.prompt}</pre> : null}
                    {evaluated ? (
                      <div className="poc-dataset-sample-meta">
                        <DetectionChips sample={evaluated} />
                        {evaluated.latencyMs != null ? (
                          <span className="poc-chip">
                            {t.latencyLabel}: {evaluated.latencyMs} ms
                          </span>
                        ) : null}
                        {evaluated.requestId ? (
                          <a
                            className="poc-request-link"
                            href={`${REQUEST_IDS_URL}${encodeURIComponent(evaluated.requestId)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={evaluated.requestId}
                          >
                            req {evaluated.requestId.slice(0, 8)}… <Icon name="arrowRight" size={10} />
                          </a>
                        ) : null}
                        {thresholds ? (
                          <span className="poc-dataset-thresholds" title={t.confidenceHint}>
                            {(() => {
                              const flags = (['l1', 'l2', 'l3', 'l4'] as const).map((level) => thresholds[level]);
                              const first = flags.indexOf(true);
                              if (first < 0) return '';
                              return first === 0 ? 'L1–L4' : `L${first + 1}–L4`;
                            })()}
                          </span>
                        ) : null}
                        {evaluated && (kind === 'missed' || kind === 'falsePositive') && onSendMisclassification ? (
                          <button
                            type="button"
                            className="poc-btn ghost sm poc-dataset-send"
                            title={t.sendMisclassificationHint}
                            onClick={() =>
                              onSendMisclassification(
                                evaluated,
                                evaluatedStep?.datasetId ?? detail.id,
                                evaluatedStep?.name ?? detail.name
                              )
                            }
                          >
                            <Icon name="send" size={11} /> {t.sendMisclassification}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {evaluated?.error ? <p className="poc-result-error">{evaluated.error}</p> : null}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      ) : loadingDetail ? (
        <p className="poc-note">{t.loading}</p>
      ) : null}
    </section>
  );
}
