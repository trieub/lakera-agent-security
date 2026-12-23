// Live check of the LLM the POC uses: LiteLLM sends it one short question, so the answer covers Ollama and the model
// itself. `/v1/models` only proves that LiteLLM runs.
// Loads the model if it is not in memory and leaves one small trace in Langfuse, so nothing may call it on a timer.
import { probeModel, resolveChatModel } from '../ai/gateway.js';
import { modelTimeoutMs, whenModelIsFree } from './model.js';

const inflight = new Map();

/** Public answer: name and state only. Callers at the same time share one check per model. */
export async function pocModelStatus(requested) {
  const model = await resolveChatModel(requested);
  if (!inflight.has(model)) {
    const check = whenModelIsFree(() => probeModel(model, { timeoutMs: modelTimeoutMs() }))
      .then((online) => ({ model, online }))
      .finally(() => inflight.delete(model));
    inflight.set(model, check);
  }
  return inflight.get(model);
}
