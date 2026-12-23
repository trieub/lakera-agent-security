import { memo, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Icon } from '../components/Icon';
import { useIndicator } from '../hooks/useIndicator';
import { usePocText } from '../hooks/usePocText';
import { caseStatus, filterCases, type pocStats } from '../lib/pocFormat';
import type {
  PocCase,
  PocCategory,
  PocFilters,
  PocGuardMode,
  PocManualMap,
  PocMeta,
  PocMode,
  PocResultMap,
} from '../types/poc';
import { NO_AUTOFILL } from '../lib/noAutofill';

type Stats = ReturnType<typeof pocStats>;

type Props = {
  cases: PocCase[];
  categories: PocCategory[];
  meta?: PocMeta;
  stats: Stats;
  selectedId: string | null;
  results: PocResultMap;
  manual: PocManualMap;
  mode: PocMode;
  guardModeFor: (caseId: string) => PocGuardMode;
  pocGuardMode: PocGuardMode;
  busyIds: ReadonlySet<string>;
  filters: PocFilters;
  onFiltersChange: Dispatch<SetStateAction<PocFilters>>;
  onSelect: (id: string) => void;
  /** All, Runtime or Evidence was pressed; `visible` are the cases the list shows now. */
  onShowList: (visible: PocCase[]) => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onReset: () => void;
};

type Option = [value: string, label: string];
export const EMPTY_FILTERS: PocFilters = { search: '', category: '', role: '', type: '', status: '' };

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
}) {
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map(([optionValue, optionLabel]) => (
        <option key={optionValue} value={optionValue}>
          {optionLabel}
        </option>
      ))}
    </select>
  );
}

type RowProps = {
  testCase: PocCase;
  selected: boolean;
  busy: boolean;
  tone: string;
  /** Result of the last run, or the mark of an evidence case; empty while there is none. */
  status: string;
  guardMode?: PocGuardMode;
  onSelect: (id: string) => void;
};

const CaseRow = memo(function CaseRow({ testCase, selected, busy, tone, status, guardMode, onSelect }: RowProps) {
  const t = usePocText();
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={`poc-case-row ${selected ? 'is-selected' : ''}`}
      onClick={() => onSelect(testCase.id)}
    >
      <span className={`poc-row-dot is-${busy ? 'idle' : tone}`} aria-hidden="true" />
      <span className="poc-row-main">
        <span className="poc-case-row-title">{testCase.name}</span>
        <span className="poc-row-sub">
          {testCase.id}
          {/* The mode of POC is in the top bar; only a case that overrides it is marked. */}
          {guardMode ? <em className={`is-${guardMode}`}>{t.guardMode[guardMode]}</em> : null}
          {/* One place for both, so the result appears where the spinner was. */}
          {busy ? (
            <span className="poc-row-running">
              <span className="poc-mini-spinner" aria-hidden="true" />
              {t.list.running}
            </span>
          ) : status ? (
            <span className={`poc-row-status is-${tone}`}>{status}</span>
          ) : null}
        </span>
      </span>
    </button>
  );
});

