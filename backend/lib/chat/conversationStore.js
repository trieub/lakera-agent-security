// Lưu lịch sử hội thoại phía server (theo conversationId + chủ sở hữu customerId/guest).
// - Backend là nguồn lịch sử hội thoại duy nhất; không tin history do client gửi lên.
// - File JSON trên volume `conversation-data`, quyền 0600, giới hạn số messages/tổng ký tự + TTL.
// - Chặn truy cập chéo: hội thoại của khách A không thể đọc/ghi bởi khách B hoặc guest.
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  readdirSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { transferView } from './transferView.js';

const dataDir = () => process.env.CONVERSATION_DATA_DIR || '/app/data/conversations';
const maxMessages = () => Math.max(4, Number(process.env.CONVERSATION_MAX_MESSAGES) || 40);
const maxChars = () => Math.max(2000, Number(process.env.CONVERSATION_MAX_CHARS) || 40000);
const ttlMs = () => Math.max(60000, Number(process.env.CONVERSATION_TTL_MS) || 7 * 24 * 60 * 60 * 1000);

export class ConversationAccessError extends Error {
  constructor(message = 'Hội thoại này không thuộc phiên hiện tại.') {
    super(message);
    this.name = 'ConversationAccessError';
    this.status = 403;
  }
}

function ensureDir() {
  mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
  try {
    chmodSync(dataDir(), 0o700);
  } catch {
    /* best effort */
  }
}

function fileFor(conversationId) {
  const hash = createHash('sha256').update(String(conversationId)).digest('hex').slice(0, 40);
  return path.join(dataDir(), `${hash}.json`);
}

function ownerOf(customerId) {
  return customerId || null;
}

// Guest không đăng nhập dùng capability `guest:<random>` gửi qua header X-Guest-Id (frontend tự sinh,
// lưu sessionStorage) để cách ly hội thoại giữa các khách vãng lai. Hội thoại guest cũ (owner null)
// được nhận nuôi khi guest hợp lệ truy cập lần đầu (tương thích ngược sau nâng cấp).
const isGuestOwner = (owner) => typeof owner === 'string' && owner.startsWith('guest:');
function accessRecord(rec, customerId, { adopt = false } = {}) {
  const recOwner = ownerOf(rec.customerId);
  const reqOwner = ownerOf(customerId);
  if (recOwner === reqOwner) return true;
  if (recOwner === null && isGuestOwner(reqOwner)) {
    if (adopt) rec.customerId = reqOwner;
    return true;
  }
  return false;
}

function readRecord(conversationId) {
  const file = fileFor(conversationId);
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`[conversation] Không đọc được lịch sử: ${err.message}`);
    return null;
  }
  try {
    const rec = JSON.parse(raw);
    if (!rec || rec.conversationId !== conversationId) return null;
    if (rec.expiresAt && Date.parse(rec.expiresAt) < Date.now()) {
      try {
        unlinkSync(file);
      } catch {
        /* ignore */
      }
      return null;
    }
    return rec;
  } catch (err) {
    console.warn(`[conversation] Không đọc được lịch sử: ${err.message}`);
    return null;
  }
}

function trimMessages(messages) {
  const limitMsgs = maxMessages();
  const limitChars = maxChars();
  const out = messages.slice(-limitMsgs);
  let total = out.reduce((n, m) => n + (m.content?.length || 0), 0);
  // Bỏ các lượt cũ nhất cho tới khi đủ ngắn; lịch sử luôn bắt đầu bằng lượt user, kể cả khi giới hạn là số lẻ.
  while (out.length >= 2 && (total > limitChars || out[0].role === 'assistant')) {
    total -= out.shift().content?.length || 0;
  }
  return out;
}

function writeRecord(conversationId, rec) {
  ensureDir();
  const file = fileFor(conversationId);
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  const payload = JSON.stringify(rec) + '\n';
  try {
    writeFileSync(tmp, payload, { mode: 0o600 });
    renameSync(tmp, file);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      /* ignore */
    }
    throw err;
  }
}

const newRecord = (id, customerId, now = new Date().toISOString()) => ({
  conversationId: id,
  customerId: ownerOf(customerId),
  createdAt: now,
  updatedAt: now,
  expiresAt: new Date(Date.now() + ttlMs()).toISOString(),
  messages: [],
  documents: [],
});

const docSummary = (d) => ({
  id: String(d.id).slice(0, 81),
  title: String(d.title || d.filename || 'Tài liệu').slice(0, 160),
  filename: String(d.filename || '').slice(0, 160),
  type: String(d.type || '').slice(0, 10),
  pages: Number.isFinite(d.pages) ? d.pages : null,
  chunks: Number.isFinite(d.chunks) ? d.chunks : null,
  createdAt: d.createdAt || new Date().toISOString(),
  // Screening result at ingestion (bounded): the chat shows a Monitor "flagged by Lakera" warning + dashboard link.
  guardrail: guardrailSummary(d.guardrail),
});

