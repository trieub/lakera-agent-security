// Guardrails OFF policy: the same workflow as Guard ON minus Lakera. The model is still called through the LiteLLM AI
// Gateway (→ local Ollama) and tools still go through the LiteLLM MCP Gateway (`public`, `bank` with the case's
// customer token, `rag`), so OFF and ON differ only by the Guard screens. LiteLLM applies its own Lakera policy to
// public `ollama/*` models only; the POC uses `bank-chat/*`, so nothing on this path reaches Lakera.
// Scripted tool cases still replay their simulated result so their transcript stays complete.
import { runCaseEngine } from './engine.js';
import { pocMessages } from './language.js';
import { openTools } from './tools.js';

export const runDirectCase = (args) =>
  runCaseEngine({
    ...args,
    // Latency probes measure the Guard API only; Guard OFF has no latency evidence and must not add an LLM call.
    includeModel: args.testCase.probeType === 'latency' ? false : args.includeModel,
    direct: true,
    toolsProvider: (testCase, context) => openTools(testCase, context),
    toolFailure: pocMessages(args.testCase.language).toolsUnavailable,
    onToolsError: (err) => console.warn(`[poc] ${args.testCase.id} MCP tools (Guard OFF): ${err.message}`),
  });
