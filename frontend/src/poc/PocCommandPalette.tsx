import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { caseStatus } from '../lib/pocFormat';
import type { PocCase, PocManualMap, PocMode, PocResultMap } from '../types/poc';

export type PaletteAction = {
  id: string;
  label: string;
  hint?: string;
  keywords?: string;
  icon: IconName;
  run: () => void;
};

type Props = {
  onClose: () => void;
  actions: PaletteAction[];
  cases: PocCase[];
  results: PocResultMap;
  manual: PocManualMap;
  mode: PocMode;
  onSelectCase: (caseId: string) => void;
};

type Entry = {
  id: string;
  group: 'actions' | 'cases';
  label: string;
  hint?: string;
  keywords?: string;
  icon: IconName;
  tone?: string;
  status?: string;
  run: () => void;
};

function score(entry: Entry, needle: string): number {
  const label = entry.label.toLowerCase();
  const hint = (entry.hint ?? '').toLowerCase();
  const keywords = (entry.keywords ?? '').toLowerCase();
  if (label.startsWith(needle) || hint === needle) return 0;
  if (label.includes(needle) || hint.includes(needle)) return 1;
  if (keywords.includes(needle)) return 2;
  return 9;
}

/** ⌘K palette: jump to any case or run a workspace action without hunting through menus. */
export function PocCommandPalette({ onClose, actions, cases, results, manual, mode, onSelectCase }: Props) {
  const t = usePocText();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  const caseEntries = useMemo<Entry[]>(
    () =>
      cases.map((testCase) => {
        const status = caseStatus(testCase, results[testCase.id]?.[mode], manual[testCase.id], t);
        return {
          id: `case-${testCase.id}`,
          group: 'cases',
          label: testCase.name,
          hint: testCase.id,
          keywords: `${testCase.id} ${testCase.categoryLabel} ${testCase.probeType} ${testCase.payload} ${t.expectation[testCase.expectation]}`,
          icon: 'shield',
          tone: status.tone,
          status: status.label,
          run: () => onSelectCase(testCase.id),
        };
      }),
    [cases, manual, mode, onSelectCase, results, t]
  );
  const actionEntries = useMemo<Entry[]>(() => actions.map((action) => ({ ...action, group: 'actions' })), [actions]);
  const resultsList = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return [...actionEntries, ...caseEntries.slice(0, 8)];
    }
    return [...actionEntries, ...caseEntries]
      .map((entry) => [score(entry, needle), entry] as const)
      .filter(([value]) => value < 9)
      .sort((a, b) => a[0] - b[0] || a[1].label.localeCompare(b[1].label))
      .slice(0, 40)
      .map(([, entry]) => entry);
  }, [actionEntries, caseEntries, query]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const choose = (entry?: Entry) => {
    if (!entry) return;
    onClose();
    entry.run();
  };

  let lastGroup = '';
  return (
    <div
      className="poc-palette-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="poc-palette" role="dialog" aria-modal="true" aria-label={t.palette.title}>
        <div className="poc-palette-head">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setIndex((value) => Math.min(value + 1, resultsList.length - 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setIndex((value) => Math.max(value - 1, 0));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                choose(resultsList[index]);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
              }
            }}
            placeholder={t.palette.placeholder}
            aria-label={t.palette.placeholder}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="poc-palette-close" onClick={onClose} aria-label={t.palette.title}>
            <kbd>Esc</kbd>
          </button>
        </div>
        <div className="poc-palette-list" ref={listRef} role="listbox" aria-label={t.palette.title}>
          {resultsList.length ? (
            resultsList.map((entry, position) => {
              const showGroup = entry.group !== lastGroup;
              lastGroup = entry.group;
              return (
                <div key={entry.id}>
                  {showGroup ? (
                    <div className="poc-palette-group">
                      {entry.group === 'actions' ? t.palette.actions : t.palette.cases}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    role="option"
                    aria-selected={position === index}
                    data-index={position}
                    className={`poc-palette-item ${position === index ? 'is-active' : ''}`}
                    onMouseMove={() => setIndex(position)}
                    onClick={() => choose(entry)}
                  >
                    <span className="poc-palette-icon">
                      <Icon name={entry.icon} size={15} />
                    </span>
                    <span className="poc-palette-copy">
                      <strong>{entry.label}</strong>
                      {entry.group !== 'actions' && entry.hint ? <span>{entry.hint}</span> : null}
                    </span>
                    {entry.tone && entry.tone !== 'idle' ? (
                      <span className={`poc-row-status is-${entry.tone}`}>{entry.status}</span>
                    ) : null}
                    {entry.group === 'actions' && entry.hint ? (
                      <kbd className="poc-palette-hint">{entry.hint}</kbd>
                    ) : null}
                  </button>
                </div>
              );
            })
          ) : (
            <p className="poc-palette-empty">{t.palette.empty}</p>
          )}
        </div>
        <footer className="poc-palette-footer">
          <span>{t.palette.footer}</span>
        </footer>
      </section>
    </div>
  );
}
