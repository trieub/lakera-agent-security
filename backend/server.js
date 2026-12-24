// HTTP layer của backend chatbot.
// Nghiệp vụ được module hoá trong lib/:
//   lib/chat/pipeline.js         — orchestration: Lakera guardrail ↔ LiteLLM ↔ tool
//   lib/ai/                      — transport/stream/events của AI Gateway
//   lib/observability/           — correlation context, audit → SIEM, Langfuse status, tổng hợp trạng thái
// Server này chỉ xử lý routing, xác thực demo và stream HTTP/NDJSON.
import http from 'node:http';
import { listDemoCustomers, getCustomer } from './lib/bankData.js';
import { createSession, sessionFromRequest, destroySession } from './lib/sessions.js';
import { GUARD_CHOICES, statusOf } from './lib/guardrailStore.js';
import { checkConsoleConnectionAtStart } from './lib/consoleConnection.js';
import { guardConfigFor } from './lib/lakeraConnection.js';
import { GATEWAY_URL, probeGatewayCached } from './lib/ai/gateway.js';
import { defaultModel } from './lib/chat/defaultModelSetting.js';
import { runChatPipeline } from './lib/chat/pipeline.js';
import { decideTransfer } from './lib/chat/transferStore.js';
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
import { sendJson, readJson, readBody, clientIp, handleShutdown, requestUrl } from './lib/http.js';
import { getObservabilityStatus, getGatewayEvents, getSiemEvents } from './lib/observability/status.js';
import { drainSiemQueue, probeSiem, siemStats } from './lib/observability/siem.js';
import { checkAlertAtStart } from './lib/observability/alertSettings.js';
import { flushAttackAlerts, recordUploadForAlert } from './lib/observability/attackAlert.js';
import { auditAuth, auditChatFeedback, auditDocument, auditTransfer } from './lib/observability/audit.js';
import { flushLangfuseTraces, sendLangfuseScore } from './lib/observability/langfuseTracer.js';
import { Redactor, redactionContext } from './lib/observability/redact.js';
import { publicDocumentError, publicObservability, publicPayload, serviceUnavailable } from './lib/publicErrors.js';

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
  const def = gateway.default;
  sendJson(res, 200, {
    online: gateway.online,
    default: def,
    models,
    gateway: publicPayload(gateway),
    guardrail: statusOf(guardConfigFor('chat')),
    ...(models.length ? {} : serviceUnavailable()),
  });
}

async function handleChat(req, res) {
  const session = requireSessionOrGuest(req, res);
  if (session === undefined) return;
  const body = await readJson(req);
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
    const internal = !err.status || err.status >= 500;
    if (internal) console.error('[chat] upstream error:', err);
    const publicError = internal ? serviceUnavailable(body?.language) : { error: err.message };
    if (!started) {
      return sendJson(res, err.status || 500, publicError);
    }
    write(publicError);
    res.end();
  }
}

async function handleLogin(req, res) {
  const body = await readJson(req);
  const customerId = String(body.customerId || '');
  const token = createSession(customerId);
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
  const c = getCustomer(customerId);
  auditAuth({
    action: 'demo_login',
    outcome: 'success',
    customerId: c.id,
    sourceIp: clientIp(req),
    message: `Đăng nhập demo · ${c.id}`,
    fields: { auth: { method: 'demo', customer_segment: c.segment } },
  });
  sendJson(res, 200, { token, customer: { id: c.id, fullName: c.fullName, segment: c.segment } });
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
  const c = session ? getCustomer(session.customerId) : null;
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
  const updated = setMessageFeedback({ conversationId, customerId: owner, traceId, value });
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
    comment: comment ? new Redactor(redactionContext({ conversationId, customerId })).safeMask(comment) : undefined,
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
  const conversationId = validConversationId(url.searchParams.get('conversationId'));
  if (!conversationId) return sendJson(res, 400, { error: 'Thiếu conversationId hợp lệ' });
  const customerId = session?.customerId || null;
  const owner = ownerOfRequest(session, req);
  // Giành/kiểm tra quyền sở hữu hội thoại trước khi nhận tệp (403 nếu là hội thoại của người khác).
  ensureConversation({ conversationId, customerId: owner });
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
  // Chat-local Enforce/Monitor switch (same as chat messages); anything else → Console policy.
  const guardMode = GUARD_CHOICES.includes(req.headers['x-guard-mode']) ? req.headers['x-guard-mode'] : null;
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
      traceId,
      guardMode,
      signal: ctrl.signal,
      onEvent: (e) => {
        if (e.progress) write(e);
      },
    });
    recordUploadForAlert(last, {
      channel: 'chat',
      owner,
      customerId,
      userId: customerId || 'guest',
      conversationId,
      sourceIp: clientIp(req),
      traceId,
      guardMode,
    });
    if (last.document) {
      const documents = addConversationDocument({ conversationId, customerId: owner, document: last.document });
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
        error: publicDocumentError(last.error, last.status),
        code: last.code || 'error',
        status: last.status || 500,
        traceId,
        // Lakera request id (when Lakera flagged the document) for the dashboard link in the chat.
        ...(typeof last.requestId === 'string' && last.requestId ? { requestId: last.requestId } : {}),
      });
    }
  } catch (err) {
    if (!ctrl.signal.aborted) {
      console.error('[upload] error:', err);
      write({ error: publicDocumentError(err.message, err.status), status: err.status || 500, traceId });
    }
  }
  res.end();
}

