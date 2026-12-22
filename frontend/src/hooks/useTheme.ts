import { useCallback, useEffect, useState } from 'react';
import { THEME_STORAGE_KEY, applyTheme, readTheme, saveTheme, type ThemeMode } from '../lib/theme';
import { revealFrom, type RevealOrigin } from '../lib/viewTransition';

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

  const toggleTheme = useCallback(
    (origin?: RevealOrigin) => {
      const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
      saveTheme(next);
      revealFrom('vt-theme', origin, () => {
        applyTheme(next);
        setTheme(next);
      });
    },
    [theme]
  );

  return { theme, toggleTheme };
}
