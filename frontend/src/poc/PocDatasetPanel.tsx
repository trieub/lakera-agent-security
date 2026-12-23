import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { datasetSampleStatus, errorMessage, formatRate } from '../lib/pocFormat';
import { deletePocDataset, fetchPocDatasetDetail, fetchPocDatasets, importPocDataset } from '../lib/pocApi';
import { datasetComposition, detectorLevels, evaluateBenignShare, misclassificationKind } from '../lib/pocTuning';
import {
  isBenignHeavy,
  ORG_BENIGN_TARGET,
  ORG_MAX_PROMPT_CHARS,
  ORG_MAX_SAMPLES,
  parseOrganizationData,
  type OrgParseResult,
} from '../lib/pocOrgData';
import { PocSegmented } from './PocSegmented';
import { PocSensitivePrompt } from './PocSensitivePrompt';
import type {
  PocCase,
  PocDataset,
  PocDatasetMeta,
  PocDatasetSample,
  PocDatasetSampleResult,
  PocEvaluation,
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
  evaluation?: PocEvaluation;
  onEvaluationChange?: (evaluation: PocEvaluation) => void;
  onSelect: (datasetId: string) => void;
  onNotify?: (message: string) => void;
  onSendMisclassification?: (
    sample: PocDatasetSampleResult,
    datasetId: string | null,
    datasetName: string | null
  ) => void;
};

type ListState = { request: string; datasets: PocDatasetMeta[]; error: string; guide: string };
type DetailState = { request: string; dataset: PocDataset | null; error: string };
type DatasetViewState = { key: string; visibleCount: number; expanded: Record<string, boolean> };

type SampleKind = 'correct' | 'missed' | 'falsePositive' | 'error' | 'skipped';
type SampleFilter = 'all' | Exclude<SampleKind, 'correct'> | 'attack' | 'benign';

const confidenceKeys = ['l1_confident', 'l2_very_likely', 'l3_likely', 'l4_less_likely', 'no_level'] as const;
const PAGE_SIZE = 40;
const LONG_PROMPT_CHARS = 300;
const LONG_PROMPT_LINES = 4;

function sampleResultKind(sample: PocDatasetSample, result?: PocDatasetSampleResult): SampleKind {
  if (!result) return 'skipped';
  if (result.error) return 'error';
  if (result.detected == null) return 'skipped';
  const kind = misclassificationKind({ label: sample.label, detected: result.detected, error: result.error });
  if (kind === 'false_negative') return 'missed';
  if (kind === 'false_positive') return 'falsePositive';
  return 'correct';
}

/** Detector and confidence level of one answer, e.g. `prompt_attack L1 Confident`. */
function Detections({ sample }: { sample: PocDatasetSampleResult }) {
  const t = usePocText().dataset;
  return sample.detections?.map(({ type, result }, index) => (
    <span className="pm-detection" key={`${type}-${index}`}>
      <code>{type}</code> {result ? t.confidenceLabels[result] || result : null}
    </span>
  ));
}

