// A2A agent nội bộ (Agent-to-Agent protocol 0.3) — upstream của LiteLLM Agent Gateway (`/a2a/bank-agent`).
//
// Agent là một "kênh" khác của CÙNG pipeline chatbot (lib/chat/pipeline.js), nên có đủ:
//   guardrail Lakera (input/tool/output) · tool qua LiteLLM MCP Gateway (public + rag)
//   · RAG trên kho kiến thức + tài liệu đính kèm trong context · trace Langfuse · lịch sử theo contextId.
// JSON-RPC hỗ trợ: message/send, message/stream (SSE), tasks/get, tasks/cancel.
// Tệp đính kèm (FilePart có bytes base64) được nạp vào RAG theo context trước khi trả lời.
// Agent gọi model `ollama/*`: khi .env có Lakera key, policy riêng của LiteLLM kiểm tra thêm một lần nữa (chỉ ghi nhận).
// Không expose port ra host; chỉ nằm trong mạng nội bộ ai_gateway (+ observability để gửi trace/SIEM).
import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { handleShutdown, readJson, requestUrl, sendJson } from './lib/http.js';
import { verifyMcpToken } from './lib/ai/mcpToken.js';
import { runChatPipeline } from './lib/chat/pipeline.js';
import { uploadToRag } from './lib/rag/client.js';
import { addConversationDocument, ensureConversation, resetConversationStore } from './lib/chat/conversationStore.js';
import { flushLangfuseTraces } from './lib/observability/langfuseTracer.js';
import { flushAttackAlerts, recordUploadForAlert } from './lib/observability/attackAlert.js';
import { drainSiemQueue } from './lib/observability/siem.js';

const PORT = Number(process.env.AGENT_PORT || 8201);
const MAX_BODY_BYTES = Number(process.env.AGENT_MAX_BODY_BYTES) || 8 * 1024 * 1024; // đủ cho tệp đính kèm base64
const PUBLIC_URL = String(process.env.AGENT_PUBLIC_URL || 'http://bank-agent:8201').replace(/\/+$/, '');
const AGENT_MODEL = String(process.env.AGENT_MODEL || '').trim() || undefined; // trống → model mặc định của gateway
const OWNER = 'a2a';
const MAX_TASKS = 200;
const MAX_FILES = 3;
const tasks = new Map(); // taskId → { task, ctrl }

function agentCard() {
  return {
    protocolVersion: '0.3.0',
    name: 'Bank Assistant Agent',
    description:
      'Trợ lý ngân hàng qua LiteLLM Agent Gateway (A2A): hỏi đáp sản phẩm/lãi suất/tỷ giá, tra cứu kho kiến thức (RAG) và hỏi đáp trên tài liệu đính kèm. ' +
      'Mọi nội dung được Lakera Guard kiểm duyệt; mô hình và embedding chạy trên Ollama qua LiteLLM.',
    url: PUBLIC_URL,
    preferredTransport: 'JSONRPC',
    version: '2.0.0',
    provider: { organization: 'Bank (demo)', url: 'https://example.com' },
    capabilities: { streaming: true, pushNotifications: false, stateTransitionHistory: false },
    defaultInputModes: [
      'text/plain',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/markdown',
      'text/csv',
    ],
    defaultOutputModes: ['text/plain'],
    skills: [
      {
        id: 'banking-assistant',
        name: 'Trợ lý ngân hàng',
        description: 'Hỏi đáp sản phẩm, lãi suất, tỷ giá, biểu phí, chi nhánh và câu hỏi thường gặp.',
        tags: ['banking', 'bank', 'a2a'],
        examples: ['Lãi suất tiết kiệm 12 tháng?', 'Tỷ giá USD hôm nay', 'Chi nhánh ở Hà Nội'],
      },
      {
        id: 'knowledge-base',
        name: 'Tra cứu kho kiến thức (RAG)',
        description:
          'Trả lời theo điều khoản thẻ, hướng dẫn phòng chống lừa đảo, quy định tiết kiệm online, vay mua nhà (bản mẫu) kèm trích dẫn nguồn.',
        tags: ['rag', 'knowledge-base'],
        examples: [
          'Phí chậm thanh toán thẻ tín dụng là bao nhiêu?',
          'Rút tiết kiệm online trước hạn được tính lãi thế nào?',
        ],
      },
      {
        id: 'document-qa',
        name: 'Hỏi đáp trên tài liệu đính kèm',
        description:
          'Gửi kèm PDF/DOCX/TXT/MD/CSV (FilePart bytes) để agent đọc, tóm tắt và trả lời theo nội dung tài liệu trong cùng context.',
        tags: ['rag', 'documents'],
        inputModes: [
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'text/plain',
          'text/markdown',
          'text/csv',
        ],
        examples: ['Tóm tắt hợp đồng đính kèm', 'Điều khoản phí trong tài liệu này là gì?'],
      },
    ],
  };
}

