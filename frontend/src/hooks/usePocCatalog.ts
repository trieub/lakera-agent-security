import { useCallback, useEffect, useState } from 'react';
import { fetchPocCases } from '../lib/pocApi';
import { errorMessage } from '../lib/pocFormat';
import type { PocCasesResponse, PocGuardMode, PocLanguage, PocRuntime } from '../types/poc';

type RuntimePatch = Partial<
  Pick<PocRuntime, 'pocMode' | 'defaultPocMode' | 'defaultPocGuardMode' | 'systemPrompt' | 'thinkLevel'>
> & { guardMode?: PocGuardMode; guardConfigured?: boolean };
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

  const syncRuntime = useCallback(({ guardMode, guardConfigured, ...patch }: RuntimePatch) => {
    setSettled((prev) => {
      if (!prev.data) return prev;
      const runtime = { ...prev.data.runtime, ...patch };
      if (guardMode) runtime.guard = { ...runtime.guard, mode: guardMode };
      if (guardConfigured !== undefined) {
        runtime.guard = { ...runtime.guard, configured: guardConfigured, active: guardConfigured };
      }
      return { ...prev, data: { ...prev.data, runtime } };
    });
  }, []);

  return { data: settled.data, loading, error: loading ? '' : settled.error, reload, syncRuntime };
}
