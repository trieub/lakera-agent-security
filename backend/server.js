// HTTP layer của backend chatbot.
// Nghiệp vụ được module hoá trong lib/:
//   lib/chat/pipeline.js         — orchestration: Lakera guardrail ↔ LiteLLM ↔ tool
//   lib/ai/                      — transport/stream/events của AI Gateway
//   lib/observability/           — correlation context, audit → SIEM, Langfuse status, tổng hợp trạng thái
// Server này chỉ xử lý routing, xác thực demo và stream HTTP/NDJSON.
import http from 'node:http';
import { listDemoCustomers, getCustomer } from './lib/bankData.js';
import { createSession, sessionFromRequest, destroySession } from './lib/sessions.js';
import { statusOf } from './lib/guardrailStore.js';
import { DEFAULT_MODEL, GATEWAY_URL, probeGatewayCached } from './lib/ai/gateway.js';
import { runChatPipeline } from './lib/chat/pipeline.js';
import {
  addConversationDocument,
  ensureConversation,
  getConversation,
  getConversationDocuments,
  pruneExpiredConversations,
  removeConversationDocument,
  setMessageFeedback,
} from './lib/chat/conversationStore.js';
import { deleteFromRag, probeRag, uploadToRag } from './lib/rag/client.js';
import { newTraceId } from './lib/observability/context.js';
import { CONVERSATION_RE } from './lib/chat/messages.js';
import { sendJson, readJson, readBody, clientIp, handleShutdown } from './lib/http.js';
import { getObservabilityStatus, getGatewayEvents, getSiemEvents } from './lib/observability/status.js';
import { flushSiemQueue, probeSiem, siemStats } from './lib/observability/siem.js';
import { auditAuth, auditChatFeedback, auditDocument } from './lib/observability/audit.js';
import { flushLangfuseTraces, sendLangfuseScore } from './lib/observability/langfuseTracer.js';
import { parseBrand } from './lib/brand.js';

const PORT = Number(process.env.PORT || 3001);
const SESSION_EXPIRED = {
  error:
    'Phiên đăng nhập demo đã hết hạn (backend vừa khởi động lại hoặc quá 60 phút không hoạt động). Vui lòng chọn lại khách hàng.',
  code: 'session_expired',
};

const clampInt = (raw, def, min, max) => Math.min(Math.max(Math.trunc(Number(raw ?? def)) || def, min), max);

// Optional routers load on first request so chat startup stays lean and does not parse POC/Console code.
const POC_API_BASE = '/poc/api';
const CONSOLE_UI_BASE = '/console';
const CONSOLE_API_BASE = '/console/api';
let pocHandlerPromise = null;
let consoleHandlerPromise = null;
function loadPocHandler() {
  pocHandlerPromise ??= import('./lib/pocServer.js').then((mod) => mod.handlePocRequest);
  return pocHandlerPromise;
}
function loadConsoleHandler() {
  consoleHandlerPromise ??= import('./lib/consoleServer.js').then((mod) => mod.createConsoleHandler());
  return consoleHandlerPromise;
}

// Guest vãng lai: frontend gửi capability ngẫu nhiên qua header X-Guest-Id để cách ly hội thoại/tài liệu
// giữa các khách không đăng nhập (không thay thế auth thật; chỉ chống đoán/đọc chéo conversationId).
const GUEST_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const guestOwnerFrom = (req) => {
  const raw = typeof req.headers['x-guest-id'] === 'string' ? req.headers['x-guest-id'].trim() : '';
  return GUEST_ID_RE.test(raw) ? `guest:${raw}` : null;
};
const ownerOfRequest = (session, req) => session?.customerId || guestOwnerFrom(req) || null;

// Danh tính khách lấy từ phiên phía server, KHÔNG từ nội dung chat hay tham số model.
// Token gửi lên nhưng không còn hợp lệ → 401 để UI yêu cầu đăng nhập lại, thay vì âm thầm coi là khách vãng lai.
function requireSessionOrGuest(req, res) {
  const { session, invalid } = sessionFromRequest(req);
  if (invalid) {
    sendJson(res, 401, SESSION_EXPIRED);
    return undefined;
  }
  return session;
}

