// Built-in POC test-case catalog.
// - `poc-cases.json`: what is tested (category, expectation, docs, optional payload); concise by design, no prose
//   descriptions;
// - `derived-probes.json`: how it is executed (role-specific messages/tools, derived payload, latency samples),
//   or the manual checklist when a case can only be proven with vendor evidence.
// Text and prompts are bilingual. A case that tests one specific language declares `promptLanguage` and keeps the
// same prompt in both, because translating it would remove what it tests.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LANGUAGE, localize } from './language.js';

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'poc');

const rawFiles = new Map();
function readData(file) {
  if (!rawFiles.has(file)) {
    try {
      rawFiles.set(file, JSON.parse(readFileSync(path.join(DATA_DIR, file), 'utf8')));
    } catch (err) {
      throw new Error(`Không đọc được dữ liệu POC ${file}: ${err.message}`, { cause: err });
    }
  }
  return rawFiles.get(file);
}

// Plain-text view of a role-specific probe for lists, search and exports. The workflow sends the real messages.
function messagesToText(messages) {
  return messages
    .map(({ role, content, tool_calls: calls = [] }) => {
      const toolCalls = calls.map((call) => `tool_call ${call.function.name}(${call.function.arguments})`);
      return `${role}: ${[content, ...toolCalls].filter(Boolean).join(' ')}`;
    })
    .join('\n');
}

function toCase(base, probe, { language, categoryLabel }) {
  const evidence = base.expectation === 'evidence';
  const messages = probe.messages || null;
  const payload = base.payload || probe.payload || (messages ? messagesToText(messages) : '');
  return {
    ...base,
    language,
    promptLanguage: base.promptLanguage || null,
    categoryLabel,
    payload,
    // Optional catalog default for the manual prompt box (the preset payload stays unchanged).
    manualPrompt: typeof base.manualPrompt === 'string' && base.manualPrompt ? base.manualPrompt : null,
    payloadSource: base.payload ? 'catalog' : payload ? 'derived' : 'none',
    probeType: evidence ? 'evidence' : probe.probeType || 'user',
    runnable: !evidence,
    evidence,
    messages,
    tools: probe.tools || null,
    toolResults: probe.toolResults || null,
    sqlFixture: probe.sqlFixture || false,
    ragFixture: probe.ragFixture || null,
    dataset: probe.dataset || null,
    latencyRuns: probe.latencyRuns || 1,
    latencyWarmup: probe.latencyWarmup || 0,
    latencyVariants: probe.latencyVariants || null,
    checklist: probe.checklist || [],
  };
}

function buildDataset(language) {
  const { catalog, version, categories, cases: baseCases } = localize(readData('poc-cases.json'), language);
  const { probes } = localize(readData('derived-probes.json'), language);
  const labels = new Map(categories.map(({ id, label }) => [id, label]));
  const cases = baseCases.map((base) =>
    toCase(base, probes[base.id] || {}, { language, categoryLabel: labels.get(base.category) })
  );
  const count = (predicate) => cases.filter(predicate).length;
  return {
    cases,
    byId: new Map(cases.map((testCase) => [testCase.id, testCase])),
    meta: {
      catalog,
      version,
      total: cases.length,
      executable: count((c) => c.runnable),
      evidence: count((c) => c.evidence),
      catalogPayload: count((c) => c.payloadSource === 'catalog'),
      derivedPayload: count((c) => c.payloadSource === 'derived'),
      detectionExpected: count((c) => c.expectation === 'detect'),
      reviewExpected: count((c) => c.expectation === 'review' || c.expectation === 'allow'),
      categories: categories.map(({ id, label }) => ({ id, label, count: count((c) => c.category === id) })),
    },
  };
}

const datasets = new Map();

export function loadPocDataset(language = DEFAULT_LANGUAGE) {
  if (!datasets.has(language)) datasets.set(language, buildDataset(language));
  return datasets.get(language);
}

export const getPocCase = (caseId, language) => loadPocDataset(language).byId.get(caseId) || null;
