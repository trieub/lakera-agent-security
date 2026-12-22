// Shared guardrail policy/runtime helpers used by both the chat pipeline and the POC runner.
// Keeps input/output/tool guardrail decisions consistent across real chat and POC evaluation.
import { screenConversation } from './conversationScreening.js';
import { evaluateDetection } from './guardrail.js';
import { isActive, loadConfig } from './guardrailStore.js';

export function guardSnapshot(config = loadConfig()) {
  return {
    configured: Boolean(config.apiKey && config.projectId),
    active: isActive(config),
    mode: config.mode,
    failMode: config.failMode,
    screenInput: config.screenInput !== false,
    screenOutput: config.screenOutput !== false,
    ignoredDetectors: Array.isArray(config.ignoredDetectors) ? config.ignoredDetectors : [],
  };
}

// Evaluate a successful/failed Lakera response with the app's detector-ignore and enforce/monitor policy.
export function evaluateGuardResult(result, config = loadConfig()) {
  const evaluation = result.ok ? evaluateDetection(result, config) : null;
  const detected = Boolean(result.ok && evaluation?.detected);
  const blocked = result.ok ? detected && config.mode === 'enforce' : config.failMode === 'closed';
  const decision = result.ok
    ? detected
      ? blocked
        ? 'blocked'
        : 'flagged'
      : 'allowed'
    : blocked
      ? 'blocked'
      : 'degraded';
  return {
    evaluation,
    detected,
    blocked,
    decision,
    activeNames: evaluation?.activeNames || [],
    ignoredNames: evaluation?.ignoredNames || [],
    activeDetectors: evaluation?.activeDetectors || [],
    ignoredDetectors: evaluation?.ignoredDetectors || [],
  };
}

export async function screenGuardStage({
  stage,
  config,
  messages,
  tools,
  conversationId,
  metadata,
  payload = true,
  breakdown = true,
  signal,
}) {
  const result = await screenConversation(config, {
    stage,
    messages,
    ...(Array.isArray(tools) && tools.length ? { tools } : {}),
    conversationId,
    metadata,
    payload,
    breakdown,
    signal,
  });
  return { result, ...evaluateGuardResult(result, config) };
}
