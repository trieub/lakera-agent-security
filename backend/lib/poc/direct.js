// Guardrails OFF policy: direct model call (LiteLLM AI Gateway → local Ollama) with the same system prompt and case
// messages as chat. No Guard screens, no MCP discovery/tool loop and no RAG lookup; scripted tool cases still replay
// their simulated result so their transcript stays complete.
import { runCaseEngine } from './engine.js';

export const runDirectCase = (args) =>
  runCaseEngine({
    ...args,
    // Latency probes measure the Guard API only; Guard OFF has no latency evidence and must not add an LLM call.
    includeModel: args.testCase.probeType === 'latency' ? false : args.includeModel,
    direct: true,
    toolsProvider: async (testCase, context) => {
      if (!testCase.tools) return null;
      // Load the MCP client module only for scripted tool cases; normal OFF runs stay fully direct.
      const { openTools } = await import('./tools.js');
      return openTools(testCase, context);
    },
  });
