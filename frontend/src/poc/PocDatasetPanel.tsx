import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { usePocBrand, usePocText } from '../hooks/usePocText';
import { datasetSampleStatus, errorMessage, formatRate, formatScore } from '../lib/pocFormat';
import { fetchPocDatasetDetail, fetchPocDatasets } from '../lib/pocApi';
import { evaluateDatasetTargets, misclassificationKind } from '../lib/pocTuning';
import type {
  PocCase,
  PocDataset,
  PocDatasetMeta,
  PocDatasetMetrics,
  PocDatasetSample,
  PocDatasetSampleResult,
  PocResult,
  PocStep,
} from '../types/poc';

type Props = {
  testCase: PocCase;
  selectedId: string;
  disabled: boolean;
  result?: PocResult;
  onSelect: (datasetId: string) => void;
  onOpenCase?: (caseId: string) => void;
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

function TargetBadges({ metrics }: { metrics: PocDatasetMetrics }) {
  const t = usePocText().dataset;
  const checks = evaluateDatasetTargets(metrics);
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
  error,
  onOpenCase,
}: {
  step: Extract<PocStep, { type: 'dataset' }>;
  samples: PocDatasetSampleResult[];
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
      <TargetBadges metrics={metrics} />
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

export function PocDatasetPanel({ testCase, selectedId, disabled, result, onSelect, onOpenCase }: Props) {
  const t = usePocText().dataset;
  const fullText = usePocText();
  const brand = usePocBrand();
  const [list, setList] = useState<ListState>({ request: '', datasets: [], error: '', note: '', guide: '' });
  const [detailState, setDetailState] = useState<DetailState>({ request: '', dataset: null, error: '' });
  const filterKey = `${selectedId}:${result?.startedAt ?? ''}`;
  const [filterState, setFilterState] = useState<{ key: string; filter: SampleFilter }>({
    key: filterKey,
    filter: 'all',
  });
  const filter = filterState.key === filterKey ? filterState.filter : 'all';
  const setFilter = (next: SampleFilter) => setFilterState({ key: filterKey, filter: next });

  const listRequest = `${brand.id}:${testCase.language}`;
  const detailRequest = `${brand.id}:${testCase.language}:${selectedId}`;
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
  }, [brand.id, testCase.language, listRequest, t.loadFailed]);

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
  }, [brand.id, selectedId, testCase.language, detailRequest, t.loadFailed]);

  const detail = detailState.request === detailRequest ? detailState.dataset : null;
  const error = list.error || (detailState.request === detailRequest ? detailState.error : '');
  const evaluatedStep = result?.steps.find(
    (step): step is Extract<PocStep, { type: 'dataset' }> => step.type === 'dataset' && step.datasetId === selectedId
  );
  const sampleResults = useMemo(
    () => new Map((evaluatedStep?.samples || []).map((sample) => [sample.id, sample])),
    [evaluatedStep]
  );
  const allSamples = useMemo(() => detail?.samples || [], [detail]);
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
              <strong>{detail.name}</strong>
              <span className="poc-chip">{t.plannedCalls(plannedCalls)}</span>
            </div>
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

          {evaluatedStep ? (
            <MetricsBlock
              step={evaluatedStep}
              samples={evaluatedStep.samples}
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
              {rows.map(({ sample, index, evaluated }) => {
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
