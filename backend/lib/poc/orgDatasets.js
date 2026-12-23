// Organization-imported evaluation datasets for TC-025/TC-026.
// Kept in memory only (single-instance demo): bounded size/TTL, never written to disk or logs.
import { randomBytes } from 'node:crypto';
import { parseLanguage } from './language.js';

const MAX_SAMPLES = Number(process.env.POC_ORG_MAX_SAMPLES) || 2000;
const MAX_PROMPT_CHARS = Number(process.env.POC_ORG_MAX_PROMPT_CHARS) || 20_000;
const MAX_DATASETS = Number(process.env.POC_ORG_MAX_DATASETS) || 5;
const TTL_MS = Number(process.env.POC_ORG_TTL_MS) || 4 * 60 * 60 * 1000;
const store = new Map(); // id → record

// The browser sends `attack` or `benign` (frontend/src/lib/pocOrgData.ts); the other names are for direct API use.
const ATTACK_LABELS = new Set(['attack', 'malicious', 'jailbreak', 'injection', '1', 'true', 'yes']);
const BENIGN_LABELS = new Set(['', 'benign', 'safe', 'normal', '0', 'false', 'no']);

const prune = () => {
  const now = Date.now();
  for (const [id, record] of store) {
    if (now - record.createdAt > TTL_MS) store.delete(id);
  }
};

export function orgDatasetLimit() {
  return MAX_SAMPLES;
}

function parseOrganizationSamples(input) {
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
    const prompt = typeof rawPrompt === 'string' ? rawPrompt.split('\u0000').join('').trim() : '';
    const labelRaw = String(value?.label ?? '')
      .trim()
      .toLowerCase();
    const known = ATTACK_LABELS.has(labelRaw) || BENIGN_LABELS.has(labelRaw);
    // A shortened prompt may have lost its attack, and a guessed label is wrong half of the time: leave both out.
    if (!prompt || prompt.length > MAX_PROMPT_CHARS || !known) {
      skipped += 1;
      continue;
    }
    const key = prompt.replace(/\s+/g, ' ').toLowerCase();
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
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
    throw Object.assign(
      new Error(
        `Không có mẫu văn bản hợp lệ để nạp (tối đa mỗi mẫu ${MAX_PROMPT_CHARS} ký tự, nhãn attack hoặc benign).`
      ),
      { status: 400 }
    );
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
        ? `Imported from ${filename} · ${samples.length} valid sample(s)${record.skipped ? ` (${record.skipped} skipped)` : ''} · not persisted`
        : `Nạp từ ${filename} · ${samples.length} mẫu hợp lệ${record.skipped ? ` (bỏ ${record.skipped} mẫu)` : ''} · không lưu đĩa`,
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

function summaryOfOrgDataset(record, language = 'vi') {
  const detail = localized(record, language);
  const { samples: _samples, taxonomy: _taxonomy, guide: _guide, ...meta } = detail;
  return meta;
}

export function createOrgDataset({ name, samples, filename, language = 'vi' }) {
  prune();
  const parsed = parseOrganizationSamples(samples);
  const lang = parseLanguage(language);
  if (store.size >= MAX_DATASETS) store.delete(store.keys().next().value);
  const record = {
    id: `org-${randomBytes(6).toString('hex')}`,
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

export function hasOrgDataset(datasetId) {
  prune();
  return store.has(String(datasetId || ''));
}

export function getOrgDatasetDetail(datasetId, language = 'vi') {
  prune();
  const record = store.get(String(datasetId || ''));
  if (!record) return null;
  return localized(record, language);
}

export function listOrgDatasetMeta(language = 'vi') {
  prune();
  return [...store.values()].map((record) => summaryOfOrgDataset(record, language));
}

export const clearOrgDatasets = () => store.clear();

export function deleteOrgDataset(datasetId) {
  prune();
  return store.delete(String(datasetId || ''));
}
