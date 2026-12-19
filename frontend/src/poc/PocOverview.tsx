import { type CSSProperties, type ReactNode, useId } from 'react';
import { Icon } from '../components/Icon';
import { useCountUp } from '../hooks/useCountUp';
import { usePocBrand, usePocText } from '../hooks/usePocText';
import { CANVAS_H, OUTCOME_H, SOURCE_H } from '../lib/flowGeometry';
import { caseStatus, guardModeLabel, pocInsights, shortModel, type pocStats } from '../lib/pocFormat';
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
import { PocDonut } from './PocDonut';
import { PocStats } from './PocStats';

type Stats = ReturnType<typeof pocStats>;

const RECENT_LIMIT = 8;

// Thin, broken planetary ring system around the verdict gauge: back half behind the disc, front half over it.
const PLANET_RINGS = [
  {
    radius: 158,
    width: 0.65,
    tone: 'bright',
    back: 0.48,
    front: 0.9,
    dash: '8.2 6.1 9 3.6 9.2 4.1 8.1 5.1 9.7 9.6 8.6 6.5 5.2 7',
    offset: 0,
  },
  {
    radius: 153,
    width: 0.4,
    tone: 'soft',
    back: 0.32,
    front: 0.5,
    dash: '7.8 5.2 7.7 7 5.9 6.5 4 6.3 5.7 7.4 4.8 4.4 8.1 7.9 3 8.3',
    offset: 8,
  },
  {
    radius: 147,
    width: 0.7,
    tone: 'mid',
    back: 0.42,
    front: 0.72,
    dash: '4.9 7.3 7.6 7.5 7.8 7.1 8 3.9 9.4 6.6 6.8 6.7 10.4 6',
    offset: 24,
  },
  {
    radius: 141,
    width: 0.35,
    tone: 'soft',
    back: 0.28,
    front: 0.46,
    dash: '7.2 5.4 4.8 8.4 7.8 5.1 4.5 8.1 6.4 8.5 4.7 7.3 6.3 7.4 3.3 4.8',
    offset: 13,
  },
  {
    radius: 134,
    width: 0.75,
    tone: 'bright',
    back: 0.36,
    front: 0.78,
    dash: '7 8.1 10.5 10 10.6 4.7 7.6 6 6.7 10.1 10.6 8.1',
    offset: 40,
  },
  {
    radius: 126,
    width: 0.45,
    tone: 'mid',
    back: 0.3,
    front: 0.52,
    dash: '9.4 8.3 6.9 6.9 10.4 8.5 3.9 9.1 5.6 5.9 8.4 3.9 7.5 5.3',
    offset: 5,
  },
  {
    radius: 118,
    width: 0.35,
    tone: 'soft',
    back: 0.24,
    front: 0.4,
    dash: '4.5 11.7 7.9 7.8 7.7 8.3 6.3 7.1 3.6 4.8 7.5 5.9 3.3 5.4 3.4 4.8',
    offset: 30,
  },
] as const;

// A few scattered four-point glints and dust specks drifting around the rings.
const SPARKLE_PATH =
  'M0 -1 C0.12 -0.24 0.24 -0.12 1 0 C0.24 0.12 0.12 0.24 0 1 C-0.12 0.24 -0.24 0.12 -1 0 C-0.24 -0.12 -0.12 -0.24 0 -1 Z';

const PLANET_SPARKLES: readonly {
  x: number;
  y: number;
  size: number;
  tone: 'bright' | 'mid' | 'soft';
  dur: number;
  delay: number;
  dot?: boolean;
}[] = [
  { x: 37.6, y: 97.2, size: 3.2, tone: 'bright', dur: 6.2, delay: -5.4 },
  { x: 64.3, y: 145.6, size: 3.6, tone: 'mid', dur: 5.9, delay: -2.0 },
  { x: 295.6, y: 26.1, size: 3.4, tone: 'soft', dur: 5.5, delay: -5.5 },
  { x: 27.1, y: 136.2, size: 3.6, tone: 'mid', dur: 4.4, delay: -1.7 },
  { x: 289.5, y: 53.9, size: 3.5, tone: 'mid', dur: 4.4, delay: -1.9 },
  { x: 263.1, y: 116.7, size: 1.9, tone: 'bright', dur: 5.1, delay: -5.3, dot: true },
  { x: 251.3, y: 45.1, size: 3.7, tone: 'bright', dur: 4.9, delay: -2.4 },
  { x: 298.5, y: 94.2, size: 3.3, tone: 'soft', dur: 4.7, delay: -5.7 },
  { x: 321.5, y: 76.8, size: 1.8, tone: 'mid', dur: 6.1, delay: -4.1, dot: true },
  { x: 71.2, y: 97.0, size: 3.6, tone: 'bright', dur: 4.1, delay: -5.0 },
  { x: 271.6, y: 84.6, size: 1.7, tone: 'bright', dur: 4.9, delay: -1.3, dot: true },
  { x: 320.2, y: 44.4, size: 1.9, tone: 'bright', dur: 3.8, delay: -1.9, dot: true },
  { x: 89.5, y: 159.2, size: 3.0, tone: 'bright', dur: 5.4, delay: -2.6 },
  { x: 78.2, y: 67.6, size: 2.8, tone: 'soft', dur: 3.8, delay: -0.9 },
  { x: 112.0, y: 25.0, size: 1.8, tone: 'mid', dur: 5.8, delay: -3.2, dot: true },
  { x: 232.0, y: 27.0, size: 2.8, tone: 'soft', dur: 4.6, delay: -4.4 },
  { x: 242.0, y: 147.0, size: 2.6, tone: 'mid', dur: 5.2, delay: -1.5 },
];

