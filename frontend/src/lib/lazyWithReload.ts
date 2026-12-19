import { lazy, type ComponentType } from 'react';

const RELOAD_KEY = 'bank-chunk-reload';

/**
 * Lazy import that survives a redeploy: a tab opened before a new build may request an old
 * content-hashed chunk (404). Reload once to pick up the new index.html; a second failure bubbles
 * to the ErrorBoundary instead of reload-looping.
 */
export function lazyWithReload<T extends ComponentType<Record<string, never>>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().then(
      (module) => {
        try {
          sessionStorage.removeItem(RELOAD_KEY);
        } catch {
          /* storage unavailable */
        }
        return module;
      },
      (err) => {
        let already: boolean;
        try {
          already = sessionStorage.getItem(RELOAD_KEY) === '1';
          if (!already) sessionStorage.setItem(RELOAD_KEY, '1');
        } catch {
          already = true;
        }
        if (already) throw err;
        window.location.reload();
        return new Promise<{ default: T }>(() => undefined);
      }
    )
  );
}
