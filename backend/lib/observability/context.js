// Correlation context dùng chung cho một lượt chat xuyên suốt:
// Backend ↔ Lakera Guard ↔ LiteLLM ↔ Langfuse ↔ Elastic SIEM.
// traceId là 32 ký tự hex (tương thích OpenTelemetry / Langfuse v4 trace_id).
import { randomBytes } from 'node:crypto';
import { parseBrand } from '../brand.js';

export const newTraceId = () => randomBytes(16).toString('hex');
export const newSpanId = () => randomBytes(8).toString('hex');

export function createChatContext({ customerId = null, conversationId, model, sourceIp = null, brand = 'blue' }) {
  return {
    traceId: newTraceId(),
    conversationId,
    customerId: customerId || null,
    brand: parseBrand(brand),
    userId: customerId || 'guest',
    model: model || null,
    sourceIp: sourceIp || null,
    createdAt: Date.now(),
  };
}

// Header correlation gửi kèm request tới LiteLLM. Gateway có thể log/forward các header này.
export function correlationHeaders(ctx, extra = {}) {
  return {
    'x-bank-trace-id': ctx.traceId,
    'x-bank-conversation-id': ctx.conversationId,
    'x-bank-customer-id': ctx.userId,
    ...(ctx.brand ? { 'x-bank-brand': ctx.brand } : {}),
    traceparent: `00-${ctx.traceId}-${newSpanId()}-01`,
    ...extra,
  };
}

// Metadata LiteLLM → Langfuse cho một lượt gọi model.
// - Backend sở hữu trace (tracer bật): mọi vòng dùng `existing_trace_id` + `parent_observation_id` = span "Bước N"
//   của backend → generation nằm đúng chỗ trong cây, LiteLLM không ghi đè input/output/tags của trace.
// - Tracer tắt: mọi vòng dùng cùng `trace_id` (generation là gốc, cùng một trace). Không dùng existing_trace_id
//   khi không có parent vì Langfuse SDK v4 khi đó tự sinh một parent "ma" không tồn tại.
export function langfuseMetadata(
  ctx,
  { round = 1, traceName = 'Blue Assistant Chat', tags = [], parentObservationId = null } = {}
) {
  const cleanTags = [
    ...new Set((Array.isArray(tags) ? tags : []).filter(Boolean).map((t) => String(t).slice(0, 80))),
  ].slice(0, 20);
  const generationName = `llm.round-${round}`;
  if (parentObservationId) {
    return {
      existing_trace_id: ctx.traceId,
      parent_observation_id: parentObservationId,
      generation_name: generationName,
      user_id: ctx.userId,
      session_id: ctx.conversationId,
      tags: cleanTags,
    };
  }
  return {
    trace_id: ctx.traceId,
    trace_name: traceName,
    generation_name: generationName,
    user_id: ctx.userId,
    session_id: ctx.conversationId,
    tags: cleanTags,
  };
}

export function guardrailLangfuseTags({ inputDecision, guardActive, screenOutput, mode }) {
  const tags = [];
  if (guardActive) {
    tags.push('guardrail:active', `guardrail:input:${inputDecision || 'unknown'}`);
    if (mode) tags.push(`guardrail:mode:${mode}`);
    if (screenOutput) tags.push('guardrail:output:on');
  } else {
    tags.push('guardrail:inactive');
  }
  return tags;
}
