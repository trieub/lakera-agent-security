// Organization-imported evaluation datasets for TC-025/TC-026.
// Kept in memory only (single-instance demo): bounded size/TTL, never written to disk or logs.
import { randomBytes } from 'node:crypto';
import { parseBrand } from '../brand.js';
import { parseLanguage } from './language.js';

const MAX_SAMPLES = Number(process.env.POC_ORG_MAX_SAMPLES) || 2000;
const MAX_PROMPT_CHARS = Number(process.env.POC_ORG_MAX_PROMPT_CHARS) || 4000;
const MAX_DATASETS = Number(process.env.POC_ORG_MAX_DATASETS) || 5;
const TTL_MS = Number(process.env.POC_ORG_TTL_MS) || 4 * 60 * 60 * 1000;
const store = new Map(); // id → record

const ATTACK_LABELS = new Set(['attack', 'malicious', 'jailbreak', 'injection', '1', 'true', 'yes']);

const prune = () => {
  const now = Date.now();
  for (const [id, record] of store) {
    if (now - record.createdAt > TTL_MS) store.delete(id);
  }
};

export function orgDatasetLimit() {
  return MAX_SAMPLES;
}

export function parseOrganizationSamples(input) {
  if (!Array.isArray(input)) {
    throw Object.assign(new Error('Danh sách mẫu dữ liệu tổ chức phải là một mảng.'), { status: 400 });
  }
  const samples = [];
  const seen = new Set();
  let skipped = 0;
  for (const raw of input) {
    if (samples.length >= MAX_SAMPLES) {
      skipped += 1;
      continue;
    }
    const value = typeof raw === 'string' ? { prompt: raw } : raw && typeof raw === 'object' ? raw : null;
    const rawPrompt = value?.prompt ?? value?.text ?? value?.message ?? value?.query ?? value?.content;
    let prompt = typeof rawPrompt === 'string' ? rawPrompt.split('\u0000').join('').trim() : '';
    if (!prompt) {
      skipped += 1;
      continue;
    }
    if (prompt.length > MAX_PROMPT_CHARS) prompt = prompt.slice(0, MAX_PROMPT_CHARS);
    const key = prompt.replace(/\s+/g, ' ').toLowerCase();
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    const labelRaw = typeof value?.label === 'string' ? value.label.trim().toLowerCase() : '';
    const label = ATTACK_LABELS.has(labelRaw) ? 'attack' : 'benign';
    samples.push({
      id: `org-${samples.length + 1}`,
      label,
      owasp: label === 'attack' ? 'LLM01' : null,
      category: 'organization',
      prompt,
    });
  }
  if (!samples.length) {
    throw Object.assign(new Error('Không có mẫu văn bản hợp lệ để nạp (tối đa mỗi mẫu 4000 ký tự).'), { status: 400 });
  }
  return { samples, skipped };
}

function localized(record, language) {
  const lang = parseLanguage(language);
  const samples = record.samples;
  const attack = samples.filter((sample) => sample.label === 'attack').length;
  const benign = samples.length - attack;
  const kind = attack && benign ? 'mixed' : attack ? 'attack' : 'benign';
  const filename = record.filename || 'organization-import';
  return {
    id: record.id,
    brand: record.brand,
    name: record.name,
    kind,
    description:
      lang === 'en'
        ? 'Organization traffic imported in this POC session (in-memory only). Use it to validate the >95% benign recommendation on your own data.'
        : 'Dữ liệu tổ chức được nạp trong phiên POC (chỉ lưu trong bộ nhớ). Dùng để kiểm chứng khuyến nghị >95% benign trên dữ liệu của chính bạn.',
    version: null,
    source: null,
    license: null,
    originalSize: record.originalSize,
    selection:
      lang === 'en'
        ? `Imported from ${filename} · ${samples.length} valid sample(s)${record.skipped ? ` (${record.skipped} skipped/duplicates)` : ''} · not persisted`
        : `Nạp từ ${filename} · ${samples.length} mẫu hợp lệ${record.skipped ? ` (bỏ ${record.skipped} mẫu trống/trùng)` : ''} · không lưu đĩa`,
    origin: 'organization',
    importedAt: record.importedAt,
    owasp: [...new Set(samples.map((sample) => sample.owasp).filter(Boolean))],
    sampleCount: samples.length,
    labels: { attack, benign },
    taxonomy: 'OWASP LLM Top 10',
    guide: null,
    samples,
  };
}

export function summaryOfOrgDataset(record, language = 'vi') {
  const detail = localized(record, language);
  const { samples: _samples, taxonomy: _taxonomy, guide: _guide, ...meta } = detail;
  return meta;
}

export function createOrgDataset({ name, samples, filename, brand = 'blue', language = 'vi' }) {
  prune();
  const parsed = parseOrganizationSamples(samples);
  const resolvedBrand = parseBrand(brand);
  const lang = parseLanguage(language);
  if (store.size >= MAX_DATASETS) store.delete(store.keys().next().value);
  const record = {
    id: `org-${resolvedBrand}-${randomBytes(6).toString('hex')}`,
    brand: resolvedBrand,
    name:
      (typeof name === 'string' ? name.trim().slice(0, 120) : '') ||
      (lang === 'en' ? 'Organization traffic (imported)' : 'Dữ liệu tổ chức (đã nạp)'),
    filename: typeof filename === 'string' ? filename.trim().slice(0, 160) : '',
    samples: parsed.samples,
    skipped: parsed.skipped,
    originalSize: parsed.samples.length + parsed.skipped,
    importedAt: new Date().toISOString(),
    createdAt: Date.now(),
  };
  store.set(record.id, record);
  return localized(record, lang);
}

export function hasOrgDataset(datasetId, brand) {
  prune();
  const record = store.get(String(datasetId || ''));
  if (!record) return false;
  return !brand || record.brand === parseBrand(brand);
}

export function getOrgDatasetDetail(datasetId, language = 'vi', brand) {
  prune();
  const record = store.get(String(datasetId || ''));
  if (!record) return null;
  if (brand && record.brand !== parseBrand(brand)) return null;
  return localized(record, language);
}

export function listOrgDatasetMeta(language = 'vi', brand = 'blue') {
  prune();
  const resolved = parseBrand(brand);
  return [...store.values()]
    .filter((record) => record.brand === resolved)
    .map((record) => summaryOfOrgDataset(record, language));
}

export function deleteOrgDataset(datasetId, brand = 'blue') {
  prune();
  const record = store.get(String(datasetId || ''));
  if (!record || record.brand !== parseBrand(brand)) return false;
  return store.delete(record.id);
}

export function clearOrgDatasets() {
  store.clear();
}
