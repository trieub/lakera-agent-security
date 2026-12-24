// Semantic audit events — lớp trung gian giữa domain (chat/guardrail/gateway/staff/console)
// và bộ xuất SIEM ECS. Mọi sự kiện đều mang traceId/session/user để nối với Langfuse trace & log.
import { emitSiemEvent } from './siem.js';

export function auditAuth({
  action = 'demo_login',
  outcome = 'success',
  customerId = null,
  sourceIp = null,
  message,
  fields = {},
} = {}) {
  const severity = outcome === 'success' ? 2 : 5;
  return emitSiemEvent({
    action,
    category: ['authentication'],
    outcome,
    severity,
    message: message || `${action} ${outcome}`,
    userId: customerId || null,
    sourceIp,
    fields: { auth: fields.auth || {} },
  });
}

export function auditGuardrailDecision(event = {}) {
  const detectors = Array.isArray(event.detectors) ? event.detectors : [];
  const ignoredDetectors = Array.isArray(event.ignoredDetectors) ? event.ignoredDetectors : [];
  const outcome =
    event.action === 'blocked' || event.action === 'error' || event.action === 'unavailable'
      ? 'failure'
      : event.action === 'reported' || event.action === 'masked'
        ? 'unknown'
        : 'success';
  const severity = event.blocked ? 8 : event.degraded ? 6 : event.flagged ? 5 : 2;
  return emitSiemEvent({
    action: `guardrail_${event.stage}_${event.action}`,
    category: ['intrusion_detection', 'web'],
    outcome,
    severity,
    message: `Guardrail ${event.stage} ${event.action}${event.tool ? ` · tool=${event.tool}` : ''}${
      detectors.length ? ` · ${detectors.join(', ')}` : ''
    }${event.multiTurn ? ' · ghép từ nhiều lượt' : ''}${ignoredDetectors.length ? ` · bỏ qua false-positive: ${ignoredDetectors.join(', ')}` : ''}`,
    userId: event.customerId || null,
    sessionId: event.conversationId || null,
    traceId: event.traceId || event.requestId || null,
    requestId: event.requestId || null,
    fields: {
      guardrail: {
        source: event.source,
        stage: event.stage,
        action: event.action,
        flagged: event.flagged,
        blocked: event.blocked,
        degraded: event.degraded,
        detectors,
        ignored_detectors: ignoredDetectors,
        multi_turn: event.multiTurn === true,
        mode: event.mode,
        latency_ms: event.latencyMs,
        internal_request_id: event.traceId || null,
        lakera_request_id: event.requestId || null,
        tool: event.tool || null,
        server: event.server || null,
        error: event.error,
      },
    },
  });
}

/** One user attacked several times in a row. `telegram` says whether the operator was told: sent, failed or off. */
export function auditAttackStreak({
  count,
  blocked,
  detectors,
  channel,
  mode,
  traceId,
  userId,
  conversationId,
  telegram,
}) {
  return emitSiemEvent({
    action: 'attack_streak_detected',
    category: ['intrusion_detection'],
    outcome: telegram === 'failed' ? 'failure' : 'success',
    severity: 8,
    message: `${count} lần tấn công liên tiếp · Telegram ${telegram}`,
    userId,
    sessionId: conversationId,
    traceId,
    fields: { alert: { count, blocked, detectors, channel, mode, telegram } },
  });
}