async function handleDeleteUpload(req, res, url, documentId) {
  const session = requireSessionOrGuest(req, res);
  if (session === undefined) return;
  const conversationId = validConversationId(url.searchParams.get('conversationId'));
  if (!conversationId) return sendJson(res, 400, { error: 'Thiếu conversationId hợp lệ' });
  const customerId = session?.customerId || null;
  const owner = ownerOfRequest(session, req);
  const docs = getConversationDocuments({ conversationId, customerId: owner });
  if (!docs.some((d) => d.id === documentId))
    return sendJson(res, 404, { error: 'Không tìm thấy tài liệu trong hội thoại.' });
  try {
    await deleteFromRag({ documentId, owner: owner || 'guest', conversationId });
  } catch (err) {
    if (err.status !== 404) throw err; // RAG đã mất tài liệu → vẫn gỡ khỏi hội thoại
  }
  const documents = removeConversationDocument({ conversationId, customerId: owner, documentId });
  auditDocument({
    action: 'document_deleted',
    customerId,
    conversationId,
    document: { id: documentId },
    sourceIp: clientIp(req),
  });
  sendJson(res, 200, { ok: true, documents });
}

// The customer confirms or cancels a transfer request on screen. This is the only way to move money: who decides comes
// from the session, and the amount and account from the stored request, never from this call.
async function handleTransfer(req, res, transferId) {
  const session = requireSessionOrGuest(req, res);
  if (session === undefined) return;
  const { decision, language, ...body } = await readJson(req, { maxBytes: 4 * 1024 });
  const conversationId = validConversationId(body.conversationId);
  if (!conversationId || !['confirm', 'cancel'].includes(decision))
    return sendJson(res, 400, { error: 'Cần conversationId và decision = confirm|cancel.' });
  const customerId = session?.customerId || null;
  const audit = (action, reason) =>
    auditTransfer({ action, reason, customerId: customerId || 'guest', conversationId, sourceIp: clientIp(req) });
  try {
    const result = decideTransfer({ conversationId, customerId, transferId, decision, language });
    audit(decision === 'confirm' ? 'transfer_confirmed' : 'transfer_cancelled');
    sendJson(res, 200, result);
  } catch (err) {
    if (!err.status || err.status >= 500) throw err;
    audit('transfer_refused', err.code || 'access_denied');
    sendJson(res, err.status, { error: err.message, ...(err.code ? { code: err.code } : {}) });
  }
}

function handleConversation(req, res, conversationId) {
  const session = requireSessionOrGuest(req, res);
  if (session === undefined) return;
  sendJson(res, 200, getConversation({ conversationId, customerId: ownerOfRequest(session, req) }));
}

async function handleObservabilityStatus(res, url) {
  const flag = (name) => ['1', 'true'].includes(url.searchParams.get(name) || '');
  sendJson(
    res,
    200,
    publicObservability(
      await getObservabilityStatus({
        includeEvents: flag('events'),
        refresh: flag('refresh'),
        gatewayLimit: clampInt(url.searchParams.get('gatewayLimit'), 20, 1, 100),
        siemLimit: clampInt(url.searchParams.get('siemLimit'), 12, 1, 100),
      })
    )
  );
}

const GET_ROUTES = {
  '/api/ping': (req, res) => sendJson(res, 200, { ok: true }),
  '/api/models': (req, res) => handleModels(res),
  '/api/gateway/status': (req, res, url) => handleObservabilityStatus(res, url),
  '/api/observability/status': (req, res, url) => handleObservabilityStatus(res, url),
  '/api/gateway/events': (req, res, url) =>
    sendJson(res, 200, publicPayload(getGatewayEvents(clampInt(url.searchParams.get('limit'), 30, 1, 100)))),
  '/api/siem/status': async (req, res) =>
    sendJson(res, 200, publicPayload({ siem: await probeSiem(), stats: siemStats() })),
  '/api/siem/events': (req, res, url) =>
    sendJson(res, 200, publicPayload(getSiemEvents(clampInt(url.searchParams.get('limit'), 30, 1, 100)))),
  '/api/demo/customers': (req, res) => sendJson(res, 200, listDemoCustomers()),
  '/api/demo/session': handleSessionCheck,
  '/api/guardrail/status': (req, res) => sendJson(res, 200, statusOf(guardConfigFor('chat'))),
  '/api/rag/status': async (req, res) => sendJson(res, 200, publicPayload(await probeRag())),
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
  const url = requestUrl(req);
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
    const transfer = /^\/api\/transfers\/(tr-[a-z0-9-]{8,60})$/.exec(url.pathname);
    if (req.method === 'POST' && transfer) return await handleTransfer(req, res, transfer[1]);
    if (req.method === 'GET') {
      const m = CONVERSATION_PATH_RE.exec(url.pathname);
      if (m) {
        let id;
        try {
          id = decodeURIComponent(m[1]);
        } catch {
          return sendJson(res, 400, { error: 'conversationId không hợp lệ' });
        }
        return handleConversation(req, res, id);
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
    `[bank-chat-backend] listening on :${PORT} — AI Gateway: ${GATEWAY_URL} — Langfuse: ${process.env.LANGFUSE_HOST || '—'} — SIEM: ${process.env.ELASTICSEARCH_URL || 'tắt'} — model mặc định: ${defaultModel()}`
  );
  checkConsoleConnectionAtStart().catch((err) => console.error('[console] connection test failed:', err.message));
  checkAlertAtStart().catch((err) => console.error('[alert] connection check failed:', err.message));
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
  onClose: () => flushAttackAlerts().then(() => Promise.allSettled([drainSiemQueue(), flushLangfuseTraces()])),
});
