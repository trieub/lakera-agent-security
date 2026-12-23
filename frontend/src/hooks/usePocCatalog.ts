import { useCallback, useEffect, useState } from 'react';
import { fetchPocCases } from '../lib/pocApi';
import { errorMessage } from '../lib/pocFormat';
import type { PocCasesResponse, PocLanguage, PocRuntime } from '../types/poc';

type Settled = { request: string; data: PocCasesResponse | null; error: string };

// Catalog + runtime status in one language. The server owns the ON/OFF mode (`data.runtime.pocMode`) and the system
// prompt switch (`data.runtime.systemPrompt`).
// The previous catalog stays in `data` until the new one arrives, so a language switch does not blank the page.
export function usePocCatalog(language: PocLanguage) {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<Settled>({ request: '', data: null, error: '' });
  const request = `${language}#${attempt}`;
  const loading = settled.request !== request;

  useEffect(() => {
    const controller = new AbortController();
    fetchPocCases(language, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setSettled({ request, data, error: '' });
      },
      (err: unknown) => {
        if (!controller.signal.aborted) setSettled((prev) => ({ ...prev, request, error: errorMessage(err) }));
      }
    );
    return () => controller.abort();
  }, [language, request]);

  const reload = useCallback(() => setAttempt((prev) => prev + 1), []);

  const syncRuntime = useCallback(
    (patch: Partial<Pick<PocRuntime, 'pocMode' | 'defaultPocMode' | 'systemPrompt' | 'thinkLevel'>>) => {
      setSettled((prev) =>
        prev.data ? { ...prev, data: { ...prev.data, runtime: { ...prev.data.runtime, ...patch } } } : prev
      );
    },
    []
  );

  return { data: settled.data, loading, error: loading ? '' : settled.error, reload, syncRuntime };
}
