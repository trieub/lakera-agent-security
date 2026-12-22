// RAG service (container `rag-service`): kho tài liệu + tra cứu ngữ nghĩa cho chatbot và agent.
//
// - MCP (Streamable HTTP JSON-RPC) tại POST /mcp — đăng ký trên LiteLLM là MCP server `rag`, nên backend
//   và bank-agent đều gọi tool qua LiteLLM MCP Gateway (giống public/bank):
//     search_knowledge_base · list_documents · read_document
//   Phạm vi đọc theo token scoped `bank:rag:read` (sub = chủ hội thoại, cid = conversationId) do backend/agent ký,
//   LiteLLM chuyển tiếp qua header `x-mcp-rag-x-bank-token`. Không có token → chỉ kho kiến thức công khai.
// - REST nội bộ (backend/agent gọi trực tiếp, token `bank:rag:write`): nạp/xoá tài liệu, trả tiến trình NDJSON.
// - Embedding qua LiteLLM (`bank-rag/bge-m3` → Ollama). Không expose port ra host.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { handleShutdown, readBody, readJson, sendJson } from './lib/http.js';
import { verifyMcpToken } from './lib/ai/mcpToken.js';
import { DocumentError, SUPPORTED_TYPES } from './lib/rag/extract.js';
import { loadStore } from './lib/rag/store.js';
import {
  clearUploadedDocuments,
  deleteAccessibleDocument,
  ingestDocument,
  listAccessibleDocuments,
  principalOf,
  ragStats,
  readDocument,
  searchKnowledge,
  seedKnowledgeBase,
} from './lib/rag/service.js';
import { flushLangfuseTraces, startTrace } from './lib/observability/langfuseTracer.js';
import { redactionContext } from './lib/observability/redact.js';
import { flushSiemQueue } from './lib/observability/siem.js';

const PORT = Number(process.env.RAG_PORT || 8301);
const MAX_UPLOAD_BYTES = Number(process.env.RAG_MAX_UPLOAD_BYTES) || 5 * 1024 * 1024;
const KB_DIR =
  process.env.RAG_KNOWLEDGE_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'data', 'knowledge');
const kbState = { ready: false, seeded: 0, skipped: 0, error: null, at: null };

const bearer = (v) =>
  String(Array.isArray(v) ? v[0] : v || '')
    .replace(/^Bearer\s+/i, '')
    .trim() || null;
const principalFromToken = (token, scope) => {
  const p = verifyMcpToken(token, { scope });
  return p ? principalOf({ owner: p.sub, conversationId: p.cid }) : null;
};
const hasValidRagTokenSignature = (token) =>
  Boolean(verifyMcpToken(token, { scope: 'bank:rag:read' }) || verifyMcpToken(token, { scope: 'bank:rag:write' }));
// Header trace do backend gửi (`x-bank-trace: <traceId>:<parentSpanId>`) để span RAG nằm dưới span tool.* trong Langfuse.
const traceFromHeader = (req) => {
  const m = /^([a-f0-9]{32}):([a-f0-9]{16})$/.exec(String(req.headers['x-bank-trace'] || ''));
  return m ? { traceId: m[1], parentObservationId: m[2] } : null;
};

