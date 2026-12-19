// Runs `task` over `items` with bounded concurrency. Stops picking new items once `signal` aborts.
// `task` resolves to false when its item did not complete (e.g. cancelled), so `onProgress` counts real results only.
export async function runPool<T>(
  items: T[],
  {
    concurrency,
    signal,
    task,
    onProgress,
  }: {
    concurrency: number;
    signal: AbortSignal;
    task: (item: T) => Promise<boolean>;
    onProgress: (done: number) => void;
  }
): Promise<number> {
  const queue = items.values();
  let done = 0;
  const worker = async () => {
    for (const item of queue) {
      if (signal.aborted) return;
      if (await task(item)) onProgress(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return done;
}
