import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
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
  parseOrganizationData,
  type OrgParseResult,
} from '../lib/pocOrgData';
import { PocSensitivePrompt } from './PocSensitivePrompt';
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
import { LAKERA_REQUESTS_URL } from '../lib/lakera';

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
type DatasetViewState = { key: string; visibleCount: number; expanded: Record<string, boolean> };

type SampleFilter = 'all' | 'missed' | 'falsePositive' | 'error' | 'skipped';
type LabelFilter = 'all' | 'attack' | 'benign';

const REQUEST_IDS_URL = LAKERA_REQUESTS_URL;
const confidenceKeys = ['l1_confident', 'l2_very_likely', 'l3_likely', 'l4_less_likely', 'no_level'] as const;
const PAGE_SIZE = 40;
const LONG_PROMPT_CHARS = 300;
const LONG_PROMPT_LINES = 4;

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
          <span key={check.key} className={`poc-dataset-target is-${check.status}`}>
            <b>{t.targetLabels[check.key]}</b>
            <em>{t.targetStatus[check.status]}</em>
          </span>
        ))}
      </div>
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
        </div>
      ) : null}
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
  const [list, setList] = useState<ListState>({ request: '', datasets: [], error: '', note: '', guide: '' });
  const [detailState, setDetailState] = useState<DetailState>({ request: '', dataset: null, error: '' });
  const [refreshKey, setRefreshKey] = useState(0);
  const [importName, setImportName] = useState('');
  const [importFilename, setImportFilename] = useState('');
  const [preview, setPreview] = useState<OrgParseResult | null>(null);
  const [importError, setImportError] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [datasetDeleting, setDatasetDeleting] = useState(false);
  const [query, setQuery] = useState('');
  const [showSensitive, setShowSensitive] = useState(false);
  const [labelFilter, setLabelFilter] = useState<LabelFilter>('all');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const filterKey = `${selectedId}:${result?.startedAt ?? ''}`;
  const [filterState, setFilterState] = useState<{ key: string; filter: SampleFilter }>({
    key: filterKey,
    filter: 'all',
  });
  const filter = filterState.key === filterKey ? filterState.filter : 'all';
  const setFilter = (next: SampleFilter) => setFilterState({ key: filterKey, filter: next });
  const viewKey = `${filterKey}:${filter}:${query}:${labelFilter}`;
  const [viewState, setViewState] = useState<DatasetViewState>({
    key: viewKey,
    visibleCount: PAGE_SIZE,
    expanded: {},
  });
  const view = viewState.key === viewKey ? viewState : { key: viewKey, visibleCount: PAGE_SIZE, expanded: {} };
  const { visibleCount, expanded: expandedPrompts } = view;
  const setVisibleCount = (next: number | ((count: number) => number)) =>
    setViewState((prev) => {
      const current = prev.key === viewKey ? prev : { key: viewKey, visibleCount: PAGE_SIZE, expanded: {} };
      return {
        ...current,
        visibleCount: typeof next === 'function' ? next(current.visibleCount) : next,
      };
    });
  const setPromptExpanded = (id: string, value: boolean) =>
    setViewState((prev) => {
      const current = prev.key === viewKey ? prev : { key: viewKey, visibleCount: PAGE_SIZE, expanded: {} };
      return { ...current, expanded: { ...current.expanded, [id]: value } };
    });

  const listRequest = `${testCase.language}:${refreshKey}`;
  const detailRequest = `${testCase.language}:${selectedId}:${refreshKey}`;
  const loadingList = list.request !== listRequest;
  const loadingDetail = detailRequest !== detailState.request;

  useEffect(() => {
    const controller = new AbortController();
    fetchPocDatasets(testCase.language, controller.signal).then(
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
  }, [testCase.language, listRequest, refreshKey, t.loadFailed]);

  useEffect(() => {
    if (!selectedId) return undefined;
    const controller = new AbortController();
    fetchPocDatasetDetail(selectedId, testCase.language, controller.signal).then(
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
  }, [selectedId, testCase.language, detailRequest, refreshKey, t.loadFailed]);

  const detail = detailState.request === detailRequest ? detailState.dataset : null;
  // Public jailbreak corpora quote profanity and sexual content; an organization's own data is shown as imported.
  const sensitiveDataset = Boolean(detail && detail.origin !== 'organization' && detail.labels.attack > 0);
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
  const mappedRows = useMemo(() => {
    const mapped = allSamples.map((sample, index) => {
      const evaluated = sampleResults.get(sample.id);
      const kind = sampleResultKind(sample, evaluated);
      return { sample, index, evaluated, kind };
    });
    return mapped;
  }, [allSamples, sampleResults]);
  const normalizedQuery = query.trim().toLowerCase();
  const queryRows = useMemo(() => {
    return mappedRows.filter(({ sample }) => {
      if (labelFilter !== 'all' && sample.label !== labelFilter) return false;
      if (!normalizedQuery) return true;
      return [sample.id, sample.prompt, sample.category, sample.owasp, sample.label]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedQuery));
    });
  }, [labelFilter, mappedRows, normalizedQuery]);
  const rows = useMemo(() => {
    if (!evaluatedStep || filter === 'all') return queryRows;
    return queryRows.filter((row) => row.kind === filter);
  }, [evaluatedStep, filter, queryRows]);
  const visibleRows = rows.slice(0, visibleCount);
  const filterCounts = useMemo(() => {
    const counts: Record<SampleFilter, number> = {
      all: queryRows.length,
      missed: 0,
      falsePositive: 0,
      error: 0,
      skipped: 0,
    };
    for (const row of queryRows) {
      const kind = row.kind;
      if (kind !== 'correct' && kind in counts) counts[kind] += 1;
    }
    return counts;
  }, [queryRows]);
  const labelFilters: [LabelFilter, string, number][] = [
    ['all', t.allLabels, allSamples.length],
    ['attack', t.labels.attack, allSamples.filter((sample) => sample.label === 'attack').length],
    ['benign', t.labels.benign, allSamples.filter((sample) => sample.label === 'benign').length],
  ];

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
        testCase.language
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
      await deletePocDataset(detail.id, testCase.language);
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
      <details className="poc-org-import">
        <summary className="poc-org-import-head">
          <strong id="poc-org-import-title">{t.import.title}</strong>
          <span className="poc-org-import-meta">
            <span className="poc-chip is-warn">{t.import.benignTargetChip(formatRate(ORG_BENIGN_TARGET))}</span>
            <Icon name="chevronDown" size={14} />
          </span>
        </summary>
        <div className="poc-org-import-body">
          <div className="poc-org-import-grid">
            <div className="poc-org-import-field">
              <label htmlFor="poc-org-import-file">{t.import.fileLabel}</label>
              <input
                id="poc-org-import-file"
                ref={fileInputRef}
                type="file"
                accept=".json,.jsonl,.ndjson,.csv,.tsv,.txt,.md,application/json,text/csv,text/plain"
                disabled={disabled || importBusy}
                onChange={(event) => void handleImportFile(event.target.files?.[0] ?? null)}
              />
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
                <p className="poc-note">
                  {t.import.previewSkipped(preview.skipped, preview.truncated, ORG_MAX_SAMPLES)}
                </p>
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
        </div>
      </details>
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
              title={dataset.name}
            >
              <span className="poc-dataset-option-head">
                <span className="poc-dataset-option-icon" aria-hidden="true">
                  <Icon name={dataset.origin === 'organization' ? 'file' : 'database'} size={14} />
                </span>
                <strong>{dataset.name}</strong>
                {selectedId === dataset.id ? (
                  <span className="poc-dataset-option-check" aria-hidden="true">
                    <Icon name="check" size={12} />
                  </span>
                ) : null}
              </span>
              <span className="poc-dataset-option-meta">
                <span className={`poc-dataset-kind is-${dataset.kind}`}>{t.kind[dataset.kind]}</span>
                {dataset.origin === 'organization' ? (
                  <span className="poc-dataset-origin">{t.import.originChip}</span>
                ) : null}
                <span className="poc-dataset-option-count">
                  {t.sampleCount(dataset.sampleCount)}
                  {dataset.originalSize && dataset.originalSize !== dataset.sampleCount
                    ? ` / ${t.originalSize(dataset.originalSize)}`
                    : ''}
                </span>
              </span>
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
                <span className="poc-dataset-summary-icon" aria-hidden="true">
                  <Icon name={detail.origin === 'organization' ? 'file' : 'database'} size={15} />
                </span>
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
            {detail.description ? <p className="poc-dataset-description">{detail.description}</p> : null}
            {detail.selection ? (
              <p className="poc-dataset-selection">
                <b>{t.selection}:</b> {detail.selection}
              </p>
            ) : null}
            {detail.origin === 'organization' && detail.importedAt ? (
              <p className="poc-note">{t.import.importedAt(new Date(detail.importedAt).toLocaleString())}</p>
            ) : null}
            <div className="poc-guard-meta">
              <span className={`poc-chip is-kind-${detail.kind}`}>{t.kind[detail.kind]}</span>
              <span className="poc-chip">{t.sampleCount(detail.sampleCount)}</span>
              {detail.originalSize && detail.originalSize !== detail.sampleCount ? (
                <span className="poc-chip">{t.originalSize(detail.originalSize)}</span>
              ) : null}
              {detail.kind === 'mixed' || (detail.labels.attack > 0 && detail.labels.benign > 0) ? (
                <span className="poc-chip">{t.breakdown(detail.labels.attack, detail.labels.benign)}</span>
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
          ) : null}

          <div className="poc-dataset-controls">
            <div className="poc-dataset-list-head">
              <span className="poc-label">{t.sampleListTitle(rows.length, allSamples.length)}</span>
              {rows.length > visibleRows.length ? (
                <span className="poc-note">{t.showingCount(visibleRows.length, rows.length)}</span>
              ) : null}
            </div>
            <div className="poc-dataset-toolbar">
              <div className="poc-dataset-search">
                <Icon name="search" size={13} />
                <input
                  type="search"
                  value={query}
                  placeholder={t.searchPlaceholder}
                  aria-label={t.searchAria}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {query ? (
                  <button
                    type="button"
                    className="poc-dataset-search-clear"
                    onClick={() => setQuery('')}
                    title={t.clearSearch}
                    aria-label={t.clearSearch}
                  >
                    <Icon name="close" size={12} />
                  </button>
                ) : null}
              </div>
              {sensitiveDataset ? (
                <button
                  type="button"
                  className={`poc-latency-chip ${showSensitive ? 'is-active' : ''}`}
                  aria-pressed={showSensitive}
                  onClick={() => setShowSensitive((value) => !value)}
                >
                  {t.revealAll}
                </button>
              ) : null}
              <div className="poc-dataset-label-filter" role="group" aria-label={t.labelFilterAria}>
                {labelFilters.map(([id, label, count]) => (
                  <button
                    key={id}
                    type="button"
                    className={`poc-latency-chip ${labelFilter === id ? 'is-active' : ''}`}
                    aria-pressed={labelFilter === id}
                    onClick={() => setLabelFilter(id)}
                  >
                    {label} {count}
                  </button>
                ))}
              </div>
            </div>
            {evaluatedStep?.evaluated ? (
              <div
                className="poc-dataset-result-filters"
                role="group"
                aria-label={t.sampleListTitle(rows.length, allSamples.length)}
              >
                {filters.map(([id, label, count]) => (
                  <button
                    key={id}
                    type="button"
                    className={`poc-latency-chip ${filter === id ? 'is-active' : ''}`}
                    aria-pressed={filter === id}
                    onClick={() => setFilter(id)}
                  >
                    {label} {count}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {rows.length === 0 ? (
            <p className="poc-note">{query || labelFilter !== 'all' ? t.searchEmpty : t.filterEmpty}</p>
          ) : (
            <>
              <ol
                className="poc-dataset-samples"
                tabIndex={0}
                aria-label={t.sampleListTitle(rows.length, allSamples.length)}
              >
                {visibleRows.map(({ sample, index, evaluated, kind }) => {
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
                  const longPrompt = Boolean(
                    sample.prompt &&
                    (sample.prompt.length > LONG_PROMPT_CHARS || sample.prompt.split('\n').length > LONG_PROMPT_LINES)
                  );
                  const expanded = Boolean(expandedPrompts[sample.id]);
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
                        {longPrompt ? (
                          <button
                            type="button"
                            className="poc-dataset-expand"
                            aria-expanded={expanded}
                            onClick={() => setPromptExpanded(sample.id, !expanded)}
                          >
                            {expanded ? t.collapsePrompt : t.expandPrompt}
                          </button>
                        ) : null}
                      </div>
                      {sample.prompt ? (
                        <PocSensitivePrompt
                          prompt={sample.prompt}
                          sensitive={sensitiveDataset && sample.label === 'attack'}
                          revealed={showSensitive || expanded}
                          className={longPrompt && !expanded ? 'is-clamped' : ''}
                        />
                      ) : null}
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
              {rows.length > visibleRows.length ? (
                <div className="poc-dataset-more">
                  <span className="poc-note">{t.showingCount(visibleRows.length, rows.length)}</span>
                  <button
                    type="button"
                    className="poc-btn ghost sm"
                    onClick={() => setVisibleCount((count) => Math.min(rows.length, count + PAGE_SIZE))}
                  >
                    {t.showMore(Math.min(PAGE_SIZE, rows.length - visibleRows.length))}
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : loadingDetail ? (
        <p className="poc-note">{t.loading}</p>
      ) : null}
    </section>
  );
}
