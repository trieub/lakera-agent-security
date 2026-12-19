import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { downloadBlob } from '../lib/download';
import {
  applicableLatencyReference,
  chartThresholdsMs,
  LATENCY_GUIDE_URL,
  LATENCY_REFERENCE_ROWS,
  LATENCY_REFERENCE_URL,
  LAKERA_REQUESTS_URL,
  latencyContentTier,
  latencyPolicy,
  summarizeLatencySamples,
  TYPICAL_LATENCY_TARGET_MS,
} from '../lib/pocLatency';
import type {
  PocCase,
  PocLatencyDataset,
  PocLatencyReport,
  PocLatencySample,
  PocMode,
  PocResult,
  PocStreamState,
} from '../types/poc';

type Props = { testCase: PocCase; result?: PocResult; stream?: PocStreamState; mode: PocMode; busy?: boolean };

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), select:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

function visibleFocusable(dialog: HTMLElement | null): HTMLElement[] {
  if (!dialog) return [];
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.hasAttribute('disabled') || el.closest('[hidden], [aria-hidden="true"]')) return false;
    const details = el.closest('details');
    if (details && !details.open && !el.closest('summary')) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

const fmtInt = (value: number | null | undefined) => (value == null ? '—' : String(value));
const fmtMs = (value: number | null | undefined) => (value == null ? '—' : `${value} ms`);

function legacyReport(result: PocResult, legacyName: string): PocLatencyReport | null {
  const runs = result.guard.input?.latencyRuns;
  if (!runs?.length) return null;
  const samples: PocLatencySample[] = runs.map((run, index) => ({
    order: index + 1,
    kind: 'sample',
    label: `S${index + 1}`,
    latencyMs: run.latencyMs,
    measuredLatencyMs: run.measuredLatencyMs ?? run.latencyMs,
    lakeraLatencyMs: run.lakeraLatencyMs ?? null,
    latencySource: run.latencySource ?? 'measured',
    ttfbMs: run.ttfbMs ?? null,
    ok: run.ok,
    detected: run.detected,
    requestId: run.requestId,
    httpStatus: run.httpStatus ?? null,
    startedAt: run.startedAt,
  }));
  return {
    method: 'legacy',
    warmup: 0,
    samplesPerVariant: samples.length,
    datasets: [
      {
        id: 'legacy',
        name: legacyName,
        includeSystem: false,
        warmup: 0,
        samplesPerVariant: samples.length,
        stats: summarizeLatencySamples(samples),
        samples,
      },
    ],
  };
}

const EMPTY_STATS = {
  count: 0,
  okCount: 0,
  errorCount: 0,
  min: null,
  max: null,
  mean: null,
  p50: null,
  p95: null,
  p99: null,
};

// Before the first run the selector still shows the catalog datasets and their planned configuration, so the
// user can pick a dataset and see what will be measured (one run measures every catalog dataset).
function previewDatasets(testCase: PocCase): PocLatencyDataset[] {
  return (testCase.latencyVariants ?? []).map((variant) => {
    const total = variant.promptChars ?? testCase.payload.length;
    const content = variant.tier === 1000 ? '1k' : variant.tier === 5000 ? '5k' : null;
    const attackRow = content
      ? LATENCY_REFERENCE_ROWS.find((row) => row.content === content && row.policy === 'attack')
      : null;
    const allRow = content
      ? LATENCY_REFERENCE_ROWS.find((row) => row.content === content && row.policy === 'all')
      : null;
    return {
      id: variant.id,
      name: variant.name,
      includeSystem: variant.includeSystem,
      promptChars: { user: total, system: 0, total },
      tier: variant.tier ?? null,
      thresholdsMs: {
        promptAttackOnly: attackRow?.p95 ?? variant.thresholdAttackMs ?? null,
        allDefaultDetectors: allRow?.p95 ?? variant.thresholdAllMs ?? null,
      },
      breakdownCount: 0,
      warmup: testCase.latencyWarmup ?? 0,
      samplesPerVariant: testCase.latencyRuns,
      stats: EMPTY_STATS,
      samples: [],
    };
  });
}

function applicableThreshold(dataset: PocLatencyDataset): number | null {
  const applicable = applicableLatencyReference(dataset);
  if (applicable) return applicable.threshold;
  const policy = latencyPolicy(dataset);
  const configured =
    policy === 'attack' ? dataset.thresholdsMs?.promptAttackOnly : dataset.thresholdsMs?.allDefaultDetectors;
  return configured ?? null;
}

function latencySourceMode(dataset: PocLatencyDataset): 'none' | 'lakera' | 'measured' | 'mixed' {
  const sources = new Set(dataset.samples.map((sample) => sample.latencySource || 'measured'));
  if (!sources.size) return 'none';
  if (sources.size > 1) return 'mixed';
  return sources.has('lakera') ? 'lakera' : 'measured';
}

