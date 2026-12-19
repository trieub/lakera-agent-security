// Shared dark/light preference for the POC Workbench and Guardrail Console. Persisted in localStorage so both
// UIs stay in sync; applied to <html data-theme="…"> for CSS variables and color-scheme.
export type ThemeMode = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'guardlab-theme';
export const DEFAULT_THEME: ThemeMode = 'dark';

const isTheme = (value: unknown): value is ThemeMode => value === 'dark' || value === 'light';

export function readTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveTheme(theme: ThemeMode) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* storage blocked: keep the theme for this page only */
  }
}

export function applyTheme(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#070a12' : '#f4f6fb');
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}
