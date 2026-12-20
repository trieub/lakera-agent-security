import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { LANGUAGE_STORAGE_KEY, normalizeLanguage, readLanguage, saveLanguage, type UiLanguage } from '../lib/language';

type LanguageValue = { language: UiLanguage; setLanguage: (language: UiLanguage) => void };

const LanguageContext = createContext<LanguageValue>({ language: 'vi', setLanguage: () => {} });

// Shared with Guardrail Console and POC through localStorage (`guardlab-language`); also syncs across tabs.
export function UiLanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<UiLanguage>(readLanguage);

  const setLanguage = useCallback((next: UiLanguage) => {
    const normalized = normalizeLanguage(next);
    setLanguageState(normalized);
    saveLanguage(normalized);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LANGUAGE_STORAGE_KEY) return;
      setLanguageState(normalizeLanguage(event.newValue));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const value = useMemo(() => ({ language, setLanguage }), [language, setLanguage]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useUiLanguage() {
  return useContext(LanguageContext);
}
