// Client gọi LiteLLM MCP Gateway (/mcp, JSON-RPC 2.0 streamable HTTP).
// LiteLLM tổng hợp tool từ các MCP server upstream (public, bank, rag) và trả về tên có prefix
// dạng `<server_alias>-<tool_name>` (vd public-get_exchange_rates).
// Backend không gọi trực tiếp MCP server; mọi discovery/execution đi qua LiteLLM.
import { GATEWAY_URL, gatewayKey } from './gateway.js';
import { withTimeout } from '../http.js';

const MCP_GATEWAY_URL = `${GATEWAY_URL}/mcp`;
// `rag` is left out when RAG is switched off (minimal bootstrap, RAG_ENABLED=false).
const MCP_SERVERS = (process.env.MCP_SERVERS || 'public,bank,rag')
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s && (s !== 'rag' || process.env.RAG_ENABLED !== 'false'));
const MCP_TIMEOUT_MS = Number(process.env.MCP_GATEWAY_TIMEOUT_MS) || 12000;
let rpcSeq = 0;
// Cache danh sách tool (catalog) để mỗi lượt chat không phải gọi LiteLLM /mcp tools/list lại.
// Có singleflight cho request đồng thời + fallback dùng cache cũ nếu refresh lỗi.
let toolsCache = { at: 0, tools: null };
let toolsInflight = null;

const toolsCacheTtlMs = () => {
  const raw = process.env.MCP_TOOLS_CACHE_TTL_MS;
  if (raw === undefined) return 60000;
  return Math.max(0, Number(raw) || 0);
};

export function invalidateMcpToolsCache() {
  toolsCache = { at: 0, tools: null };
}

function parseRpcMessages(contentType, text) {
  if (/text\/event-stream/i.test(contentType) || /^\s*(event:|data:)/m.test(text)) {
    const out = [];
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.trim().startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('\n');
      if (!data) continue;
      if (data === '[DONE]') continue;
      try {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) out.push(...parsed);
        else out.push(parsed);
      } catch {
        /* bỏ qua event không phải JSON-RPC */
      }
    }
    return out;
  }
  const parsed = JSON.parse(text || '{}');
  return Array.isArray(parsed) ? parsed : [parsed];
}

async function mcpRpc(
  method,
  params = {},
  { token, traceId, signal, timeoutMs = MCP_TIMEOUT_MS, langfuseParentId, headers: extraHeaders } = {}
) {
  const key = gatewayKey();
  if (!key) throw Object.assign(new Error('MCP Gateway chưa cấu hình AI_GATEWAY_API_KEY.'), { status: 503 });
  const id = ++rpcSeq;
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    // Theo khuyến nghị LiteLLM MCP: dùng header riêng để không chiếm Authorization.
    'x-litellm-api-key': `Bearer ${key}`,
  };
  if (traceId) headers['x-bank-trace-id'] = traceId;
  // Gắn observation của LiteLLM MCP Gateway vào span tool.* của backend (thay vì một trace rời không có input/output).
  // LiteLLM đọc header `langfuse_*` thành metadata Langfuse.
  if (traceId && langfuseParentId) {
    headers.langfuse_existing_trace_id = traceId;
    headers.langfuse_parent_observation_id = langfuseParentId;
    headers.langfuse_generation_name = 'mcp.gateway';
  }
  // LiteLLM chuyển tiếp `x-mcp-bank-x-bank-token` thành `x-bank-token` cho upstream /mcp/bank.
  if (token) headers['x-mcp-bank-x-bank-token'] = `Bearer ${token}`;
  // Header riêng cho từng MCP server upstream (LiteLLM chuyển `x-mcp-<server>-<name>` thành `<name>`).
  if (extraHeaders) for (const [k, v] of Object.entries(extraHeaders)) if (v) headers[k] = v;

  // Timeout bao cả thời gian đọc body (tools/call trả JSON một lần, không stream dài).
  const link = withTimeout(signal, timeoutMs, () =>
    Object.assign(new Error(`MCP Gateway không phản hồi trong ${timeoutMs}ms.`), { name: 'TimeoutError' })
  );
  let res;
  let text;
  try {
    res = await fetch(MCP_GATEWAY_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: link.signal,
    });
    text = await res.text();
  } catch (err) {
    if (signal?.aborted) throw err;
    const msg =
      link.timedOut() || err?.name === 'AbortError' || err?.name === 'TimeoutError'
        ? `MCP Gateway không phản hồi trong ${timeoutMs}ms.`
        : `Không kết nối được MCP Gateway: ${err?.cause?.code || err.message}`;
    throw Object.assign(new Error(msg), { status: 502 });
  } finally {
    link.clear();
  }
  if (!res.ok) {
    let detail;
    try {
      const parsed = JSON.parse(text);
      detail = parsed?.error?.message || parsed?.detail || parsed?.error || '';
    } catch {
      detail = text.slice(0, 200);
    }
    throw Object.assign(new Error(`MCP Gateway trả về ${res.status}${detail ? `: ${detail}` : ''}`), {
      status: 502,
      httpStatus: res.status,
    });
  }
  let messages;
  try {
    messages = parseRpcMessages(res.headers.get('content-type') || '', text);
  } catch {
    throw Object.assign(new Error('MCP Gateway trả về dữ liệu không hợp lệ.'), { status: 502 });
  }
  const msg = messages.find((m) => m && m.id === id) || messages.find((m) => m && (m.result || m.error)) || null;
  if (!msg) throw Object.assign(new Error('MCP Gateway không trả về JSON-RPC response.'), { status: 502 });
  if (msg.error) {
    throw Object.assign(new Error(msg.error.message || 'MCP Gateway JSON-RPC error'), {
      status: 502,
      rpcCode: msg.error.code,
    });
  }
  return msg.result;
}

