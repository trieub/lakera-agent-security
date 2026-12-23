import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { createPortal } from 'react-dom';
import { PocSegmented } from './PocSegmented';
import { downloadBlob } from '../lib/download';
import {
  applicableLatencyReference,
  LATENCY_GUIDE_URL,
  LATENCY_REFERENCE_ROWS,
  LATENCY_REFERENCE_URL,
  LAKERA_REQUESTS_URL,
  latencyContentTier,
  latencyPolicy,
  rowTargetMs,
  summarizeLatencySamples,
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

type Props = {
  testCase: PocCase;
  result?: PocResult;
  stream?: PocStreamState;
  mode: PocMode;
  systemPrompt: boolean;
  busy?: boolean;
};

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

/** Only scored inputs have a target; for the others the reference figure would look like one. */
const targetOf = ({ scored, targetMs }: PocLatencyDataset) => (scored ? (targetMs ?? null) : null);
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
function previewDatasets(testCase: PocCase, systemPrompt: boolean): PocLatencyDataset[] {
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
      includeSystem: variant.includeSystem && systemPrompt,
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

function InputPicker({
  datasets,
  selectedId,
  onSelect,
}: {
  datasets: PocLatencyDataset[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const t = usePocText().latency;
  if (datasets.length < 2) return null;
  return (
    <PocSegmented label={t.chooseDataset} activeKey={selectedId}>
      {datasets.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          aria-pressed={selectedId === id}
          className={selectedId === id ? 'is-active' : ''}
          onClick={() => onSelect(id)}
        >
          {t.shortName(name)}
        </button>
      ))}
    </PocSegmented>
  );
}

/** Lakera's published p95 per size and detector count; the row that sets the target of the shown input is marked. */
function ReferenceTable({ dataset }: { dataset: PocLatencyDataset }) {
  const t = usePocText().latency;
  const content = dataset.breakdownCount ? latencyContentTier(dataset) : null;
  const activeId = content ? `${content}-${latencyPolicy(dataset)}` : null;
  const detectors = dataset.breakdownCount ?? 0;
  return (
    <details className="pm-more">
      <summary id="pm-latency-reference">
        {t.refTitle} <Icon name="chevronDown" size={13} />
      </summary>
      <div className="pm-more-body">
        <div className="pm-table-scroll" tabIndex={0} role="region" aria-labelledby="pm-latency-reference">
          <table className="pm-table">
            <thead>
              <tr>
                <th>{t.refColContent}</th>
                <th>{t.refColPolicy}</th>
                <th className="num">{t.refColRef}</th>
                <th className="num">{t.refColTarget}</th>
              </tr>
            </thead>
            <tbody>
              {LATENCY_REFERENCE_ROWS.map((row) => (
                <tr key={row.id} className={row.id === activeId ? 'is-chosen' : undefined}>
                  <td>{row.content === '1k' ? t.refContent1k : t.refContent5k}</td>
                  <td>{row.policy === 'attack' ? t.refAttack : t.refDefault}</td>
                  <td className="num">{row.p95} ms</td>
                  <td className="num">≤ {rowTargetMs(row.p95)} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="poc-note">
          {t.refNote} {detectors > 1 && detectors !== 16 ? `${t.refDetectors(detectors)} ` : ''}
          {t.twoStageNote}
        </p>
        <p className="pm-links">
          <a className="poc-doc-link" href={LATENCY_REFERENCE_URL} target="_blank" rel="noopener noreferrer">
            {t.docLink}
          </a>
          <a className="poc-doc-link" href={LATENCY_GUIDE_URL} target="_blank" rel="noopener noreferrer">
            {t.guideLink}
          </a>
        </p>
      </div>
    </details>
  );
}

function LatencyStats({ dataset, busy }: { dataset: PocLatencyDataset; busy: boolean }) {
  const t = usePocText().latency;
  const { stats, lakeraStats } = dataset;
  const items: [string, string][] = [
    [t.p50, fmtMs(stats.p50)],
    [t.p95, fmtMs(stats.p95)],
    [t.p99, fmtMs(stats.p99)],
    [t.minMax, stats.min == null || stats.max == null ? '—' : `${stats.min}–${stats.max} ms`],
    [t.lakeraTitle, lakeraStats?.p95 == null ? (busy ? '—' : t.lakeraMissing) : `${lakeraStats.p95} ms`],
  ];
  return (
    <dl className="pm-facts is-large">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function LatencyChart({ dataset }: { dataset: PocLatencyDataset }) {
  const t = usePocText().latency;
  const { samples } = dataset;
  const target = targetOf(dataset);
  const maxValue = Math.max(...samples.map((sample) => sample.latencyMs), target ?? 0, 1);
  // Four equal, round steps, so that every grid line carries a number that can be read.
  const step =
    [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2500, 5000].find((size) => size * 4 >= maxValue) ?? maxValue / 4;
  const scaleMax = step * 4;
  const percent = (value: number) => `${((value / scaleMax) * 100).toFixed(1)}%`;
  const hasWarmup = samples.some(({ kind }) => kind === 'warmup');
  const hasOver = target != null && samples.some(({ kind, latencyMs }) => kind === 'sample' && latencyMs > target);
  return (
    <figure className="pm-chart">
      <figcaption>
        {t.chartTitle}
        {hasWarmup ? <span className="is-warmup">{t.chartWarmup}</span> : null}
        {hasOver ? <span className="is-over">{t.chartOver}</span> : null}
      </figcaption>
      <div className="pm-chart-plot">
        {[0, 1, 2, 3, 4].map((line) => (
          <span key={line} className="pm-chart-line" style={{ bottom: percent(step * line) }}>
            <small>{Math.round(step * line)}</small>
          </span>
        ))}
        {target != null ? (
          <span className="pm-chart-line is-target" style={{ bottom: percent(target) }}>
            <b>{t.chartTarget(target)}</b>
          </span>
        ) : null}
        <div className="pm-chart-bars">
          {samples.map((sample, index) => {
            const warmup = sample.kind === 'warmup';
            const over = !warmup && target != null && sample.latencyMs > target;
            const label = sample.label ?? `${warmup ? 'W' : 'S'}${index + 1}`;
            return (
              <span
                key={`${label}-${index}`}
                className={`${warmup ? 'is-warmup' : ''} ${!sample.ok || over ? 'is-over' : ''}`}
                data-tip={`${label}: ${sample.latencyMs} ms`}
              >
                <i style={{ height: percent(sample.latencyMs) }} />
              </span>
            );
          })}
        </div>
      </div>
    </figure>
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
  const target = targetOf(dataset);
  const all = dataset.samples;
  const counts: Record<TableFilter, number> = {
    all: all.length,
    sample: all.filter((sample) => sample.kind === 'sample').length,
    warmup: all.filter((sample) => sample.kind === 'warmup').length,
    over: all.filter((sample) => sample.kind === 'sample' && sample.ok && target != null && sample.latencyMs > target)
      .length,
  };
  const list = useMemo(() => {
    const next = all
      .map((sample, index) => ({ sample, index }))
      .filter(({ sample }) => {
        if (filter === 'sample') return sample.kind === 'sample';
        if (filter === 'warmup') return sample.kind === 'warmup';
        if (filter === 'over')
          return sample.kind === 'sample' && sample.ok && target != null && sample.latencyMs > target;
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
  }, [all, filter, sort, target]);
  const maxLatency = Math.max(...all.map((sample) => sample.latencyMs), target ?? 0, 1);
  const filterDefs: [TableFilter, string, number][] = [
    ['all', t.filterAll, counts.all],
    ['sample', t.filterSamples, counts.sample],
    ['warmup', t.filterWarmup, counts.warmup],
    ...(target != null ? ([['over', t.filterOver, counts.over]] as [TableFilter, string, number][]) : []),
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
        <div className="pm-filters">
          {filterDefs.map(([id, label, count]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label} <span>{count}</span>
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
              const over = !warmup && sample.ok && target != null && sample.latencyMs > target;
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
      <div className="poc-latency-table-foot">{t.tableFoot(list.length, all.length)}</div>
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
    lakeraLatencyMs: sample.lakeraLatencyMs ?? null,
    newConnection: sample.newConnection ?? null,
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
                <span>{t.detailLakera}</span>
                <b>{fmtMs(sample.lakeraLatencyMs)}</b>
              </div>
              <div>
                <span>{t.detailConnection}</span>
                <b>
                  {sample.newConnection == null ? '—' : sample.newConnection ? t.connectionNew : t.connectionReused}
                </b>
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

function exportPayload(dataset: PocLatencyDataset, report: PocLatencyReport, endpoint: string) {
  const observed = dataset.breakdownCount ?? 0;
  const applicable = applicableLatencyReference(dataset);
  return {
    caseId: 'TC-027',
    probeType: 'latency',
    method: report.method,
    warmup: report.warmup,
    samplesPerVariant: report.samplesPerVariant,
    reference: {
      source: LATENCY_REFERENCE_URL,
      guide: LATENCY_GUIDE_URL,
      rows: LATENCY_REFERENCE_ROWS,
      applicablePolicy: latencyPolicy(dataset),
      applicableRow: applicable?.row.id ?? null,
      publishedP95Ms: applicable?.threshold ?? null,
      exactComparison: applicable?.exact ?? null,
      observedDetectors: observed,
    },
    endpoint: endpoint || null,
    check: report.checks?.find(({ key }) => key === dataset.id) ?? null,
    dataset: {
      id: dataset.id,
      name: dataset.name,
      includeSystem: dataset.includeSystem ?? false,
      promptChars: dataset.promptChars ?? null,
      tier: dataset.tier ?? null,
      targetMs: dataset.targetMs ?? null,
      scored: dataset.scored ?? null,
      newConnections: dataset.newConnections ?? null,
      breakdownCount: observed,
      startedAt: dataset.startedAt ?? null,
      skipped: dataset.skipped ?? false,
      error: dataset.error ?? null,
    },
    /** Round trip. */
    stats: dataset.stats,
    lakeraStats: dataset.lakeraStats ?? null,
    samples: dataset.samples,
  };
}

function LatencyModal({
  report,
  datasets,
  dataset,
  selectedId,
  onSelect,
  endpoint,
  onClose,
}: {
  report: PocLatencyReport;
  datasets: PocLatencyDataset[];
  dataset: PocLatencyDataset;
  selectedId: string;
  onSelect: (id: string) => void;
  endpoint: string;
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
  // The tab animates in, and an animated ancestor would hold the fixed backdrop inside the panel.
  return createPortal(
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
            <h2 className="pm-title" id="poc-latency-modal-title">
              {t.modalTitle}
            </h2>
          </div>
          <div className="poc-latency-modal-actions">
            <button
              type="button"
              className="poc-btn ghost sm"
              onClick={() =>
                downloadBlob(
                  `TC-027-${dataset.id}.json`,
                  JSON.stringify(exportPayload(dataset, report, endpoint), null, 2),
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
          <InputPicker datasets={datasets} selectedId={selectedId} onSelect={onSelect} />
          <LatencyTable key={dataset.id} dataset={dataset} endpoint={endpoint} />
          <details className="poc-latency-raw">
            <summary>{t.rawJson}</summary>
            <pre className="poc-latency-json">{JSON.stringify(exportPayload(dataset, report, endpoint), null, 2)}</pre>
          </details>
        </div>
      </div>
    </div>,
    document.querySelector('.poc-app') ?? document.body
  );
}

export function PocLatencyPanel({ testCase, result, stream, mode, systemPrompt, busy = false }: Props) {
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
  const preview = useMemo(() => previewDatasets(testCase, systemPrompt), [testCase, systemPrompt]);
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
  const emptyMessage = mode === 'off' ? t.guardOff : t.noData;

  if (!dataset) {
    return (
      <section className="poc-info-card pm-panel">
        <div className="pm-section">
          <h2 className="pm-title">{t.title}</h2>
          <p className="poc-note">{emptyMessage}</p>
        </div>
      </section>
    );
  }

  const chars = dataset.promptChars?.total ?? 0;
  const conditions = [
    t.recordCount(dataset.samplesPerVariant ?? dataset.stats.count, dataset.warmup ?? 0),
    dataset.includeSystem && !dataset.promptChars?.system ? t.charsWithSystem(chars) : t.datasetChars(chars),
    hasData && dataset.newConnections != null ? t.metaConnections(dataset.newConnections, dataset.stats.count) : null,
    endpoint ? endpoint.replace(/^https?:\/\//, '') : null,
  ].filter(Boolean);
  return (
    <section className="poc-info-card pm-panel" aria-label={testCase.id + ' ' + t.title}>
      <div className="pm-section">
        <header className="pm-head">
          <h2 className="pm-title">{t.title}</h2>
          <InputPicker datasets={datasets} selectedId={dataset.id} onSelect={setSelectedId} />
          {hasData && viewReport ? (
            <button type="button" className="poc-btn ghost sm" onClick={() => setModalOpen(true)}>
              {t.openFull}
            </button>
          ) : null}
        </header>
        {hasData ? (
          <>
            <LatencyStats dataset={dataset} busy={busy} />
            <LatencyChart dataset={dataset} />
          </>
        ) : busy ? null : (
          <p className="poc-note">{dataset.skipped ? t.skippedVariant : emptyMessage}</p>
        )}
        {dataset.error ? <p className="poc-result-error">{dataset.error}</p> : null}
        <p className="poc-note">{conditions.join(', ')}.</p>
      </div>
      <div className="pm-section">
        <ReferenceTable dataset={dataset} />
      </div>
      {modalOpen && hasData && viewReport ? (
        <LatencyModal
          report={viewReport}
          datasets={datasets}
          dataset={dataset}
          selectedId={dataset.id}
          onSelect={setSelectedId}
          endpoint={endpoint}
          onClose={closeModal}
        />
      ) : null}
    </section>
  );
}
