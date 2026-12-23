import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { STORAGE_KEYS } from '../lib/chatConfig';
import { isGuardMode } from '../lib/chatContent';
import type { AppliedGuardMode, GuardMode, GuardStatus } from '../types/chat';

type GuardValue = {
  /** Console settings as last read from the server; null until the first answer. */
  status: GuardStatus | null;
  /** What this tab sends. Undefined while it follows the Console, also when the Console changed a moment ago. */
  requested: AppliedGuardMode | undefined;
  /** What the user wants: the tab's own choice, else the Console default. */
  choice: AppliedGuardMode;
  /** Guard is on, but Lakera has no key or project ID and screens nothing. */
  missing: boolean;
  /** What really applies to the next message. */
  applied: AppliedGuardMode;
  /** Returns whether the tab follows the Console again. */
  choose: (next: AppliedGuardMode) => boolean;
  /** Guard OFF, or Guard ON in the mode that was used last. */
  toggle: () => { choice: AppliedGuardMode; follows: boolean };
  reload: () => Promise<void>;
  update: (next: Partial<Omit<GuardStatus, 'mode' | 'failMode'>> & { mode?: string; failMode?: string }) => void;
};

const noop = () => {};
const GuardContext = createContext<GuardValue>({
  status: null,
  requested: undefined,
  choice: 'enforce',
  missing: false,
  applied: 'enforce',
  choose: () => true,
  toggle: () => ({ choice: 'enforce', follows: true }),
  reload: async () => {},
  update: noop,
});

const consoleChoice = (status: GuardStatus | null): AppliedGuardMode | null =>
  status && (status.enabled ? status.mode : 'off');

function readOwn(): AppliedGuardMode | null {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEYS.guardMode);
    return stored === 'off' || isGuardMode(stored) ? stored : null;
  } catch {
    return null;
  }
}

function saveOwn(own: AppliedGuardMode | null) {
  try {
    if (own) sessionStorage.setItem(STORAGE_KEYS.guardMode, own);
    else sessionStorage.removeItem(STORAGE_KEYS.guardMode);
  } catch {
    /* storage blocked: keep the choice in memory */
  }
}

/**
 * Guard ON/OFF and Enforce/Monitor of the chat, shared by the page header and the Assistant. The Console holds the
 * default. The tab keeps a choice of its own only while it differs, so choosing the default follows the Console again.
 */
export function GuardProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<GuardStatus | null>(null);
  const [own, setOwn] = useState<AppliedGuardMode | null>(readOwn);

  const update = useCallback<GuardValue['update']>((next) => {
    setStatus((prev) => {
      const merged: GuardStatus = {
        enabled: next.enabled ?? prev?.enabled ?? true,
        configured: next.configured ?? prev?.configured ?? true,
        required: next.required ?? prev?.required ?? false,
        active: next.active ?? prev?.active ?? false,
        mode: isGuardMode(next.mode) ? next.mode : (prev?.mode ?? 'enforce'),
        failMode: (next.failMode ?? prev?.failMode) === 'closed' ? 'closed' : 'open',
        screenInput: next.screenInput ?? prev?.screenInput ?? true,
        screenOutput: next.screenOutput ?? prev?.screenOutput ?? false,
      };
      const same = prev && (Object.keys(merged) as (keyof GuardStatus)[]).every((key) => prev[key] === merged[key]);
      return same ? prev : merged;
    });
  }, []);

  // A failed read keeps the last known status; the server applies its own default anyway.
  const reload = useCallback(
    () =>
      api
        .fetchGuardrailStatus()
        .then(update)
        .catch(() => {}),
    [update]
  );

  // Also when coming back from another tab, often the Console.
  useEffect(() => {
    void reload();
    const refresh = () => void reload();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [reload]);

  const choice = own ?? consoleChoice(status) ?? 'enforce';
  const lastMode = useRef<GuardMode | null>(null);

  const choose = useCallback(
    (next: AppliedGuardMode) => {
      if (next === 'off' && choice !== 'off') lastMode.current = choice;
      const value = next === consoleChoice(status) ? null : next;
      setOwn(value);
      saveOwn(value);
      return value === null;
    },
    [status, choice]
  );
  const toggle = useCallback<GuardValue['toggle']>(() => {
    const next: AppliedGuardMode = choice === 'off' ? (lastMode.current ?? status?.mode ?? 'enforce') : 'off';
    return { choice: next, follows: choose(next) };
  }, [choice, choose, status]);

  const value = useMemo<GuardValue>(() => {
    const missing = choice !== 'off' && status !== null && !status.configured;
    const applied = missing ? 'off' : choice;
    return { status, requested: own ?? undefined, choice, missing, applied, choose, toggle, reload, update };
  }, [status, own, choice, choose, toggle, reload, update]);
  return <GuardContext.Provider value={value}>{children}</GuardContext.Provider>;
}

export const useGuard = () => useContext(GuardContext);
