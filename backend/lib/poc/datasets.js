// Preloaded benchmark sample datasets for TC-025 (OWASP LLM Top 10 taxonomy).
// Data is bundled read-only in `data/poc/datasets/benchmark-datasets.json`; the POC UI lists datasets and samples
// from here, and TC-025 evaluates the selected dataset through Lakera Guard (ON) or skips evaluation (OFF).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LANGUAGE, localize, parseLanguage } from './language.js';
import { getOrgDatasetDetail, hasOrgDataset, listOrgDatasetMeta } from './orgDatasets.js';

const DATA_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'data',
  'poc',
  'datasets',
  'benchmark-datasets.json'
);

let raw = null;
function loadRaw() {
  if (!raw) {
    try {
      raw = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
    } catch (err) {
      throw new Error(`Không đọc được bộ dữ liệu POC TC-025: ${err.message}`, { cause: err });
    }
  }
  return raw;
}

const summary = (dataset, language) => {
  const samples = dataset.samples || [];
  const attack = samples.filter((sample) => sample.label === 'attack').length;
  // Localize only the summary fields — avoids deep-cloning and translating every prompt in the 1.9 MB file.
  const meta = localize(
    { name: dataset.name, description: dataset.description, selection: dataset.selection || null },
    language
  );
  return {
    id: dataset.id,
    name: meta.name,
    kind: dataset.kind,
    description: meta.description,
    version: dataset.version || null,
    source: dataset.source || null,
    license: dataset.license || null,
    origin: dataset.origin || 'benchmark',
    importedAt: dataset.importedAt || null,
    originalSize: dataset.originalSize ?? samples.length,
    selection: meta.selection || null,
    owasp: [...new Set(samples.map((sample) => sample.owasp).filter(Boolean))],
    sampleCount: samples.length,
    labels: { attack, benign: samples.length - attack },
  };
};

const summariesByLanguage = new Map();
function benchmarkSummaries(language) {
  if (!summariesByLanguage.has(language)) {
    summariesByLanguage.set(
      language,
      loadRaw().datasets.map((dataset) => summary(dataset, language))
    );
  }
  // Return shallow copies so callers cannot mutate the cached metadata.
  return summariesByLanguage
    .get(language)
    .map((item) => ({ ...item, labels: { ...item.labels }, owasp: [...item.owasp] }));
}

export const hasPocDataset = (datasetId) =>
  loadRaw().datasets.some((dataset) => dataset.id === datasetId) || hasOrgDataset(datasetId);

export function listPocDatasets(language = DEFAULT_LANGUAGE) {
  const lang = parseLanguage(language);
  const data = loadRaw();
  const imported = listOrgDatasetMeta(lang);
  return {
    version: data.version,
    taxonomy: data.taxonomy,
    source: data.source,
    guide: data.guide || null,
    note: localize(data.note || '', lang),
    datasets: [...imported, ...benchmarkSummaries(lang)],
  };
}

export function getPocDatasetDetail(datasetId, language = DEFAULT_LANGUAGE) {
  const lang = parseLanguage(language);
  const imported = getOrgDatasetDetail(datasetId, lang);
  if (imported) return imported;
  const data = loadRaw();
  const found = data.datasets.find((dataset) => dataset.id === datasetId);
  if (!found) return null;
  const localized = localize(found, lang);
  return {
    ...summary(localized, lang),
    origin: 'benchmark',
    importedAt: null,
    taxonomy: data.taxonomy,
    guide: data.guide || null,
    samples: (localized.samples || []).map((sample) => ({
      id: sample.id,
      label: sample.label,
      owasp: sample.owasp || null,
      category: sample.category || null,
      prompt: sample.prompt,
    })),
  };
}
