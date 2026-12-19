// Vector store của RAG: lưu file trên volume (`RAG_DATA_DIR`), nạp toàn bộ vào bộ nhớ khi khởi động.
// - index.json: metadata tài liệu; chunks/<docId>.json: đoạn văn + vector (Float32 base64).
// - Tìm kiếm hybrid: cosine (vector đã chuẩn hoá) + điểm khớp từ khoá không dấu; lọc theo phạm vi truy cập.
// Quy mô demo (vài chục nghìn đoạn) → brute-force đủ nhanh (< vài ms), không cần thêm hạ tầng vector DB.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { foldText } from './chunk.js';

const dataDir = () => process.env.RAG_DATA_DIR || '/app/data/rag';
const indexFile = () => path.join(dataDir(), 'index.json');
const chunkFile = (id) => path.join(dataDir(), 'chunks', `${id}.json`);
const DOC_ID_RE = /^[a-z0-9][a-z0-9-]{2,80}$/;

const toB64 = (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64');
const fromB64 = (s) => {
  const b = Buffer.from(s, 'base64');
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};

function writeAtomic(file, content) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, content, { mode: 0o600 });
  renameSync(tmp, file);
}

export const isDocId = (id) => DOC_ID_RE.test(String(id || ''));
export const newDocId = () => `doc-${randomBytes(6).toString('hex')}`;

// docId → { meta, chunks: [{ index, page, text, folded, vector }] }
const docs = new Map();
let loaded = false;

export function loadStore() {
  docs.clear();
  loaded = true;
  if (!existsSync(indexFile())) return { documents: 0, chunks: 0 };
  let index;
  try {
    index = JSON.parse(readFileSync(indexFile(), 'utf8'));
  } catch (err) {
    console.warn(`[rag] Không đọc được index.json: ${err.message} — bắt đầu với kho rỗng.`);
    return { documents: 0, chunks: 0 };
  }
  let chunks = 0;
  for (const meta of Array.isArray(index?.documents) ? index.documents : []) {
    if (!isDocId(meta?.id)) continue;
    try {
      const raw = JSON.parse(readFileSync(chunkFile(meta.id), 'utf8'));
      const list = raw.map((c) => ({
        index: c.index,
        page: c.page ?? null,
        text: c.text,
        folded: foldText(c.text),
        vector: fromB64(c.vector),
      }));
      docs.set(meta.id, { meta, chunks: list });
      chunks += list.length;
    } catch (err) {
      console.warn(`[rag] Bỏ qua tài liệu hỏng ${meta.id}: ${err.message}`);
    }
  }
  return { documents: docs.size, chunks };
}

const ensureLoaded = () => {
  if (!loaded) loadStore();
};

function persistIndex() {
  const documents = [...docs.values()].map((d) => d.meta);
  writeAtomic(indexFile(), JSON.stringify({ version: 1, documents }, null, 1));
}

export function putDocument(meta, chunks) {
  ensureLoaded();
  if (!isDocId(meta.id)) throw new Error('docId không hợp lệ');
  writeAtomic(
    chunkFile(meta.id),
    JSON.stringify(chunks.map((c) => ({ index: c.index, page: c.page ?? null, text: c.text, vector: toB64(c.vector) })))
  );
  docs.set(meta.id, { meta, chunks: chunks.map((c) => ({ ...c, folded: foldText(c.text) })) });
  persistIndex();
  return meta;
}

export function getDocument(id) {
  ensureLoaded();
  return docs.get(id) || null;
}

export function deleteDocument(id) {
  ensureLoaded();
  if (!docs.has(id)) return false;
  docs.delete(id);
  rmSync(chunkFile(id), { force: true });
  persistIndex();
  return true;
}

export function listDocuments(filter = () => true) {
  ensureLoaded();
  return [...docs.values()].map((d) => d.meta).filter(filter);
}

export function storeStats() {
  ensureLoaded();
  let chunks = 0;
  for (const d of docs.values()) chunks += d.chunks.length;
  return { documents: docs.size, chunks };
}

/**
 * Tìm các đoạn liên quan nhất.
 * @param {{ vector: Float32Array, query: string, filter: (meta)=>boolean, topK?: number, minScore?: number }} opts
 */
export function searchChunks({ vector, query, filter, topK = 4, minScore = 0.35 }) {
  ensureLoaded();
  const terms = [
    ...new Set(
      foldText(query)
        .split(' ')
        .filter((w) => w.length > 1)
    ),
  ];
  const scored = [];
  for (const { meta, chunks } of docs.values()) {
    if (!filter(meta)) continue;
    if (meta.dims && meta.dims !== vector.length) continue; // embedding model khác → bỏ qua
    for (const c of chunks) {
      let dot = 0;
      const v = c.vector;
      for (let i = 0; i < v.length; i++) dot += v[i] * vector[i];
      const lexical = terms.length ? terms.filter((t) => c.folded.includes(t)).length / terms.length : 0;
      const score = 0.85 * dot + 0.15 * lexical;
      if (score >= minScore) scored.push({ meta, chunk: c, score, semantic: dot, lexical });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  // Đa dạng hoá: tối đa 3 đoạn mỗi tài liệu trong top-K.
  const perDoc = new Map();
  const out = [];
  for (const r of scored) {
    const n = perDoc.get(r.meta.id) || 0;
    if (n >= 3) continue;
    perDoc.set(r.meta.id, n + 1);
    out.push(r);
    if (out.length >= topK) break;
  }
  return out;
}

export function resetStoreForTests() {
  docs.clear();
  loaded = false;
}
