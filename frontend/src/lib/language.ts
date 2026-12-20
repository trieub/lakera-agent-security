// Shared interface language for Chat (/), the POC Workbench (/poc) and the Guardrail Console (/console).
// Stored under one origin-wide localStorage key so every surface stays in sync (including other tabs).
export type UiLanguage = 'vi' | 'en';

export const LANGUAGE_STORAGE_KEY = 'guardlab-language';
export const DEFAULT_LANGUAGE: UiLanguage = 'vi';

export const normalizeLanguage = (value: unknown): UiLanguage => (value === 'en' ? 'en' : 'vi');

export function readStoredLanguage(): UiLanguage | null {
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return stored === 'vi' || stored === 'en' ? stored : null;
  } catch {
    return null;
  }
}

export function readLanguage(): UiLanguage {
  return readStoredLanguage() ?? DEFAULT_LANGUAGE;
}

export function saveLanguage(language: UiLanguage): void {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, normalizeLanguage(language));
  } catch {
    /* storage blocked: keep the language for this page only */
  }
}
