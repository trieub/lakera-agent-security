import { useCallback, useEffect, useState } from 'react';
import { fetchPocCases } from '../lib/pocApi';
import { errorMessage } from '../lib/pocFormat';
import type { PocCasesResponse, PocLanguage, PocMode } from '../types/poc';
import type { BrandId } from '../lib/brand';

type Settled = { request: string; data: PocCasesResponse | null; error: string };

// Catalog + runtime status in one language. The ON/OFF mode lives in `data.runtime.pocMode` (the server owns it).
// The previous catalog stays in `data` until the new one arrives, so a language switch does not blank the page.
export function usePocCatalog(language: PocLanguage, brand: BrandId) {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<Settled>({ request: '', data: null, error: '' });
  const request = `${brand}:${language}#${attempt}`;
  const loading = settled.request !== request;

  useEffect(() => {
    const controller = new AbortController();
    fetchPocCases(language, brand, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setSettled({ request, data, error: '' });
      },
      (err: unknown) => {
        if (!controller.signal.aborted) setSettled((prev) => ({ ...prev, request, error: errorMessage(err) }));
      }
    );
    return () => controller.abort();
  }, [brand, language, request]);

  const reload = useCallback(() => setAttempt((prev) => prev + 1), []);

  const syncMode = useCallback((pocMode: PocMode) => {
    setSettled((prev) =>
      prev.data && prev.data.runtime.pocMode !== pocMode
        ? { ...prev, data: { ...prev.data, runtime: { ...prev.data.runtime, pocMode } } }
        : prev
    );
  }, []);

  return { data: settled.data, loading, error: loading ? '' : settled.error, reload, syncMode };
}
