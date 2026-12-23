// TC-025 runs that can be continued after an error or compared with a later run (TC-026).
// In memory only, like imported datasets: bounded, with an expiry, and without the prompts.
const MAX_RUNS = 10;
const TTL_MS = 4 * 60 * 60 * 1000;
const runs = new Map(); // trace ID -> run

function prune() {
  for (const [id, run] of runs) if (Date.now() - run.createdAt > TTL_MS) runs.delete(id);
}

/** @param {object} run `{ id, datasetId, evaluation, conditions, policy, samples }`; `samples` are result samples. */
export function saveEvaluationRun({ samples, ...run }) {
  prune();
  if (runs.size >= MAX_RUNS) runs.delete(runs.keys().next().value);
  runs.set(run.id, {
    ...run,
    createdAt: Date.now(),
    samples: samples.map(({ prompt: _prompt, ...sample }) => sample),
  });
}

export function getEvaluationRun(id) {
  prune();
  return runs.get(String(id || '')) || null;
}