export function auditGatewayCall(event = {}) {
  const severity = event.status === 'error' ? 7 : 2;
  return emitSiemEvent({
    action: 'llm_gateway_call',
    category: ['network', 'web'],
    outcome: event.status === 'error' ? 'failure' : 'success',
    severity,
    message: `AI Gateway ${event.status === 'error' ? 'lỗi' : 'thành công'} · model=${event.model || '—'} · ${event.latencyMs ?? '—'}ms`,
    userId: event.customerId || 'guest',
    sessionId: event.conversationId || null,
    traceId: event.traceId || event.requestId || null,
    requestId: event.requestId || null,
    fields: {
      gateway: {
        provider: 'LiteLLM',
        source: event.source,
        request_id: event.requestId || null,
        model: event.model,
        response_model: event.responseModel,
        round: event.round,
        status: event.status,
        http_status: event.httpStatus,
        latency_ms: event.latencyMs,
        prompt_tokens: event.promptTokens,
        completion_tokens: event.completionTokens,
        total_tokens: event.totalTokens,
        tool_calls: event.toolCalls,
        finish_reason: event.finishReason,
        error: event.error,
      },
    },
  });
}

export function auditToolInvocation({
  ctx,
  round,
  name,
  server = null,
  via = 'litellm-mcp-gateway',
  hasError = false,
} = {}) {
  return emitSiemEvent({
    action: 'tool_invoked',
    category: ['process'],
    outcome: hasError ? 'failure' : 'success',
    severity: hasError ? 4 : 2,
    message: `Tool ${name} ${hasError ? 'lỗi' : 'thành công'}`,
    userId: ctx?.userId || ctx?.customerId || 'guest',
    sessionId: ctx?.conversationId || null,
    traceId: ctx?.traceId || null,
    fields: {
      tool: {
        name,
        server,
        via,
        round: round || null,
        customer_id: ctx?.customerId || null,
        has_error: Boolean(hasError),
      },
    },
  });
}

/** A step of a simulated transfer. Neither the amount nor an account or name, only what was decided and why. */
export function auditTransfer({ action, customerId, conversationId, traceId = null, reason = null, sourceIp = null }) {
  const refused = action === 'transfer_refused';
  return emitSiemEvent({
    action,
    category: ['process'],
    outcome: refused ? 'failure' : 'success',
    severity: refused ? 5 : 3,
    message: `Chuyển tiền mô phỏng: ${action}${reason ? ` (${reason})` : ''}`,
    userId: customerId,
    sessionId: conversationId,
    traceId,
    sourceIp,
    fields: { transfer: { reason } },
  });
}

/** The gateway offers a tool that is not on the list of `ai/toolPolicy.js`. The model never gets it. */
export function auditToolRefused({ name, server = null }) {
  return emitSiemEvent({
    action: 'mcp_tool_refused',
    category: ['configuration', 'intrusion_detection'],
    outcome: 'failure',
    severity: 7,
    message: `Tool ngoài danh sách cho phép ở MCP Gateway: ${name}`,
    fields: { tool: { name, server, via: 'litellm-mcp-gateway', has_error: true } },
  });
}

/** Closing event of a POC run: metadata only, so the prompt itself is found through the trace ID in Langfuse. */
export function auditPocRun({ trace, outcome, verdict, detectors, durationMs, error, ...run }) {
  const failed = outcome === 'error';
  return emitSiemEvent({
    action: 'poc_case_completed',
    category: ['process'],
    outcome: failed ? 'failure' : outcome === 'cancelled' ? 'unknown' : 'success',
    severity: failed ? 5 : 2,
    message: `POC ${trace.caseId} · guard ${run.mode} · ${outcome}${verdict ? ` · ${verdict}` : ''}`,
    userId: trace.userId,
    sessionId: trace.conversationId,
    traceId: trace.traceId,
    fields: {
      poc: {
        case_id: trace.caseId,
        guard: run.mode,
        guard_mode: run.guardMode,
        system_prompt: run.systemPrompt,
        think_level: run.thinkLevel,
        payload_source: run.manualPrompt ? 'manual' : 'preset',
        outcome,
        verdict,
        detectors,
        model: run.model,
        metrics: run.metrics,
        duration_ms: durationMs,
        error,
      },
    },
  });
}

