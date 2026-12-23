import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { useIndicator } from '../hooks/useIndicator';
import { usePocText } from '../hooks/usePocText';
import { fold, searchRank } from '../lib/paletteSearch';
import { caseStatus } from '../lib/pocFormat';
import type { PocCase, PocManualMap, PocMode, PocResultMap } from '../types/poc';
import { NO_AUTOFILL } from '../lib/noAutofill';

export type PaletteAction = {
  id: string;
  label: string;
  /** Key that runs the action without the palette. */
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
  label: string;
  hint?: string;
  keywords?: string;
  /** Actions have an icon; test cases have the tone and name of their status. */
  icon?: IconName;
  tone?: string;
  status?: string;
  run: () => void;
};

/** As long as the closing animation in poc-improvements.css. */
const CLOSE_MS = 140;

/** The label with the part that matches the search in bold. */
function Label({ text, needle }: { text: string; needle: string }) {
  const at = needle ? fold(text).indexOf(needle) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

function Palette({
  onClose,
  actions,
  cases,
  results,
  manual,
  mode,
  onSelectCase,
  closing,
}: Props & { closing: boolean }) {
  const t = usePocText();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (closing || !input) return;
    const previous = document.activeElement;
    input.focus({ preventScroll: true });
    return () => {
      input.blur();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [closing]);

  const caseEntries = useMemo<Entry[]>(
    () =>
      cases.map((testCase) => {
        const status = caseStatus(testCase, results[testCase.id]?.[mode], manual[testCase.id], t);
        return {
          id: `case-${testCase.id}`,
          label: testCase.name,
          hint: testCase.id,
          keywords: `${testCase.id.replace('-', '')} ${testCase.categoryLabel} ${testCase.probeType} ${testCase.payload} ${t.expectation[testCase.expectation]}`,
          tone: status.tone,
          status: status.label,
          run: () => onSelectCase(testCase.id),
        };
      }),
    [cases, manual, mode, onSelectCase, results, t]
  );

  const needle = fold(query).trim();
  // Each group stays in one piece and keeps its own order; the group with the better match comes first.
  const groups = useMemo(() => {
    const matching = (entries: Entry[]) =>
      entries
        .map((entry) => ({ entry, rank: searchRank(entry, needle) }))
        .filter(({ rank }) => rank !== null)
        .sort((a, b) => a.rank! - b.rank!);
    return [
      { id: 'actions', label: t.palette.actions, found: matching(actions) },
      { id: 'cases', label: t.palette.cases, found: matching(caseEntries) },
    ]
      .filter(({ found }) => found.length)
      .sort((a, b) => a.found[0].rank! - b.found[0].rank!);
  }, [actions, caseEntries, needle, t]);
  const entries = groups.flatMap(({ found }) => found.map(({ entry }) => entry));
  const active = Math.min(index, entries.length - 1);
  const pill = useIndicator(rowsRef, '.is-active', [active, groups]);

  useEffect(() => {
    if (active === 0) listRef.current?.scrollTo?.({ top: 0 });
    else rowsRef.current?.querySelector('.is-active')?.scrollIntoView?.({ block: 'nearest' });
  }, [active, needle]);

  const choose = (entry?: Entry) => {
    if (!entry || closing) return;
    onClose();
    entry.run();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // Enter and the arrows belong to the input method while it composes a letter.
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Tab') {
      event.preventDefault();
      (document.activeElement === inputRef.current ? closeRef : inputRef).current?.focus();
      return;
    }
    if (event.target !== inputRef.current || !entries.length) return;
    if (event.key === 'ArrowDown') setIndex((active + 1) % entries.length);
    else if (event.key === 'ArrowUp') setIndex((active - 1 + entries.length) % entries.length);
    else if (event.key === 'Enter') choose(entries[active]);
    else return;
    event.preventDefault();
  };

  // Rows that scroll under a resting pointer also send this event; only a real movement selects.
  const onRowMove = (event: MouseEvent, position: number) => {
    const last = pointer.current;
    pointer.current = { x: event.clientX, y: event.clientY };
    if (last && (last.x !== event.clientX || last.y !== event.clientY)) setIndex(position);
  };

  return (
    <div
      className={`poc-palette-backdrop ${closing ? 'is-closing' : ''}`}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="poc-palette"
        role="dialog"
        aria-modal="true"
        aria-label={t.palette.title}
        onKeyDown={onKeyDown}
        onMouseDown={(event) => {
          // The search box keeps the focus, so typing and the arrows work after a click anywhere in the palette.
          if (event.target !== inputRef.current) event.preventDefault();
        }}
      >
        <div className="poc-palette-head">
          <Icon name="search" size={18} />
          <input
            {...NO_AUTOFILL}
            ref={inputRef}
            className="poc-palette-input"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="poc-palette-list"
            aria-autocomplete="list"
            aria-activedescendant={entries.length ? `poc-palette-${entries[active].id}` : undefined}
            aria-label={t.palette.placeholder}
            placeholder={t.palette.placeholder}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            spellCheck={false}
          />
          <button
            ref={closeRef}
            type="button"
            className="poc-palette-close"
            onClick={onClose}
            aria-label={t.palette.close}
          >
            <kbd className="poc-kbd">Esc</kbd>
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="poc-palette-list" ref={listRef}>
          <div
            className="poc-palette-rows"
            id="poc-palette-list"
            ref={rowsRef}
            role="listbox"
            aria-label={t.palette.title}
          >
            {pill ? (
              <span
                className="poc-palette-pill"
                aria-hidden="true"
                data-ready={pill.ready}
                style={{ height: pill.height, transform: `translateY(${pill.top}px)` }}
              />
            ) : null}
            {groups.map((group, order) => (
              <div key={group.id} role="group" aria-label={group.label}>
                <div className="poc-palette-group" aria-hidden="true">
                  {group.label}
                  {group.id === 'cases' ? <span>{group.found.length}</span> : null}
                </div>
                {group.found.map(({ entry }, place) => {
                  const own = order ? groups[0].found.length + place : place;
                  const idle = !entry.tone || entry.tone === 'idle';
                  return (
                    <button
                      key={entry.id}
                      id={`poc-palette-${entry.id}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={own === active}
                      className={`poc-palette-item ${own === active ? 'is-active' : ''}`}
                      onMouseMove={(event) => onRowMove(event, own)}
                      onClick={() => choose(entry)}
                    >
                      <span className="poc-palette-mark" aria-hidden="true">
                        {entry.icon ? (
                          <Icon name={entry.icon} size={17} />
                        ) : (
                          <i className={`poc-palette-dot is-${entry.tone}`} />
                        )}
                      </span>
                      <span className="poc-palette-label">
                        <Label text={entry.label} needle={needle} />
                      </span>
                      {entry.icon || idle ? null : (
                        <span className={`poc-palette-status is-${entry.tone}`}>{entry.status}</span>
                      )}
                      {!entry.hint ? null : entry.icon ? (
                        <kbd className="poc-kbd">{entry.hint}</kbd>
                      ) : (
                        <span className="poc-palette-id">{entry.hint}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
            {entries.length ? null : <p className="poc-palette-empty">{t.palette.empty}</p>}
          </div>
        </div>
        <footer className="poc-palette-footer" aria-hidden="true">
          <span>
            <kbd className="poc-kbd">↑</kbd>
            <kbd className="poc-kbd">↓</kbd>
            {t.palette.keyMove}
          </span>
          <span>
            <kbd className="poc-kbd">↵</kbd>
            {t.palette.keyChoose}
          </span>
        </footer>
      </section>
    </div>
  );
}

/** ⌘K palette: jump to any case or run a workspace action without hunting through menus. */
export function PocCommandPalette({ open, ...props }: Props & { open: boolean }) {
  // Stays on the page for the closing animation.
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useEffect(() => {
    if (open || !shown) return;
    const timer = window.setTimeout(() => setShown(false), CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open, shown]);
  return shown ? <Palette {...props} closing={!open} /> : null;
}