// ---------- MCP ----------
const TOOLS = [
  {
    name: 'search_knowledge_base',
    description:
      'Tra cứu ngữ nghĩa trong kho kiến thức ngân hàng (điều khoản thẻ, phòng chống lừa đảo, tiết kiệm online, vay mua nhà — bản mẫu) ' +
      'và các tài liệu khách hàng đã tải lên trong cuộc trò chuyện này. Trả về các đoạn liên quan kèm tên tài liệu, số trang để trích dẫn. ' +
      'Dùng khi câu hỏi liên quan quy định/điều khoản/hướng dẫn hoặc nội dung tài liệu khách gửi.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Câu hỏi hoặc từ khoá cần tra cứu (tiếng Việt)' },
        top_k: { type: 'integer', description: 'Số đoạn trả về (1-8), mặc định 4' },
        scope: {
          type: 'string',
          enum: ['all', 'uploaded', 'public'],
          description: 'all (mặc định) · uploaded = chỉ tài liệu khách tải lên · public = chỉ kho kiến thức ngân hàng',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'list_documents',
    description:
      'Liệt kê tài liệu khách đã tải lên trong cuộc trò chuyện này và các tài liệu trong kho kiến thức ngân hàng.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'read_document',
    description:
      'Đọc tuần tự toàn văn một tài liệu theo document_id (dùng để tóm tắt hoặc khi cần đọc kỹ). Gọi tiếp với from_chunk = next_chunk để đọc phần sau.',
    inputSchema: {
      type: 'object',
      properties: {
        document_id: { type: 'string', description: 'ID tài liệu (lấy từ list_documents hoặc search_knowledge_base)' },
        from_chunk: { type: 'integer', description: 'Đọc từ đoạn số mấy (mặc định 0)' },
      },
      required: ['document_id'],
    },
  },
];

async function callTool(name, args, { principal, trace }) {
  if (name === 'search_knowledge_base') {
    const scope = ['uploaded', 'public'].includes(args.scope) ? args.scope : 'all';
    const span = trace.root;
    const hits = await searchKnowledge({
      query: args.query,
      topK: args.top_k,
      principal: scope === 'public' ? principalOf() : principal,
      traceId: trace.enabled ? trace.traceId : undefined,
      parentObservationId: trace.enabled ? span.id : undefined,
      scope,
    });
    const results = hits;
    trace.end({ output: results.map(({ text, ...h }) => ({ ...h, chars: text.length })) });
    return results.length
      ? { query: args.query, results }
      : { query: args.query, results: [], note: 'Không tìm thấy đoạn tài liệu phù hợp.' };
  }
  if (name === 'list_documents') {
    trace.end({});
    const docs = listAccessibleDocuments(principal);
    return {
      uploaded: docs.filter((d) => d.scope === 'conversation'),
      knowledge_base: docs.filter((d) => d.scope === 'public').map(({ id, title }) => ({ id, title })),
    };
  }
  if (name === 'read_document') {
    const out = readDocument({ documentId: args.document_id, principal, fromChunk: args.from_chunk });
    trace.end({ output: { document_id: out.document_id, parts: out.parts.length, next_chunk: out.next_chunk } });
    return out;
  }
  throw new DocumentError(`Tool không tồn tại: ${name}`, 404, 'unknown_tool');
}