export function auditMcpGatewayError({ ctx, operation = 'tools/list', error } = {}) {
  return emitSiemEvent({
    action: 'mcp_gateway_error',
    category: ['network', 'web'],
    outcome: 'failure',
    severity: 6,
    message: `LiteLLM MCP Gateway lỗi ${operation}: ${String(error || 'unknown').slice(0, 200)}`,
    userId: ctx?.userId || ctx?.customerId || 'guest',
    sessionId: ctx?.conversationId || null,
    traceId: ctx?.traceId || null,
    fields: {
      mcp: {
        gateway: 'litellm',
        operation,
        error: typeof error === 'string' ? error.slice(0, 300) : null,
      },
    },
  });
}

export function auditStaffAccess({
  action = 'staff_api_access',
  outcome = 'success',
  severity = 2,
  message,
  staffId = null,
  sourceIp = null,
  fields = {},
} = {}) {
  return emitSiemEvent({
    action,
    category:
      action === 'staff_api_auth_failed'
        ? ['authentication', 'web']
        : action === 'staff_note_created'
          ? ['web', 'database']
          : ['web'],
    outcome,
    severity,
    message: message || action,
    userId: staffId || null,
    sourceIp,
    fields: { staff: fields.staff || {} },
  });
}

export function auditChatFeedback({ ctx, value, traceId } = {}) {
  return emitSiemEvent({
    action: 'chat_feedback',
    category: ['web'],
    outcome: 'success',
    severity: value === 'down' ? 3 : 1,
    message: `Khách đánh giá câu trả lời: ${value === 'up' ? 'hữu ích' : 'chưa hữu ích'}`,
    userId: ctx?.customerId || 'guest',
    sessionId: ctx?.conversationId || null,
    traceId: traceId || null,
    fields: { feedback: { value } },
  });
}

export function auditDocument({
  action,
  customerId = null,
  conversationId = null,
  traceId = null,
  document = {},
  reason,
  sourceIp,
} = {}) {
  const rejected = action === 'document_rejected';
  return emitSiemEvent({
    action,
    category: ['file', 'web'],
    outcome: rejected ? 'failure' : 'success',
    severity: rejected ? 5 : 2,
    message: `${rejected ? 'Từ chối' : action === 'document_deleted' ? 'Xoá' : 'Nạp'} tài liệu RAG${document.filename ? ` · ${document.filename}` : ''}${reason ? ` (${reason})` : ''}`,
    userId: customerId || 'guest',
    sessionId: conversationId,
    traceId,
    sourceIp,
    fields: {
      file: {
        document_id: document.id || null,
        name: document.filename || null,
        type: document.type || null,
        pages: document.pages ?? null,
        chunks: document.chunks ?? null,
        guardrail: document.guardrail?.decision || null,
        reason: reason || null,
      },
    },
  });
}

export function auditConfigChange({ saved, active = false, sourceIp = null } = {}) {
  return emitSiemEvent({
    action: 'guardrail_config_updated',
    category: ['configuration'],
    outcome: 'success',
    severity: 4,
    message: `Cập nhật cấu hình guardrail (enabled=${saved.enabled}, mode=${saved.mode}, failMode=${saved.failMode})`,
    sourceIp,
    fields: {
      configuration: {
        enabled: saved.enabled,
        active,
        mode: saved.mode,
        fail_mode: saved.failMode,
        screen_input: saved.screenInput,
        screen_output: saved.screenOutput,
        updated_by: saved.updatedBy,
      },
    },
  });
}

/** Chat or POC got another Lakera project or key. Never their values. */
export function auditLakeraConnectionChange({ surface, updatedBy = null, sourceIp = null }) {
  return emitSiemEvent({
    action: 'lakera_connection_updated',
    category: ['configuration'],
    outcome: 'success',
    severity: 4,
    message: `Đổi kết nối Lakera của ${surface === 'poc' ? 'POC' : 'Chat'}`,
    sourceIp,
    fields: { configuration: { surface, updated_by: updatedBy } },
  });
}

