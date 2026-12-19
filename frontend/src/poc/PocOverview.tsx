import type { ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { usePocBrand, usePocText } from '../hooks/usePocText';
import { guardModeLabel, shortModel, type pocStats } from '../lib/pocFormat';
import type { PocCase, PocCategory, PocMeta, PocMode, PocResultMap, PocRuntime } from '../types/poc';
import { PocStats } from './PocStats';

type Stats = ReturnType<typeof pocStats>;

type Props = {
  meta?: PocMeta;
  stats: Stats;
  mode: PocMode;
  runtime?: PocRuntime;
  model: string;
  cases: PocCase[];
  categories: PocCategory[];
  results: PocResultMap;
  busyIds: ReadonlySet<string>;
  locked: boolean;
  running: boolean;
  progress: ReactNode;
  onRunAll: () => void;
  onExportJson: () => void;
  onExportCsv: () => void;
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
  busyIds,
  locked,
  running,
  progress,
  onRunAll,
  onExportJson,
  onExportCsv,
  onSelectResult,
}: Props) {
  const t = usePocText();
  const brand = usePocBrand();
  const failed = stats.fail + stats.error;
  const scored = stats.scored;
  const ringPercent = scored ? stats.passRate : 0;
  const runnableTotal = meta?.executable ?? cases.filter((testCase) => testCase.runnable).length;
  const notRun = Math.max(0, runnableTotal - stats.run);
  const recent = cases
    .map((testCase) => ({ testCase, result: results[testCase.id]?.[mode] }))
    .filter((entry): entry is { testCase: PocCase; result: NonNullable<typeof entry.result> } => Boolean(entry.result))
    .sort((a, b) => b.result.startedAt.localeCompare(a.result.startedAt))
    .slice(0, 6);
  const categoryStats = categories.map((category) => {
    const items = cases.filter((testCase) => testCase.category === category.id);
    const passed = items.filter((testCase) => results[testCase.id]?.[mode]?.verdict === 'pass').length;
    const reviewed = items.filter((testCase) => results[testCase.id]?.[mode]?.verdict === 'review').length;
    const failedCount = items.filter((testCase) => {
      const verdict = results[testCase.id]?.[mode]?.verdict;
      return verdict === 'fail' || verdict === 'error';
    }).length;
    return { category, total: items.length, passed, reviewed, failedCount };
  });
  const sources = [
    {
      icon: 'shield' as const,
      name: 'Lakera Guard',
      sub: runtime?.guard.active ? `${guardModeLabel(runtime.guard.mode)} · ${runtime.guard.failMode}` : t.guardOff,
      state: runtime?.guard.active ? 'ok' : 'warn',
      badge: runtime?.guard.active ? guardModeLabel(runtime.guard.mode) : 'OFF',
    },
    {
      icon: 'bot' as const,
      name: 'Model gateway',
      sub: shortModel(model),
      state: runtime?.gatewayOnline ? 'ok' : 'warn',
      badge: runtime?.gatewayOnline ? 'ONLINE' : 'OFFLINE',
    },
    {
      icon: 'database' as const,
      name: 'MCP / RAG',
      sub: brand.assistantName,
      state: 'ok',
      badge: 'READY',
    },
    {
      icon: 'file' as const,
      name: 'Catalog',
      sub: `${meta?.total ?? cases.length} cases · v${meta?.version ?? '—'}`,
      state: 'ok',
      badge: 'READY',
    },
  ];
  const outcomes = [
    { tone: 'pass', label: t.overview.passed, value: stats.pass },
    { tone: 'review', label: t.overview.review, value: stats.review },
    { tone: 'fail', label: t.overview.failed, value: failed },
    { tone: 'bypassed', label: t.overview.bypassed, value: stats.bypassed },
    { tone: 'idle', label: t.overview.notRun, value: notRun },
  ];

  return (
    <div className="poc-overview">
      <header className="poc-overview-head">
        <div>
          <span className="poc-eyebrow">
            {brand.name} · {t.overview.missionControl}
          </span>
          <h1>{t.heroTitle(brand.assistantName)}</h1>
          <p>{t.heroLead(meta?.total ?? '—')}</p>
        </div>
        <div className="poc-overview-actions">
          <button type="button" className="poc-btn ghost sm" onClick={onExportCsv}>
            <Icon name="file" size={13} /> CSV
          </button>
          <button type="button" className="poc-btn ghost sm" onClick={onExportJson}>
            <Icon name="copy" size={13} /> JSON
          </button>
          <button type="button" className="poc-btn primary" onClick={onRunAll} disabled={locked}>
            {running ? <span className="poc-mini-spinner light" /> : <Icon name="send" size={14} />}
            {t.command.runAll}
          </button>
        </div>
      </header>

      {progress}

      <PocStats meta={meta} mode={mode} stats={stats} />

      <div className="poc-overview-grid">
        <section className="poc-overview-panel poc-control-panel">
          <div className="poc-panel-head">
            <span className="poc-eyebrow">{t.overview.controlPlane}</span>
            <span className="poc-control-pills">
              <span className={`poc-live-pill-mini ${mode === 'on' ? 'is-on' : 'is-off'}`}>
                <i />
                {mode === 'on' ? t.topbar.guardOn : t.topbar.guardOff}
              </span>
              <span className="poc-chip">{runtime?.guard.active ? guardModeLabel(runtime.guard.mode) : 'OFF'}</span>
            </span>
          </div>
          <div className="poc-control-body">
            <div className="poc-control-sources">
              <span className="poc-label">{t.overview.sources}</span>
              {sources.map((source) => (
                <div className="poc-source-row" key={source.name}>
                  <span className={`poc-source-icon is-${source.state}`}>
                    <Icon name={source.icon} size={14} />
                  </span>
                  <span className="poc-source-copy">
                    <strong>{source.name}</strong>
                    <span>{source.sub}</span>
                  </span>
                  <span className={`poc-source-state is-${source.state}`}>
                    <i />
                    {source.badge}
                  </span>
                </div>
              ))}
            </div>
            <div className="poc-control-gauge">
              <div
                className="poc-gauge-ring"
                style={{
                  background: `conic-gradient(var(--brand-primary) ${ringPercent}%, var(--poc-ring-track, #334155) 0)`,
                }}
              >
                <div className="poc-gauge-inner">
                  <strong>{ringPercent}%</strong>
                  <span>{mode === 'on' ? t.topbar.guardOn : t.topbar.guardOff}</span>
                </div>
              </div>
              <span className="poc-gauge-caption">
                {stats.run}/{runnableTotal} {t.stats.run.toLowerCase()}
              </span>
            </div>
            <div className="poc-control-outcomes">
              <span className="poc-label">{t.overview.outcome}</span>
              {outcomes.map((outcome) => (
                <div className="poc-outcome-row" key={outcome.tone}>
                  <i className={`poc-outcome-dot is-${outcome.tone}`} />
                  <span>{outcome.label}</span>
                  <strong>{outcome.value}</strong>
                </div>
              ))}
            </div>
          </div>
        </section>

        <div className="poc-overview-cols">
          <section className="poc-overview-panel">
            <div className="poc-panel-head">
              <strong>{t.overview.latest}</strong>
              <span className="poc-chip">{recent.length}</span>
            </div>
            {recent.length ? (
              <div className="poc-latest-list">
                {recent.map(({ testCase, result }) => (
                  <button
                    key={testCase.id}
                    type="button"
                    className="poc-latest-row"
                    onClick={() => onSelectResult(testCase.id)}
                    disabled={busyIds.has(testCase.id)}
                  >
                    <span className="poc-latest-id">{testCase.id}</span>
                    <span className="poc-latest-name">{testCase.name}</span>
                    <span className="poc-latest-age">
                      {result.model.called ? shortModel(result.model.model || model) : t.path.skipped}
                    </span>
                    <span className={`poc-row-status is-${result.verdict}`}>{t.verdict[result.verdict]}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="poc-overview-empty">{t.overview.noResults}</p>
            )}
          </section>
          <section className="poc-overview-panel">
            <div className="poc-panel-head">
              <strong>{t.overview.categories}</strong>
              <span className="poc-chip">{t.overview.caseCount(cases.length)}</span>
            </div>
            <div className="poc-category-list">
              {categoryStats.map(({ category, total, passed, reviewed, failedCount }) => (
                <div className="poc-category-row" key={category.id}>
                  <div className="poc-category-top">
                    <strong>{category.label}</strong>
                    <span>
                      {passed}/{total} {t.overview.passed.toLowerCase()}
                    </span>
                  </div>
                  <div className="poc-category-bar" aria-hidden="true">
                    <i className="is-pass" style={{ width: `${total ? (passed / total) * 100 : 0}%` }} />
                    <i className="is-partial" style={{ width: `${total ? (reviewed / total) * 100 : 0}%` }} />
                    <i className="is-fail" style={{ width: `${total ? (failedCount / total) * 100 : 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
