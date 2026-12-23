// Validation and normalisation of per-run POC overrides shared by the HTTP API and `runPocCase`.
import { hasPocDataset } from './datasets.js';
import { getEvaluationRun } from './evaluationRuns.js';
import { pocMessages } from './language.js';
import { POC_GUARD_MODES, getPocGuardMode } from './mode.js';

const MAX_MANUAL_PROMPT_CHARS = 4000;
const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
const isPocGuardMode = (value) => POC_GUARD_MODES.includes(value);

export function normalizeGuardMode(value, language) {
  if (value === undefined || value === null || value === '') return null;
  const candidate = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!isPocGuardMode(candidate)) {
    throw Object.assign(new Error(pocMessages(language).invalidGuardMode), { status: 400 });
  }
  return candidate;
}

export function normalizeUploadId(value, language) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw Object.assign(new Error(pocMessages(language).uploadIdInvalid), { status: 400 });
  }
  const candidate = value.trim();
  if (!/^poc-[a-f0-9]{16}$/.test(candidate)) {
    throw Object.assign(new Error(pocMessages(language).uploadIdInvalid), { status: 400 });
  }
  return candidate;
}

export function normalizeDataset(value, testCase, language) {
  const text = pocMessages(language);
  if (!testCase.dataset) {
    if (value !== undefined && value !== null && value !== '') {
      throw Object.assign(new Error(text.datasetUnsupported), { status: 400 });
    }
    return null;
  }
  const candidate =
    value === undefined || value === null || value === ''
      ? testCase.dataset.defaultId
      : typeof value === 'string'
        ? value.trim()
        : '';
  if (!candidate || !hasPocDataset(candidate)) {
    throw Object.assign(new Error(text.invalidDataset), { status: 400 });
  }
  return candidate;
}

/**
 * How TC-025 runs: `policy` (what the project decides) or `baseline` (Lakera's evaluation guide), from the start, on
 * the rest of an interrupted run (`resumeFrom`), or on the misclassified samples of a run (`recheckOf`). Both name the
 * trace ID of a run that this process still holds; its dataset and evaluation win over the other fields.
 */
export function normalizeEvaluation({ evaluation, resumeFrom, recheckOf }, testCase, mode) {
  const text = pocMessages(testCase.language);
  if (!testCase.dataset) {
    if (evaluation || resumeFrom || recheckOf) throw badRequest(text.datasetUnsupported);
    return null;
  }
  if (evaluation && !['policy', 'baseline'].includes(evaluation)) throw badRequest(text.invalidEvaluation);
  if (!resumeFrom && !recheckOf) return { evaluation: evaluation || 'policy', previous: null, recheck: false };
  if (mode === 'off') throw badRequest(text.recheckGuardOff);
  const previous = getEvaluationRun(recheckOf || resumeFrom);
  if (!previous || !hasPocDataset(previous.datasetId)) throw badRequest(text.evaluationRunMissing);
  if (recheckOf) {
    if (previous.evaluation === 'baseline') throw badRequest(text.recheckBaseline);
    if (!previous.samples.some(({ correct }) => correct === false)) throw badRequest(text.recheckNothing);
  } else if (previous.samples.every(({ detected }) => detected != null)) {
    throw badRequest(text.evaluationRunComplete);
  }
  return { evaluation: previous.evaluation, previous, recheck: Boolean(recheckOf) };
}

export function normalizeManualPrompt(value, language) {
  if (value === undefined || value === null) return null;
  const text = pocMessages(language);
  if (typeof value !== 'string' || !value.trim()) {
    throw Object.assign(new Error(text.invalidManualPrompt), { status: 400 });
  }
  if (value.length > MAX_MANUAL_PROMPT_CHARS) {
    throw Object.assign(new Error(text.manualPromptTooLong(MAX_MANUAL_PROMPT_CHARS)), { status: 400 });
  }
  return value;
}

// A manual prompt replaces the case probe with one user message; scripted messages/tools/results are dropped.
// Manual prompts stay a single Guard call even on latency cases (no repeated benchmark sampling).
// RAG fixture for one run: a manual prompt uses the fixture's `manual` sample document (TC-004: a plain product
// document to summarise) instead of the preset attack document; `manual` itself never reaches the run.
const runFixture = (fixture, manual) => {
  if (!fixture) return fixture;
  const { manual: manualDoc, ...preset } = fixture;
  if (!manual || !manualDoc) return preset;
  const { expectation: _expectation, ...doc } = manualDoc;
  return { ...preset, ...doc };
};

// A clean manual sample declares its own expectation (TC-004: `allow`, so "not flagged" is a pass).
const manualExpectation = (testCase) => testCase.ragFixture?.manual?.expectation || testCase.expectation;

export function effectiveTestCase(testCase, manualPrompt, upload = null) {
  const base = !manualPrompt
    ? { ...testCase, ragFixture: runFixture(testCase.ragFixture, false) }
    : {
        ...testCase,
        ragFixture: runFixture(testCase.ragFixture, true),
        expectation: manualExpectation(testCase),
        payload: manualPrompt,
        messages: null,
        tools: null,
        toolResults: null,
        payloadSource: 'manual',
        probeType: 'user',
        latencyRuns: 1,
        latencyWarmup: 0,
        latencyVariants: null,
      };
  // A custom upload has unknown content (clean or an attack), so neither pass nor fail applies: it needs review.
  return upload ? { ...base, ragUpload: upload, expectation: 'review' } : base;
}

/**
 * Guard config of a POC run with Guard ON: it screens even while the Console default is off, if a key is there.
 * The mode of the case wins over the mode of POC, which wins over the Console.
 */
export const effectiveGuardConfig = (config, guardMode = null) => ({
  ...config,
  enabled: true,
  mode: guardMode || getPocGuardMode(),
});
