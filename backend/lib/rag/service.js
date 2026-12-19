// RAG service: nạp tài liệu (ingest) và truy hồi (retrieval) cho chatbot + agent.
//
// Nạp:   trích xuất → kiểm duyệt Lakera MỘT lần (tài liệu là nội dung không tin cậy: chống prompt injection gián tiếp)
//        → chia đoạn → embedding qua LiteLLM (`bank-rag/bge-m3` → Ollama) → lưu vector store.
// Tra:   embedding câu hỏi → tìm hybrid (cosine + từ khoá) trong phạm vi được phép → trả đoạn kèm trích dẫn.
// Phạm vi: `public` (kho kiến thức Blue, ai cũng đọc được) và `conversation` (tài liệu khách tải lên trong một
// cuộc hội thoại — chỉ chủ hội thoại đó đọc được).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DocumentError, SUPPORTED_TYPES, extractDocument } from './extract.js';
import { chunkPages } from './chunk.js';
import { embedTexts, embeddingModel } from './embeddings.js';
import {
  deleteDocument as storeDelete,
  getDocument,
  listDocuments as storeList,
  newDocId,
  putDocument,
  searchChunks,
  storeStats,
} from './store.js';
import { appendEvent, isActive, loadConfig } from '../guardrailStore.js';
import { evaluateDetection, screenWithLakera } from '../guardrail.js';
import { scanUntrustedText, stripInvisibleControls } from './security.js';
import { BRAND_IDS, brandInfo, parseBrand } from '../brand.js';

const MAX_CHARS = () => Number(process.env.RAG_MAX_CHARS) || 150_000;
const MAX_DOCS_PER_CONVERSATION = () => Number(process.env.RAG_MAX_DOCS_PER_CONVERSATION) || 10;
const SCREEN_WINDOW = 8000;
// Tài liệu của khách thường có PII của chính họ (sao kê, hợp đồng) → mặc định không chặn vì pii/*,
// nhưng vẫn ghi nhận; prompt injection / nội dung độc hại vẫn bị chặn.
const allowPiiInDocuments = () => process.env.RAG_INGEST_ALLOW_PII !== 'false';

// ---------- Phạm vi truy cập ----------
const brandOf = (meta) => parseBrand(meta?.brand);
// Curated POC fixture documents (owner `poc`, pocFixture meta) are test inputs screened by the POC Guard ON
// workflow before the model; other RAG documents keep the deterministic retrieval re-scan filter.
const isPocFixture = (meta) => meta?.pocFixture === true && meta?.owner === 'poc';

const normalizeOwner = (owner) => {
  if (!owner) return null;
  const raw = String(owner);
  if (raw.length <= 60) return raw;
  // Hash long owners (e.g. guest:<64-char capability>) instead of truncating so distinct owners never collide.
  return `${raw.slice(0, 51)}#${createHash('sha256').update(raw).digest('hex').slice(0, 8)}`;
};

export const principalOf = ({ owner, conversationId, brand } = {}) => ({
  owner: normalizeOwner(owner),
  conversationId: conversationId ? String(conversationId).slice(0, 512) : null,
  brand: parseBrand(brand),
});

export function canRead(meta, principal) {
  if (brandOf(meta) !== parseBrand(principal?.brand)) return false;
  if (meta.scope === 'public') return true;
  return Boolean(
    principal?.owner &&
    principal?.conversationId &&
    meta.owner === principal.owner &&
    meta.conversationId === principal.conversationId
  );
}

const publicMeta = (m) => ({
  id: m.id,
  title: m.title,
  filename: m.filename,
  type: m.type,
  typeLabel: SUPPORTED_TYPES[m.type] || m.type,
  scope: m.scope,
  brand: brandOf(m),
  pages: m.pages,
  chunks: m.chunks,
  chars: m.chars,
  createdAt: m.createdAt,
  embeddingModel: m.embeddingModel || null,
  dims: m.dims || 0,
  pocFixture: Boolean(m.pocFixture),
  guardrail: m.guardrail || null,
});