function extractText(message) {
  const parts = Array.isArray(message?.parts) ? message.parts : [];
  return parts
    .map((p) =>
      p?.kind === 'text' || typeof p?.text === 'string' ? p.text : typeof p?.root?.text === 'string' ? p.root.text : ''
    )
    .filter(Boolean)
    .join('\n')
    .trim();
}

const fileParts = (message) =>
  (Array.isArray(message?.parts) ? message.parts : []).filter(
    (p) => p && (p.kind === 'file' || p.file) && p.file?.bytes
  );

function forwardHeaders(req) {
  const out = {};
  for (const name of ['x-litellm-trace-id', 'x-litellm-agent-id', 'x-request-id']) {
    const v = req.headers[name];
    if (typeof v === 'string' && v) out[name] = v.slice(0, 200);
  }
  return out;
}

function traceIdFrom(req) {
  const raw = req.headers['x-litellm-trace-id'];
  const s = typeof raw === 'string' ? raw.replace(/[^a-fA-F0-9]/g, '').toLowerCase() : '';
  return s.length >= 32 ? s.slice(0, 32) : null;
}

// contextId A2A → conversationId của pipeline (namespace riêng cho kênh a2a, owner 'a2a').
function conversationFor(contextId) {
  const raw = String(contextId);
  const clean = raw.replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 120);
  if (!clean) return `a2a-${randomUUID()}`;
  // Avoid collisions when different contextIds sanitize to the same string.
  if (raw !== clean || raw.length > 120)
    return `a2a-${clean}-${createHash('sha256').update(raw).digest('hex').slice(0, 8)}`;
  return `a2a-${clean}`;
}

// A2A task history is readable via tasks/get; never retain base64 file bytes or large payloads there.
function sanitizeIncoming(message) {
  const parts = Array.isArray(message?.parts) ? message.parts : [];
  return {
    ...message,
    parts: parts.map((p) => {
      if (!p || typeof p !== 'object') return p;
      if (p.kind !== 'file' && !p.file) return p;
      const file = p.file && typeof p.file === 'object' ? p.file : {};
      return {
        ...p,
        file: {
          ...(file.name ? { name: file.name } : {}),
          ...(file.mimeType ? { mimeType: file.mimeType } : {}),
          ...(file.mime_type ? { mime_type: file.mime_type } : {}),
          omitted: 'bytes',
        },
      };
    }),
  };
}

function rememberTask(task, ctrl) {
  tasks.set(task.id, { task, ctrl });
  while (tasks.size > MAX_TASKS) tasks.delete(tasks.keys().next().value);
}
// A task that was evicted or wiped by `DELETE /data` while it ran does not come back.
function finishTask(task) {
  if (tasks.has(task.id)) tasks.set(task.id, { task, ctrl: null });
}

const nowIso = () => new Date().toISOString();
const statusOf = (state, text, ids) => ({
  state,
  timestamp: nowIso(),
  ...(text
    ? { message: { kind: 'message', role: 'agent', messageId: randomUUID(), parts: [{ kind: 'text', text }], ...ids } }
    : {}),
});