// Chuẩn hoá danh sách tool MCP do LiteLLM trả về.
// Giữ nguyên tên MCP làm tên function gửi model (đã kiểm chứng Ollama/LiteLLM chấp nhận dấu `-`);
// đồng thời tách server + tên gốc để hiển thị label và kiểm soát quyền theo phiên đăng nhập.
// Catalog dùng chung giữa các request: lượt tải không gắn signal huỷ của một client cụ thể
// (client A đóng tab không được làm request đồng thời của client B thất bại), chỉ có timeout.
export async function discoverMcpTools({ token, traceId, signal, timeoutMs } = {}) {
  const ttl = toolsCacheTtlMs();
  if (ttl > 0 && toolsCache.tools && Date.now() - toolsCache.at < ttl) {
    return toolsCache.tools;
  }
  if (toolsInflight) return abortable(toolsInflight, signal);

  const load = (async () => {
    try {
      const result = await mcpRpc('tools/list', {}, { token, traceId, timeoutMs });
      const rawTools = Array.isArray(result?.tools) ? result.tools : [];
      const metaServers = Object.keys(result?._meta?.['litellm.ai/server_outcomes'] || {});
      const servers = metaServers.length ? metaServers : MCP_SERVERS;
      const tools = rawTools
        .filter((t) => t && typeof t.name === 'string' && t.name)
        .map((t) => {
          const server = servers.find((s) => t.name.startsWith(`${s}-`)) || null;
          const originalName = server ? t.name.slice(server.length + 1) : t.name;
          return {
            rawName: t.name,
            server,
            originalName,
            description: typeof t.description === 'string' ? t.description : '',
            inputSchema:
              t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} },
          };
        });
      toolsCache = { at: Date.now(), tools };
      return tools;
    } catch (err) {
      if (toolsCache.tools) {
        console.warn(`[mcp] Không làm mới được catalog tool (${err.message}); dùng cache cũ.`);
        return toolsCache.tools;
      }
      throw err;
    }
  })();

  // Nếu TTL=0 (test) không lưu cache lâu dài và không chia sẻ in-flight.
  if (ttl === 0) return abortable(load, signal);
  toolsInflight = load;
  load
    .finally(() => {
      if (toolsInflight === load) toolsInflight = null;
    })
    .catch(() => {});
  return abortable(load, signal);
}

// Live state of every MCP server, asked through LiteLLM on the same path as the chat. It never uses the tool cache.
export async function probeMcp({ timeoutMs } = {}) {
  try {
    const result = await mcpRpc('tools/list', {}, { timeoutMs });
    const names = (Array.isArray(result?.tools) ? result.tools : []).map((tool) => String(tool?.name || ''));
    const outcomes = result?._meta?.['litellm.ai/server_outcomes'];
    const servers = MCP_SERVERS.map((name) => {
      const tools = names.filter((tool) => tool.startsWith(`${name}-`)).length;
      return { name, online: outcomes?.[name] ? outcomes[name].status === 'ok' : tools > 0, tools };
    });
    return { online: true, tools: servers.reduce((sum, server) => sum + server.tools, 0), servers };
  } catch {
    return { online: false, tools: 0, servers: [] };
  }
}

// Cho caller ngừng chờ khi client huỷ, không huỷ lượt tải dùng chung.
function abortable(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error('aborted'));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error('aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      }
    );
  });
}

// Gọi tool qua LiteLLM MCP Gateway (`tools/call`) và bóc kết quả text JSON từ MCP content.
export async function callMcpTool({
  rawName,
  args = {},
  token,
  traceId,
  signal,
  timeoutMs,
  langfuseParentId,
  headers,
} = {}) {
  const result = await mcpRpc(
    'tools/call',
    { name: rawName, arguments: args && typeof args === 'object' ? args : {} },
    { token, traceId, signal, timeoutMs, langfuseParentId, headers }
  );
  const content = Array.isArray(result?.content) ? result.content : [];
  let parsed = null;
  for (const item of content) {
    if (item && item.type === 'text' && typeof item.text === 'string') {
      try {
        parsed = JSON.parse(item.text);
      } catch {
        parsed = item.text;
      }
      break;
    }
  }
  if (result?.isError) {
    const message =
      (parsed && typeof parsed === 'object' && parsed.error) ||
      (typeof parsed === 'string' ? parsed : 'MCP tool trả về lỗi');
    throw Object.assign(new Error(String(message).slice(0, 300)), { status: 502, toolError: true });
  }
  return parsed ?? result?.structuredContent ?? null;
}
