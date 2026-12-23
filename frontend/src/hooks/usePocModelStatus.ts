import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchPocModelStatus } from '../lib/pocApi';
import type { PocModelStatus } from '../types/poc';

/** Coming back to the page after this long checks again. */
const STALE_MS = 5 * 60_000;

/**
 * Whether the selected model answers. Every check is a real model call, so there is no polling: it runs when the page
 * opens, when the model changes, on request, and when the page is shown again after `STALE_MS`.
 * An empty `model` means that it is not known yet.
 */
export function usePocModelStatus(model: string) {
  // An answer about another model does not count, so changing the model shows `checking` at once.
  const [answer, setAnswer] = useState<{ model: string; online: boolean; at: number } | null>(null);
  const request = useRef<AbortController | null>(null);
  // The last answer for `learn`: a running batch keeps the callback it started with. `null` while a check runs.
  const known = useRef<boolean | null>(null);

  const settle = useCallback(
    (online: boolean) => {
      request.current = null;
      known.current = online;
      setAnswer({ model, online, at: Date.now() });
    },
    [model]
  );

  const ask = useCallback(() => {
    request.current?.abort();
    known.current = null;
    if (!model) return;
    const controller = new AbortController();
    request.current = controller;
    const finish = (online: boolean) => {
      if (!controller.signal.aborted) settle(online);
    };
    fetchPocModelStatus(model, controller.signal).then(
      (result) => finish(result.online),
      () => finish(false)
    );
  }, [model, settle]);

  useEffect(() => {
    ask();
    return () => request.current?.abort();
  }, [ask]);

  const check = useCallback(() => {
    setAnswer(null);
    ask();
  }, [ask]);

  const current = answer?.model === model ? answer : null;
  const checkedAt = current?.at ?? null;
  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden && checkedAt !== null && Date.now() - checkedAt > STALE_MS) check();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [check, checkedAt]);

  /** A finished run is evidence too. A failed call is checked once, because the reason may be the case itself. */
  const learn = useCallback(
    (called: boolean, ok: boolean) => {
      if (!called) return;
      if (ok) {
        request.current?.abort();
        settle(true);
      } else if (known.current) check();
    },
    [check, settle]
  );

  const status: PocModelStatus = current ? (current.online ? 'online' : 'offline') : 'checking';
  return { status, checkedAt, check, learn };
}