function PlanetRings({ layer, clipId }: { layer: 'back' | 'front'; clipId: string }) {
  const front = layer === 'front';
  return (
    <svg className={`poc-planet-rings is-${layer}`} viewBox="0 0 340 190" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={clipId}>
          {front ? <rect x="0" y="94.5" width="340" height="95.5" /> : <rect x="0" y="0" width="340" height="95.5" />}
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <g transform="translate(170 95) rotate(-14) scale(1 0.27)">
          <g className="poc-ring-spin">
            {PLANET_RINGS.map((band) => (
              <circle
                key={band.radius}
                className={`poc-planet-band is-${band.tone}`}
                r={band.radius}
                pathLength="100"
                strokeWidth={band.width}
                strokeDasharray={band.dash}
                strokeDashoffset={band.offset}
                opacity={front ? band.front : band.back}
              />
            ))}
          </g>
        </g>
      </g>
      {front ? (
        <g className="poc-planet-sparkles">
          {PLANET_SPARKLES.map((sparkle) => (
            <g
              key={`${sparkle.x}-${sparkle.y}`}
              transform={`translate(${sparkle.x} ${sparkle.y}) scale(${sparkle.size})`}
            >
              {sparkle.dot ? (
                <circle
                  className={`poc-sparkle is-dot is-${sparkle.tone}`}
                  r="0.62"
                  style={{ '--spark-dur': `${sparkle.dur}s`, '--spark-delay': `${sparkle.delay}s` } as CSSProperties}
                />
              ) : (
                <path
                  className={`poc-sparkle is-${sparkle.tone}`}
                  d={SPARKLE_PATH}
                  style={{ '--spark-dur': `${sparkle.dur}s`, '--spark-delay': `${sparkle.delay}s` } as CSSProperties}
                />
              )}
            </g>
          ))}
        </g>
      ) : null}
    </svg>
  );
}

function Count({ value, suffix = '' }: { value: number; suffix?: string }) {
  return (
    <>
      {Math.round(useCountUp(value))}
      {suffix}
    </>
  );
}

