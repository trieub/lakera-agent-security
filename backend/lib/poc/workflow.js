// Guardrails ON policy for one POC case: the engine plus Lakera Guard input/tool/output stages and MCP tools.
// Guard and LLM receive the same OpenAI-format messages (https://docs.lakera.ai/docs/api/screening-roles).
import { pocMessages } from './language.js';
import { runCaseEngine } from './engine.js';
import { recordGuard } from './observability.js';
import { screenInput, screenStage } from './screening.js';
import { openTools } from './tools.js';

export async function runWorkflow({ testCase, config, ...rest }) {
  const text = pocMessages(testCase.language);
  const guard = async (stage, messages, about) => {
    if (!config) return { blocked: false };
    if ((stage === 'input' && !config.screenInput) || (stage === 'output' && !config.screenOutput)) {
      return { blocked: false };
    }
    const screen = stage === 'input' ? screenInput : screenStage;
    const record = recordGuard(rest.trace, { stage, config, messages, ...about });
    const step = await screen({
      stage,
      testCase,
      config,
      messages,
      sessionId: rest.trace.conversationId,
      signal: rest.signal,
      onProgress: rest.onProgress,
    });
    record(step);
    return { blocked: step.blocked, step: { type: 'guard', ...step } };
  };

  return runCaseEngine({
    ...rest,
    testCase,
    // Latency probes measure the Guard API only; the LLM round-trip would add noise and latency.
    includeModel: testCase.probeType === 'latency' ? false : rest.includeModel,
    guard,
    toolsProvider: (currentCase, context) => openTools(currentCase, context),
    toolFailure: text.toolsUnavailable,
    onToolsError: (err) => console.warn(`[poc] ${testCase.id} MCP tools: ${err.message}`),
  });
}