async function handleMcp(req, res) {
  const payload = await readJson(req, { maxBytes: 64 * 1024, allowArray: true });
  const batch = Array.isArray(payload);
  const rawToken = bearer(req.headers['x-bank-token']) || bearer(req.headers.authorization);
  if (rawToken && !hasValidRagTokenSignature(rawToken)) {
    return sendJson(res, 401, { error: 'Token RAG không hợp lệ hoặc đã hết hạn.' });
  }
  const principal = principalFromToken(rawToken, 'bank:rag:read') || principalOf();
  const traceRef = traceFromHeader(req);
  const out = [];
  for (const msg of batch ? payload : [payload]) {
    const id = msg?.id ?? null;
    const method = msg?.method;
    if (!method) {
      out.push({ jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid Request' } });
      continue;
    }
    if (method.startsWith('notifications/')) continue;
    if (method === 'initialize') {
      out.push({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: msg.params?.protocolVersion || '2025-06-18',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'bank-rag', version: '1.0.0' },
        },
      });
    } else if (method === 'ping') out.push({ jsonrpc: '2.0', id, result: {} });
    else if (method === 'tools/list') out.push({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    else if (method === 'tools/call') {
      const name = msg.params?.name;
      const args = msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};
      const trace = traceRef
        ? startTrace({
            ...traceRef,
            name: `rag.${name}`,
            type: 'retriever',
            input: args,
            userId: principal.owner || undefined,
            redaction: redactionContext({
              conversationId: principal.conversationId,
              customerId: principal.owner,
            }),
          })
        : startTrace({});
      try {
        const result = await callTool(name, args, { principal, trace });
        out.push({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(result) }], isError: false },
        });
      } catch (err) {
        trace.end({ level: 'ERROR', statusMessage: err.message });
        out.push({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }], isError: true },
        });
      }
    } else out.push({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
  if (!out.length) {
    res.writeHead(202);
    return res.end();
  }
  sendJson(res, 200, batch ? out : out[0]);
}

// ---------- REST nội bộ ----------
async function handleUpload(req, res) {
  const principal = principalFromToken(bearer(req.headers.authorization), 'bank:rag:write');
  if (!principal?.owner || !principal.conversationId)
    return sendJson(res, 401, { error: 'Thiếu token bank:rag:write hợp lệ' });
  // POC fixture uploads are curated server-side test inputs only: trusted ingest is limited to owner `poc`
  // inside a POC fixture conversation (regular chat uploads always go through document screening).
  const pocFixture = String(req.headers['x-poc-fixture'] || '') === '1';
  if (pocFixture && !(principal.owner === 'poc' && principal.conversationId.startsWith('poc-fixture-'))) {
    return sendJson(res, 403, { error: 'POC fixture upload chỉ áp dụng cho tài liệu mẫu POC.' });
  }
  let filename = 'tai-lieu';
  try {
    filename = decodeURIComponent(String(req.headers['x-file-name'] || 'tai-lieu')).slice(0, 160);
  } catch {
    /* tên file mã hoá sai → dùng mặc định */
  }
  const buffer = await readBody(req, { maxBytes: MAX_UPLOAD_BYTES });
  // A POC run uploads inside its own trace; a chat upload starts one.
  const parent = traceFromHeader(req);
  const traceId =
    parent?.traceId ||
    (/^[a-f0-9]{32}$/.test(String(req.headers['x-bank-trace-id'] || ''))
      ? req.headers['x-bank-trace-id']
      : randomBytes(16).toString('hex'));
  const ctrl = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ctrl.abort();
  });
  // Tiến trình trả dạng NDJSON để UI hiển thị "Đang đọc → kiểm duyệt → tạo embedding x/y".
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache' });
  const write = (obj) => {
    if (!res.writableEnded) res.write(JSON.stringify(obj) + '\n');
  };
  const trace = startTrace({
    traceId,
    parentObservationId: parent?.parentObservationId,
    name: 'Bank Document Ingest',
    userId: principal.owner,
    sessionId: principal.conversationId,
    redaction: redactionContext({ conversationId: principal.conversationId, customerId: principal.owner }),
    tags: ['rag', 'ingest'],
    input: { filename, bytes: buffer.length, content_type: req.headers['content-type'] || null },
  });
  try {
    const { document, duplicate } = await ingestDocument({
      buffer,
      filename,
      mimeType: req.headers['content-type'],
      scope: 'conversation',
      ...principal,
      trusted: pocFixture,
      pocFixture,
      traceId,
      // Chat-local Enforce/Monitor forwarded by the backend (callers holding a write token); else Console policy.
      guardMode: ['enforce', 'monitor'].includes(req.headers['x-guard-mode']) ? req.headers['x-guard-mode'] : null,
      span: trace.root,
      signal: ctrl.signal,
      onProgress: (p) => write({ progress: p }),
    });
    trace.end({ output: document });
    write({ document, duplicate, traceId });
  } catch (err) {
    const status = err.status || 500;
    trace.end({ level: status >= 500 ? 'ERROR' : 'WARNING', statusMessage: err.message });
    if (status >= 500 && err.name !== 'AbortError') console.error('[rag] ingest lỗi:', err);
    write({
      error:
        status >= 500 && !(err instanceof DocumentError) ? `Không xử lý được tài liệu: ${err.message}` : err.message,
      code: err.code || 'error',
      status,
      traceId,
      ...(err.requestId ? { requestId: err.requestId } : {}),
    });
  }
  res.end();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/healthz') {
      return sendJson(res, 200, {
        ok: true,
        ...ragStats(),
        knowledgeBase: kbState,
        supportedTypes: Object.keys(SUPPORTED_TYPES),
      });
    }
    if (req.method === 'POST' && url.pathname === '/mcp') return await handleMcp(req, res);
    if (req.method === 'GET' && url.pathname === '/mcp') {
      res.writeHead(405, { Allow: 'POST' });
      return res.end();
    }
    if (req.method === 'POST' && url.pathname === '/documents') return await handleUpload(req, res);
    if (req.method === 'GET' && url.pathname === '/documents') {
      const rawToken = bearer(req.headers.authorization);
      if (rawToken && !hasValidRagTokenSignature(rawToken)) {
        return sendJson(res, 401, { error: 'Token RAG không hợp lệ hoặc đã hết hạn.' });
      }
      const principal = rawToken ? principalFromToken(rawToken, 'bank:rag:write') : principalOf();
      if (!principal) {
        const publicPrincipal = principalOf();
        const scope = ['public', 'conversation'].includes(url.searchParams.get('scope'))
          ? url.searchParams.get('scope')
          : undefined;
        return sendJson(res, 200, { documents: listAccessibleDocuments(publicPrincipal, { scope }) });
      }
      const scope = ['public', 'conversation'].includes(url.searchParams.get('scope'))
        ? url.searchParams.get('scope')
        : undefined;
      return sendJson(res, 200, { documents: listAccessibleDocuments(principal, { scope }) });
    }
    if (req.method === 'DELETE' && url.pathname === '/data') {
      if (!verifyMcpToken(bearer(req.headers.authorization), { scope: 'bank:admin:reset' })) {
        return sendJson(res, 401, { error: 'Thiếu token bank:admin:reset hợp lệ' });
      }
      return sendJson(res, 200, { ok: true, documents: clearUploadedDocuments() });
    }
    const del = /^\/documents\/([a-z0-9-]{3,81})$/.exec(url.pathname);
    if (req.method === 'DELETE' && del) {
      const principal = principalFromToken(bearer(req.headers.authorization), 'bank:rag:write');
      if (!principal) return sendJson(res, 401, { error: 'Thiếu token bank:rag:write hợp lệ' });
      return sendJson(res, 200, { ok: true, document: deleteAccessibleDocument({ documentId: del[1], principal }) });
    }
    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[rag] error:', err);
    if (!res.headersSent)
      sendJson(res, status, {
        error: status < 500 || err instanceof DocumentError ? err.message : 'Lỗi RAG service',
        code: err.code,
      });
    else res.end();
  }
});
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// Nạp kho kiến thức nền: thử lại tới khi LiteLLM/Ollama sẵn sàng (gateway có thể khởi động sau).
async function seedLoop(attempt = 1) {
  try {
    const r = await seedKnowledgeBase(KB_DIR);
    Object.assign(kbState, { ready: true, ...r, error: null, at: new Date().toISOString() });
    console.log(`[rag] Kho kiến thức sẵn sàng: nạp ${r.seeded}, giữ nguyên ${r.skipped} tài liệu (${KB_DIR}).`);
  } catch (err) {
    kbState.error = err.message;
    const delay = Math.min(60_000, 2000 * attempt);
    if (attempt === 1 || attempt % 10 === 0)
      console.warn(`[rag] Chưa nạp được kho kiến thức (${err.message}) — thử lại sau ${delay / 1000}s.`);
    setTimeout(() => void seedLoop(attempt + 1), delay).unref();
  }
}

const loaded = loadStore();
server.listen(PORT, () => {
  console.log(
    `[bank-rag] RAG service :${PORT} — ${loaded.documents} tài liệu / ${loaded.chunks} đoạn — embedding ${ragStats().embeddingModel} qua LiteLLM`
  );
  if (process.env.RAG_SEED_KNOWLEDGE !== 'false') void seedLoop();
});
handleShutdown(server, {
  name: 'bank-rag',
  onClose: () => Promise.allSettled([flushLangfuseTraces(), flushSiemQueue()]),
});
