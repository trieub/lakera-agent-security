// Chuẩn hoá & validate input chat (tách khỏi HTTP layer và pipeline).
import { randomUUID } from 'node:crypto';
import { DEFAULT_MODEL } from '../ai/gateway.js';

export const MAX_MESSAGES = 20;
export const MAX_CHARS = 4000;
export const MAX_TOOL_ROUNDS = 4;
export const MODEL_RE = /^[\w.\-:/]{1,100}$/;
export const CONVERSATION_RE = /^[A-Za-z0-9._:@;=-]{1,512}$/;

export function sanitizeMessages(input) {
  if (!Array.isArray(input)) return [];
  return input
    .filter(
      (m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim()
    )
    .slice(-MAX_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
}

// Chỉ lấy tin nhắn user mới nhất do client gửi; toàn bộ lịch sử trước đó do server quản lý.
export function extractUserMessage(body) {
  if (typeof body?.message === 'string' && body.message.trim()) {
    return body.message.trim().slice(0, MAX_CHARS);
  }
  const list = sanitizeMessages(body?.messages);
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].role === 'user') return list[i].content.trim().slice(0, MAX_CHARS);
  }
  return '';
}

// Chỉ validate cú pháp; tên model thực tế được phân giải theo danh mục LiteLLM (resolveChatModel).
export function resolveModel(input) {
  return typeof input === 'string' && MODEL_RE.test(input) ? input : DEFAULT_MODEL;
}

export function resolveConversationId(input) {
  return typeof input === 'string' && CONVERSATION_RE.test(input) ? input : randomUUID();
}