function DatasetPicker({
  datasets,
  selectedId,
  onSelect,
  label,
}: {
  datasets: PocLatencyDataset[];
  selectedId: string;
  onSelect: (id: string) => void;
  label: string;
}) {
  const t = usePocText().latency;
  return (
    <div className="poc-latency-options" role="radiogroup" aria-label={label}>
      {datasets.map((dataset) => {
        const pending = dataset.samples.length === 0 && !dataset.error && !dataset.skipped;
        const comparable = latencySourceMode(dataset) === 'lakera';
        const plannedSamples = dataset.samplesPerVariant ?? dataset.stats.count;
        const warmup = dataset.warmup ?? 0;
        const totalRecords = dataset.samples.length || plannedSamples + warmup;
        const threshold = comparable ? applicableThreshold(dataset) : null;
        const over = threshold != null && dataset.stats.p95 != null && dataset.stats.p95 > threshold;
        const chars = dataset.promptChars?.total ?? 0;
        const charsLabel = pending && dataset.includeSystem ? t.charsWithSystem(chars) : t.datasetChars(chars);
        const state = dataset.skipped
          ? 'is-skipped'
          : dataset.error
            ? 'is-error'
            : dataset.samples.length
              ? 'is-done'
              : '';
        return (
          <button
            key={dataset.id}
            type="button"
            role="radio"
            aria-checked={selectedId === dataset.id}
            className={`poc-latency-option ${selectedId === dataset.id ? 'is-active' : ''} ${state}`}
            onClick={() => onSelect(dataset.id)}
          >
            <span className="poc-latency-radio" aria-hidden="true" />
            <strong>{dataset.name}</strong>
            <span>
              {t.recordCount(totalRecords, pending ? plannedSamples : dataset.stats.count, warmup)} · {charsLabel}
            </span>
            <span className="poc-latency-option-foot">
              <b>
                {dataset.stats.p95 == null
                  ? dataset.skipped
                    ? t.skippedVariant
                    : dataset.error
                      ? t.errorTitle
                      : t.notMeasured
                  : `${dataset.stats.p95} ms p95`}
              </b>
              {!pending && !dataset.error && !dataset.skipped && threshold != null ? (
                <em className={over ? 'is-over' : 'is-ok'}>
                  {over ? t.overThreshold : t.withinThreshold} · ≤ {threshold} ms
                </em>
              ) : !pending && !dataset.error && !dataset.skipped && dataset.samples.length && !comparable ? (
                <em className="is-idle">{t.refNotCompared}</em>
              ) : dataset.stats.errorCount ? (
                <em className="is-over">{t.errorSamples(dataset.stats.errorCount)}</em>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function ValueProof({ dataset }: { dataset: PocLatencyDataset }) {
  const t = usePocText().latency;
  const { stats } = dataset;
  const comparable = latencySourceMode(dataset) === 'lakera';
  const applicable = applicableLatencyReference(dataset);
  const threshold = comparable ? applicableThreshold(dataset) : null;
  const p95 = stats.p95;
  const targetState: 'ok' | 'over' | 'idle' =
    p95 == null || !comparable ? 'idle' : p95 <= TYPICAL_LATENCY_TARGET_MS ? 'ok' : 'over';
  const latencyState: 'ok' | 'over' | 'reference' | 'idle' =
    p95 == null || !comparable || threshold == null
      ? 'idle'
      : applicable && !applicable.exact
        ? 'reference'
        : p95 <= threshold
          ? 'ok'
          : 'over';
  const tier = applicable ? (applicable.content === '1k' ? 1000 : 5000) : dataset.tier || 0;
  const headline =
    p95 == null
      ? t.proofUnavailable(null)
      : !comparable
        ? t.roundTripProof(p95)
        : threshold == null
          ? t.proofUnavailable(p95)
          : latencyState === 'reference'
            ? t.approximateProof(p95, threshold, tier)
            : p95 <= threshold
              ? t.proofPass(p95, threshold)
              : t.proofFail(p95, threshold);
  return (
    <section className="poc-latency-proof">
      <div className={`poc-latency-proof-headline is-${latencyState}`}>
        <span className="poc-latency-proof-icon" aria-hidden="true">
          {latencyState === 'ok' ? '✓' : latencyState === 'over' ? '!' : latencyState === 'reference' ? '~' : '…'}
        </span>
        <div>
          <strong>{headline}</strong>
        </div>
        <span className="poc-latency-proof-caption">{t.valueTitle}</span>
      </div>
      <div className={`poc-latency-target-row is-${targetState}`}>
        <span>{t.targetTitle}</span>
        <b>{p95 == null ? t.targetIdle : t.targetValue(p95)}</b>
        <em>
          {p95 == null
            ? t.targetIdle
            : !comparable
              ? t.targetNotCompared
              : targetState === 'ok'
                ? t.targetOk
                : t.targetOver}
        </em>
      </div>
      <LatencyKpis dataset={dataset} />
    </section>
  );
}

function ReferenceMatrix({ dataset }: { dataset: PocLatencyDataset }) {
  const t = usePocText().latency;
  const content = latencyContentTier(dataset);
  const activeId = content ? `${content}-${latencyPolicy(dataset)}` : null;
  const comparable = latencySourceMode(dataset) === 'lakera';
  const p95 = dataset.stats.p95;
  const rowLabel = (id: string) => (id === '1k' ? t.refContent1k : id === '5k' ? t.refContent5k : id);
  const policyLabel = (id: string) => (id === 'attack' ? t.refAttack : t.refDefault);
  return (
    <section className="poc-latency-reference">
      <div className="poc-latency-section-head">
        <div>
          <strong>{t.refTitle}</strong>
        </div>
      </div>
      <div className="poc-latency-ref-scroll">
        <table>
          <thead>
            <tr>
              <th>{t.refColContent}</th>
              <th>{t.refColPolicy}</th>
              <th>{t.refColRef}</th>
              <th>{t.refColMeasured}</th>
            </tr>
          </thead>
          <tbody>
            {LATENCY_REFERENCE_ROWS.map((row) => {
              const active = row.id === activeId;
              const over = active && comparable && p95 != null && p95 > row.p95;
              return (
                <tr key={row.id} className={active ? 'is-applicable' : ''}>
                  <td>{rowLabel(row.content)}</td>
                  <td>{policyLabel(row.policy)}</td>
                  <td className="mono">≤ {row.p95} ms</td>
                  <td>
                    {active ? (
                      p95 == null ? (
                        <span className="poc-latency-status is-idle">{t.refPending}</span>
                      ) : (
                        <span className="poc-latency-ref-measured">
                          <b>{p95} ms</b>
                          <em className={`poc-latency-status is-${comparable ? (over ? 'over' : 'ok') : 'idle'}`}>
                            {comparable ? (over ? t.refOver : t.refPass) : t.refNotCompared}
                          </em>
                          {comparable ? <span className="poc-latency-ref-applicable">{t.refApplicable}</span> : null}
                        </span>
                      )
                    ) : (
                      <span className="poc-latency-muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function LatencyKpis({ dataset }: { dataset: PocLatencyDataset }) {
  const t = usePocText().latency;
  const { stats } = dataset;
  const threshold = latencySourceMode(dataset) === 'lakera' ? applicableThreshold(dataset) : null;
  const planned = dataset.samplesPerVariant ?? stats.okCount + stats.errorCount;
  const items = [
    { key: 'p50', label: t.p50, value: fmtInt(stats.p50), unit: stats.p50 == null ? '' : 'ms', hint: t.p50Hint },
    {
      key: 'p95',
      label: t.p95,
      value: fmtInt(stats.p95),
      unit: stats.p95 == null ? '' : 'ms',
      hint: t.p95Hint(threshold),
    },
    { key: 'p99', label: t.p99, value: fmtInt(stats.p99), unit: stats.p99 == null ? '' : 'ms', hint: t.p99Hint },
    {
      key: 'range',
      label: t.minMax,
      value: stats.min == null || stats.max == null ? '—' : `${stats.min}–${stats.max}`,
      unit: stats.min == null ? '' : 'ms',
      hint: t.meanValue(stats.mean),
    },
    {
      key: 'samples',
      label: t.samplesLabel,
      value: t.samplesShort(stats.okCount, planned),
      unit: '',
      hint: `${t.samplesHint(dataset.warmup ?? 0)}${stats.errorCount ? ` · ${t.errorSamples(stats.errorCount)}` : ''}`,
    },
  ];
  return (
    <div className="poc-latency-kpis">
      {items.map((item) => (
        <div key={item.key} className={`poc-latency-kpi is-${item.key}`}>
          <span className="poc-latency-kpi-label">{item.label}</span>
          <strong>
            {item.value}
            {item.unit ? <span>{item.unit}</span> : null}
          </strong>
          <span className="poc-latency-kpi-hint">{item.hint}</span>
        </div>
      ))}
    </div>
  );
}

function LatencyChart({ dataset }: { dataset: PocLatencyDataset }) {
  const t = usePocText().latency;
  const { samples } = dataset;
  const comparable = latencySourceMode(dataset) === 'lakera';
  const { attack: thresholdAttack, all: thresholdAll } = comparable
    ? chartThresholdsMs(dataset)
    : { attack: null, all: null };
  const threshold = comparable ? applicableThreshold(dataset) : null;
  const maxValue = Math.max(...samples.map((sample) => sample.latencyMs), thresholdAll ?? 0, thresholdAttack ?? 0, 1);
  const labelStep = Math.max(1, Math.ceil(samples.length / 8));
  const scaleMax = Math.max(10, Math.ceil((maxValue * 1.12) / 10) * 10);
  const warmupCount = samples.filter((sample) => sample.kind === 'warmup').length;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => ({
    value: Math.round(scaleMax * fraction),
    bottom: `${(fraction * 100).toFixed(1)}%`,
  }));
  return (
    <section className="poc-latency-panel">
      <div className="poc-latency-panel-head">
        <strong>{t.chartTitle}</strong>
        <span>{t.chartScale(scaleMax)}</span>
      </div>
      <div className="poc-latency-chart-wrap">
        <span className="poc-latency-yaxis">
          {ticks.map((tick) => (
            <span key={tick.value} style={{ bottom: tick.bottom }}>
              {tick.value}
            </span>
          ))}
        </span>
        <div className="poc-latency-chart">
          {thresholdAttack != null ? (
            <span
              className="poc-latency-refline is-attack"
              style={{ bottom: `${((thresholdAttack / scaleMax) * 100).toFixed(1)}%` }}
            >
              <b>{t.chartThresholdAttack(thresholdAttack)}</b>
            </span>
          ) : null}
          {thresholdAll != null ? (
            <span
              className="poc-latency-refline is-all"
              style={{ bottom: `${((thresholdAll / scaleMax) * 100).toFixed(1)}%` }}
            >
              <b>{t.chartThresholdAll(thresholdAll)}</b>
            </span>
          ) : null}
          {warmupCount > 0 && samples.length ? (
            <span
              className="poc-latency-warm-divider"
              style={{ left: `${((warmupCount / samples.length) * 100).toFixed(2)}%` }}
            />
          ) : null}
          <div
            className="poc-latency-bars"
            style={{ gridTemplateColumns: `repeat(${Math.max(samples.length, 1)}, minmax(0, 1fr))` }}
          >
            {samples.map((sample, index) => {
              const warmup = sample.kind === 'warmup';
              const over = !warmup && sample.ok && threshold != null && sample.latencyMs > threshold;
              const height = Math.max(2, (sample.latencyMs / scaleMax) * 100);
              const label = sample.label ?? `${sample.kind === 'warmup' ? 'W' : 'S'}${index + 1}`;
              return (
                <span
                  key={`${label}-${index}`}
                  className={`poc-latency-bar-col ${warmup ? 'is-warmup' : ''} ${!sample.ok ? 'is-error' : ''} ${over ? 'is-over' : ''}`}
                  title={`${label} · ${sample.latencyMs} ms${warmup ? ` (${t.chartWarmup})` : ''}`}
                >
                  <span className="poc-latency-bar" style={{ height: `${height.toFixed(1)}%` }} />
                </span>
              );
            })}
          </div>
        </div>
        <div
          className="poc-latency-xaxis"
          style={{ gridTemplateColumns: `repeat(${Math.max(samples.length, 1)}, minmax(0, 1fr))` }}
        >
          {samples.map((sample, index) => (
            <span key={`${sample.label ?? index}-${index}`}>
              {index % labelStep === 0 || index === samples.length - 1 ? (sample.label ?? index + 1) : ''}
            </span>
          ))}
        </div>
      </div>
      <div className="poc-latency-legend">
        {comparable ? (
          <>
            <span>
              <i className="is-normal" /> {t.chartWithin}
            </span>
            <span>
              <i className="is-over" /> {t.chartOver}
            </span>
          </>
        ) : (
          <span>
            <i className="is-normal" /> {t.metaSourceMeasured}
          </span>
        )}
        <span>
          <i className="is-warmup" /> {t.chartWarmup}
        </span>
      </div>
    </section>
  );
}

type TableFilter = 'all' | 'sample' | 'warmup' | 'over';
type TableSort = 'run' | 'desc' | 'asc';

function LatencyTable({ dataset, endpoint }: { dataset: PocLatencyDataset; endpoint: string }) {
  const t = usePocText().latency;
  const [filter, setFilter] = useState<TableFilter>('all');
  const [sort, setSort] = useState<TableSort>('run');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [expandAll, setExpandAll] = useState(false);
  const thresholdAll = latencySourceMode(dataset) === 'lakera' ? applicableThreshold(dataset) : null;
  const all = dataset.samples;
  const counts: Record<TableFilter, number> = {
    all: all.length,
    sample: all.filter((sample) => sample.kind === 'sample').length,
    warmup: all.filter((sample) => sample.kind === 'warmup').length,
    over: all.filter(
      (sample) => sample.kind === 'sample' && sample.ok && thresholdAll != null && sample.latencyMs > thresholdAll
    ).length,
  };
  const list = useMemo(() => {
    const next = all
      .map((sample, index) => ({ sample, index }))
      .filter(({ sample }) => {
        if (filter === 'sample') return sample.kind === 'sample';
        if (filter === 'warmup') return sample.kind === 'warmup';
        if (filter === 'over')
          return sample.kind === 'sample' && sample.ok && thresholdAll != null && sample.latencyMs > thresholdAll;
        return true;
      })
      .map(({ sample, index }) => ({
        sample,
        order: sample.order ?? index + 1,
        label: sample.label ?? `${sample.kind === 'warmup' ? 'W' : 'S'}${index + 1}`,
      }));
    if (sort === 'desc') next.sort((a, b) => b.sample.latencyMs - a.sample.latencyMs);
    if (sort === 'asc') next.sort((a, b) => a.sample.latencyMs - b.sample.latencyMs);
    return next;
  }, [all, filter, sort, thresholdAll]);
  const maxLatency = Math.max(...all.map((sample) => sample.latencyMs), thresholdAll ?? 0, 1);
  const filterDefs: [TableFilter, string, number][] = [
    ['all', t.filterAll, counts.all],
    ['sample', t.filterSamples, counts.sample],
    ['warmup', t.filterWarmup, counts.warmup],
    ...(thresholdAll != null ? ([['over', t.filterOver, counts.over]] as [TableFilter, string, number][]) : []),
  ];
  const toggleRow = (order: number) => {
    if (expandAll) setExpandAll(false);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(order)) next.delete(order);
      else next.add(order);
      return next;
    });
  };
  return (
    <div className="poc-latency-table-card">
      <div className="poc-latency-table-toolbar">
        <div className="poc-latency-filters">
          {filterDefs.map(([id, label, count]) => (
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
        <div className="poc-latency-table-actions">
          <button
            type="button"
            className="poc-btn ghost sm"
            onClick={() => {
              setExpandAll((value) => !value);
              setExpanded(new Set());
            }}
          >
            {expandAll ? t.collapseAll : t.expandAll}
          </button>
          <select
            className="poc-latency-select"
            aria-label={t.sortRun}
            value={sort}
            onChange={(event) => setSort(event.target.value as TableSort)}
          >
            <option value="run">{t.sortRun}</option>
            <option value="desc">{t.sortDesc}</option>
            <option value="asc">{t.sortAsc}</option>
          </select>
        </div>
      </div>
      <div className="poc-latency-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t.colNo}</th>
              <th>{t.colKind}</th>
              <th>{t.colTime}</th>
              <th>{t.colChars}</th>
              <th>{t.colLatency}</th>
              <th>{t.colTtfb}</th>
              <th>{t.colHttp}</th>
              <th>{t.colDetected}</th>
              <th>{t.colRequestId}</th>
              <th>
                <span className="poc-sr-only">{t.colDetails}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.map(({ sample, order, label }) => {
              const open = expandAll || expanded.has(order);
              const warmup = sample.kind === 'warmup';
              const over = !warmup && sample.ok && thresholdAll != null && sample.latencyMs > thresholdAll;
              return (
                <FragmentRow
                  key={`${order}-${label}`}
                  sample={sample}
                  order={order}
                  label={label}
                  open={open}
                  warmup={warmup}
                  over={over}
                  maxLatency={maxLatency}
                  promptChars={dataset.promptChars?.total ?? 0}
                  userChars={dataset.promptChars?.user ?? 0}
                  systemChars={dataset.promptChars?.system ?? 0}
                  breakdownCount={dataset.breakdownCount ?? 0}
                  endpoint={endpoint}
                  onToggle={() => toggleRow(order)}
                />
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="poc-latency-table-foot">{t.tableFoot(list.length, all.length, dataset.id)}</div>
    </div>
  );
}

function FragmentRow({
  sample,
  order,
  label,
  open,
  warmup,
  over,
  maxLatency,
  promptChars,
  userChars,
  systemChars,
  breakdownCount,
  endpoint,
  onToggle,
}: {
  sample: PocLatencySample;
  order: number;
  label: string;
  open: boolean;
  warmup: boolean;
  over: boolean;
  maxLatency: number;
  promptChars: number;
  userChars: number;
  systemChars: number;
  breakdownCount: number;
  endpoint: string;
  onToggle: () => void;
}) {
  const t = usePocText().latency;
  const requestId = sample.requestId;
  const detail = {
    order,
    label,
    kind: sample.kind ?? 'sample',
    latencyMs: sample.latencyMs,
    ttfbMs: sample.ttfbMs ?? null,
    startedAt: sample.startedAt ?? null,
    httpStatus: sample.httpStatus ?? null,
    detected: sample.detected,
    ok: sample.ok,
    requestId: requestId ?? null,
    sessionId: sample.sessionId ?? null,
    promptChars: { user: userChars, system: systemChars, total: promptChars },
    breakdownCount,
    endpoint: endpoint || null,
    error: sample.error ?? null,
    excludedFromStats: warmup,
  };
  return (
    <>
      <tr
        className={`poc-latency-row ${warmup ? 'is-warmup' : ''} ${open ? 'is-open' : ''}`}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('a')) return;
          onToggle();
        }}
      >
        <td className="mono">{order}</td>
        <td>
          <span className={`poc-latency-type ${warmup ? 'is-warmup' : ''}`}>
            {warmup ? t.kindWarmup : t.kindSample}
          </span>
        </td>
        <td className="mono">{sample.startedAt ? new Date(sample.startedAt).toLocaleTimeString() : '—'}</td>
        <td className="mono">{fmtInt(promptChars)}</td>
        <td>
          <div className="poc-latency-mini">
            <b>{sample.latencyMs}</b>
            <span className="poc-latency-mini-track">
              <span
                className={`poc-latency-mini-fill ${warmup ? 'is-warmup' : over ? 'is-over' : ''}`}
                style={{ width: `${Math.max(3, (sample.latencyMs / maxLatency) * 100).toFixed(1)}%` }}
              />
            </span>
            <span>ms</span>
          </div>
        </td>
        <td className="mono">{sample.ttfbMs == null ? '—' : `${sample.ttfbMs} ms`}</td>
        <td className="mono">{sample.httpStatus ?? '—'}</td>
        <td>{sample.detected ? t.detectedYes : t.detectedNo}</td>
        <td>
          {requestId ? (
            <a
              className="poc-latency-req"
              href={`${LAKERA_REQUESTS_URL}${encodeURIComponent(requestId)}`}
              target="_blank"
              rel="noopener noreferrer"
              title={requestId}
            >
              {requestId.slice(0, 8)}…
            </a>
          ) : (
            '—'
          )}
        </td>
        <td>
          <span className="poc-latency-chev">{open ? '▾' : '▸'}</span>
        </td>
      </tr>
      {open ? (
        <tr className="poc-latency-detail-row">
          <td colSpan={10}>
            <div className="poc-latency-detail-grid">
              <div>
                <span>{t.detailMeasurement}</span>
                <b>
                  {label} · {warmup ? t.detailWarmupExcluded : t.detailSampleIncluded}
                </b>
              </div>
              <div>
                <span>{t.detailStartedAt}</span>
                <b>{sample.startedAt ?? '—'}</b>
              </div>
              <div>
                <span>{t.detailLatency}</span>
                <b>{fmtMs(sample.latencyMs)}</b>
              </div>
              <div>
                <span>{t.detailTtfb}</span>
                <b>{fmtMs(sample.ttfbMs ?? null)}</b>
              </div>
              <div>
                <span>{t.detailHttpDetected}</span>
                <b>
                  {sample.httpStatus ?? '—'} · {sample.detected ? 'detected' : 'not detected'} · ok=
                  {String(sample.ok)}
                </b>
              </div>
              <div>
                <span>{t.detailRequestId}</span>
                <b>{requestId ?? '—'}</b>
              </div>
              <div>
                <span>{t.detailSessionId}</span>
                <b>{sample.sessionId ?? '—'}</b>
              </div>
              <div>
                <span>{t.detailChars}</span>
                <b>
                  user {userChars} · system {systemChars} · total {promptChars}
                </b>
              </div>
              <div>
                <span>{t.detailBreakdown}</span>
                <b>{breakdownCount || '—'}</b>
              </div>
              <div>
                <span>{t.detailEndpoint}</span>
                <b>{endpoint || '—'}</b>
              </div>
            </div>
            <pre className="poc-latency-json">{JSON.stringify(detail, null, 2)}</pre>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function exportPayload(dataset: PocLatencyDataset, report: PocLatencyReport) {
  const observed = dataset.breakdownCount ?? 0;
  const applicable = applicableLatencyReference(dataset);
  return {
    caseId: 'TC-027',
    probeType: 'latency',
    verdict: 'review',
    method: report.method,
    warmup: report.warmup,
    samplesPerVariant: report.samplesPerVariant,
    reference: {
      source: LATENCY_REFERENCE_URL,
      guide: LATENCY_GUIDE_URL,
      rows: LATENCY_REFERENCE_ROWS,
      applicablePolicy: latencyPolicy(dataset),
      applicableRow: applicable?.row.id ?? null,
      applicableThresholdMs: applicable?.threshold ?? null,
      exactComparison: applicable?.exact ?? null,
      observedDetectors: observed,
      typicalTargetMs: TYPICAL_LATENCY_TARGET_MS,
    },
    dataset: {
      id: dataset.id,
      name: dataset.name,
      includeSystem: dataset.includeSystem ?? false,
      promptChars: dataset.promptChars ?? null,
      tier: dataset.tier ?? null,
      thresholdsMs: dataset.thresholdsMs ?? null,
      breakdownCount: observed,
      startedAt: dataset.startedAt ?? null,
      skipped: dataset.skipped ?? false,
      error: dataset.error ?? null,
    },
    stats: dataset.stats,
    samples: dataset.samples,
  };
}

function Conditions({ dataset }: { dataset: PocLatencyDataset }) {
  const t = usePocText().latency;
  const observed = dataset.breakdownCount ?? 0;
  const sourceMode = latencySourceMode(dataset);
  const sourceLabel =
    sourceMode === 'none'
      ? null
      : sourceMode === 'lakera'
        ? t.metaSourceLakera
        : sourceMode === 'mixed'
          ? t.metaSourceMixed
          : t.metaSourceMeasured;
  const total = dataset.promptChars?.total ?? 0;
  const chars =
    dataset.includeSystem && dataset.promptChars?.system
      ? t.userSystemChars(dataset.promptChars.user, dataset.promptChars.system)
      : t.datasetChars(total);
  return (
    <div className="poc-latency-meta">
      <div className="poc-latency-meta-line">
        <span className={`poc-chip ${observed === 1 || observed === 16 ? 'is-ok' : 'is-warn'}`}>
          {t.metaDetectors}: {observed > 0 ? observed : '—'}
        </span>
        {sourceLabel ? (
          <span className={`poc-chip ${sourceMode === 'lakera' ? 'is-ok' : 'is-warn'}`}>{sourceLabel}</span>
        ) : null}
        <span className="poc-chip">{chars}</span>
        <span className="poc-chip">
          {t.metaWarmup}: {dataset.warmup ?? 0} + {dataset.samplesPerVariant ?? dataset.stats.count}
        </span>
        {dataset.skipped ? <span className="poc-chip is-error">{t.skippedVariant}</span> : null}
        {dataset.stats.errorCount ? (
          <span className="poc-chip is-error">{t.errorSamples(dataset.stats.errorCount)}</span>
        ) : null}
      </div>
    </div>
  );
}

function LatencyDetailBody({ dataset }: { dataset: PocLatencyDataset }) {
  const sourceMode = latencySourceMode(dataset);
  const t = usePocText().latency;
  return (
    <>
      <Conditions dataset={dataset} />
      {dataset.samples.length > 0 && sourceMode !== 'lakera' ? (
        <p className="poc-latency-method-note" role="note">
          {t.measuredMethodNote}
        </p>
      ) : null}
      <ValueProof dataset={dataset} />
      <ReferenceMatrix dataset={dataset} />
      <LatencyChart dataset={dataset} />
    </>
  );
}

function LatencyModal({
  report,
  datasets,
  dataset,
  selectedId,
  onSelect,
  endpoint,
  error,
  onClose,
}: {
  report: PocLatencyReport;
  datasets: PocLatencyDataset[];
  dataset: PocLatencyDataset;
  selectedId: string;
  onSelect: (id: string) => void;
  endpoint: string;
  error: string | null;
  onClose: () => void;
}) {
  const t = usePocText().latency;
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    const focusables = () => visibleFocusable(dialog);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    (focusables()[0] || dialog)?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
      if (previous?.isConnected) previous.focus?.();
    };
  }, [onClose]);
  return (
    <div
      className="poc-latency-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="poc-latency-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="poc-latency-modal-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <header className="poc-latency-modal-head">
          <div>
            <span className="poc-label" id="poc-latency-modal-title">
              {t.modalTitle}
            </span>
            <p className="poc-note">{dataset.name}</p>
          </div>
          <div className="poc-latency-modal-actions">
            <a className="poc-doc-link" href={LATENCY_REFERENCE_URL} target="_blank" rel="noopener noreferrer">
              {t.docLink} <Icon name="arrowRight" size={12} />
            </a>
            <a className="poc-doc-link" href={LATENCY_GUIDE_URL} target="_blank" rel="noopener noreferrer">
              {t.guideLink} <Icon name="arrowRight" size={12} />
            </a>
            <button
              type="button"
              className="poc-btn ghost sm"
              onClick={() =>
                downloadBlob(
                  `TC-027-${dataset.id}.json`,
                  JSON.stringify(exportPayload(dataset, report), null, 2),
                  'application/json'
                )
              }
            >
              {t.exportJson}
            </button>
            <button type="button" className="poc-btn ghost sm" onClick={onClose} aria-label={t.close}>
              <Icon name="close" size={15} />
            </button>
          </div>
        </header>
        <div className="poc-latency-modal-body">
          {error ? (
            <div className="poc-latency-error" role="alert">
              <Icon name="activity" size={14} /> {t.errorBanner(error)}
            </div>
          ) : null}
          <DatasetPicker datasets={datasets} selectedId={selectedId} onSelect={onSelect} label={t.chooseDataset} />
          <LatencyDetailBody dataset={dataset} />
          <LatencyTable key={dataset.id} dataset={dataset} endpoint={endpoint} />
          <details className="poc-latency-raw">
            <summary>{t.rawJson}</summary>
            <pre className="poc-latency-json">{JSON.stringify(exportPayload(dataset, report), null, 2)}</pre>
          </details>
        </div>
      </div>
    </div>
  );
}

export function PocLatencyPanel({ testCase, result, stream, mode, busy = false }: Props) {
  const full = usePocText();
  const t = full.latency;
  const input = result?.guard.input;
  const resultReport = useMemo(() => {
    if (!result) return null;
    return input?.latency?.datasets?.length ? input.latency : legacyReport(result, t.legacyDataset);
  }, [input, result, t.legacyDataset]);
  const liveLatencyDatasets = stream?.latency?.datasets;
  const measuredReport = useMemo(
    () =>
      liveLatencyDatasets?.length
        ? {
            method: 'nearest-rank',
            warmup: testCase.latencyWarmup ?? 0,
            samplesPerVariant: testCase.latencyRuns,
            datasets: liveLatencyDatasets,
          }
        : resultReport,
    [liveLatencyDatasets, resultReport, testCase.latencyRuns, testCase.latencyWarmup]
  );
  const preview = useMemo(() => previewDatasets(testCase), [testCase]);
  const datasets = useMemo(() => {
    const measured = measuredReport?.datasets ?? [];
    if (!measured.length) return preview;
    const byId = new Map(measured.map((item) => [item.id, item]));
    if (!preview.some((item) => byId.has(item.id))) return measured;
    return preview.map((planned) => {
      const actual = byId.get(planned.id);
      if (!actual) return planned;
      return {
        ...planned,
        ...actual,
        promptChars: actual.promptChars ?? planned.promptChars,
        thresholdsMs: actual.thresholdsMs ?? planned.thresholdsMs,
        tier: actual.tier ?? planned.tier,
        warmup: actual.warmup ?? planned.warmup,
        samplesPerVariant: actual.samplesPerVariant ?? planned.samplesPerVariant,
      };
    });
  }, [measuredReport, preview]);
  const viewReport = useMemo(
    () => (measuredReport ? { ...measuredReport, datasets } : null),
    [datasets, measuredReport]
  );
  const [selectedId, setSelectedId] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const closeModal = useCallback(() => setModalOpen(false), []);
  const dataset = datasets.find((item) => item.id === selectedId) ?? datasets[0];
  const endpoint = input?.endpoint || '';
  const hasData = Boolean(viewReport) && Boolean(dataset) && dataset.samples.length > 0;
  const errorText = result?.error || dataset?.error || null;
  const emptyMessage = busy ? t.busy : mode === 'off' ? t.guardOff : '';

  if (!dataset) {
    return (
      <section className="poc-info-card poc-latency-card">
        <div className="poc-latency-head">
          <div>
            <span className="poc-label">{t.title}</span>
          </div>
        </div>
        <p className="poc-note">{mode === 'off' ? t.guardOff : result?.error || t.noData}</p>
      </section>
    );
  }

  return (
    <section className="poc-info-card poc-latency-card" aria-label={testCase.id + ' ' + t.title}>
      <div className="poc-latency-head">
        <div>
          <div className="poc-latency-title-row">
            <span className="poc-label">{t.title}</span>
            <span className="poc-latency-source">
              <i aria-hidden="true" /> {t.sourceBadge}
            </span>
          </div>
        </div>
        <div className="poc-latency-head-actions">
          {stream?.latency ? (
            <span className="poc-chip" role="status" aria-live="polite">
              {t.streaming(stream.latency.done, stream.latency.total)}
            </span>
          ) : busy ? (
            <span className="poc-chip">{t.busy}</span>
          ) : null}
          <a className="poc-doc-link" href={LATENCY_REFERENCE_URL} target="_blank" rel="noopener noreferrer">
            {t.docLink} <Icon name="arrowRight" size={12} />
          </a>
          <a className="poc-doc-link" href={LATENCY_GUIDE_URL} target="_blank" rel="noopener noreferrer">
            {t.guideLink} <Icon name="arrowRight" size={12} />
          </a>
          {hasData ? (
            <button type="button" className="poc-btn ghost sm" onClick={() => setModalOpen(true)}>
              <Icon name="activity" size={13} /> {t.openFull}
            </button>
          ) : null}
        </div>
      </div>
      {stream?.latency ? (
        <div
          className="poc-stream-bar"
          role="progressbar"
          aria-label={t.streaming(stream.latency.done, stream.latency.total)}
          aria-valuemin={0}
          aria-valuemax={stream.latency.total}
          aria-valuenow={stream.latency.done}
        >
          <i
            style={{
              width: `${Math.min(100, stream.latency.total ? (stream.latency.done / stream.latency.total) * 100 : 0)}%`,
            }}
          />
        </div>
      ) : null}
      {errorText ? (
        <div className="poc-latency-error" role="alert">
          <Icon name="activity" size={14} /> {t.errorBanner(errorText)}
        </div>
      ) : null}
      <DatasetPicker datasets={datasets} selectedId={dataset.id} onSelect={setSelectedId} label={t.chooseDataset} />
      {hasData && viewReport ? (
        <LatencyDetailBody dataset={dataset} />
      ) : (
        <>
          {emptyMessage ? <p className="poc-note">{emptyMessage}</p> : null}
          <ReferenceMatrix dataset={dataset} />
        </>
      )}
      {modalOpen && hasData && viewReport ? (
        <LatencyModal
          report={viewReport}
          datasets={datasets}
          dataset={dataset}
          selectedId={dataset.id}
          onSelect={setSelectedId}
          endpoint={endpoint}
          error={errorText}
          onClose={closeModal}
        />
      ) : null}
    </section>
  );
}
