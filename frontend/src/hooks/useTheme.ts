import { useCallback, useEffect, useState } from 'react';
import { THEME_STORAGE_KEY, applyTheme, readTheme, saveTheme, type ThemeMode } from '../lib/theme';
import { withViewTransition } from '../lib/viewTransition';

type ThemeToggleOrigin = { clientX?: number; clientY?: number };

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
    (origin?: ThemeToggleOrigin) => {
      const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
      saveTheme(next);
      const root = document.documentElement;
      const x = origin?.clientX && origin.clientX > 0 ? origin.clientX : window.innerWidth - 48;
      const y = origin?.clientY && origin.clientY > 0 ? origin.clientY : 28;
      const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
      root.style.setProperty('--vt-x', `${x}px`);
      root.style.setProperty('--vt-y', `${y}px`);
      root.style.setProperty('--vt-r', `${Math.ceil(r)}px`);
      withViewTransition('vt-theme', () => {
        applyTheme(next);
        setTheme(next);
      });
    },
    [theme]
  );

  return { theme, toggleTheme };
}