/** One headline for the whole run, so the page answers "are we protected?" first. */
function posture(stats: Stats, total: number, mode: PocMode, t: PocText['posture']): { tone: Tone; title: string } {
  const failing = stats.fail + stats.error;
  if (!stats.run) return { tone: 'idle', title: t.empty };
  if (failing) return { tone: 'fail', title: t.failing(failing) };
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
  model: string;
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
  model,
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
  const brand = usePocBrand();
  const ringId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const runnable = cases.filter((testCase) => testCase.runnable).length;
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
    {
      id: 'gateway',
      icon: 'gateway',
      name: 'AI Gateway',
      sub: shortModel(model),
      state: runtime?.gatewayOnline ? 'ok' : 'warn',
    },
    { id: 'assistant', icon: 'database', name: 'MCP / RAG', sub: brand.assistantName },
    {
      id: 'catalog',
      icon: 'file',
      name: 'Catalog',
      sub: `v${meta?.version ?? '—'}`,
    },
  ];
  const outcomes: Outcome[] = [
    { tone: 'pass', label: t.overview.passed, value: stats.pass },
    { tone: 'review', label: t.overview.review, value: stats.review },
    { tone: 'fail', label: t.overview.failed, value: stats.fail + stats.error },
    { tone: 'bypassed', label: t.overview.bypassed, value: stats.bypassed },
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
  const maxOutcome = Math.max(...outcomes.map((outcome) => outcome.value), 1);

  return (
    <div className="poc-overview">
      <header className="poc-page-head">
        <div className="poc-page-heading">
          <h1 className={`is-${state.tone}`}>{state.title}</h1>
          {controls}
        </div>
        <div className="poc-page-actions">
          <div className="poc-btn-group">
            <button type="button" className="poc-btn" onClick={onExportCsv}>
              <Icon name="download" size={15} /> CSV
            </button>
            <button type="button" className="poc-btn" onClick={onExportJson}>
              <Icon name="download" size={15} /> JSON
            </button>
          </div>
          {running ? (
            <button type="button" className="poc-btn danger" onClick={onStop} disabled={progress?.phase === 'stopping'}>
              <Icon name="stop" size={15} /> {t.command.stop}
            </button>
          ) : (
            <button type="button" className="poc-btn primary" onClick={onRunAll} disabled={locked || !runnable}>
              <Icon name="play" size={15} /> {t.command.runAll}
            </button>
          )}
        </div>
      </header>

      <section
        className={`poc-panel poc-control ${flowActive ? 'is-active' : ''}`}
        aria-label={t.overview.controlPlane}
      >
        <div className="poc-panel-head">
          <div className="poc-control-title">
            <h2>{t.overview.controlPlane}</h2>
          </div>
        </div>
        <div
          className="poc-control-body"
          style={
            {
              '--flow-h': `${CANVAS_H}px`,
              '--source-h': `${SOURCE_H}px`,
              '--outcome-h': `${OUTCOME_H}px`,
            } as CSSProperties
          }
        >
          <ul className="poc-sources" aria-label={t.overview.sources}>
            {sources.map((source, index) => (
              <li
                key={source.id}
                data-flow={source.id}
                className={`poc-source-row ${source.state === 'warn' ? 'is-warn' : 'is-ok'}`}
                style={{ '--i': index } as CSSProperties}
              >
                <span className="poc-source-icon">
                  <Icon name={source.icon} size={17} />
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
            <ControlFlow sources={sources} outcomes={outcomes} active={flowActive} done={progress?.phase === 'done'} />
            <div className="poc-flow-core">
              <span className="poc-planet-glow" aria-hidden="true" />
              <PlanetRings layer="back" clipId={`${ringId}-back`} />
              <span
                key={progress?.phase === 'done' ? 'done' : 'live'}
                className={`poc-core is-${state.tone} ${running ? 'is-running' : ''} ${progress?.phase === 'done' ? 'is-done' : ''}`}
                aria-hidden="true"
              />
              <PocDonut
                segments={outcomes.filter((outcome) => outcome.tone !== 'idle')}
                total={runnable}
                size={160}
                stroke={12}
                label={stats.scored ? t.stats.passRate(stats.passRate) : t.overview.passRateLabel}
              >
                {stats.scored ? (
                  <strong>
                    <Count value={stats.passRate} suffix="%" />
                  </strong>
                ) : (
                  <strong>—</strong>
                )}
                <span>{t.overview.passRateLabel}</span>
              </PocDonut>
              <PlanetRings layer="front" clipId={`${ringId}-front`} />
            </div>
          </div>
          <ul className="poc-outcomes" aria-label={t.overview.outcome}>
            {outcomes.map((outcome, index) => (
              <li
                key={outcome.tone}
                data-flow={outcome.tone}
                className={`poc-outcome-row is-${outcome.tone} ${outcome.value ? 'is-live' : 'is-zero'}`}
                style={{ '--i': index, '--share': Math.max(0, outcome.value / maxOutcome) } as CSSProperties}
              >
                <i className={`poc-dot is-${outcome.tone}`} />
                <span>{outcome.label}</span>
                <span className="poc-outcome-meter" aria-hidden="true">
                  <i />
                </span>
                <strong>
                  <Count value={outcome.value} />
                </strong>
              </li>
            ))}
          </ul>
        </div>
        <PocStats meta={meta} runnable={runnable} stats={stats} insights={insights} />
      </section>

      <div className="poc-overview-cols">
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

        <section className="poc-panel" aria-label={t.overview.latest}>
          <div className="poc-panel-head">
            <h2>{t.overview.latest}</h2>
          </div>
          {recent.length ? (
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
                  <span className={`poc-row-status is-${result.verdict}`}>{t.verdict[result.verdict]}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="poc-overview-empty">{t.overview.noResults}</p>
          )}
        </section>
      </div>
    </div>
  );
}
