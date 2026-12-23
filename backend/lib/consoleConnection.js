// Test of the Console's Lakera connection: with the button in the Console, and once each time the backend starts, so a
// wrong key or an unreachable Lakera shows before somebody runs a case. The last result is kept in memory.
import { setTimeout as sleep } from 'node:timers/promises';
import {
  CONSOLE_TEST_MESSAGE,
  CONSOLE_TEST_MESSAGE_EN,
  detectorNames,
  evaluateDetection,
  testLakeraConnection,
} from './guardrail.js';
import { appendEvent, loadConfig } from './guardrailStore.js';

const policySummary = (decision) => ({
  detected: decision.detected,
  activeDetectors: decision.activeNames,
  ignoredDetectors: decision.ignoredNames,
});

export const screeningFields = (result, decision) => ({
  ok: result.ok,
  detected: result.ok ? result.detected === true : false,
  flagged: result.ok ? result.flagged === true : false,
  action: result.action || null,
  detectors: result.detectors || [],
  breakdown: result.breakdown || [],
  latencyMs: result.latencyMs,
  requestId: result.requestId || null,
  error: result.error || null,
  policy: policySummary(decision),
});

export function recordConsoleEvent({ source, stage, result, decision, cfg }) {
  appendEvent({
    source,
    stage,
    action: result.ok ? (result.detected ? 'reported' : 'allowed') : 'error',
    flagged: result.detected === true,
    blocked: false,
    degraded: !result.ok,
    detectors: detectorNames(result),
    ignoredDetectors: decision.ignoredNames,
    latencyMs: result.latencyMs,
    requestId: result.requestId || null,
    error: result.error || null,
    mode: cfg.mode,
  });
}

const START_RETRY_MS = [3_000, 15_000];
const connectionKey = ({ apiKey, projectId, baseUrl }) => JSON.stringify([apiKey, projectId, baseUrl]);
let last = null;

async function runTest(cfg, language) {
  const result = await testLakeraConnection(cfg, language);
  const decision = evaluateDetection(result, cfg);
  recordConsoleEvent({ source: 'console-test', stage: 'connection', result, decision, cfg });
  console.log(
    `[console] connection test: ${result.ok ? 'OK' : 'ERROR'} (${result.latencyMs}ms)${result.error ? ` — ${result.error}` : ''}`
  );
  const answer = {
    ...screeningFields(result, decision),
    reachable: result.ok,
    endpoint: result.endpoint || null,
    sampleMessage: language === 'en' ? CONSOLE_TEST_MESSAGE_EN : CONSOLE_TEST_MESSAGE,
    testedAt: new Date().toISOString(),
  };
  const key = connectionKey(cfg);
  // A refused key that is not saved says nothing about the connection in use.
  if (result.ok || key === connectionKey(loadConfig())) last = { key, language, answer };
  // No answer at all, or Lakera asked to send it again. A refused key is final.
  const retry = !result.ok && !result.configError && (result.retryable === true || !result.httpStatus);
  return { answer, retry };
}

/** One Guard call with the given settings. The answer holds no key. */
export const testConsoleConnection = async (cfg, language) => (await runTest(cfg, language)).answer;

/** The last test of the saved connection; null when it was never tested. Error texts exist in one language only. */
export function lastConsoleTest(language) {
  if (last?.key !== connectionKey(loadConfig())) return null;
  return last.language === language ? last.answer : { ...last.answer, error: null };
}

/** At the start of the backend. Tries again while Lakera cannot be reached: the network may come up later. */
export async function checkConsoleConnectionAtStart({ delays = START_RETRY_MS } = {}) {
  for (const delay of [...delays, null]) {
    const cfg = loadConfig();
    if (!cfg.apiKey || !cfg.projectId) return null;
    const { answer, retry } = await runTest(cfg, 'vi');
    if (!retry || delay === null) return answer;
    await sleep(delay, undefined, { ref: false });
  }
  return null;
}
