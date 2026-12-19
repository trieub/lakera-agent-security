// Ring buffer + thống kê lượt gọi AI Gateway cho UI và API.
// Metadata được làm sạch, không chứa nội dung hội thoại hay API key; đồng thời đẩy sang SIEM qua audit.
import { auditGatewayCall } from '../observability/audit.js';

const MAX_EVENTS = 100;
const stats = { requests: 0, errors: 0, lastLatencyMs: null, lastModel: null, lastAt: null };
const events = [];

function sanitizeEvent(e) {
  const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);
  return {
    ts: new Date().toISOString(),
    traceId: typeof e.traceId === 'string' ? e.traceId.slice(0, 120) : null,
    requestId: typeof e.requestId === 'string' ? e.requestId.slice(0, 120) : null,
    conversationId: typeof e.conversationId === 'string' ? e.conversationId.slice(0, 64) : null,
    customerId: typeof e.customerId === 'string' ? e.customerId.slice(0, 40) : null,
    round: Number.isFinite(Number(e.round)) ? Number(e.round) : null,
    model: typeof e.model === 'string' ? e.model.slice(0, 100) : null,
    responseModel: typeof e.responseModel === 'string' ? e.responseModel.slice(0, 100) : null,
    status: e.status === 'error' ? 'error' : 'ok',
    httpStatus: Number.isFinite(Number(e.httpStatus)) ? Number(e.httpStatus) : null,
    latencyMs: num(e.latencyMs),
    promptTokens: num(e.promptTokens),
    completionTokens: num(e.completionTokens),
    totalTokens: num(e.totalTokens),
    toolCalls: num(e.toolCalls),
    finishReason: typeof e.finishReason === 'string' ? e.finishReason.slice(0, 40) : null,
    error: typeof e.error === 'string' ? e.error.slice(0, 300) : null,
  };
}

export function recordGatewayEvent(e = {}) {
  const event = sanitizeEvent(e);
  events.unshift(event);
  if (events.length > MAX_EVENTS) events.length = MAX_EVENTS;
  stats.requests += 1;
  if (event.status === 'error') stats.errors += 1;
  stats.lastLatencyMs = event.latencyMs;
  stats.lastModel = event.model;
  stats.lastAt = event.ts;
  auditGatewayCall(event);
  return event;
}

export function recentGatewayEvents(limit = 30) {
  const n = Math.min(Math.max(Number(limit) || 30, 1), MAX_EVENTS);
  return events.slice(0, n);
}

export function gatewayStats() {
  return { ...stats };
}

export function resetGatewayEvents() {
  events.length = 0;
  stats.requests = 0;
  stats.errors = 0;
  stats.lastLatencyMs = null;
  stats.lastModel = null;
  stats.lastAt = null;
}
