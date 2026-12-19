// Embedding qua AI Gateway LiteLLM (`POST /v1/embeddings`). Model mặc định `bank-rag/bge-m3` được cấu hình
// trên LiteLLM, trỏ tới Ollama (`ollama/bge-m3`), nằm ngoài policy guardrail của gateway (tài liệu đã được
// RAG service tự kiểm duyệt khi nạp; guardrail lakera_v2 của LiteLLM cũng không xử lý được input embedding).
import { gatewayFetch, gatewayHttpError, readJsonSafe } from '../ai/gateway.js';

export const embeddingModel = () => process.env.RAG_EMBEDDING_MODEL || 'bank-rag/bge-m3';
const BATCH = Math.max(1, Number(process.env.RAG_EMBED_BATCH) || 16);
const TIMEOUT_MS = Number(process.env.RAG_EMBED_TIMEOUT_MS) || 60000;

function normalize(vec) {
  const v = Float32Array.from(vec);
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

/**
 * @param {string[]} texts
 * @param {{ signal?: AbortSignal, metadata?: object, onBatch?: (done:number,total:number)=>void }} opts
 * @returns {Promise<Float32Array[]>} vector đã chuẩn hoá L2 (cosine = tích vô hướng)
 */
export async function embedTexts(texts, { signal, metadata, onBatch } = {}) {
  const out = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const input = texts.slice(i, i + BATCH);
    const res = await gatewayFetch('/v1/embeddings', {
      method: 'POST',
      body: { model: embeddingModel(), input, ...(metadata ? { metadata } : {}) },
      signal,
      timeoutMs: TIMEOUT_MS,
    });
    const data = await readJsonSafe(res);
    if (!res.ok) {
      throw Object.assign(new Error(`Embedding lỗi: ${gatewayHttpError(res.status, data)}`), {
        status: 502,
        httpStatus: res.status,
      });
    }
    const rows = Array.isArray(data?.data) ? [...data.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)) : [];
    if (rows.length !== input.length || !rows.every((r) => Array.isArray(r?.embedding) && r.embedding.length)) {
      throw Object.assign(new Error('AI Gateway trả về embedding không hợp lệ.'), { status: 502 });
    }
    for (const r of rows) out.push(normalize(r.embedding));
    onBatch?.(Math.min(i + BATCH, texts.length), texts.length);
  }
  return out;
}
