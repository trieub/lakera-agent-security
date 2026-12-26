// Token scoped ngắn hạn giữa các service nội bộ (HS256, không phụ thuộc thư viện ngoài).
// - `bank:customer:read`: backend ký theo customerId của phiên; LiteLLM MCP Gateway chuyển tiếp tới /mcp/bank.
// - `bank:rag:read`:  quyền tra cứu RAG trong phạm vi (sub = chủ hội thoại, cid = conversationId).
//   `lk: 'off'` khi lượt chat chạy không có Lakera: RAG đưa cả đoạn mà bộ quét cục bộ nghi ngờ (ADR 0028).
// - `bank:rag:write`: quyền nạp/xoá tài liệu RAG (backend/agent gọi trực tiếp RAG service).
// - `bank:admin:reset`: xoá toàn bộ dữ liệu của RAG service/agent khi Console khôi phục mặc định.
import { createHmac, timingSafeEqual } from 'node:crypto';

const b64u = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const fromB64u = (value) => JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
const signature = (data, secret) => createHmac('sha256', secret).update(data).digest('base64url');
const SCOPES = ['bank:customer:read', 'bank:rag:read', 'bank:rag:write', 'bank:admin:reset'];

export function signMcpToken({
  customerId,
  secret = process.env.BANK_MCP_TOKEN_SECRET,
  ttlSeconds = 300,
  scope = 'bank:customer:read',
  conversationId,
  withoutLakera = false,
} = {}) {
  if (!customerId || typeof secret !== 'string' || secret.length < 16 || !SCOPES.includes(scope)) return null;
  const now = Math.floor(Date.now() / 1000);
  const header = b64u({ alg: 'HS256', typ: 'JWT' });
  const payload = b64u({
    sub: String(customerId),
    scp: scope,
    ...(conversationId ? { cid: String(conversationId).slice(0, 512) } : {}),
    ...(withoutLakera ? { lk: 'off' } : {}),
    iat: now,
    exp: now + Math.min(Math.max(Number(ttlSeconds) || 300, 30), 3600),
  });
  const data = `${header}.${payload}`;
  return `${data}.${signature(data, secret)}`;
}

export function verifyMcpToken(
  token,
  { secret = process.env.BANK_MCP_TOKEN_SECRET, scope = 'bank:customer:read' } = {}
) {
  if (!token || typeof secret !== 'string' || secret.length < 16) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, sigPart] = parts;
  const expected = signature(`${headerPart}.${payloadPart}`, secret);
  const a = Buffer.from(sigPart);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const header = fromB64u(headerPart);
    const payload = fromB64u(payloadPart);
    if (header?.alg !== 'HS256') return null;
    if (payload?.scp !== scope) return null;
    if (typeof payload.sub !== 'string' || !payload.sub) return null;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