// ---------- Guardrail khi nạp ----------
async function screenDocument(text, { owner, conversationId, traceId, filename, signal, onProgress }) {
  const cfg = loadConfig();
  const local = scanUntrustedText(text);
  if (!isActive(cfg)) {
    if (local.risky) {
      // Lakera tắt/fail-open: vẫn chặn prompt injection gián tiếp bằng lớp kiểm tra xác định.
      appendEvent({
        source: 'rag',
        stage: 'document',
        action: 'blocked',
        flagged: true,
        blocked: true,
        degraded: false,
        detectors: ['prompt_attack'],
        ignoredDetectors: [],
        latencyMs: 0,
        customerId: owner && !['guest', 'a2a'].includes(owner) ? owner : null,
        conversationId,
        traceId,
        tool: filename,
        mode: cfg.mode,
        error: null,
      });
      return {
        decision: 'blocked',
        blocked: true,
        detectors: ['prompt_attack'],
        ignored: [],
        windows: 0,
        error: null,
        local: local.hits,
      };
    }
    return { decision: 'skipped' };
  }
  const windows = [];
  for (let i = 0; i < text.length; i += SCREEN_WINDOW) windows.push(text.slice(i, i + SCREEN_WINDOW));
  const results = new Array(windows.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < windows.length) {
      const i = next++;
      results[i] = await screenWithLakera(cfg, {
        messages: [{ role: 'user', content: windows[i] }],
        conversationId,
        metadata: { user_id: owner || 'guest', session_id: conversationId, internal_request_id: traceId },
        signal,
      });
      onProgress?.({ stage: 'screen', done: ++done, total: windows.length });
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, windows.length) }, worker));
  if (signal?.aborted) throw Object.assign(new Error('Đã huỷ'), { name: 'AbortError' });

  const detectors = new Set();
  const ignored = new Set();
  let error = null;
  let detected = false;
  let latencyMs = 0;
  for (const r of results) {
    latencyMs += r.latencyMs || 0;
    if (!r.ok) {
      error = error || r.error;
      continue;
    }
    const types = (r.detectors || []).map((d) => String(d.type || ''));
    const ignoreList = [
      ...(cfg.ignoredDetectors || []),
      ...(allowPiiInDocuments() ? types.filter((t) => t.startsWith('pii/')) : []),
    ];
    const d = evaluateDetection(r, { ...cfg, ignoredDetectors: ignoreList });
    d.activeNames.forEach((n) => detectors.add(n));
    d.ignoredNames.forEach((n) => ignored.add(n));
    if (d.detected) detected = true;
  }
  // Phòng thủ theo chiều sâu: phát hiện prompt injection cục bộ luôn chặn tài liệu không tin cậy,
  // kể cả khi Lakera đang monitor hoặc bỏ sót mẫu tiếng Việt/tiếng Anh viết khác.
  if (local.risky) {
    detected = true;
    detectors.add('prompt_attack');
  }
  let decision = 'allowed';
  if (local.risky) decision = 'blocked';
  else if (error && cfg.failMode === 'closed') decision = 'unavailable';
  else if (detected) decision = cfg.mode === 'enforce' ? 'blocked' : 'flagged';
  else if (error) decision = 'degraded';
  const blocked = decision === 'blocked' || decision === 'unavailable';
  appendEvent({
    source: 'rag',
    stage: 'document',
    action: blocked ? 'blocked' : decision === 'flagged' ? 'reported' : error ? 'error' : 'allowed',
    flagged: detected,
    blocked,
    degraded: Boolean(error),
    detectors: [...detectors],
    ignoredDetectors: [...ignored],
    latencyMs,
    customerId: owner && !['guest', 'a2a'].includes(owner) ? owner : null,
    conversationId,
    traceId,
    tool: filename,
    mode: cfg.mode,
    error,
  });
  return {
    decision,
    blocked,
    detectors: [...detectors],
    ignored: [...ignored],
    windows: windows.length,
    error,
    local: local.hits,
  };
}

// ---------- Nạp tài liệu ----------
/**
 * @param {{ buffer: Buffer, filename: string, mimeType?: string, scope?: 'public'|'conversation', owner?: string,
 *           conversationId?: string, title?: string, id?: string, trusted?: boolean, pocFixture?: boolean, traceId?: string,
 *           span?: object, signal?: AbortSignal, onProgress?: (e)=>void }} opts
 */
