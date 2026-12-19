// MCP server nội bộ (Streamable HTTP JSON-RPC 2.0) cung cấp tool ngân hàng cho LiteLLM MCP Gateway.
// - /mcp/public: tool công khai (sản phẩm, lãi suất, tỷ giá, chi nhánh, biểu phí, FAQ).
// - /mcp/bank:   tool get_my_*; bắt buộc token HS256 scoped (do backend ký theo customerId).
// LiteLLM gọi các endpoint này qua `mcp_servers` trong gateway/config.yaml và phơi chung tại /mcp.
import http from 'node:http';
import { customerTools, publicTools, runTool } from '../backend/lib/tools.js';
import { verifyMcpToken } from '../backend/lib/ai/mcpToken.js';
import { parseBrand } from '../backend/lib/brand.js';
import { handleShutdown, readJson, sendJson } from '../backend/lib/http.js';

const PORT = Number(process.env.MCP_PORT || 8101);
const MAX_BODY_BYTES = 128 * 1024;

const toMcpTool = ({ function: fn }) => ({
  name: fn.name,
  description: fn.description || '',
  inputSchema: fn.parameters || { type: 'object', properties: {} },
});

const ENDPOINTS = {
  '/mcp/public': {
    serverName: 'bank-mcp-public',
    scope: 'public',
    tools: publicTools,
    allowed: new Set(publicTools.map((t) => t.function.name)),
    requiresAuth: false,
  },
  '/mcp/bank': {
    serverName: 'bank-mcp-bank',
    scope: 'bank',
    tools: customerTools,
    allowed: new Set(customerTools.map((t) => t.function.name)),
    requiresAuth: true,
  },
};

function bearerFrom(req) {
  const raw = req.headers['x-bank-token'] || req.headers.authorization || '';
  const s = Array.isArray(raw) ? raw[0] : String(raw || '');
  return s.replace(/^Bearer\s+/i, '').trim() || null;
}

function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

async function handleRpc(entry, msg, req) {
  const id = msg?.id;
  const method = msg?.method;
  if (!method) return rpcError(id ?? null, -32600, 'Invalid Request');
  if (method.startsWith('notifications/')) return null; // notification: 202 no body
  if (method === 'initialize') {
    return rpcResult(id, {
      protocolVersion: msg?.params?.protocolVersion || '2025-06-18',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: entry.serverName, version: '1.0.0' },
    });
  }
  if (method === 'ping') return rpcResult(id, {});
  if (method === 'tools/list') {
    return rpcResult(id, { tools: entry.tools.map(toMcpTool) });
  }
  if (method === 'prompts/list') return rpcResult(id, { prompts: [] });
  if (method === 'resources/list') return rpcResult(id, { resources: [] });
  if (method === 'resources/templates/list') return rpcResult(id, { resourceTemplates: [] });
  if (method === 'tools/call') {
    const name = msg?.params?.name;
    if (!entry.allowed.has(name)) return rpcError(id, -32602, `Tool không tồn tại hoặc không được phép: ${name}`);
    let customerId = null;
    let tokenBrand = null;
    if (entry.requiresAuth) {
      const payload = verifyMcpToken(bearerFrom(req));
      if (!payload)
        return Object.assign(rpcError(id, -32001, 'Unauthorized: thiếu hoặc sai token MCP'), { _httpStatus: 401 });
      customerId = payload.sub;
      tokenBrand = payload.brand || null;
    }
    const args = msg?.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};
    const headerBrand = typeof req.headers['x-bank-brand'] === 'string' ? req.headers['x-bank-brand'] : null;
    // Token brand is authoritative (signed) so a caller cannot switch brand with a header.
    const brand = parseBrand(tokenBrand || headerBrand);
    let result;
    try {
      result = runTool(name, args, { customerId, brand });
    } catch (err) {
      result = { error: err.message };
    }
    const isError = Boolean(result && typeof result === 'object' && 'error' in result);
    return rpcResult(id, {
      content: [{ type: 'text', text: JSON.stringify(result) }],
      isError,
    });
  }
  return rpcError(id, -32601, `Method not found: ${method}`);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/healthz') return sendJson(res, 200, { ok: true });
    const entry = ENDPOINTS[url.pathname];
    if (!entry) return sendJson(res, 404, { error: 'Not found' });
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' });
      return res.end();
    }
    const payload = await readJson(req, { maxBytes: MAX_BODY_BYTES, allowArray: true });
    const isBatch = Array.isArray(payload);
    const messages = isBatch ? payload : [payload];
    const responses = [];
    for (const msg of messages) {
      const out = await handleRpc(entry, msg, req);
      if (out) {
        const { _httpStatus, ...rpc } = out;
        if (_httpStatus && !isBatch) {
          console.warn(`[mcp] ${entry.scope} ${msg?.method || '?'} bị từ chối (${_httpStatus})`);
          return sendJson(res, _httpStatus, rpc);
        }
        responses.push(rpc);
      }
    }
    if (!responses.length) {
      res.writeHead(202);
      return res.end();
    }
    sendJson(res, 200, isBatch ? responses : responses[0]);
  } catch (err) {
    console.error('[mcp] error:', err.message);
    sendJson(res, err.status || 500, rpcError(null, -32603, err.status ? err.message : 'Internal error'));
  }
});

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(PORT, () => {
  console.log(`[bank-mcp] MCP server lắng nghe :${PORT} — /mcp/public + /mcp/bank (bearer scoped token)`);
});
handleShutdown(server, { name: 'bank-mcp' });
