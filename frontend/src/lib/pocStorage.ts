// POC persistence model:
// - Settings (language/model, per-case guard mode and manual-prompt drafts) persist in
//   localStorage so the workbench opens with the operator's preferences; the interface language is also mirrored to
//   the shared `guardlab-language` key so /poc and /console stay in sync.
// - Test results and manual evidence are SESSION-ONLY: kept in sessionStorage scoped to the backend process
//   sessionId, so closing the tab clears them and a new ./scripts/bootstrap.sh/backend restart resets them.
//   There is one history for both interface languages: switching the language only translates the labels around it.
// Pure module (no runtime imports) for unit tests via Node type stripping.
import type {
  PocDocUpload,
  PocGuardMode,
  PocLanguage,
  PocManualMap,
  PocPromptOverride,
  PocResult,
  PocResultMap,
} from '../types/poc';

/** `model` is empty while the operator follows the chat default. */
export type PocPrefs = { model: string; language: PocLanguage };
export type PocSettings = {
  prefs: PocPrefs;
  /** Per-case Guard ON mode override; missing entries follow the live `/console` mode. */
  guardModes: Record<string, PocGuardMode>;
  /** Cases that switched Guard on for themselves while POC is on Guard OFF. */
  guardedCases: Record<string, PocGuardMode>;
  /** Per-case payload source: built-in data (default) or a saved manual prompt draft. */
  promptOverrides: Record<string, PocPromptOverride>;
};
export type PocSession = {
  epoch: string;
  /** Latest result per case and Guard mode; `result.language` records the interface language of that run. */
  results: PocResultMap;
  /** Latest TC-026 recheck. Kept apart, so that it does not replace the TC-025 result it is compared with. */
  recheck: PocResult | null;
  manual: PocManualMap;
  /** Custom document per case id. */
  docUploads: Record<string, PocDocUpload>;
};

export const DEFAULT_PREFS: PocPrefs = { model: '', language: 'vi' };
export const emptySession = (epoch = ''): PocSession => ({
  epoch,
  results: {},
  recheck: null,
  manual: {},
  docUploads: {},
});

// One workbench state for every interface skin; the per-skin v5 records are read once as legacy settings.
export const POC_STORAGE_KEY = 'bank-poc-dashboard-v6';
export const POC_SESSION_STORAGE_KEY = 'bank-poc-session-v3';
const PER_SKIN_V5_PREFIX = 'bank-poc-dashboard-v5:';
const LEGACY_STORAGE_KEYS = ['bank-poc-dashboard-v4', 'bank-poc-dashboard-v3', 'bank-poc-dashboard-v2'];

/** Older settings records present in `keys`, newest format first. */
export const legacyStorageKeys = (keys: string[]): string[] => [
  ...keys
    .filter((key) => key.startsWith(PER_SKIN_V5_PREFIX))
    .sort()
    .reverse(),
  ...LEGACY_STORAGE_KEYS.filter((key) => keys.includes(key)),
];

const asRecord = <T extends object>(value: unknown): T =>
  (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as T;

function parse(json: string | null): Record<string, unknown> {
  try {
    return asRecord(JSON.parse(json || '{}'));
  } catch {
    return {};
  }
}

const parseGuardModes = (value: unknown): Record<string, PocGuardMode> =>
  Object.fromEntries(
    Object.entries(asRecord<Record<string, unknown>>(value)).filter(
      ([, mode]) => mode === 'enforce' || mode === 'monitor'
    )
  ) as Record<string, PocGuardMode>;

const parsePromptOverrides = (value: unknown): Record<string, PocPromptOverride> =>
  Object.fromEntries(
    Object.entries(asRecord<Record<string, unknown>>(value)).flatMap(([caseId, raw]) => {
      const entry = asRecord<Record<string, unknown>>(raw);
      if (typeof entry.active !== 'boolean' || typeof entry.text !== 'string') return [];
      return [[caseId, { active: entry.active, text: entry.text }]];
    })
  ) as Record<string, PocPromptOverride>;

const parseDocUploads = (value: unknown): Record<string, PocDocUpload> =>
  Object.fromEntries(
    Object.entries(asRecord<Record<string, unknown>>(value)).flatMap(([key, raw]) => {
      const entry = asRecord<Record<string, unknown>>(raw);
      if (
        typeof entry.id !== 'string' ||
        !/^poc-[a-f0-9]{16}$/.test(entry.id) ||
        typeof entry.filename !== 'string' ||
        typeof entry.size !== 'number'
      )
        return [];
      return [
        [
          key,
          {
            id: entry.id,
            filename: entry.filename,
            ...(typeof entry.mimeType === 'string' ? { mimeType: entry.mimeType } : {}),
            size: entry.size,
          },
        ],
      ];
    })
  );

/**
 * Reads only persistent settings from the current key or the newest legacy key (`legacy`). Legacy `results` /
 * `manual` fields are intentionally ignored: results are session-only and must not survive a new browser session.
 */
export function parseSettings(current: string | null, legacy: string | null): PocSettings {
  const raw = parse(current ?? legacy);
  const prefs = asRecord<Partial<PocPrefs>>(raw.prefs);
  return {
    prefs: {
      model: typeof prefs.model === 'string' ? prefs.model : '',
      language: prefs.language === 'en' ? 'en' : 'vi',
    },
    guardModes: parseGuardModes(raw.guardModes),
    guardedCases: parseGuardModes(raw.guardedCases),
    promptOverrides: parsePromptOverrides(raw.promptOverrides),
  };
}

export function serializeSettings(settings: PocSettings): string {
  return JSON.stringify({
    prefs: settings.prefs,
    guardModes: settings.guardModes,
    guardedCases: settings.guardedCases,
    promptOverrides: settings.promptOverrides,
  });
}

/**
 * Parses session-only results/evidence. Without `expectedEpoch` the stored epoch is returned as-is (initial
 * hydration); with `expectedEpoch`, a different backend session returns an empty session so bootstrap/restart
 * results are refreshed.
 */
export function parseSession(raw: string | null, expectedEpoch?: string): PocSession {
  const data = parse(raw);
  const storedEpoch = typeof data.epoch === 'string' ? data.epoch : '';
  if (expectedEpoch !== undefined && storedEpoch !== expectedEpoch) return emptySession(expectedEpoch);
  return {
    epoch: storedEpoch,
    results: asRecord(data.results),
    recheck: data.recheck && typeof data.recheck === 'object' ? (data.recheck as PocResult) : null,
    manual: asRecord(data.manual),
    docUploads: parseDocUploads(data.docUploads),
  };
}

/** A run replaces the previous result of the same case and mode, whichever interface language either ran in. */
export const withResult = (results: PocResultMap, result: PocResult): PocResultMap => ({
  ...results,
  [result.caseId]: { ...results[result.caseId], [result.mode]: result },
});

export const isRecheck = (result: PocResult) =>
  result.steps.some((step) => step.type === 'dataset' && Boolean(step.recheck));

/**
 * Adds a run to the session it belongs to. After a backend restart the page may not know the new session yet: the older
 * results are dropped with the new one in place, instead of everything at the next check. A recheck has its own place.
 */
export const withSessionResult = (session: PocSession, result: PocResult, sessionId?: string): PocSession => {
  const current = !sessionId || session.epoch === sessionId ? session : emptySession(sessionId);
  return isRecheck(result)
    ? { ...current, recheck: result }
    : { ...current, results: withResult(current.results, result) };
};

export function serializeSession(session: PocSession): string {
  return JSON.stringify(session);
}