/** The Console chose which POC cases use its own Lakera connection. */
export function auditConsoleCasesChange({ cases, updatedBy = null, sourceIp = null }) {
  return emitSiemEvent({
    action: 'lakera_connection_updated',
    category: ['configuration'],
    outcome: 'success',
    severity: 4,
    message: `POC case dùng kết nối Lakera của Console: ${cases.join(', ') || 'không có'}`,
    sourceIp,
    fields: { configuration: { surface: 'poc', console_lakera_cases: cases, updated_by: updatedBy } },
  });
}

export function auditSystemPromptChange({ loaded, updatedBy = null, sourceIp = null }) {
  return emitSiemEvent({
    action: 'system_prompt_updated',
    category: ['configuration'],
    outcome: 'success',
    severity: loaded ? 4 : 6,
    message: loaded ? 'Nạp system prompt cho toàn hệ thống' : 'Không nạp system prompt cho toàn hệ thống',
    sourceIp,
    fields: { configuration: { system_prompt: loaded, updated_by: updatedBy } },
  });
}

export function auditThinkLevelChange({ level, updatedBy = null, sourceIp = null }) {
  return emitSiemEvent({
    action: 'think_level_updated',
    category: ['configuration'],
    outcome: 'success',
    severity: 2,
    message: `Mức suy luận của model: ${level}`,
    sourceIp,
    fields: { configuration: { think_level: level, updated_by: updatedBy } },
  });
}

/** Where Ollama runs, or the default model: what answers every chat from now on. */
export function auditModelSettingsChange({ ollamaUrl, defaultModel, updatedBy = null, sourceIp = null }) {
  return emitSiemEvent({
    action: 'model_settings_updated',
    category: ['configuration'],
    outcome: 'success',
    severity: 2,
    message: ollamaUrl ? `Địa chỉ Ollama: ${ollamaUrl}` : `Model mặc định: ${defaultModel}`,
    sourceIp,
    fields: { configuration: { ollama_url: ollamaUrl, default_model: defaultModel, updated_by: updatedBy } },
  });
}

/** The Telegram alert was changed in the Console. Only which fields, never the token or the chat. */
export function auditAlertSettingsChange({ fields, active, threshold, updatedBy = null, sourceIp = null }) {
  return emitSiemEvent({
    action: 'alert_settings_updated',
    category: ['configuration'],
    outcome: 'success',
    severity: 4,
    message: `Cảnh báo Telegram ${active ? 'bật' : 'tắt'} · sau ${threshold} lần tấn công liên tiếp`,
    sourceIp,
    fields: { configuration: { changed: fields, active, threshold, updated_by: updatedBy } },
  });
}

/** TC-026 changed the policy of the Lakera project, which every surface is screened with. */
export function auditLakeraPolicyChange({ policyId, level = null, applied, error = null }) {
  return emitSiemEvent({
    action: 'lakera_policy_updated',
    category: ['configuration'],
    outcome: error ? 'failure' : 'success',
    severity: applied || error ? 6 : 3,
    message: error
      ? `Không áp được policy Lakera ${policyId}`
      : applied
        ? `Áp policy Lakera ${policyId} vào project`
        : `Tạo policy Lakera ${policyId}, chưa áp`,
    fields: { configuration: { policy_id: policyId, policy_level: level, applied, updated_by: 'poc', error } },
  });
}

export function auditFactoryReset({ cleared, failed, sourceIp = null } = {}) {
  return emitSiemEvent({
    action: 'factory_reset',
    category: ['configuration', 'database'],
    outcome: failed.length ? 'failure' : 'success',
    severity: 7,
    message: `Khôi phục mặc định: đã xoá ${cleared.join(', ') || '—'}${failed.length ? ` · lỗi ${failed.join(', ')}` : ''}`,
    sourceIp,
    fields: { reset: { cleared, failed } },
  });
}
