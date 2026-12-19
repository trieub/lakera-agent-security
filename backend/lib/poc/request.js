// Validation and normalisation of per-run POC overrides shared by the HTTP API and `runPocCase`.
import { hasPocDataset } from './datasets.js';
import { pocMessages } from './language.js';

const POC_GUARD_MODES = ['enforce', 'monitor'];
const MAX_MANUAL_PROMPT_CHARS = 4000;
const isPocGuardMode = (value) => POC_GUARD_MODES.includes(value);

export function normalizeGuardMode(value, language, brand) {
  if (value === undefined || value === null || value === '') return null;
  const candidate = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!isPocGuardMode(candidate)) {
    throw Object.assign(new Error(pocMessages(language, brand).invalidGuardMode), { status: 400 });
  }
  return candidate;
}

export function normalizeUploadId(value, language, brand) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw Object.assign(new Error(pocMessages(language, brand).uploadIdInvalid), { status: 400 });
  }
  const candidate = value.trim();
  if (!/^poc-[a-f0-9]{16}$/.test(candidate)) {
    throw Object.assign(new Error(pocMessages(language, brand).uploadIdInvalid), { status: 400 });
  }
  return candidate;
}

export function normalizeDataset(value, testCase, language, brand) {
  const text = pocMessages(language, brand);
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
  if (!candidate || !hasPocDataset(candidate, brand)) {
    throw Object.assign(new Error(text.invalidDataset), { status: 400 });
  }
  return candidate;
}

export function normalizeManualPrompt(value, language, brand) {
  if (value === undefined || value === null) return null;
  const text = pocMessages(language, brand);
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
export function effectiveTestCase(testCase, manualPrompt, upload = null) {
  const base = !manualPrompt
    ? testCase
    : {
        ...testCase,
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
  return upload ? { ...base, ragUpload: upload } : base;
}

export const effectiveGuardConfig = (config, guardMode) => (guardMode ? { ...config, mode: guardMode } : config);
