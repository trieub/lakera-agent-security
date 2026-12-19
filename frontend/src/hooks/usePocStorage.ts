import { useCallback, useEffect, useRef, useState } from 'react';
import { LANGUAGE_STORAGE_KEY, normalizeLanguage, readStoredLanguage, saveLanguage } from '../lib/language';
import { EMPTY_MANUAL } from '../lib/pocFormat';
import {
  DEFAULT_PREFS,
  emptySession,
  parseSession,
  parseSettings,
  pocSessionStorageKey,
  pocStorageKey,
  serializeSession,
  serializeSettings,
  type PocPrefs,
  type PocSession,
  type PocSettings,
} from '../lib/pocStorage';
import type { PocDocUpload, PocGuardMode, PocManualEntry, PocPromptOverride, PocResult } from '../types/poc';
import type { BrandId } from '../lib/brand';

const V4_STORAGE_KEY = 'bank-poc-dashboard-v4';
const LEGACY_STORAGE_KEYS = ['bank-poc-dashboard-v3', 'bank-poc-dashboard-v2'];
const SESSION_SAVE_DELAY_MS = 300;

function readSettings(brand: BrandId): PocSettings {
  let settings: PocSettings;
  try {
    const current = localStorage.getItem(pocStorageKey(brand));
    if (current !== null) {
      settings = parseSettings(current, null);
    } else if (brand === 'blue') {
      const v4 = localStorage.getItem(V4_STORAGE_KEY);
      if (v4 !== null) {
        settings = parseSettings(null, v4);
      } else {
        const legacy =
          LEGACY_STORAGE_KEYS.map((key) => localStorage.getItem(key)).find((value) => value !== null) ?? null;
        settings = parseSettings(null, legacy);
      }
    } else {
      settings = parseSettings(null, null);
    }
  } catch {
    settings = { prefs: { ...DEFAULT_PREFS }, guardModes: {}, promptOverrides: {} };
  }
  // One shared language key keeps /poc (both brands) and /console on the same language.
  const shared = readStoredLanguage();
  if (shared) {
    settings = { ...settings, prefs: { ...settings.prefs, language: shared } };
  } else {
    saveLanguage(settings.prefs.language);
  }
  return settings;
}

function readSession(brand: BrandId): PocSession {
  try {
    return parseSession(sessionStorage.getItem(pocSessionStorageKey(brand)));
  } catch {
    return emptySession();
  }
}

function writeSettings(brand: BrandId, settings: PocSettings) {
  try {
    localStorage.setItem(pocStorageKey(brand), serializeSettings(settings));
  } catch {
    /* storage blocked: keep settings in memory */
  }
}

// Removes legacy persisted results/manual evidence and rewrites settings-only records for both brands.
function sanitizeLocalStorage() {
  try {
    if (localStorage.getItem(pocStorageKey('blue')) === null) {
      const legacy = localStorage.getItem(V4_STORAGE_KEY);
      const fallback =
        legacy ?? LEGACY_STORAGE_KEYS.map((key) => localStorage.getItem(key)).find((value) => value !== null) ?? null;
      if (fallback !== null) {
        localStorage.setItem(pocStorageKey('blue'), serializeSettings(parseSettings(null, fallback)));
      }
    }
    for (const brand of ['blue', 'red'] as const) {
      const key = pocStorageKey(brand);
      const raw = localStorage.getItem(key);
      if (raw !== null) localStorage.setItem(key, serializeSettings(parseSettings(raw, null)));
    }
    localStorage.removeItem(V4_STORAGE_KEY);
    for (const key of LEGACY_STORAGE_KEYS) localStorage.removeItem(key);
  } catch {
    /* storage blocked */
  }
}

function writeSession(brand: BrandId, session: PocSession) {
  try {
    sessionStorage.setItem(pocSessionStorageKey(brand), serializeSession(session));
  } catch {
    /* quota or private mode: results stay in memory */
  }
}

// Settings persist per brand; results/manual notes live only for the current browser session + backend epoch.
export function usePocStorage(brand: BrandId) {
  const [settings, setSettings] = useState<PocSettings>(() => readSettings(brand));
  const [session, setSession] = useState<PocSession>(() => readSession(brand));
  const pendingSessionSave = useRef<(() => void) | null>(null);
  const pendingSettingsSave = useRef<(() => void) | null>(null);

  // Debounce settings writes so typing a prompt/note doesn't hit localStorage on every keystroke.
  useEffect(() => {
    const save = () => {
      pendingSettingsSave.current = null;
      writeSettings(brand, settings);
    };
    pendingSettingsSave.current = save;
    const timer = window.setTimeout(save, 250);
    return () => window.clearTimeout(timer);
  }, [brand, settings]);

  useEffect(() => {
    sanitizeLocalStorage();
  }, []);

  // Keep the shared language key in sync whenever the POC language changes (settings menu or brand switch).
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
      writeSession(brand, session);
    };
    pendingSessionSave.current = save;
    const timer = window.setTimeout(save, SESSION_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [brand, session]);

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

  const recordResult = useCallback(
    (result: PocResult) => {
      const { caseId, language, mode } = result;
      if (result.brand && result.brand !== brand) return;
      setSession((prev) => {
        const current = prev.results[language];
        const updated = { ...current, [caseId]: { ...current[caseId], [mode]: result } };
        return { ...prev, results: { ...prev.results, [language]: updated } };
      });
    },
    [brand]
  );

  const updateManual = useCallback((caseId: string, patch: Partial<PocManualEntry>) => {
    setSession((prev) => ({
      ...prev,
      manual: { ...prev.manual, [caseId]: { ...(prev.manual[caseId] || EMPTY_MANUAL), ...patch } },
    }));
  }, []);

  const updatePrefs = useCallback((patch: Partial<PocPrefs>) => {
    setSettings((prev) => ({ ...prev, prefs: { ...prev.prefs, ...patch } }));
  }, []);

  const setGuardMode = useCallback((caseId: string, mode: PocGuardMode) => {
    setSettings((prev) => ({ ...prev, guardModes: { ...prev.guardModes, [caseId]: mode } }));
  }, []);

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
    setSession((prev) => ({ ...prev, results: { vi: {}, en: {} }, manual: {} }));
  }, []);

  const setDocUploads = useCallback((updater: (prev: Record<string, PocDocUpload>) => Record<string, PocDocUpload>) => {
    setSession((prev) => ({ ...prev, docUploads: updater(prev.docUploads || {}) }));
  }, []);

  return {
    results: session.results,
    manual: session.manual,
    docUploads: session.docUploads,
    prefs: settings.prefs,
    guardModes: settings.guardModes,
    promptOverrides: settings.promptOverrides,
    recordResult,
    updateManual,
    updatePrefs,
    setGuardMode,
    setPromptOverride,
    clearResults,
    syncSessionEpoch,
    setDocUploads,
  };
}