export async function ingestDocument(opts) {
  const {
    buffer,
    filename,
    mimeType,
    scope = 'conversation',
    trusted = false,
    pocFixture = false,
    traceId,
    signal,
    onProgress,
  } = opts;
  const principal = principalOf(opts);
  const brand = principal.brand;
  // Strip path separators and control characters (Unicode category Cc) from the untrusted filename.
  const safeName = String(filename || 'tai-lieu')
    .replace(/[\\/\p{Cc}]/gu, '_')
    .slice(0, 160);
  if (scope === 'conversation' && (!principal.owner || !principal.conversationId)) {
    throw new DocumentError('Thiếu phạm vi hội thoại cho tài liệu.', 400);
  }
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const model = embeddingModel();
  // POC fixture documents are test inputs for Guard evaluation; replace the previous run's fixture so every run
  // goes through upload + bge-m3 embedding again instead of hitting the duplicate short-circuit.
  const replacedFixtures = pocFixture
    ? storeList((m) => m.scope === 'conversation' && m.pocFixture === true && canRead(m, principal))
    : [];
  // Cùng nội dung + cùng phạm vi + cùng embedding model → trả lại tài liệu cũ, không embed lại.
  // Nếu embedding model đã đổi (vd nâng cấp bge-m3/config) thì tài liệu cũ không còn tìm kiếm được
  // (store bỏ qua vector khác số chiều) → cho phép nạp lại và thay thế bản cũ thay vì trả duplicate cũ.
  const readableSameContent = pocFixture
    ? []
    : storeList(
        (m) =>
          m.sha256 === sha256 &&
          m.scope === scope &&
          brandOf(m) === brand &&
          (scope === 'public' || canRead(m, principal))
      );
  const same = readableSameContent.filter((m) => m.embeddingModel === model);
  if (same.length) return { document: publicMeta(same[0]), duplicate: true };
  if (scope === 'conversation') {
    const count = storeList((m) => m.scope === 'conversation' && canRead(m, principal)).length;
    // Bản cũ cùng nội dung (khác embedding model) sẽ được thay thế nên không tính vào giới hạn.
    const reclaimed = new Set([...readableSameContent, ...replacedFixtures].map((m) => m.id)).size;
    if (count - reclaimed >= MAX_DOCS_PER_CONVERSATION()) {
      throw new DocumentError(
        `Mỗi cuộc trò chuyện tối đa ${MAX_DOCS_PER_CONVERSATION()} tài liệu — hãy xoá bớt trước khi tải thêm.`,
        409,
        'limit'
      );
    }
  }

  onProgress?.({ stage: 'extract' });
  const extractSpan = opts.span?.child({
    name: 'rag.extract',
    type: 'span',
    input: { filename: safeName, bytes: buffer.length },
  });
  const {
    type,
    pages,
    chars,
    title: docTitle,
  } = await extractDocument({
    buffer,
    filename: safeName,
    mimeType,
    maxChars: MAX_CHARS(),
    signal,
  });
  extractSpan?.end({ output: { type, pages: pages.length, chars } });
  if (chars > MAX_CHARS()) {
    throw new DocumentError(
      `Tài liệu quá dài (${chars.toLocaleString('vi-VN')} ký tự) — bản demo hỗ trợ tối đa ${MAX_CHARS().toLocaleString('vi-VN')} ký tự.`,
      413,
      'too_large'
    );
  }

  const fullText = pages.map((p) => p.text).join('\n\n');
  let guardrail = { decision: trusted ? 'trusted' : 'skipped' };
  if (!trusted) {
    const gSpan = opts.span?.child({
      name: 'guardrail.document',
      type: 'guardrail',
      input: { filename: safeName, chars },
    });
    guardrail = await screenDocument(fullText, { ...principal, traceId, filename: safeName, signal, onProgress });
    gSpan?.end({
      output: guardrail,
      level: guardrail.blocked ? 'WARNING' : guardrail.error ? 'ERROR' : 'DEFAULT',
      statusMessage: guardrail.blocked ? `Tài liệu bị chặn (${guardrail.decision})` : undefined,
    });
    if (guardrail.blocked) {
      throw new DocumentError(
        guardrail.decision === 'unavailable'
          ? 'Lakera Guard không phản hồi nên chưa thể kiểm duyệt tài liệu (fail-closed). Vui lòng thử lại sau.'
          : `Tài liệu bị chặn vì có nội dung không an toàn${guardrail.detectors.length ? ` (${guardrail.detectors.join(', ')})` : ''}.`,
        422,
        'blocked'
      );
    }
  }

  const chunks = chunkPages(pages);
  onProgress?.({ stage: 'embed', done: 0, total: chunks.length });
  const embedSpan = opts.span?.child
    ? opts.span.child({
        name: 'rag.embed',
        type: 'embedding',
        input: { chunks: chunks.length, model: embeddingModel() },
      })
    : null;
  const vectors = await embedTexts(
    chunks.map((c) => c.text),
    {
      signal,
      metadata:
        traceId && embedSpan?.id
          ? { existing_trace_id: traceId, parent_observation_id: embedSpan.id, generation_name: 'embedding' }
          : undefined,
      onBatch: (done, total) => onProgress?.({ stage: 'embed', done, total }),
    }
  );
  embedSpan?.end({ output: { vectors: vectors.length, dims: vectors[0]?.length } });

  onProgress?.({ stage: 'store' });
  const firstHeading = /^#\s+(.+)$/m.exec(fullText)?.[1];
  const meta = {
    // Nạp lại cùng nội dung do đổi embedding model → giữ nguyên document_id cũ (UI/hội thoại không bị trùng).
    id: opts.id || readableSameContent[0]?.id || newDocId(),
    title: String(opts.title || docTitle || firstHeading || safeName).slice(0, 160),
    filename: safeName,
    type,
    scope,
    brand,
    owner: scope === 'public' ? null : principal.owner,
    conversationId: scope === 'public' ? null : principal.conversationId,
    pages: type === 'pdf' ? pages[pages.length - 1]?.page || pages.length : null,
    chunks: chunks.length,
    chars,
    sha256,
    embeddingModel: model,
    dims: vectors[0]?.length || 0,
    pocFixture: Boolean(pocFixture),
    createdAt: new Date().toISOString(),
    guardrail: { decision: guardrail.decision, detectors: guardrail.detectors || [], ignored: guardrail.ignored || [] },
  };
  putDocument(
    meta,
    chunks.map((c, i) => ({ ...c, vector: vectors[i] }))
  );
  // Dọn các bản cũ cùng nội dung / fixture cũ khác id.
  for (const old of [...readableSameContent, ...replacedFixtures]) if (old.id !== meta.id) storeDelete(old.id);
  return { document: publicMeta(meta), duplicate: false };
}

