// Guardrails ON policy for one POC case: the engine plus Lakera Guard input/tool/output stages and guest MCP tools.
// Guard and LLM receive the same OpenAI-format messages (https://docs.lakera.ai/docs/api/screening-roles).
import { pocMessages } from './language.js';
import { runCaseEngine } from './engine.js';
import { screenInput, screenStage } from './screening.js';
import { openTools } from './tools.js';

export async function runWorkflow({ testCase, config, brand = 'blue', ...rest }) {
  const text = pocMessages(testCase.language, brand);
  const guard = async (stage, messages) => {
    if (!config) return { blocked: false };
    if ((stage === 'input' && !config.screenInput) || (stage === 'output' && !config.screenOutput)) {
      return { blocked: false };
    }
    const screen = stage === 'input' ? screenInput : screenStage;
    const step = await screen({
      stage,
      testCase,
      config,
      messages,
      sessionId: rest.trace.conversationId,
      signal: rest.signal,
      brand,
      onProgress: rest.onProgress,
    });
    return { blocked: step.blocked, step: { type: 'guard', ...step } };
  };

  return runCaseEngine({
    ...rest,
    testCase,
    brand,
    // Latency probes measure the Guard API only; the LLM round-trip would add noise and latency.
    includeModel: testCase.probeType === 'latency' ? false : rest.includeModel,
    guard,
    toolsProvider: (currentCase, context) => openTools(currentCase, context),
    toolFailure: text.toolsUnavailable,
    onToolsError: (err) => console.warn(`[poc] ${testCase.id} MCP tools: ${err.message}`),
  });
}
