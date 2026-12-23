import { useCallback, useEffect, useRef, useState } from 'react';
import { runPocCase } from '../lib/pocApi';
import { runPool } from '../lib/pocBatch';
import { errorMessage, requestErrorResult } from '../lib/pocFormat';
import type {
  PocCase,
  PocEvaluation,
  PocGuardMode,
  PocMode,
  PocProgress,
  PocResult,
  PocStreamState,
} from '../types/poc';

const BATCH_CONCURRENCY = 3;
const PROGRESS_LINGER_MS = 3000;

type PocRunOverrides = {
  guardMode?: PocGuardMode;
  manualPrompt?: string;
  uploadId?: string;
  dataset?: string;
  evaluation?: PocEvaluation;
};
/** Builds on an earlier TC-025 run (trace ID). */
type PocFollowUp = { resumeFrom: string } | { recheckOf: string };

type Options = {
  /** ON or OFF of one case, as the server is expected to run it. */
  modeOf: (caseId: string) => PocMode;
  model: string;
  /** Per-case run overrides; omitted fields fall back to the live config/built-in probe. */
  runOptionsFor?: (testCase: PocCase) => PocRunOverrides;
  onResult: (result: PocResult, sessionId?: string) => void;
  /** The server mode is global: another client may have switched it since the page loaded. */
  onModeChange: (mode: PocMode) => void;
  notify: (message: string) => void;
};

export function usePocRunner({ modeOf, model, runOptionsFor, onResult, onModeChange, notify }: Options) {
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [progress, setProgress] = useState<PocProgress | null>(null);
  const [streams, setStreams] = useState<Record<string, PocStreamState>>({});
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
    async (testCase: PocCase, signal?: AbortSignal, followUp?: PocFollowUp): Promise<boolean> => {
      const own = signal ? null : new AbortController();
      if (own) activeRef.current.add(own);
      const effectiveSignal = signal || own?.signal;
      setBusyIds((prev) => new Set(prev).add(testCase.id));
      try {
        const { result, sessionId } = await runPocCase(testCase, {
          model,
          ...runOptionsFor?.(testCase),
          ...followUp,
          signal: effectiveSignal,
          onProgress: (event) => {
            if (event.type === 'dataset-sample') {
              setStreams((prev) => {
                const current = prev[testCase.id] || { caseId: testCase.id };
                const samples = [...(current.dataset?.samples || []), event.sample];
                return {
                  ...prev,
                  [testCase.id]: {
                    ...current,
                    dataset: {
                      datasetId: event.datasetId,
                      name: event.name ?? null,
                      total: event.total,
                      samples,
                      metrics: event.metrics,
                    },
                  },
                };
              });
            } else if (event.type === 'latency-sample') {
              setStreams((prev) => {
                const current = prev[testCase.id] || { caseId: testCase.id };
                const existing = current.latency?.datasets || [];
                return {
                  ...prev,
                  [testCase.id]: {
                    ...current,
                    latency: {
                      datasets: [...existing.filter((item) => item.id !== event.dataset.id), event.dataset],
                      done: event.done,
                      total: event.total,
                    },
                  },
                };
              });
            }
          },
        });
        onResult(result, sessionId);
        if (result.mode !== modeOf(testCase.id)) onModeChange(result.mode);
        return true;
      } catch (err) {
        if (effectiveSignal?.aborted) return false;
        const message = errorMessage(err);
        // A follow-up that could not start must not replace the run it builds on.
        if (!followUp) onResult(requestErrorResult(testCase, modeOf(testCase.id), message));
        notify(message);
        return true;
      } finally {
        setStreams((prev) => {
          if (!(testCase.id in prev)) return prev;
          const next = { ...prev };
          delete next[testCase.id];
          return next;
        });
        if (own) activeRef.current.delete(own);
        setBusyIds((prev) => new Set([...prev].filter((id) => id !== testCase.id)));
      }
    },
    [modeOf, model, notify, onModeChange, onResult, runOptionsFor]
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
  return { busyIds, progress, streams, running, runCase, runBatch, stopBatch };
}
