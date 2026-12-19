import { useCallback, useEffect, useRef, useState } from 'react';
import { runPocCase } from '../lib/pocApi';
import { runPool } from '../lib/pocBatch';
import { errorMessage, requestErrorResult } from '../lib/pocFormat';
import type { PocCase, PocGuardMode, PocMode, PocProgress, PocResult } from '../types/poc';
import type { BrandId } from '../lib/brand';

const BATCH_CONCURRENCY = 3;
const PROGRESS_LINGER_MS = 3000;

export type PocRunOverrides = {
  guardMode?: PocGuardMode;
  manualPrompt?: string;
  uploadId?: string;
  dataset?: string;
};

type Options = {
  mode: PocMode;
  brand: BrandId;
  includeModel: boolean;
  model: string;
  /** Per-case run overrides; omitted fields fall back to the live config/built-in probe. */
  runOptionsFor?: (testCase: PocCase) => PocRunOverrides;
  onResult: (result: PocResult) => void;
  /** The server mode is global: another client may have switched it since the page loaded. */
  onModeChange: (mode: PocMode) => void;
  notify: (message: string) => void;
};

export function usePocRunner({
  mode,
  brand,
  includeModel,
  model,
  runOptionsFor,
  onResult,
  onModeChange,
  notify,
}: Options) {
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [progress, setProgress] = useState<PocProgress | null>(null);
  const batchRef = useRef<AbortController | null>(null);
  const activeRef = useRef<Set<AbortController>>(new Set());
  const progressTimer = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      batchRef.current?.abort();
      for (const ctrl of activeRef.current) ctrl.abort();
      activeRef.current.clear();
      window.clearTimeout(progressTimer.current);
    },
    []
  );

  // Resolves to false only when the run was cancelled before producing a result.
  const runCase = useCallback(
    async (testCase: PocCase, signal?: AbortSignal): Promise<boolean> => {
      const own = signal ? null : new AbortController();
      if (own) activeRef.current.add(own);
      const effectiveSignal = signal || own?.signal;
      setBusyIds((prev) => new Set(prev).add(testCase.id));
      try {
        const { result } = await runPocCase(testCase, {
          includeModel,
          model,
          brand,
          ...runOptionsFor?.(testCase),
          signal: effectiveSignal,
        });
        onResult(result);
        if (result.mode !== mode) onModeChange(result.mode);
        return true;
      } catch (err) {
        if (effectiveSignal?.aborted) return false;
        const message = errorMessage(err);
        onResult(requestErrorResult(testCase, mode, message, brand));
        notify(message);
        return true;
      } finally {
        if (own) activeRef.current.delete(own);
        setBusyIds((prev) => new Set([...prev].filter((id) => id !== testCase.id)));
      }
    },
    [brand, includeModel, mode, model, notify, onModeChange, onResult, runOptionsFor]
  );

  const runBatch = useCallback(
    async (targets: PocCase[]) => {
      const batch = new AbortController();
      const total = targets.length;
      batchRef.current = batch;
      window.clearTimeout(progressTimer.current);
      setProgress({ phase: 'running', done: 0, total });
      const done = await runPool(targets, {
        concurrency: BATCH_CONCURRENCY,
        signal: batch.signal,
        task: (testCase) => runCase(testCase, batch.signal),
        onProgress: (count) => setProgress((prev) => prev && { ...prev, done: count }),
      });
      setProgress({ phase: batch.signal.aborted ? 'stopped' : 'done', done, total });
      progressTimer.current = window.setTimeout(() => setProgress(null), PROGRESS_LINGER_MS);
    },
    [runCase]
  );

  const stopBatch = useCallback(() => {
    setProgress((prev) => prev && { ...prev, phase: 'stopping' });
    batchRef.current?.abort();
  }, []);

  const running = progress?.phase === 'running' || progress?.phase === 'stopping';
  return { busyIds, progress, running, runCase, runBatch, stopBatch };
}
