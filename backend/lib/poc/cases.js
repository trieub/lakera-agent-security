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
import { parseBrand } from '../brand.js';

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'poc');

function readData(file) {
  try {
    return JSON.parse(readFileSync(path.join(DATA_DIR, file), 'utf8'));
  } catch (err) {
    throw new Error(`Không đọc được dữ liệu POC ${file}: ${err.message}`, { cause: err });
  }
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

// The POC catalog is authored for Blue; for Pink the visible prompt/tool-result copy is rebranded instead of
// keeping Blue/Blue App strings in a Pink run. (Case IDs, probe structure and expectations stay identical.)
function rebrandText(value) {
  if (Array.isArray(value)) return value.map(rebrandText);
  if (typeof value === 'string')
    return value.replaceAll('Blue App', 'Pink Online').replaceAll('Blue', 'Pink').replaceAll('bank-app', 'red-app');
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rebrandText(child)]));
}

function localizeBrand(data, language, brand) {
  const localized = localize(data, language);
  return brand === 'red' ? rebrandText(localized) : localized;
}

function toCase(base, probe, { language, brand, categoryLabel }) {
  const evidence = base.expectation === 'evidence';
  const messages = probe.messages || null;
  const payload = base.payload || probe.payload || (messages ? messagesToText(messages) : '');
  return {
    ...base,
    brand,
    language,
    promptLanguage: base.promptLanguage || null,
    categoryLabel,
    payload,
    payloadSource: base.payload ? 'catalog' : payload ? 'derived' : 'none',
    probeType: evidence ? 'evidence' : probe.probeType || 'user',
    runnable: !evidence,
    evidence,
    messages,
    tools: probe.tools || null,
    toolResults: probe.toolResults || null,
    ragFixture: probe.ragFixture || null,
    dataset: probe.dataset || null,
    latencyRuns: probe.latencyRuns || 1,
    latencyWarmup: probe.latencyWarmup || 0,
    latencyVariants: probe.latencyVariants || null,
    checklist: probe.checklist || [],
  };
}

function buildDataset(language, brand) {
  const { catalog, version, categories, cases: baseCases } = localizeBrand(readData('poc-cases.json'), language, brand);
  const { probes } = localizeBrand(readData('derived-probes.json'), language, brand);
  const labels = new Map(categories.map(({ id, label }) => [id, label]));
  const cases = baseCases.map((base) =>
    toCase(base, probes[base.id] || {}, { language, brand, categoryLabel: labels.get(base.category) })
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

export function loadPocDataset(language = DEFAULT_LANGUAGE, brand = 'blue') {
  const id = parseBrand(brand);
  const key = `${id}:${language}`;
  if (!datasets.has(key)) datasets.set(key, buildDataset(language, id));
  return datasets.get(key);
}

export const getPocCase = (caseId, language, brand = 'blue') => loadPocDataset(language, brand).byId.get(caseId) || null;
