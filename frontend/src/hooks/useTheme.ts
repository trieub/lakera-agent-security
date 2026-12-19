import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  THEME_STORAGE_KEY,
  applyTheme,
  prefersReducedMotion,
  readTheme,
  saveTheme,
  type ThemeMode,
} from '../lib/theme';

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => unknown;
};

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(() => readTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      const next = readTheme();
      applyTheme(next);
      setTheme(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const toggleTheme = useCallback(() => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    saveTheme(next);
    const doc = document as ViewTransitionDocument;
    if (typeof doc.startViewTransition === 'function' && !prefersReducedMotion()) {
      doc.startViewTransition(() => {
        flushSync(() => {
          applyTheme(next);
          setTheme(next);
        });
      });
      return;
    }
    applyTheme(next);
    setTheme(next);
  }, [theme]);

  return { theme, toggleTheme };
}
