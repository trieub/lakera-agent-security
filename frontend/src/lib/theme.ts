// Shared dark/light preference for the POC Workbench and Guardrail Console. Persisted in localStorage so both
// UIs stay in sync; applied to <html data-theme="…"> for CSS variables and color-scheme.
import { BRAND_THEME_COLORS, parseBrand, readStoredBrand } from './brand';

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
  const brand = root.dataset.brand ? parseBrand(root.dataset.brand) : readStoredBrand();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BRAND_THEME_COLORS[brand][theme]);
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}
