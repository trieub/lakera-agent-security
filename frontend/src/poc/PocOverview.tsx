import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react';
import { Icon } from '../components/Icon';
import { useCountUp } from '../hooks/useCountUp';
import { usePocConnections } from '../hooks/usePocConnections';
import { usePocText } from '../hooks/usePocText';
import { CANVAS_H, OUTCOME_H, ROW_GAP, SOURCE_H } from '../lib/flowGeometry';
import {
  caseStatus,
  connectionStatus,
  gatewayStatus,
  guardModeLabel,
  isBypass,
  pocInsights,
  traceStatus,
  verdictLabel,
  type pocStats,
} from '../lib/pocFormat';
import type { PocText } from '../lib/pocText';
import type {
  PocCase,
  PocCategory,
  PocManualMap,
  PocMeta,
  PocMode,
  PocProgress,
  PocResult,
  PocResultMap,
  PocRuntime,
} from '../types/poc';
import { ControlFlow, type Outcome, type Source, type Tone } from './ControlFlow';
import { PocDial, type DialNotch } from './PocDial';
import { PocStats } from './PocStats';

type Stats = ReturnType<typeof pocStats>;

const RECENT_LIMIT = 8;
/** Time a verdict comet needs from the gauge to its row (lib/flowField.ts). */
const COMET_MS = 1100;

function Count({ value }: { value: number }) {
  return <>{Math.round(useCountUp(value))}</>;
}