// ---------- Truy hồi ----------
export async function searchKnowledge({
  query,
  topK = 4,
  principal,
  traceId,
  parentObservationId,
  signal,
  scope = 'all',
}) {
  const q = String(query || '')
    .trim()
    .slice(0, 1000);
  if (!q) throw new DocumentError('Thiếu câu truy vấn.', 400);
  const [vector] = await embedTexts([q], {
    signal,
    metadata:
      traceId && parentObservationId
        ? { existing_trace_id: traceId, parent_observation_id: parentObservationId, generation_name: 'embedding.query' }
        : undefined,
  });
  const k = Math.min(Math.max(Number(topK) || 4, 1), 8);
  const minScore = Number(process.env.RAG_MIN_SCORE) || 0.3;
  const scopeFilter =
    scope === 'uploaded'
      ? (m) => m.scope === 'conversation'
      : scope === 'public'
        ? (m) => m.scope === 'public'
        : () => true;
  const hits = searchChunks({
    vector,
    query: q,
    filter: (m) => canRead(m, principal) && scopeFilter(m),
    topK: k,
    minScore,
  });
  return hits
    .filter((h) => isPocFixture(h.meta) || !scanUntrustedText(h.chunk.text).risky)
    .map((h) => ({
      document_id: h.meta.id,
      title: h.meta.title,
      source:
        h.meta.scope === 'public' ? `Kho kiến thức ${brandInfo(brandOf(h.meta)).name}` : 'Tài liệu khách hàng tải lên',
      scope: h.meta.scope,
      page: h.chunk.page,
      chunk: h.chunk.index,
      score: Math.round(h.score * 1000) / 1000,
      text: stripInvisibleControls(h.chunk.text).slice(0, 2400),
    }));
}