export const PocSidebar = memo(function PocSidebar({
  cases,
  categories,
  stats,
  selectedId,
  results,
  manual,
  mode,
  guardModeFor,
  pocGuardMode,
  busyIds,
  filters,
  onFiltersChange,
  onSelect,
  onShowList,
  onExportCsv,
  onExportJson,
  onReset,
}: Props) {
  const t = usePocText();
  const [filterOpen, setFilterOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const setFilter = (key: keyof PocFilters) => (value: string) =>
    onFiltersChange((prev) => ({ ...prev, [key]: value }));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const target = event.target as Element | null;
      if (target?.closest?.('input, select, textarea, [contenteditable="true"]')) return;
      event.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Keyboard navigation (J/K) and deep links keep the selected row in view.
  useEffect(() => {
    if (!selectedId) return;
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId, filters.type]);

  const filtered = useMemo(
    () => filterCases(cases, filters, results, manual, mode, t),
    [cases, filters, results, manual, mode, t]
  );
  const quickCounts = useMemo(
    () => ({
      '': cases.length,
      auto: cases.filter((testCase) => testCase.runnable).length,
      evidence: cases.filter((testCase) => testCase.evidence).length,
    }),
    [cases]
  );

  const groups = useMemo(() => {
    const categoryById = new Map(categories.map((category, index) => [category.id, { ...category, index }]));
    const buckets = new Map<string, PocCase[]>();
    for (const testCase of filtered) {
      const list = buckets.get(testCase.category);
      if (list) list.push(testCase);
      else buckets.set(testCase.category, [testCase]);
    }
    return [...buckets.entries()].map(([categoryId, items]) => {
      const category = categoryById.get(categoryId) ?? {
        id: categoryId,
        label: items[0].categoryLabel,
        count: items.length,
        index: categoryById.size,
      };
      const passed = items.filter(
        (testCase) => caseStatus(testCase, results[testCase.id]?.[mode], manual[testCase.id], t).tone === 'pass'
      ).length;
      return { category, items, passed };
    });
  }, [categories, filtered, manual, mode, results, t]);

  const pill = useIndicator(listRef, '[aria-selected="true"]', [selectedId, groups]);

  const failed = stats.fail + stats.error;
  const na = Math.max(0, cases.length - stats.pass - stats.review - stats.failing);
  const total = Math.max(cases.length, 1);
  // Filters behind the toggle that are narrowing the list (type has its own always-visible row).
  const extraFilters = [filters.category, filters.role, filters.status].filter(Boolean).length;
  const percent = (value: number) => `${Math.round((value / total) * 1000) / 10}%`;

  const categoryOptions: Option[] = [
    ['', t.list.allCategories],
    ...categories.map(({ id, label, count }): Option => [id, `${label} (${count})`]),
  ];

  return (
    <aside className="poc-sidebar" aria-label={t.list.label}>
      <div className="poc-sidebar-inner">
        <div className="poc-catalog-head">
          <div className="poc-catalog-top">
            <strong className="poc-catalog-title">{t.list.title}</strong>
            <button
              type="button"
              className={`poc-filter-toggle ${filterOpen ? 'is-open' : ''}`}
              aria-expanded={filterOpen}
              aria-controls="poc-filters"
              onClick={() => setFilterOpen((open) => !open)}
            >
              <Icon name="sliders" size={14} /> {t.list.filters}
              {extraFilters ? <b>{extraFilters}</b> : null}
            </button>
          </div>
          <div className="poc-severity-bar" aria-hidden="true">
            {stats.pass > 0 ? <i className="is-pass" style={{ width: percent(stats.pass) }} /> : null}
            {stats.review > 0 ? <i className="is-partial" style={{ width: percent(stats.review) }} /> : null}
            {failed > 0 ? <i className="is-fail" style={{ width: percent(failed) }} /> : null}
            {stats.missed > 0 ? <i className="is-bypassed" style={{ width: percent(stats.missed) }} /> : null}
            {na > 0 ? <i className="is-na" style={{ width: percent(na) }} /> : null}
          </div>
          <div className="poc-severity-legend">
            <span>
              <i className="is-pass" />
              {t.list.buckets.pass} <b>{stats.pass}</b>
            </span>
            <span>
              <i className="is-partial" />
              {t.list.buckets.partial} <b>{stats.review}</b>
            </span>
            <span>
              <i className="is-fail" />
              {t.list.buckets.fail} <b>{failed}</b>
            </span>
            {mode === 'on' ? (
              <span>
                <i className="is-bypassed" />
                {t.verdict.bypassed} <b>{stats.missed}</b>
              </span>
            ) : null}
            <span>
              <i className="is-na" />
              {t.list.buckets.na} <b>{na}</b>
            </span>
          </div>
          <label className="poc-search">
            <Icon name="search" size={14} />
            <span className="poc-sr-only">{t.list.search}</span>
            <input
              {...NO_AUTOFILL}
              ref={searchRef}
              type="search"
              value={filters.search}
              onChange={(event) => setFilter('search')(event.target.value)}
              placeholder={t.list.searchPlaceholder}
              aria-keyshortcuts="/"
            />
            <kbd className="poc-search-kbd" aria-hidden="true">
              /
            </kbd>
          </label>
        </div>

        <div className="poc-quick-filters" role="group" aria-label={t.list.type}>
          {(['', 'auto', 'evidence'] as const).map((type) => (
            <button
              key={type || 'all'}
              type="button"
              className={filters.type === type ? 'is-active' : ''}
              aria-pressed={filters.type === type}
              onClick={() => {
                setFilter('type')(type);
                onShowList(filterCases(cases, { ...filters, type }, results, manual, mode, t));
              }}
            >
              {t.list.quick[type]}
              {filters.type === type ? <span>{quickCounts[type]}</span> : null}
            </button>
          ))}
        </div>

        {filterOpen ? (
          <div className="poc-filter-grid" id="poc-filters">
            <FilterSelect
              label={t.list.category}
              value={filters.category}
              options={categoryOptions}
              onChange={setFilter('category')}
            />
            <FilterSelect
              label={t.list.probe}
              value={filters.role}
              options={[['', t.list.allProbes], ...Object.entries(t.probe)]}
              onChange={setFilter('role')}
            />
            <FilterSelect
              label={t.list.status}
              value={filters.status}
              options={Object.entries(t.list.statuses)}
              onChange={setFilter('status')}
            />
          </div>
        ) : null}

        <div className="poc-case-list" role="listbox" ref={listRef} aria-label={t.list.label}>
          {pill ? (
            <span
              className="poc-list-pill"
              aria-hidden="true"
              data-ready={pill.ready ? 'true' : 'false'}
              style={{
                transform: `translateY(${pill.top}px)`,
                left: pill.left,
                width: pill.width,
                height: pill.height,
              }}
            />
          ) : null}
          {groups.map(({ category, items, passed }) => (
            <div className="poc-case-group" key={category.id} role="group" aria-label={category.label}>
              <div className="poc-case-group-head">
                <span className="poc-group-name">
                  <b>G{(category.index ?? 0) + 1}</b> {category.label}
                </span>
                <span className="poc-group-count">
                  {passed}/{items.length}
                </span>
              </div>
              {items.map((testCase) => {
                const result = results[testCase.id]?.[mode];
                const { tone, label } = caseStatus(testCase, result, manual[testCase.id], t);
                const recorded = testCase.evidence ? manual[testCase.id]?.status : result;
                const ownMode = mode === 'on' && testCase.runnable ? guardModeFor(testCase.id) : pocGuardMode;
                return (
                  <CaseRow
                    key={testCase.id}
                    testCase={testCase}
                    selected={selectedId === testCase.id}
                    busy={busyIds.has(testCase.id)}
                    tone={tone}
                    status={recorded ? label : ''}
                    guardMode={ownMode === pocGuardMode ? undefined : ownMode}
                    onSelect={onSelect}
                  />
                );
              })}
            </div>
          ))}
          {!filtered.length ? <div className="poc-sidebar-empty">{t.list.empty}</div> : null}
        </div>

        {Object.keys(results).length || Object.keys(manual).length ? (
          <div className="poc-sidebar-export">
            <button type="button" className="poc-btn ghost sm" onClick={onExportCsv}>
              <Icon name="download" size={14} /> CSV
            </button>
            <button type="button" className="poc-btn ghost sm" onClick={onExportJson}>
              <Icon name="download" size={14} /> JSON
            </button>
            <button type="button" className="poc-btn ghost sm danger" onClick={onReset}>
              <Icon name="trash" size={14} /> {t.list.reset}
            </button>
          </div>
        ) : null}
      </div>
    </aside>
  );
});