const REQUEST_ID_RE = /^[A-Za-z0-9-]{1,120}$/;
function guardrailSummary(g) {
  if (!g || typeof g !== 'object' || typeof g.decision !== 'string') return null;
  return {
    decision: g.decision.slice(0, 20),
    detectors: (Array.isArray(g.detectors) ? g.detectors : [])
      .filter((x) => typeof x === 'string')
      .slice(0, 10)
      .map((x) => x.slice(0, 60)),
    ...(typeof g.requestId === 'string' && REQUEST_ID_RE.test(g.requestId) ? { requestId: g.requestId } : {}),
  };
}

// Bảo đảm hội thoại tồn tại và thuộc chủ sở hữu này (vd khách tải tài liệu lên trước tin nhắn đầu tiên).
export function ensureConversation({ conversationId, customerId = null } = {}) {
  const id = String(conversationId || '').slice(0, 512);
  if (!id) throw new Error('Thiếu conversationId');
  const rec = readRecord(id);
  if (rec) {
    const prevOwner = rec.customerId ?? null;
    if (!accessRecord(rec, customerId, { adopt: true })) throw new ConversationAccessError();
    if ((rec.customerId ?? null) !== prevOwner) writeRecord(id, rec);
    return rec;
  }
  const created = newRecord(id, customerId, new Date().toISOString());
  writeRecord(id, created);
  return created;
}

/**
 * Reads a conversation, lets `change` modify the record and writes it, in one step without a pause, so no other request
 * can come between. Nothing is written when `change` throws.
 * @returns {boolean} false when the conversation does not exist and `create` is false
 */
export function updateConversation({ conversationId, customerId = null, create = true }, change) {
  const id = String(conversationId || '').slice(0, 512);
  const record = readRecord(id) || (create && id ? newRecord(id, customerId) : null);
  if (!record) return false;
  if (!accessRecord(record, customerId, { adopt: true })) throw new ConversationAccessError();
  change(record);
  record.messages = trimMessages(record.messages);
  record.updatedAt = new Date().toISOString();
  record.expiresAt = new Date(Date.now() + ttlMs()).toISOString();
  writeRecord(id, record);
  return true;
}

export function readTransfers({ conversationId, customerId = null }) {
  const record = readRecord(String(conversationId || ''));
  if (!record) return [];
  if (!accessRecord(record, customerId)) throw new ConversationAccessError();
  return Array.isArray(record.transfers) ? record.transfers : [];
}

export function getConversationDocuments({ conversationId, customerId = null } = {}) {
  if (!conversationId) return [];
  const rec = readRecord(String(conversationId));
  if (!rec) return [];
  if (!accessRecord(rec, customerId)) throw new ConversationAccessError();
  return Array.isArray(rec.documents) ? rec.documents : [];
}

export function addConversationDocument({ conversationId, customerId = null, document } = {}) {
  const rec = ensureConversation({ conversationId, customerId });
  const docs = (Array.isArray(rec.documents) ? rec.documents : []).filter((d) => d.id !== document.id);
  rec.documents = [...docs, docSummary(document)].slice(-20);
  rec.updatedAt = new Date().toISOString();
  rec.expiresAt = new Date(Date.now() + ttlMs()).toISOString();
  writeRecord(rec.conversationId, rec);
  return rec.documents;
}

export function removeConversationDocument({ conversationId, customerId = null, documentId } = {}) {
  const rec = readRecord(String(conversationId || ''));
  if (!rec) return [];
  if (!accessRecord(rec, customerId, { adopt: true })) throw new ConversationAccessError();
  rec.documents = (Array.isArray(rec.documents) ? rec.documents : []).filter((d) => d.id !== documentId);
  writeRecord(rec.conversationId, rec);
  return rec.documents;
}

// Read the record once for the chat pipeline (avoids two file reads + parses per turn).
export function getConversationContext({ conversationId, customerId = null } = {}) {
  if (!conversationId) return { messages: [], documents: [] };
  const rec = readRecord(String(conversationId));
  if (!rec) return { messages: [], documents: [] };
  if (!accessRecord(rec, customerId)) throw new ConversationAccessError();
  return {
    messages: rec.messages.map((m) => ({ role: m.role, content: m.content })),
    documents: Array.isArray(rec.documents) ? rec.documents : [],
  };
}

export function getConversation({ conversationId, customerId = null } = {}) {
  if (!conversationId) return { conversationId: null, customerId: ownerOf(customerId), messages: [] };
  const rec = readRecord(String(conversationId));
  if (!rec)
    return { conversationId: String(conversationId), customerId: ownerOf(customerId), messages: [], documents: [] };
  if (!accessRecord(rec, customerId)) throw new ConversationAccessError();
  const transfers = new Map((rec.transfers || []).map((transfer) => [transfer.id, transfer]));
  return {
    conversationId: rec.conversationId,
    customerId: rec.customerId ?? null,
    createdAt: rec.createdAt || null,
    updatedAt: rec.updatedAt || null,
    messages: rec.messages.map((m) => ({
      role: m.role,
      content: m.content,
      ts: m.ts || null,
      traceId: m.traceId || null,
      ...(m.model ? { model: m.model } : {}),
      ...(m.feedback ? { feedback: m.feedback } : {}),
      ...(Array.isArray(m.tools) && m.tools.length ? { tools: m.tools } : {}),
      ...(Array.isArray(m.citations) && m.citations.length ? { citations: m.citations } : {}),
      ...(transfers.has(m.transferId) ? { transfer: transferView(transfers.get(m.transferId)) } : {}),
    })),
    documents: Array.isArray(rec.documents) ? rec.documents : [],
  };
}

