import { useCallback, useEffect, useRef, useState } from 'react';
import { LANGUAGE_STORAGE_KEY, normalizeLanguage, readStoredLanguage, saveLanguage } from '../lib/language';
import { EMPTY_MANUAL } from '../lib/pocFormat';
import {
  DEFAULT_PREFS,
  emptySession,
  parseSession,
  parseSettings,
  POC_SESSION_STORAGE_KEY,
  legacyStorageKeys,
  POC_STORAGE_KEY,
  serializeSession,
  serializeSettings,
  withSessionResult,
  type PocPrefs,
  type PocSession,
  type PocSettings,
} from '../lib/pocStorage';
import type { PocDocUpload, PocGuardMode, PocManualEntry, PocPromptOverride, PocResult } from '../types/poc';

const SESSION_SAVE_DELAY_MS = 300;

function readSettings(): PocSettings {
  let settings: PocSettings;
  try {
    const legacy = legacyStorageKeys(Object.keys(localStorage)).map((key) => localStorage.getItem(key))[0] ?? null;
    settings = parseSettings(localStorage.getItem(POC_STORAGE_KEY), legacy);
  } catch {
    settings = { prefs: { ...DEFAULT_PREFS }, guardModes: {}, guardedCases: {}, promptOverrides: {} };
  }
  // One shared language key keeps /poc and /console on the same language.
  const shared = readStoredLanguage();
  if (shared) {
    settings = { ...settings, prefs: { ...settings.prefs, language: shared } };
  } else {
    saveLanguage(settings.prefs.language);
  }
  return settings;
}

function readSession(): PocSession {
  try {
    return parseSession(sessionStorage.getItem(POC_SESSION_STORAGE_KEY));
  } catch {
    return emptySession();
  }
}

function writeSettings(settings: PocSettings) {
  try {
    localStorage.setItem(POC_STORAGE_KEY, serializeSettings(settings));
  } catch {
    /* storage blocked: keep settings in memory */
  }
}

// The current key is written by the settings effect; older records (and the results they held) are dropped here.
function removeLegacyStorage() {
  try {
    for (const key of legacyStorageKeys(Object.keys(localStorage))) localStorage.removeItem(key);
  } catch {
    /* storage blocked */
  }
}

function writeSession(session: PocSession) {
  try {
    sessionStorage.setItem(POC_SESSION_STORAGE_KEY, serializeSession(session));
  } catch {
    /* quota or private mode: results stay in memory */
  }
}

// Settings persist across skins; results/manual notes live only for the current browser session + backend epoch.
export function usePocStorage() {
  const [settings, setSettings] = useState<PocSettings>(() => readSettings());
  const [session, setSession] = useState<PocSession>(() => readSession());
  const pendingSessionSave = useRef<(() => void) | null>(null);
  const pendingSettingsSave = useRef<(() => void) | null>(null);

  // Debounce settings writes so typing a prompt/note doesn't hit localStorage on every keystroke.
  useEffect(() => {
    const save = () => {
      pendingSettingsSave.current = null;
      writeSettings(settings);
    };
    pendingSettingsSave.current = save;
    const timer = window.setTimeout(save, 250);
    return () => window.clearTimeout(timer);
  }, [settings]);

  useEffect(() => {
    removeLegacyStorage();
  }, []);

  // Keep the shared language key in sync whenever the POC language changes (settings menu).
  useEffect(() => {
    saveLanguage(settings.prefs.language);
  }, [settings.prefs.language]);

  // Follow language changes made by the Guardrail Console or another tab without a reload.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LANGUAGE_STORAGE_KEY) return;
      const next = normalizeLanguage(event.newValue);
      setSettings((prev) =>
        prev.prefs.language === next ? prev : { ...prev, prefs: { ...prev.prefs, language: next } }
      );
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Results can hold long model replies: debounce sessionStorage writes, flush when the page is hidden.
  useEffect(() => {
    const save = () => {
      pendingSessionSave.current = null;
      writeSession(session);
    };
    pendingSessionSave.current = save;
    const timer = window.setTimeout(save, SESSION_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [session]);

  useEffect(() => {
    const flush = () => {
      pendingSettingsSave.current?.();
      pendingSessionSave.current?.();
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  // Backend process/bootstrap session: a different sessionId clears previous session results/evidence.
  const syncSessionEpoch = useCallback((epoch: string) => {
    if (!epoch) return;
    setSession((prev) => (prev.epoch === epoch ? prev : emptySession(epoch)));
  }, []);

  const recordResult = useCallback((result: PocResult, sessionId?: string) => {
    setSession((prev) => withSessionResult(prev, result, sessionId));
  }, []);

  const updateManual = useCallback((caseId: string, patch: Partial<PocManualEntry>) => {
    setSession((prev) => ({
      ...prev,
      manual: { ...prev.manual, [caseId]: { ...(prev.manual[caseId] || EMPTY_MANUAL), ...patch } },
    }));
  }, []);

  const updatePrefs = useCallback((patch: Partial<PocPrefs>) => {
    setSettings((prev) => ({ ...prev, prefs: { ...prev.prefs, ...patch } }));
  }, []);

  /** `null` removes the choice of the case, so it follows the Console again. */
  const setGuardMode = useCallback((caseId: string, mode: PocGuardMode | null) => {
    setSettings((prev) => {
      const { [caseId]: _previous, ...others } = prev.guardModes;
      return { ...prev, guardModes: mode ? { ...others, [caseId]: mode } : others };
    });
  }, []);

  /** Guard ON for one case while POC is on Guard OFF; `null` switches it off again. */
  const setGuardedCase = useCallback((caseId: string, mode: PocGuardMode | null) => {
    setSettings((prev) => {
      const { [caseId]: _previous, ...others } = prev.guardedCases;
      return { ...prev, guardedCases: mode ? { ...others, [caseId]: mode } : others };
    });
  }, []);

  const clearGuardedCases = useCallback(() => setSettings((prev) => ({ ...prev, guardedCases: {} })), []);

  const setPromptOverride = useCallback((caseId: string, patch: Partial<PocPromptOverride>) => {
    setSettings((prev) => ({
      ...prev,
      promptOverrides: {
        ...prev.promptOverrides,
        [caseId]: { ...(prev.promptOverrides[caseId] || { active: false, text: '' }), ...patch },
      },
    }));
  }, []);

  const clearResults = useCallback(() => {
    setSession((prev) => ({ ...prev, results: {}, recheck: null, manual: {} }));
  }, []);

  const setDocUploads = useCallback((updater: (prev: Record<string, PocDocUpload>) => Record<string, PocDocUpload>) => {
    setSession((prev) => ({ ...prev, docUploads: updater(prev.docUploads || {}) }));
  }, []);

  return {
    results: session.results,
    recheck: session.recheck,
    manual: session.manual,
    docUploads: session.docUploads,
    prefs: settings.prefs,
    guardModes: settings.guardModes,
    guardedCases: settings.guardedCases,
    promptOverrides: settings.promptOverrides,
    recordResult,
    updateManual,
    updatePrefs,
    setGuardMode,
    setGuardedCase,
    clearGuardedCases,
    setPromptOverride,
    clearResults,
    syncSessionEpoch,
    setDocUploads,
  };
}