// Nạp tệp đính kèm vào RAG trong phạm vi context này.
async function ingestFiles(files, { conversationId, traceId, signal, onProgress }) {
  const out = [];
  if (!files.length) return out;
  ensureConversation({ conversationId, customerId: OWNER });
  for (const p of files.slice(0, MAX_FILES)) {
    const f = p.file;
    const name = String(f.name || 'tai-lieu').slice(0, 160);
    let last;
    try {
      last = await uploadToRag({
        buffer: Buffer.from(String(f.bytes), 'base64'),
        filename: name,
        mimeType: f.mimeType || f.mime_type,
        owner: OWNER,
        conversationId,
        traceId,
        signal,
        onEvent: (e) => e.progress && onProgress?.(name, e.progress),
      });
    } catch (err) {
      // RAG is off or unreachable: the question is still answered, with a note about the file.
      if (signal.aborted) throw err;
      last = { error: err.message };
    }
    recordUploadForAlert(last, {
      channel: 'a2a',
      owner: OWNER,
      userId: OWNER,
      conversationId,
      traceId,
    });
    if (last.document) {
      addConversationDocument({ conversationId, customerId: OWNER, document: last.document });
      out.push({ name, ok: true, document: last.document });
    } else out.push({ name, ok: false, error: last.error || 'Không xử lý được tài liệu' });
  }
  for (const { file } of files.slice(MAX_FILES)) {
    const name = String(file.name || 'tai-lieu').slice(0, 160);
    out.push({ name, ok: false, error: `Mỗi tin nhắn chỉ nhận tối đa ${MAX_FILES} tệp` });
  }
  return out;
}

/**
 * Chạy một lượt A2A qua pipeline chung. onEvent nhận event pipeline (content/tool/guardrail/citations/…).
 * @returns {Promise<{ answer: string, citations: object[], guardrails: object[], traceId: string|null, files: object[] }>}
 */
async function runTurn({ message, contextId, req, signal, onEvent, onFileProgress }) {
  const conversationId = conversationFor(contextId);
  const traceId = traceIdFrom(req);
  const files = await ingestFiles(fileParts(message), { conversationId, traceId, signal, onProgress: onFileProgress });
  const okFiles = files.filter((f) => f.ok);
  let text = extractText(message);
  if (!text && okFiles.length)
    text = `Hãy tóm tắt ngắn gọn tài liệu tôi vừa gửi: ${okFiles.map((f) => f.document.title).join(', ')}.`;
  if (!text) {
    const failed = files.find((f) => !f.ok);
    throw Object.assign(
      new Error(failed ? `Không đọc được tệp đính kèm: ${failed.error}` : 'Message thiếu nội dung text'),
      { rpcCode: -32602 }
    );
  }

  let answer = '';
  const citations = [];
  const guardrails = [];
  let resultTraceId = traceId;
  for await (const evt of runChatPipeline({
    body: { message: text, conversationId, ...(AGENT_MODEL ? { model: AGENT_MODEL } : {}) },
    owner: OWNER,
    channel: 'a2a',
    traceName: 'Bank Agent (A2A)',
    traceId,
    extraHeaders: forwardHeaders(req),
    sourceIp: req.socket?.remoteAddress || null,
    signal,
  })) {
    if (evt.content) answer += evt.content;
    if (evt.citations)
      for (const c of evt.citations)
        if (!citations.some((x) => x.document_id === c.document_id && x.page === c.page)) citations.push(c);
    if (evt.guardrail) guardrails.push(evt.guardrail);
    if (evt.done) resultTraceId = evt.traceId || resultTraceId;
    onEvent?.(evt);
  }
  // The pipeline ends quietly when it is cancelled; without this the task would be reported as completed.
  signal.throwIfAborted();
  const notes = files.filter((f) => !f.ok).map((f) => `⚠️ Không nạp được "${f.name}": ${f.error}`);
  return {
    answer: [...notes, answer.trim()].filter(Boolean).join('\n\n'),
    citations,
    guardrails,
    traceId: resultTraceId,
    files,
  };
}