async function handleModels(res) {
  const gateway = await probeGatewayCached({
    key: 'models',
    ttlMs: Number(process.env.MODELS_PROBE_CACHE_MS) || 3000,
  });
  const models = gateway.online ? gateway.models : [];
  const def = gateway.default || DEFAULT_MODEL;
  const error = !gateway.online
    ? `Không kết nối được AI Gateway (LiteLLM) tại ${GATEWAY_URL}: ${gateway.error || 'không rõ lỗi'}`
    : models.length
      ? undefined
      : 'AI Gateway chưa có model chat nào được định tuyến tới Ollama. Hãy kiểm tra gateway/config.yaml và Ollama.';
  sendJson(res, 200, {
    online: gateway.online,
    default: def,
    models,
    gateway,
    guardrail: statusOf(),
    ...(error ? { error } : {}),
  });
}

async function handleChat(req, res) {
  const session = requireSessionOrGuest(req, res);
  if (session === undefined) return;
  const body = await readJson(req);
  const brand = parseBrand(body?.brand);
  if (session && (session.brand || 'blue') !== brand) return sendJson(res, 401, SESSION_EXPIRED);
  const guestOwner = session ? null : guestOwnerFrom(req);

  const ctrl = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ctrl.abort();
  });

  let started = false;
  const write = (obj) => {
    if (!started) {
      res.writeHead(200, {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
      });
      started = true;
    }
    res.write(JSON.stringify(obj) + '\n');
  };

  try {
    for await (const event of runChatPipeline({
      body,
      brand,
      customerId: session?.customerId || null,
      owner: guestOwner,
      sourceIp: clientIp(req),
      signal: ctrl.signal,
    })) {
      if (ctrl.signal.aborted) break;
      write(event);
    }
    if (!res.writableEnded) res.end();
  } catch (err) {
    if (ctrl.signal.aborted || res.writableEnded) return;
    if (!started) {
      if ((!err.status || err.status >= 500) && err.name !== 'ChatHttpError') console.error(err);
      return sendJson(res, err.status || 500, { error: err.status ? err.message : 'Lỗi máy chủ' });
    }
    write({ error: err.message || 'Lỗi máy chủ' });
    res.end();
  }
}

async function handleLogin(req, res) {
  const body = await readJson(req);
  const customerId = String(body.customerId || '');
  const brand = parseBrand(body.brand);
  const token = createSession(customerId, brand);
  if (!token) {
    auditAuth({
      action: 'demo_login',
      outcome: 'failure',
      sourceIp: clientIp(req),
      message: 'Đăng nhập demo thất bại (khách hàng không tồn tại)',
      fields: { auth: { method: 'demo', reason: 'unknown_customer' } },
    });
    return sendJson(res, 400, { error: 'Khách hàng demo không tồn tại' });
  }
  const c = getCustomer(customerId, brand);
  auditAuth({
    action: 'demo_login',
    outcome: 'success',
    customerId: c.id,
    sourceIp: clientIp(req),
    message: `Đăng nhập demo · ${c.id}`,
    fields: { auth: { method: 'demo', customer_segment: c.segment } },
  });
  sendJson(res, 200, { token, brand, customer: { id: c.id, fullName: c.fullName, segment: c.segment } });
}

function handleLogout(req, res) {
  const { session } = sessionFromRequest(req);
  if (session) destroySession(session.token);
  auditAuth({
    action: 'demo_logout',
    outcome: 'success',
    customerId: session?.customerId || null,
    sourceIp: clientIp(req),
    message: 'Đăng xuất demo',
    fields: { auth: { method: 'demo' } },
  });
  sendJson(res, 200, { ok: true });
}