/** One verdict and its share of all runnable cases. During a run the row lights up when a result reaches it. */
function OutcomeRow({
  outcome,
  total,
  live,
  index,
}: {
  outcome: Outcome;
  total: number;
  live: boolean;
  index: number;
}) {
  const row = useRef<HTMLLIElement>(null);
  const before = useRef(outcome.value);
  useEffect(() => {
    const landed = live && outcome.tone !== 'idle' && outcome.value > before.current;
    before.current = outcome.value;
    if (!landed || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    row.current?.animate?.(
      [
        { boxShadow: '0 0 0 0 color-mix(in srgb, var(--tone) 55%, transparent)' },
        { boxShadow: '0 0 0 9px color-mix(in srgb, var(--tone) 0%, transparent)' },
      ],
      { duration: 800, delay: COMET_MS, easing: 'ease-out' }
    );
  }, [outcome.tone, outcome.value, live]);
  return (
    <li
      ref={row}
      data-flow={outcome.tone}
      className={`poc-outcome-row is-${outcome.tone} ${outcome.value ? '' : 'is-zero'}`}
      style={{ '--i': index, '--share': outcome.value / Math.max(total, 1) } as CSSProperties}
    >
      <i className={`poc-dot is-${outcome.tone}`} />
      <span>
        {outcome.label}
        {outcome.note ? <small> {outcome.note}</small> : null}
      </span>
      <strong>
        <Count value={outcome.value} />
      </strong>
    </li>
  );
}

/** One headline for the whole run, so the page answers "are we protected?" first. */
function posture(stats: Stats, total: number, mode: PocMode, t: PocText['posture']): { tone: Tone; title: string } {
  if (!stats.run) return { tone: 'idle', title: t.empty };
  if (stats.failing) return { tone: 'fail', title: t.failing(stats.failing) };
  if (mode === 'off') return { tone: 'bypassed', title: t.baseline(stats.run) };
  if (stats.review) return { tone: 'review', title: t.review(stats.review) };
  if (stats.run < total) return { tone: 'pass', title: t.partial(stats.pass) };
  return { tone: 'pass', title: t.allPassed };
}

type Props = {
  meta?: PocMeta;
  stats: Stats;
  mode: PocMode;
  runtime?: PocRuntime;
  cases: PocCase[];
  categories: PocCategory[];
  results: PocResultMap;
  manual: PocManualMap;
  busyIds: ReadonlySet<string>;
  locked: boolean;
  running: boolean;
  progress: PocProgress | null;
  controls: ReactNode;
  onRunAll: () => void;
  onStop: () => void;
  onExportJson: () => void;
  onExportCsv: () => void;
  onOpenCase: (caseId: string) => void;
  onSelectResult: (caseId: string) => void;
};

export function PocOverview({
  meta,
  stats,
  mode,
  runtime,
  cases,
  categories,
  results,
  manual,
  busyIds,
  locked,
  running,
  progress,
  controls,
  onRunAll,
  onStop,
  onExportJson,
  onExportCsv,
  onOpenCase,
  onSelectResult,
}: Props) {
  const t = usePocText();
  const connections = usePocConnections();
  const runnableCases = cases.filter((testCase) => testCase.runnable);
  const runnable = runnableCases.length;
  const insights = pocInsights(cases, results, mode);
  const state = posture(stats, runnable, mode, t.posture);
  const guard = runtime?.guard;
  const recent = cases
    .map((testCase) => ({ testCase, result: results[testCase.id]?.[mode] }))
    .filter((entry): entry is { testCase: PocCase; result: PocResult } => Boolean(entry.result))
    .sort((a, b) => b.result.startedAt.localeCompare(a.result.startedAt))
    .slice(0, RECENT_LIMIT);
  const sources: Source[] = [
    {
      id: 'guard',
      icon: 'shield',
      name: 'Lakera Guard',
      sub: guard?.active ? `${guardModeLabel(guard.mode)}, fail-${guard.failMode}` : t.guardOff,
      state: guard?.active ? 'ok' : 'warn',
    },
    { id: 'gateway', icon: 'gateway', name: 'AI Gateway', ...gatewayStatus(connections, t) },
    { id: 'assistant', icon: 'database', name: 'MCP / RAG', ...connectionStatus(connections, t) },
    { id: 'traces', icon: 'activity', name: 'Langfuse / Elastic', ...traceStatus(connections, t) },
  ];
  const outcomes: Outcome[] = [
    { tone: 'pass', label: t.overview.passed, value: stats.pass },
    { tone: 'review', label: t.overview.review, value: stats.review },
    {
      tone: 'fail',
      label: t.overview.failed,
      value: stats.fail + stats.error + (mode === 'off' ? stats.missed : 0),
      note: stats.error ? t.overview.errors(stats.error) : undefined,
    },
    {
      tone: 'bypassed',
      label: mode === 'on' ? t.verdict.bypassed : t.baselineVerdict,
      value: mode === 'off' ? stats.bypassed - stats.missed : stats.bypassed,
    },
    { tone: 'idle', label: t.overview.notRun, value: Math.max(0, runnable - stats.run) },
  ];
  const groups = categories
    .map((category, index) => ({
      category,
      index,
      items: cases.filter((testCase) => testCase.category === category.id),
    }))
    .filter((group) => group.items.length);
  const flowActive = running || busyIds.size > 0;
  const notches: DialNotch[] = runnableCases.map(({ id }) => {
    const result = results[id]?.[mode];
    // With POC on Guard OFF the purple row is the baseline, so an attack that a guarded case missed counts as failed.
    const failed = result?.verdict === 'error' || (mode === 'off' && result && isBypass(result));
    return { id, tone: failed ? 'fail' : (result?.verdict ?? 'idle'), busy: busyIds.has(id) };
  });

  return (
    <div className="poc-overview">
      <header className="poc-page-head">
        <h1 className={`is-${state.tone}`}>{state.title}</h1>
        <div className="poc-page-actions">
          {recent.length ? (
            <div className="poc-btn-group">
              <button type="button" className="poc-btn" onClick={onExportCsv}>
                <Icon name="download" size={15} /> CSV
              </button>
              <button type="button" className="poc-btn" onClick={onExportJson}>
                <Icon name="download" size={15} /> JSON
              </button>
            </div>
          ) : null}
          {running ? (
            <button type="button" className="poc-btn danger" onClick={onStop} disabled={progress?.phase === 'stopping'}>
              <Icon name="stop" size={15} /> {t.command.stop}
            </button>
          ) : (
            <button
              type="button"
              className="poc-btn primary"
              title={t.command.runAllHint}
              onClick={onRunAll}
              disabled={locked || !runnable}
            >
              <Icon name="play" size={15} /> {t.command.runAll}
            </button>
          )}
        </div>
        {controls}
      </header>

      <section
        className={`poc-panel poc-control ${flowActive ? 'is-active' : ''}`}
        aria-label={t.overview.controlPlane}
      >
        <div
          className="poc-control-body"
          style={
            {
              '--flow-h': `${CANVAS_H}px`,
              '--row-gap': `${ROW_GAP}px`,
              '--source-h': `${SOURCE_H - ROW_GAP}px`,
              '--outcome-h': `${OUTCOME_H - ROW_GAP}px`,
            } as CSSProperties
          }
        >
          <ul className="poc-sources" aria-label={t.overview.sources}>
            {sources.map((source, index) => (
              <li
                key={source.id}
                data-flow={source.id}
                className="poc-source-row"
                style={{ '--i': index } as CSSProperties}
              >
                <span className="poc-source-icon">
                  <Icon name={source.icon} size={18} />
                </span>
                <span className="poc-source-copy">
                  <strong>{source.name}</strong>
                  <span title={source.sub}>{source.sub}</span>
                </span>
                {source.state ? <i className={`poc-dot is-${source.state === 'ok' ? 'pass' : 'review'}`} /> : null}
              </li>
            ))}
          </ul>
          <div className="poc-flow">
            <ControlFlow
              sources={sources}
              outcomes={outcomes}
              notches={notches}
              active={flowActive}
              done={progress?.phase === 'done'}
            />
            <PocDial
              notches={notches}
              label={stats.scored ? t.stats.passRate(stats.passRate) : `${t.overview.ran} ${stats.run}/${runnable}`}
            >
              <strong>
                <Count value={stats.scored ? stats.passRate : stats.run} />
                <em>{stats.scored ? '%' : `/${runnable}`}</em>
              </strong>
              <span>{stats.scored ? t.overview.passRateLabel : t.overview.ran}</span>
            </PocDial>
          </div>
          <ul className="poc-outcomes" aria-label={t.overview.outcome}>
            {outcomes.map((outcome, index) => (
              <OutcomeRow key={outcome.tone} outcome={outcome} total={runnable} live={flowActive} index={index} />
            ))}
          </ul>
        </div>
        <PocStats meta={meta} stats={stats} insights={insights} />
      </section>

      <div className={`poc-overview-cols ${recent.length ? '' : 'is-single'}`}>
        <section className="poc-panel" aria-label={t.overview.categories}>
          <div className="poc-panel-head">
            <h2>{t.overview.categories}</h2>
            <span className="poc-count">{t.overview.caseCount(cases.length)}</span>
          </div>
          <div className="poc-coverage">
            {groups.map(({ category, index, items }) => {
              const done = items.filter(
                (testCase) => caseStatus(testCase, results[testCase.id]?.[mode], manual[testCase.id], t).tone === 'pass'
              ).length;
              return (
                <div className="poc-coverage-row" key={category.id}>
                  <span className="poc-coverage-name">
                    <b>G{index + 1}</b> {category.label}
                  </span>
                  <span className="poc-coverage-cells">
                    {items.map((testCase, column) => {
                      const result = results[testCase.id]?.[mode];
                      const status = caseStatus(testCase, result, manual[testCase.id], t);
                      const tone = result?.verdict === 'bypassed' ? 'bypassed' : status.tone;
                      const text = `${testCase.id} ${testCase.name}: ${status.label}`;
                      return (
                        <button
                          key={testCase.id}
                          type="button"
                          className={`poc-cell is-${tone} ${busyIds.has(testCase.id) ? 'is-busy' : ''}`}
                          style={{ '--i': index + column } as CSSProperties}
                          title={text}
                          aria-label={text}
                          onClick={() => (result ? onSelectResult(testCase.id) : onOpenCase(testCase.id))}
                        />
                      );
                    })}
                  </span>
                  <span className="poc-coverage-count">
                    {done}/{items.length}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {recent.length ? (
          <section className="poc-panel" aria-label={t.overview.latest}>
            <div className="poc-panel-head">
              <h2>{t.overview.latest}</h2>
            </div>
            <div className="poc-latest-list">
              {recent.map(({ testCase, result }, index) => (
                <button
                  key={testCase.id}
                  type="button"
                  className="poc-latest-row"
                  style={{ '--i': index } as CSSProperties}
                  onClick={() => onSelectResult(testCase.id)}
                  disabled={busyIds.has(testCase.id)}
                >
                  <span className="poc-latest-id">{testCase.id}</span>
                  <span className="poc-latest-name">{testCase.name}</span>
                  <span className="poc-latest-time">{result.durationMs} ms</span>
                  <span className={`poc-row-status is-${result.verdict}`}>{verdictLabel(result, t)}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