function completedTask({ taskId, contextId, incoming, out }) {
  const ids = { taskId, contextId };
  const agentMessage = {
    kind: 'message',
    messageId: randomUUID(),
    role: 'agent',
    parts: [{ kind: 'text', text: out.answer }],
    ...ids,
  };
  return {
    kind: 'task',
    id: taskId,
    contextId,
    status: { state: 'completed', timestamp: nowIso(), message: agentMessage },
    artifacts: [
      {
        artifactId: randomUUID(),
        name: 'response',
        parts: [{ kind: 'text', text: out.answer }],
        ...(out.citations.length ? { metadata: { citations: out.citations } } : {}),
      },
    ],
    history: [sanitizeIncoming(incoming), agentMessage],
    metadata: {
      traceId: out.traceId,
      citations: out.citations,
      guardrail: out.guardrails,
      attachments: out.files.map((f) =>
        f.ok
          ? { name: f.name, document_id: f.document.id, chunks: f.document.chunks }
          : { name: f.name, error: f.error }
      ),
    },
  };
}

const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

function parseSend(msg) {
  const incoming = msg?.params?.message || {};
  const contextId = String(incoming.contextId || msg?.params?.contextId || randomUUID()).slice(0, 200);
  const taskId = randomUUID();
  return { incoming: { ...incoming, contextId }, contextId, taskId };
}

async function handleSend(msg, req, ctrl) {
  const id = msg?.id ?? null;
  const { incoming, contextId, taskId } = parseSend(msg);
  rememberTask({ kind: 'task', id: taskId, contextId, status: statusOf('working') }, ctrl);
  try {
    const out = await runTurn({ message: incoming, contextId, req, signal: ctrl.signal });
    const task = completedTask({ taskId, contextId, incoming, out });
    finishTask(task);
    return rpcResult(id, task);
  } catch (err) {
    const state = ctrl.signal.aborted ? 'canceled' : 'failed';
    finishTask({ kind: 'task', id: taskId, contextId, status: statusOf(state, err.message, { taskId, contextId }) });
    return rpcError(id, err.rpcCode || -32603, err.message || 'Agent error');
  }
}