function handleSessionCheck(req, res) {
  const session = requireSessionOrGuest(req, res);
  if (session === undefined) return;
  const c = session ? getCustomer(session.customerId, session.brand) : null;
  sendJson(res, 200, {
    authenticated: Boolean(c),
    customer: c ? { id: c.id, fullName: c.fullName, segment: c.segment } : null,
  });
}

// Phản hồi 👍/👎 cho một câu trả lời → lưu vào lịch sử + score `user_feedback` trên trace Langfuse.
async function handleFeedback(req, res) {
  const session = requireSessionOrGuest(req, res);
  if (session === undefined) return;
  const body = await readJson(req, { maxBytes: 4 * 1024 });
  const brand = parseBrand(body.brand);
  if (session && (session.brand || 'blue') !== brand) return sendJson(res, 401, SESSION_EXPIRED);
  const conversationId =
    typeof body.conversationId === 'string' && CONVERSATION_RE.test(body.conversationId) ? body.conversationId : null;
  const traceId = typeof body.traceId === 'string' && /^[a-f0-9]{32}$/.test(body.traceId) ? body.traceId : null;
  const value = body.value === 'up' || body.value === 'down' ? body.value : null;
  if (!conversationId || !traceId || !value) {
    return sendJson(res, 400, { error: 'Cần conversationId, traceId (32 hex) và value = up|down.' });
  }
  const customerId = session?.customerId || null;
  const owner = ownerOfRequest(session, req);
  // Chỉ chấp nhận trace thuộc hội thoại của chính phiên này (không chấm điểm được trace của người khác).
  const updated = setMessageFeedback({ conversationId, customerId: owner, traceId, value, brand });
  if (!updated) return sendJson(res, 404, { error: 'Không tìm thấy câu trả lời này trong hội thoại.' });
  const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 500) : '';
  auditChatFeedback({ ctx: { customerId, conversationId }, value, traceId });
  // Ghi score bất đồng bộ: Langfuse chậm/lỗi không làm chậm UI.
  void sendLangfuseScore({
    id: `${traceId}-user-feedback`,
    traceId,
    name: 'user_feedback',
    value: value === 'up' ? 1 : 0,
    dataType: 'BOOLEAN',
    comment: comment || undefined,
  }).then((r) => {
    if (!r.ok && !r.skipped) console.warn(`[langfuse] Không ghi được feedback score: ${r.error || r.status}`);
  });
  sendJson(res, 200, { ok: true, traceId, feedback: value });
}

const MAX_UPLOAD_BYTES = Number(process.env.RAG_MAX_UPLOAD_BYTES) || 5 * 1024 * 1024;
const validConversationId = (v) => (typeof v === 'string' && CONVERSATION_RE.test(v) ? v : null);