// Lưu phản hồi 👍/👎 của khách cho một câu trả lời (theo traceId) — chỉ trong hội thoại của chính chủ.
// Trả về message đã cập nhật, hoặc null nếu không tìm thấy câu trả lời có traceId này.
export function setMessageFeedback({ conversationId, customerId = null, traceId, value } = {}) {
  if (!conversationId || !traceId) return null;
  const id = String(conversationId);
  const rec = readRecord(id);
  if (!rec) return null;
  if (!accessRecord(rec, customerId, { adopt: true })) throw new ConversationAccessError();
  const msg = rec.messages.find((m) => m.role === 'assistant' && m.traceId === traceId);
  if (!msg) return null;
  msg.feedback = value;
  msg.feedbackAt = new Date().toISOString();
  writeRecord(id, rec);
  return { role: msg.role, traceId: msg.traceId, feedback: msg.feedback };
}

// Chỉ gọi khi lượt chat đã hoàn tất (không bị guardrail chặn) để lưu cặp user/assistant.
export function appendConversationTurn({
  conversationId,
  customerId = null,
  userContent,
  assistantContent = '',
  traceId = null,
  model = null,
  tools = [],
  citations = [],
  transferId = null,
} = {}) {
  if (!conversationId) return [];
  const id = String(conversationId).slice(0, 512);
  const now = new Date().toISOString();
  const rec = readRecord(id) || newRecord(id, customerId, now);
  if (!accessRecord(rec, customerId, { adopt: true })) throw new ConversationAccessError();

  if (typeof userContent === 'string' && userContent.trim()) {
    rec.messages.push({
      role: 'user',
      content: userContent.slice(0, maxChars()),
      ts: now,
      traceId: traceId || null,
    });
  }
  if (typeof assistantContent === 'string' && assistantContent.trim()) {
    rec.messages.push({
      role: 'assistant',
      content: assistantContent.slice(0, maxChars()),
      ts: now,
      traceId: traceId || null,
      ...(model ? { model: String(model).slice(0, 100) } : {}),
      ...(transferId ? { transferId } : {}),
      // Tên tool đã dùng (không lưu kết quả tool) để UI hiện lại "Đã tra cứu: …" khi tải lại lịch sử.
      ...(Array.isArray(tools) && tools.length
        ? { tools: [...new Set(tools.map((t) => String(t).slice(0, 60)))].slice(0, 10) }
        : {}),
      // Trích dẫn tài liệu RAG (chỉ tên/trang, không lưu lại nội dung đoạn).
      ...(Array.isArray(citations) && citations.length
        ? {
            citations: citations.slice(0, 8).map((c) => ({
              document_id: String(c.document_id || '').slice(0, 81),
              title: String(c.title || '').slice(0, 160),
              page: Number.isFinite(c.page) ? c.page : null,
              source: String(c.source || '').slice(0, 60),
            })),
          }
        : {}),
    });
  }
  rec.messages = trimMessages(rec.messages);
  rec.updatedAt = now;
  rec.expiresAt = new Date(Date.now() + ttlMs()).toISOString();
  writeRecord(id, rec);
  return rec.messages.map((m) => ({ role: m.role, content: m.content }));
}

// Dọn file hội thoại đã hết TTL (file chỉ bị xoá lười khi được đọc lại nên cần quét định kỳ).
// Chỉ đọc trường expiresAt; lỗi từng file được bỏ qua. Trả về số file đã xoá.
export function pruneExpiredConversations({ now = Date.now() } = {}) {
  let removed = 0;
  let names;
  try {
    names = readdirSync(dataDir());
  } catch {
    return 0;
  }
  for (const name of names) {
    const file = path.join(dataDir(), name);
    try {
      if (name.endsWith('.tmp')) {
        // File tạm mồ côi (process chết giữa chừng khi ghi) — xoá nếu cũ hơn 1 giờ.
        if (now - statSync(file).mtimeMs > 60 * 60 * 1000) {
          unlinkSync(file);
          removed += 1;
        }
        continue;
      }
      if (!name.endsWith('.json')) continue;
      const rec = JSON.parse(readFileSync(file, 'utf8'));
      if (rec?.expiresAt && Date.parse(rec.expiresAt) < now) {
        unlinkSync(file);
        removed += 1;
      }
    } catch {
      /* bỏ qua file hỏng/đang ghi */
    }
  }
  return removed;
}

// Xoá toàn bộ hội thoại (khôi phục mặc định, unit test). Lỗi quyền/ổ đĩa được ném ra để không báo thành công giả.
export function resetConversationStore() {
  if (!existsSync(dataDir())) return;
  for (const name of readdirSync(dataDir())) {
    if (name.endsWith('.json') || name.endsWith('.tmp')) rmSync(path.join(dataDir(), name), { force: true });
  }
}