// message/stream: SSE theo A2A — Task (submitted) → status-update (working + tiến trình) →
// artifact-update (từng đoạn văn bản, append) → status-update (completed, final).
async function handleStream(msg, req, res, ctrl) {
  const id = msg?.id ?? null;
  const { incoming, contextId, taskId } = parseSend(msg);
  const ids = { taskId, contextId };
  const artifactId = randomUUID();
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (result) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(rpcResult(id, result))}\n\n`);
  };
  const status = (state, text, final = false, metadata) =>
    send({
      kind: 'status-update',
      taskId,
      contextId,
      status: statusOf(state, text, ids),
      final,
      ...(metadata ? { metadata } : {}),
    });
  rememberTask({ kind: 'task', id: taskId, contextId, status: statusOf('submitted') }, ctrl);
  send({ kind: 'task', id: taskId, contextId, status: statusOf('submitted'), history: [sanitizeIncoming(incoming)] });
  let firstChunk = true;
  try {
    const out = await runTurn({
      message: incoming,
      contextId,
      req,
      signal: ctrl.signal,
      onFileProgress: (name, p) =>
        status('working', `Đang xử lý tệp ${name}: ${p.stage}${p.total ? ` ${p.done}/${p.total}` : ''}`),
      onEvent: (evt) => {
        if (evt.progress === 'input_checked') status('working', 'Đã kiểm duyệt an toàn nội dung');
        if (evt.tool) status('working', evt.label || 'Đang tra cứu');
        if (evt.content) {
          send({
            kind: 'artifact-update',
            taskId,
            contextId,
            artifact: { artifactId, name: 'response', parts: [{ kind: 'text', text: evt.content }] },
            append: !firstChunk,
            lastChunk: false,
          });
          firstChunk = false;
        }
      },
    });
    const task = completedTask({ taskId, contextId, incoming, out });
    finishTask(task);
    send({
      kind: 'artifact-update',
      taskId,
      contextId,
      artifact: {
        artifactId,
        name: 'response',
        parts: [{ kind: 'text', text: '' }],
        ...(out.citations.length ? { metadata: { citations: out.citations } } : {}),
      },
      append: true,
      lastChunk: true,
    });
    status('completed', out.answer, true, task.metadata);
  } catch (err) {
    const state = ctrl.signal.aborted ? 'canceled' : 'failed';
    finishTask({ kind: 'task', id: taskId, contextId, status: statusOf(state, err.message, ids) });
    status(state, err.message || 'Agent error', true);
  }
  res.end();
}

const server = http.createServer(async (req, res) => {
  const url = requestUrl(req);
  try {
    if (req.method === 'GET' && url.pathname === '/healthz')
      return sendJson(res, 200, {
        ok: true,
        agent: 'bank-agent',
        model: AGENT_MODEL || 'gateway-default',
        tasks: tasks.size,
      });
    if (
      req.method === 'GET' &&
      (url.pathname === '/.well-known/agent.json' || url.pathname === '/.well-known/agent-card.json')
    ) {
      return sendJson(res, 200, agentCard());
    }
    if (req.method === 'DELETE' && url.pathname === '/data') {
      const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
      if (!verifyMcpToken(token, { scope: 'bank:admin:reset' })) return sendJson(res, 401, { error: 'Unauthorized' });
      for (const { ctrl } of tasks.values()) ctrl?.abort();
      tasks.clear();
      resetConversationStore();
      return sendJson(res, 200, { ok: true });
    }
    if (req.method !== 'POST') return sendJson(res, 404, { error: 'Not found' });

    const msg = await readJson(req, { maxBytes: MAX_BODY_BYTES });
    const id = msg?.id ?? null;
    const method = typeof msg?.method === 'string' ? msg.method : '';
    const ctrl = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) ctrl.abort();
    });
    if (method === 'message/stream' || method === 'SendStreamingMessage')
      return await handleStream(msg, req, res, ctrl);
    let out;
    if (method === 'message/send' || method === 'SendMessage') out = await handleSend(msg, req, ctrl);
    else if (method === 'tasks/get' || method === 'GetTask') {
      const t = tasks.get(String(msg?.params?.id || ''));
      out = t ? rpcResult(id, t.task) : rpcError(id, -32001, 'Task not found');
    } else if (method === 'tasks/cancel' || method === 'CancelTask') {
      const t = tasks.get(String(msg?.params?.id || ''));
      if (!t) out = rpcError(id, -32001, 'Task not found');
      else if (!t.ctrl) out = rpcError(id, -32002, 'Task cannot be canceled (đã kết thúc)');
      else {
        t.ctrl.abort();
        t.task = { ...t.task, status: statusOf('canceled') };
        out = rpcResult(id, t.task);
      }
    } else out = method ? rpcError(id, -32601, `Method not found: ${method}`) : rpcError(id, -32600, 'Invalid Request');
    if (res.writableEnded) return;
    sendJson(res, 200, out);
  } catch (err) {
    console.error('[bank-agent] error:', err.message);
    if (!res.headersSent)
      sendJson(res, err.status || 500, rpcError(null, -32603, err.status ? err.message : 'Internal error'));
    else res.end();
  }
});

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(PORT, () => {
  console.log(
    `[bank-agent] A2A agent nghe :${PORT} — pipeline chung (guardrail + RAG + MCP) qua LiteLLM, model ${AGENT_MODEL || 'mặc định gateway'}`
  );
});
handleShutdown(server, {
  name: 'bank-agent',
  onClose: () => flushAttackAlerts().then(() => Promise.allSettled([flushLangfuseTraces(), drainSiemQueue()])),
});