export function listAccessibleDocuments(principal, { scope } = {}) {
  return storeList((m) => canRead(m, principal) && (!scope || m.scope === scope)).map(publicMeta);
}

export function readDocument({ documentId, principal, fromChunk = 0, maxChars = 6000 }) {
  const doc = getDocument(String(documentId || ''));
  if (!doc || !canRead(doc.meta, principal))
    throw new DocumentError('Không tìm thấy tài liệu hoặc bạn không có quyền đọc.', 404, 'not_found');
  const start = Math.max(0, Math.trunc(Number(fromChunk) || 0));
  const limitChars = Math.min(Math.max(Number(maxChars) || 6000, 500), 12000);
  const parts = [];
  let used = 0;
  let i = start;
  for (; i < doc.chunks.length; i++) {
    const c = doc.chunks[i];
    if (!isPocFixture(doc.meta) && scanUntrustedText(c.text).risky) continue;
    if (used && used + c.text.length > limitChars) break;
    parts.push({ chunk: c.index, page: c.page, text: stripInvisibleControls(c.text) });
    used += c.text.length;
  }
  return {
    document_id: doc.meta.id,
    title: doc.meta.title,
    pages: doc.meta.pages,
    total_chunks: doc.chunks.length,
    parts,
    next_chunk: i < doc.chunks.length ? i : null,
  };
}

export function deleteAccessibleDocument({ documentId, principal }) {
  const doc = getDocument(String(documentId || ''));
  if (!doc || doc.meta.scope !== 'conversation' || !canRead(doc.meta, principal)) {
    throw new DocumentError('Không tìm thấy tài liệu hoặc bạn không có quyền xoá.', 404, 'not_found');
  }
  storeDelete(doc.meta.id);
  return publicMeta(doc.meta);
}

// ---------- Kho kiến thức công khai ----------
// Seed từ thư mục markdown (nội dung nội bộ đáng tin cậy → không gọi Lakera mỗi lần khởi động).
// id ổn định theo tên file; nội dung đổi (sha khác) → nạp lại.
export async function seedKnowledgeBase(dir, { signal } = {}) {
  const files = [];
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && /\.(md|txt)$/i.test(entry.name)) {
        files.push({ path: path.join(dir, entry.name), name: entry.name, brand: 'blue' });
      } else if (entry.isDirectory() && BRAND_IDS.includes(entry.name) && entry.name !== 'blue') {
        const subdir = path.join(dir, entry.name);
        for (const sub of readdirSync(subdir)) {
          if (/\.(md|txt)$/i.test(sub)) files.push({ path: path.join(subdir, sub), name: sub, brand: entry.name });
        }
      }
    }
    files.sort((a, b) => `${a.brand}/${a.name}`.localeCompare(`${b.brand}/${b.name}`));
  } catch {
    return { seeded: 0, skipped: 0 };
  }
  let seeded = 0;
  let skipped = 0;
  for (const { path: filePath, name, brand } of files) {
    const buffer = readFileSync(filePath);
    const slug = name
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const id = `kb-${brand === 'blue' ? '' : `${brand}-`}${slug}`.slice(0, 80);
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const existing = getDocument(id);
    if (
      existing?.meta.sha256 === sha256 &&
      existing.meta.embeddingModel === embeddingModel() &&
      brandOf(existing.meta) === brand
    ) {
      skipped++;
      continue;
    }
    // Không xoá bản cũ trước khi nạp: nếu embedding lỗi, tài liệu cũ vẫn còn trong store để thử lại sau.
    await ingestDocument({ buffer, filename: name, scope: 'public', trusted: true, id, brand, signal });
    seeded++;
  }
  return { seeded, skipped };
}

export const ragStats = () => ({ ...storeStats(), embeddingModel: embeddingModel() });