// Tải tài liệu lên cho RAG: body là nội dung tệp (raw), tên tệp ở header X-File-Name (URI-encoded).
// Trả NDJSON tiến trình (extract → screen → embed → store) rồi {document} hoặc {error}.
async function handleUpload(req, res, url) {
  const session = requireSessionOrGuest(req, res);
  if (session === undefined) return;
  const brand = parseBrand(url.searchParams.get('brand'));
  if (session && (session.brand || 'blue') !== brand) return sendJson(res, 401, SESSION_EXPIRED);
  const conversationId = validConversationId(url.searchParams.get('conversationId'));
  if (!conversationId) return sendJson(res, 400, { error: 'Thiếu conversationId hợp lệ' });
  const customerId = session?.customerId || null;
  const owner = ownerOfRequest(session, req);
  // Giành/kiểm tra quyền sở hữu hội thoại trước khi nhận tệp (403 nếu là hội thoại của người khác).
  ensureConversation({ conversationId, customerId: owner, brand });
  const buffer = await readBody(req, { maxBytes: MAX_UPLOAD_BYTES });
  if (!buffer.length) return sendJson(res, 400, { error: 'Tệp rỗng' });
  let filename = 'tai-lieu';
  try {
    filename = decodeURIComponent(String(req.headers['x-file-name'] || filename));
  } catch {
    /* giữ tên mặc định */
  }
  const ctrl = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ctrl.abort();
  });
  const traceId = newTraceId();
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Accel-Buffering': 'no',
  });
  const write = (obj) => {
    if (!res.writableEnded) res.write(JSON.stringify(obj) + '\n');
  };
  try {
    const last = await uploadToRag({
      buffer,
      filename,
      mimeType: req.headers['content-type'],
      owner: owner || 'guest',
      conversationId,
      brand,
      traceId,
      signal: ctrl.signal,
      onEvent: (e) => {
        if (e.progress) write(e);
      },
    });
    if (last.document) {
      const documents = addConversationDocument({ conversationId, customerId: owner, document: last.document, brand });
      auditDocument({
        action: 'document_uploaded',
        customerId,
        conversationId,
        traceId,
        document: last.document,
        sourceIp: clientIp(req),
      });
      write({ document: last.document, duplicate: Boolean(last.duplicate), documents, traceId });
    } else {
      auditDocument({
        action: 'document_rejected',
        customerId,
        conversationId,
        traceId,
        document: { filename },
        reason: last.code,
        sourceIp: clientIp(req),
      });
      write({
        error: last.error || 'Không xử lý được tài liệu',
        code: last.code || 'error',
        status: last.status || 500,
        traceId,
      });
    }
  } catch (err) {
    if (!ctrl.signal.aborted) write({ error: err.message, status: err.status || 500, traceId });
  }
  res.end();
}

async function handleDeleteUpload(req, res, url, documentId) {
  const session = requireSessionOrGuest(req, res);
  if (session === undefined) return;
  const brand = parseBrand(url.searchParams.get('brand'));
  if (session && (session.brand || 'blue') !== brand) return sendJson(res, 401, SESSION_EXPIRED);
  const conversationId = validConversationId(url.searchParams.get('conversationId'));
  if (!conversationId) return sendJson(res, 400, { error: 'Thiếu conversationId hợp lệ' });
  const customerId = session?.customerId || null;
  const owner = ownerOfRequest(session, req);
  const docs = getConversationDocuments({ conversationId, customerId: owner, brand });
  if (!docs.some((d) => d.id === documentId))
    return sendJson(res, 404, { error: 'Không tìm thấy tài liệu trong hội thoại.' });
  try {
    await deleteFromRag({ documentId, owner: owner || 'guest', conversationId, brand });
  } catch (err) {
    if (err.status !== 404) throw err; // RAG đã mất tài liệu → vẫn gỡ khỏi hội thoại
  }
  const documents = removeConversationDocument({ conversationId, customerId: owner, documentId, brand });
  auditDocument({
    action: 'document_deleted',
    customerId,
    conversationId,
    document: { id: documentId },
    sourceIp: clientIp(req),
  });
  sendJson(res, 200, { ok: true, documents });
}

function handleConversation(req, res, conversationId, brand) {
  const session = requireSessionOrGuest(req, res);
  if (session === undefined) return;
  if (session && (session.brand || 'blue') !== brand) return sendJson(res, 401, SESSION_EXPIRED);
  sendJson(res, 200, getConversation({ conversationId, customerId: ownerOfRequest(session, req), brand }));
}

async function handleObservabilityStatus(res, url) {
  const flag = (name) => ['1', 'true'].includes(url.searchParams.get(name) || '');
  sendJson(
    res,
    200,
    await getObservabilityStatus({
      includeEvents: flag('events'),
      refresh: flag('refresh'),
      gatewayLimit: clampInt(url.searchParams.get('gatewayLimit'), 20, 1, 100),
      siemLimit: clampInt(url.searchParams.get('siemLimit'), 12, 1, 100),
    })
  );
}