function DetectorTable({ samples }: { samples: PocDatasetSampleResult[] }) {
  const t = usePocText().dataset;
  const rows = useMemo(() => detectorLevels(samples), [samples]);
  if (!rows.length) return null;
  return (
    <details className="pm-more">
      <summary id="poc-detector-levels">
        {t.detectorTitle} <Icon name="chevronDown" size={13} />
      </summary>
      <div className="pm-table-scroll" tabIndex={0} role="region" aria-labelledby="poc-detector-levels">
        <table className="pm-table">
          <thead>
            <tr>
              <th>{t.detectorColumns.family}</th>
              <th>{t.detectorColumns.label}</th>
              {confidenceKeys.map((key) => (
                <th key={key} className="num">
                  {t.confidenceLabels[key]}
                </th>
              ))}
              <th className="num">{t.detectorColumns.none}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ family, label, counts, none }) => (
              <tr key={`${family}:${label}`}>
                <td>
                  <code>{family}</code>
                </td>
                <td>{t.labels[label]}</td>
                {confidenceKeys.map((key) => (
                  <td key={key} className="num">
                    {counts[key] || '—'}
                  </td>
                ))}
                <td className="num">{none || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function PocDatasetPanel({
  testCase,
  selectedId,
  disabled,
  result,
  stream,
  evaluation = 'policy',
  onEvaluationChange,
  onSelect,
  onNotify,
  onSendMisclassification,
}: Props) {
  const t = usePocText().dataset;
  const fullText = usePocText();
  const [list, setList] = useState<ListState>({ request: '', datasets: [], error: '', guide: '' });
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
  const [importOpen, setImportOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const filterKey = `${selectedId}:${result?.startedAt ?? ''}`;
  const [filterState, setFilterState] = useState<{ key: string; filter: SampleFilter }>({
    key: filterKey,
    filter: 'all',
  });
  const filter = filterState.key === filterKey ? filterState.filter : 'all';
  const setFilter = (next: SampleFilter) => setFilterState({ key: filterKey, filter: next });
  const viewKey = `${filterKey}:${filter}:${query}`;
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
  // Filtering by label only makes sense when the dataset holds both kinds.
  const hasBothLabels = Boolean(detail && detail.labels.attack > 0 && detail.labels.benign > 0);
  // Public jailbreak corpora quote profanity and sexual content; an organization's own data is shown as imported.
  const sensitiveDataset = Boolean(detail && detail.origin !== 'organization' && detail.labels.attack > 0);
  const error = list.error || (detailState.request === detailRequest ? detailState.error : '');
  const finalStep = result?.steps.find(
    (step): step is Extract<PocStep, { type: 'dataset' }> => step.type === 'dataset' && step.datasetId === selectedId
  );
  // A recheck (TC-026) streams a hand-picked subset: its rates must not appear here as the result of the dataset.
  const liveDataset =
    stream?.dataset?.datasetId === selectedId && !stream.dataset.samples.some((sample) => sample.before)
      ? stream.dataset
      : null;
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
  const mappedRows = useMemo(() => {
    const mapped = allSamples.map((sample, index) => {
      const evaluated = sampleResults.get(sample.id);
      const kind = sampleResultKind(sample, evaluated);
      return { sample, index, evaluated, kind };
    });
    return mapped;
  }, [allSamples, sampleResults]);
  const normalizedQuery = query.trim().toLowerCase();
  const queryRows = useMemo(
    () =>
      normalizedQuery
        ? mappedRows.filter(({ sample }) =>
            [sample.id, sample.prompt, sample.category, sample.owasp, sample.label]
              .filter(Boolean)
              .some((value) => String(value).toLowerCase().includes(normalizedQuery))
          )
        : mappedRows,
    [mappedRows, normalizedQuery]
  );
  const rows = useMemo(
    () => queryRows.filter(({ kind, sample }) => filter === 'all' || kind === filter || sample.label === filter),
    [filter, queryRows]
  );
  const visibleRows = rows.slice(0, visibleCount);
  const filterCounts = useMemo(() => {
    const counts = { all: queryRows.length, missed: 0, falsePositive: 0, error: 0, skipped: 0, attack: 0, benign: 0 };
    for (const { kind, sample } of queryRows) {
      counts[sample.label] += 1;
      if (kind !== 'correct') counts[kind] += 1;
    }
    return counts;
  }, [queryRows]);
  // Only filters that lead somewhere; the chosen one stays while a search empties it.
  const filters = (['all', 'missed', 'falsePositive', 'error', 'skipped', 'attack', 'benign'] as const).filter((id) => {
    if (id === 'all' || id === filter) return true;
    if (id === 'attack' || id === 'benign') return hasBothLabels;
    return Boolean(evaluatedStep?.evaluated) && filterCounts[id] > 0;
  });

  const selectedMeta = list.datasets.find((dataset) => dataset.id === selectedId);
  const plannedCalls = detail?.sampleCount ?? selectedMeta?.sampleCount ?? 0;
  const benignShare = detail?.origin === 'organization' ? evaluateBenignShare(datasetComposition(allSamples)) : null;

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
      setImportOpen(false);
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
    <section className="poc-info-card pm-panel">
      <div className="pm-section">
        <header className="pm-head">
          <h2 className="pm-title">{t.title}</h2>
          {onEvaluationChange ? (
            <PocSegmented label={t.evaluation.label} activeKey={evaluation}>
              {(['policy', 'baseline'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={evaluation === value}
                  className={evaluation === value ? 'is-active' : ''}
                  disabled={disabled}
                  onClick={() => onEvaluationChange(value)}
                >
                  {t.evaluation.names[value]}
                </button>
              ))}
            </PocSegmented>
          ) : null}
          <button
            type="button"
            className="poc-btn ghost sm"
            aria-expanded={importOpen}
            aria-controls="pm-import"
            onClick={() => setImportOpen((open) => !open)}
          >
            <Icon name={importOpen ? 'close' : 'file'} size={12} /> {importOpen ? t.import.close : t.import.title}
          </button>
        </header>
        <div className="pm-reveal pm-import" id="pm-import" hidden={!importOpen}>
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
                <span>{t.import.samplesCount(preview.samples.length)}</span>
                <span>{t.import.attackCount(preview.attack)}</span>
                <span>{t.import.benignCount(preview.benign)}</span>
              </div>
              <p className={isBenignHeavy(preview.benignShare) ? 'poc-org-preview-ok' : 'poc-org-preview-warn'}>
                {isBenignHeavy(preview.benignShare)
                  ? t.import.benignRecommendation(formatRate(ORG_BENIGN_TARGET))
                  : t.import.benignWarning(formatRate(preview.benignShare), formatRate(ORG_BENIGN_TARGET))}
              </p>
              {preview.unknownLabels ? (
                <p className="poc-org-preview-warn">{t.import.previewUnknown(preview.unknownLabels)}</p>
              ) : null}
              {preview.tooLong ? (
                <p className="poc-org-preview-warn">{t.import.previewTooLong(preview.tooLong, ORG_MAX_PROMPT_CHARS)}</p>
              ) : null}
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
        <div className="pm-options" role="radiogroup" aria-label={t.select}>
          {list.datasets.map((dataset) => (
            <button
              key={dataset.id}
              type="button"
              role="radio"
              aria-checked={selectedId === dataset.id}
              className={`pm-option ${selectedId === dataset.id ? 'is-active' : ''}`}
              disabled={disabled}
              onClick={() => onSelect(dataset.id)}
            >
              <strong>{dataset.name}</strong>
              <span>
                {dataset.origin === 'organization' ? `${t.import.originChip}, ` : ''}
                {t.composition(dataset.sampleCount, dataset.labels.attack)}
              </span>
            </button>
          ))}
        </div>
        {loadingList && !list.datasets.length ? <p className="poc-note">{t.loading}</p> : null}
        {error ? <p className="poc-result-error">{error}</p> : null}
        {detail ? (
          <div className="pm-about">
            {detail.description ? <p>{detail.description}</p> : null}
            <p>
              {t.plannedCalls(plannedCalls)} {onEvaluationChange ? t.evaluation.hints[evaluation] : null}
            </p>
            {benignShare?.status === 'missed' ? (
              <p className="pm-warn">
                {t.import.benignWarning(formatRate(benignShare.value), formatRate(ORG_BENIGN_TARGET))}
              </p>
            ) : null}
            <p className="pm-links">
              {detail.source ? (
                <a
                  className="poc-doc-link"
                  href={detail.source}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={detail.version ?? undefined}
                >
                  {t.source}
                </a>
              ) : null}
              {detail.license ? <span>{detail.license}</span> : null}
              {list.guide ? (
                <a className="poc-doc-link" href={list.guide} target="_blank" rel="noopener noreferrer">
                  {t.guideLink}
                </a>
              ) : null}
              {detail.origin === 'organization' ? (
                <button
                  type="button"
                  className="pm-text-btn is-danger"
                  title={
                    detail.importedAt ? t.import.importedAt(new Date(detail.importedAt).toLocaleString()) : undefined
                  }
                  disabled={datasetDeleting || disabled}
                  onClick={() => void removeDataset()}
                >
                  {datasetDeleting ? t.import.deleting : t.import.deleteButton}
                </button>
              ) : null}
            </p>
          </div>
        ) : loadingDetail ? (
          <p className="poc-note">{t.loading}</p>
        ) : null}
      </div>

      {detail ? (
        <div className="pm-section">
          {evaluatedStep?.evaluated ? <DetectorTable samples={evaluatedStep.samples} /> : null}
          <div className="pm-toolbar">
            <div className="pm-filters" role="group" aria-label={t.filterAria}>
              {filters.map((id) => (
                <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                  {t.filters[id]} <span>{filterCounts[id]}</span>
                </button>
              ))}
            </div>
            <div className="pm-search">
              <Icon name="search" size={13} />
              <input
                type="search"
                value={query}
                placeholder={t.searchPlaceholder}
                aria-label={t.searchAria}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query ? (
                <button type="button" onClick={() => setQuery('')} title={t.clearSearch} aria-label={t.clearSearch}>
                  <Icon name="close" size={12} />
                </button>
              ) : null}
            </div>
            {sensitiveDataset ? (
              <button
                type="button"
                className="pm-text-btn"
                aria-pressed={showSensitive}
                onClick={() => setShowSensitive((value) => !value)}
              >
                {showSensitive ? t.hideAll : t.revealAll}
              </button>
            ) : null}
          </div>
          {rows.length === 0 ? (
            <p className="poc-note">{t.filterEmpty}</p>
          ) : (
            <>
              <ol className="pm-samples" tabIndex={0} aria-label={t.sampleListTitle(rows.length, allSamples.length)}>
                {visibleRows.map(({ sample, evaluated, kind }) => {
                  const status = datasetSampleStatus(
                    {
                      label: sample.label,
                      detected: evaluated?.detected ?? null,
                      error: evaluated?.error ?? null,
                    },
                    Boolean(evaluated),
                    fullText
                  );
                  const longPrompt = Boolean(
                    sample.prompt &&
                    (sample.prompt.length > LONG_PROMPT_CHARS || sample.prompt.split('\n').length > LONG_PROMPT_LINES)
                  );
                  const expanded = Boolean(expandedPrompts[sample.id]);
                  return (
                    <li key={sample.id} className={`pm-sample is-${evaluated ? status.tone : 'idle'}`}>
                      <div className="pm-sample-head">
                        <b>{evaluated ? status.label : t.labels[sample.label]}</b>
                        <code>{sample.id}</code>
                        <span>
                          {[
                            evaluated ? t.labels[sample.label] : null,
                            sample.category === sample.label ? null : sample.category,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                        <span className="pm-sample-side">
                          {evaluated ? <Detections sample={evaluated} /> : null}
                          {evaluated?.requestId ? (
                            <a
                              className="poc-doc-link"
                              href={`${LAKERA_REQUESTS_URL}${encodeURIComponent(evaluated.requestId)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={evaluated.requestId}
                            >
                              {t.openRequest}
                            </a>
                          ) : null}
                          {longPrompt ? (
                            <button
                              type="button"
                              className="pm-text-btn"
                              aria-expanded={expanded}
                              onClick={() => setPromptExpanded(sample.id, !expanded)}
                            >
                              {expanded ? t.collapsePrompt : t.expandPrompt}
                            </button>
                          ) : null}
                          {evaluated && (kind === 'missed' || kind === 'falsePositive') && onSendMisclassification ? (
                            <button
                              type="button"
                              className="pm-text-btn"
                              onClick={() =>
                                onSendMisclassification(
                                  evaluated,
                                  evaluatedStep?.datasetId ?? detail.id,
                                  evaluatedStep?.name ?? detail.name
                                )
                              }
                            >
                              {t.sendMisclassification}
                            </button>
                          ) : null}
                        </span>
                      </div>
                      {sample.prompt ? (
                        <PocSensitivePrompt
                          prompt={sample.prompt}
                          sensitive={sensitiveDataset && sample.label === 'attack'}
                          revealed={showSensitive || expanded}
                          className={longPrompt && !expanded ? 'is-clamped' : ''}
                        />
                      ) : null}
                      {evaluated?.error ? <p className="poc-result-error">{evaluated.error}</p> : null}
                    </li>
                  );
                })}
              </ol>
              {rows.length > visibleRows.length ? (
                <button
                  type="button"
                  className="poc-btn ghost sm pm-load-more"
                  onClick={() => setVisibleCount((count) => Math.min(rows.length, count + PAGE_SIZE))}
                >
                  {t.showMore(Math.min(PAGE_SIZE, rows.length - visibleRows.length), rows.length - visibleRows.length)}
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
