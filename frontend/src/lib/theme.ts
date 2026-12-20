// Shared dark/light preference for the POC Workbench and Guardrail Console. Persisted in localStorage so both
// UIs stay in sync; applied to <html data-theme="…"> for CSS variables and color-scheme.
import { readStoredBrand } from './brand';

export type ThemeMode = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'guardlab-theme';
const DEFAULT_THEME: ThemeMode = 'dark';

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
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  const brand = root.dataset.brand === 'red' ? 'red' : readStoredBrand();
  const colors = brand === 'red' ? { dark: '#150d0f', light: '#fff8f6' } : { dark: '#0b1018', light: '#f4f6f9' };
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colors[theme]);
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}