const GET_ROUTES = {
  '/api/ping': (req, res) => sendJson(res, 200, { ok: true }),
  '/api/models': (req, res) => handleModels(res),
  '/api/gateway/status': (req, res, url) => handleObservabilityStatus(res, url),
  '/api/observability/status': (req, res, url) => handleObservabilityStatus(res, url),
  '/api/gateway/events': (req, res, url) =>
    sendJson(res, 200, getGatewayEvents(clampInt(url.searchParams.get('limit'), 30, 1, 100))),
  '/api/siem/status': async (req, res) => sendJson(res, 200, { siem: await probeSiem(), stats: siemStats() }),
  '/api/siem/events': (req, res, url) =>
    sendJson(res, 200, getSiemEvents(clampInt(url.searchParams.get('limit'), 30, 1, 100))),
  '/api/demo/customers': (req, res, url) =>
    sendJson(res, 200, listDemoCustomers(parseBrand(url.searchParams.get('brand')))),
  '/api/demo/session': handleSessionCheck,
  '/api/guardrail/status': (req, res) => sendJson(res, 200, statusOf()),
  '/api/rag/status': async (req, res) => sendJson(res, 200, await probeRag()),
};

const POST_ROUTES = {
  '/api/demo/login': handleLogin,
  '/api/demo/logout': handleLogout,
  '/api/chat': handleChat,
  '/api/feedback': handleFeedback,
  '/api/uploads': handleUpload,
};

const CONVERSATION_PATH_RE = /^\/api\/conversations\/([\w.:@;=%-]{1,1536})$/;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === POC_API_BASE || url.pathname.startsWith(`${POC_API_BASE}/`)) {
      const handlePocRequest = await loadPocHandler();
      return await handlePocRequest(req, res, url);
    }
    if (
      url.pathname === CONSOLE_UI_BASE ||
      url.pathname.startsWith(`${CONSOLE_UI_BASE}/`) ||
      url.pathname === CONSOLE_API_BASE ||
      url.pathname.startsWith(`${CONSOLE_API_BASE}/`)
    ) {
      const handleConsole = await loadConsoleHandler();
      return await handleConsole(req, res, url);
    }
    const route = (req.method === 'GET' ? GET_ROUTES : req.method === 'POST' ? POST_ROUTES : {})[url.pathname];
    if (route) return await route(req, res, url);
    const del = /^\/api\/uploads\/([a-z0-9-]{3,81})$/.exec(url.pathname);
    if (req.method === 'DELETE' && del) return await handleDeleteUpload(req, res, url, del[1]);
    if (req.method === 'GET') {
      const m = CONVERSATION_PATH_RE.exec(url.pathname);
      if (m) {
        let id;
        try {
          id = decodeURIComponent(m[1]);
        } catch {
          return sendJson(res, 400, { error: 'conversationId không hợp lệ' });
        }
        return handleConversation(req, res, id, parseBrand(url.searchParams.get('brand')));
      }
    }
    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    if (!err.status || err.status >= 500) console.error(err);
    if (res.headersSent) return void res.end();
    // Lỗi có status (validate JSON, 403 hội thoại...) trả thông điệp; lỗi khác ẩn chi tiết.
    sendJson(res, err.status && err.status < 500 ? err.status : 500, {
      error: err.status && err.status < 500 ? err.message : 'Lỗi máy chủ',
    });
  }
});

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(PORT, () => {
  console.log(
    `[bank-chat-backend] listening on :${PORT} — AI Gateway: ${GATEWAY_URL} — Langfuse: ${process.env.LANGFUSE_HOST || '—'} — SIEM: ${process.env.ELASTICSEARCH_URL || 'tắt'} — model mặc định: ${DEFAULT_MODEL}`
  );
});

// Dọn lịch sử hội thoại hết hạn: lúc khởi động và mỗi giờ.
const prune = () => {
  const removed = pruneExpiredConversations();
  if (removed) console.log(`[conversation] Đã dọn ${removed} hội thoại hết hạn.`);
};
setTimeout(prune, 30_000).unref();
setInterval(prune, 60 * 60 * 1000).unref();

handleShutdown(server, {
  name: 'bank-chat-backend',
  onClose: () => Promise.allSettled([flushSiemQueue(), flushLangfuseTraces()]),
});
