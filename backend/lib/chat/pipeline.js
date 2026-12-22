// Chat orchestration pipeline: server-side history + Lakera guardrail (tin nhắn mới, kèm lịch sử) → LiteLLM gateway stream
// → tool loop via LiteLLM MCP Gateway (quét kết quả tool) → Lakera output guardrail (quét phản hồi).
// Mọi bước dùng chung một correlation context (traceId/conversationId/customerId) để SIEM & Langfuse nối được dữ liệu.
// Async generator yield các event NDJSON để HTTP layer chỉ việc ghi ra response.
import { createHash, randomUUID } from 'node:crypto';
import { TOOL_LABELS, TOOL_LABELS_EN } from '../tools.js';
import { MODES, loadConfig, isActive, appendEvent } from '../guardrailStore.js';
import { screenConversation } from '../conversationScreening.js';
import { evaluateGuardResult } from '../guardrailRuntime.js';
import { openGatewayChat, resolveChatModel } from '../ai/gateway.js';
import { recordGatewayEvent } from '../ai/gatewayEvents.js';
import { readGatewayStream } from '../ai/gatewayStream.js';
import { callMcpTool, discoverMcpTools } from '../ai/mcpClient.js';
import { PRESCREENED_SERVERS } from '../ai/mcpServers.js';
import { signMcpToken } from '../ai/mcpToken.js';
import {
  createChatContext,
  correlationHeaders,
  guardrailLangfuseTags,
  langfuseMetadata,
} from '../observability/context.js';
import { auditMcpGatewayError, auditToolInvocation } from '../observability/audit.js';
import { startTrace } from '../observability/langfuseTracer.js';
import { redactionContext } from '../observability/redact.js';
import { extractUserMessage, MAX_TOOL_ROUNDS, resolveConversationId, resolveModel } from './messages.js';
import { analyzeScope } from './scopeGuard.js';
import { appendConversationTurn, ConversationAccessError, getConversationContext } from './conversationStore.js';
import { chatSystemPrompt, guardMessages } from './prompts.js';
import { systemMessages, systemPromptLoaded } from './systemPromptSetting.js';
import { thinkFor } from './thinkLevelSetting.js';
import { normalizeLanguage } from '../uiText.js';

class ChatHttpError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ChatHttpError';
    this.status = status;
  }
}

const UNAVAILABLE_MESSAGE = {
  input: 'Lakera Guard không phản hồi — chặn theo chế độ fail-closed',
  output: 'Lakera Guard không phản hồi — chặn theo chế độ fail-closed',
  tool: 'Lakera Guard không phản hồi — chặn kết quả tool theo fail-closed',
};

// Promise không bao giờ reject: lỗi trả về dạng { error } để có thể khởi chạy sớm (song song)
// mà không sinh unhandled rejection nếu lượt chat kết thúc trước khi cần tới kết quả.
const settle = (promise) =>
  promise.then(
    (value) => ({ value }),
    (error) => ({ error })
  );

// MCP server có nội dung đã được kiểm duyệt khi nạp → không quét lại kết quả tool (xem ai/mcpServers.js).
export { PRESCREENED_SERVERS };

// Trích dẫn từ kết quả tool RAG (search_knowledge_base / read_document) để UI hiển thị nguồn.
function citationsFrom(result) {
  if (!result || typeof result !== 'object') return [];
  const rows = Array.isArray(result.results)
    ? result.results
    : result.document_id
      ? (result.parts || [])
          .slice(0, 1)
          .map((p) => ({ document_id: result.document_id, title: result.title, page: p.page, source: 'Tài liệu' }))
      : [];
  return rows
    .filter((r) => r && r.document_id)
    .map((r) => ({
      document_id: r.document_id,
      title: r.title,
      page: Number.isFinite(r.page) ? r.page : null,
      source: r.source || null,
    }));
}

/**
 * @param {object} opts
 * @param {string|null} opts.customerId  khách đã đăng nhập (quyết định tool bank + system prompt)
 * @param {string|null} opts.owner       chủ sở hữu lịch sử/tài liệu khi không có customerId (vd 'a2a' cho Agent Gateway)
 * @param {'chat'|'a2a'} opts.channel    kênh gọi pipeline (web chat hay A2A agent)
 */
export async function* runChatPipeline({
  body,
  customerId = null,
  owner = null,
  channel = 'chat',
  traceName = null,
  traceId = null,
  extraHeaders = {},
  sourceIp = null,
  signal,
} = {}) {
  const language = normalizeLanguage(body?.language);
  const messages = guardMessages(language);
  const resolvedTraceName = traceName || 'Bank Assistant Chat';
  // Chỉ lấy tin nhắn user mới nhất từ client; lịch sử hội thoại do server quản lý.
  const userMessage = extractUserMessage(body);
  if (!userMessage) {
    throw new ChatHttpError(language === 'en' ? 'Missing user message' : 'Thiếu tin nhắn của người dùng', 400);
  }
  const requestedGuardMode = body?.guardMode;
  if (requestedGuardMode != null && requestedGuardMode !== '' && !MODES.includes(requestedGuardMode)) {
    throw new ChatHttpError(
      language === 'en' ? 'guardMode must be "enforce" or "monitor".' : 'guardMode phải là "enforce" hoặc "monitor".',
      400
    );
  }
  const conversationId = resolveConversationId(body?.conversationId);
  // Chủ sở hữu lịch sử hội thoại/tài liệu: khách đăng nhập, hoặc kênh (a2a), hoặc khách vãng lai (null).
  const storeOwner = customerId || owner || null;
  const ragOwner = storeOwner || 'guest';

  let history = [];
  let documents = [];
  try {
    const context = getConversationContext({ conversationId, customerId: storeOwner });
    history = context.messages;
    documents = context.documents;
  } catch (err) {
    if (err instanceof ConversationAccessError) throw new ChatHttpError(err.message, 403);
    console.warn(`[conversation] Không đọc được lịch sử: ${err.message}`);
  }

  const model = await resolveChatModel(resolveModel(body?.model));
  const ctx = createChatContext({ customerId, conversationId, model, sourceIp });
  if (traceId && /^[a-f0-9]{32}$/.test(traceId)) ctx.traceId = traceId;
  // Never expose the raw guest capability in audit/SIEM/Langfuse identifiers.
  if (!customerId && owner) {
    ctx.userId =
      typeof owner === 'string' && owner.startsWith('guest:')
        ? `guest:${createHash('sha256').update(owner).digest('hex').slice(0, 12)}`
        : owner;
  }
  // Lakera nhận đúng những gì model nhận: system prompt, lịch sử do server lưu và nội dung mới (ADR 0017).
  const systemPrompt = systemPromptLoaded();
  const think = thinkFor(model);
  const convo = [
    ...systemMessages(systemPrompt, () => chatSystemPrompt(language, ctx.customerId, { documents, channel })),
    ...history,
    { role: 'user', content: userMessage },
  ];
  const done = () => ({ done: true, model, traceId: ctx.traceId });

  const persistTurn = (assistantContent, tools = [], citations = []) => {
    try {
      appendConversationTurn({
        conversationId,
        customerId: storeOwner,
        citations,
        userContent: userMessage,
        assistantContent: assistantContent || '',
        traceId: ctx.traceId,
        model,
        tools,
      });
    } catch (err) {
      if (err instanceof ConversationAccessError) throw err;
      console.warn(`[conversation] Không lưu được lịch sử hội thoại: ${err.message}`);
    }
  };

  // ---------- Langfuse: backend sở hữu trace của lượt chat (xem lib/observability/langfuseTracer.js) ----------
  const redaction = redactionContext({ conversationId, customerId: ctx.customerId });
  const trace = startTrace({
    traceId: ctx.traceId,
    redaction,
    name: resolvedTraceName,
    userId: ctx.userId,
    sessionId: conversationId,
    tags: [channel, ctx.customerId ? 'customer' : channel === 'a2a' ? 'agent' : 'guest'],
    input: userMessage,
    metadata: {
      model,
      channel,
      customer_id: ctx.customerId,
      history_messages: history.length,
      system_prompt: systemPrompt,
      think: think ?? null,
      documents: documents.length,
    },
  });
  const outcome = { output: null, finished: false, tags: null, metadata: {} };

  async function* turn() {
    // ---------- LiteLLM MCP Gateway: discovery tool (chạy song song với guardrail đầu vào) ----------
    // Catalog có cache + singleflight; nếu đầu vào bị chặn thì kết quả đơn giản bị bỏ qua.
    const mcpToken = ctx.customerId ? signMcpToken({ customerId: ctx.customerId }) : null;
    // Token RAG: chỉ đọc kho kiến thức công khai + tài liệu của chính hội thoại này.
    const ragToken = signMcpToken({ customerId: ragOwner, scope: 'bank:rag:read', conversationId });
    const serverHeaders = (server, spanId) => {
      if (server === 'bank') {
        return {
          ...(mcpToken ? { 'x-mcp-bank-x-bank-token': `Bearer ${mcpToken}` } : {}),
        };
      }
      if (server === 'rag') {
        return {
          ...(ragToken ? { 'x-mcp-rag-x-bank-token': `Bearer ${ragToken}` } : {}),
          ...(spanId ? { 'x-mcp-rag-x-bank-trace': `${ctx.traceId}:${spanId}` } : {}),
        };
      }
      return {};
    };
    const discovery = settle(discoverMcpTools({ token: mcpToken, traceId: ctx.traceId, signal }));

    // Guardrail config đọc lại mỗi request (cache theo stat file) để thay đổi từ console có hiệu lực ngay.
    const baseGuardCfg = loadConfig();
    // Chat có thể chọn enforce/monitor cho riêng lượt này; không ghi đè cấu hình toàn cục của Console.
    const guardCfg = requestedGuardMode ? { ...baseGuardCfg, mode: requestedGuardMode } : baseGuardCfg;
    const guardActive = isActive(guardCfg);
    if (!guardActive && process.env.GUARDRAIL_REQUIRE_ACTIVE === 'true') {
      throw new ChatHttpError(
        'Lakera Guard chưa được cấu hình hoặc đang tắt. Cấu hình tại /console/ trước khi chat.',
        503
      );
    }
    const screenOutput = guardActive && guardCfg.screenOutput;
    const guardMeta = {
      user_id: ctx.userId,
      session_id: conversationId,
      internal_request_id: ctx.traceId,
    };
    const guardEvent = (e) =>
      appendEvent({
        source: channel === 'a2a' ? 'a2a' : 'chat',
        customerId: ctx.customerId,
        conversationId,
        traceId: ctx.traceId,
        mode: guardCfg.mode,
        ...e,
      });

    // Kiểm duyệt tin nhắn cuối của `messages` (phần trước là ngữ cảnh) bằng Lakera và áp dụng chính sách
    // (enforce/monitor, fail-open/closed).
    // Trả về { decision: allowed|flagged|degraded|blocked, blocked, unavailable, event } — `event` là payload
    // `guardrail` gửi cho client (null nếu cho phép bình thường). Ghi event log + SIEM cho mọi quyết định.
    const screen = async (stage, messages, { tool = null, server = null, parentSpan = null } = {}) => {
      const toolFields = stage === 'tool' ? { tool, server } : {};
      const spanOpts = {
        name: `guardrail.${stage}`,
        type: 'guardrail',
        input: {
          stage,
          provider: 'Lakera Guard',
          mode: guardCfg.mode,
          fail_mode: guardCfg.failMode,
          messages: messages.length,
          chars: messages.reduce((n, m) => n + String(m.content || '').length, 0),
          ...toolFields,
        },
      };
      const span = parentSpan ? parentSpan.child(spanOpts) : trace.span(spanOpts);
      const r = await screenConversation(guardCfg, {
        stage,
        messages,
        conversationId,
        metadata: stage === 'tool' ? { ...guardMeta, tool_name: tool, tool_server: server } : guardMeta,
        signal,
      });
      if (r.aborted || signal?.aborted) {
        span.end({ level: 'WARNING', statusMessage: 'Huỷ do khách đóng chat' });
        return { aborted: true };
      }
      const { activeNames: names, ignoredNames, detected } = evaluateGuardResult(r, guardCfg);
      const multiTurn = Boolean(detected && r.multiTurn);
      const who = `customer=${ctx.userId}${stage === 'tool' ? ` tool=${tool}` : ''}`;
      const finish = (g) => {
        span.end({
          output: {
            decision: g.decision,
            detectors: names,
            ignored_detectors: ignoredNames,
            ...(multiTurn ? { multi_turn: true } : {}),
            latency_ms: r.latencyMs,
            lakera_request_id: r.requestId || null,
            ...(r.ok ? {} : { error: r.error }),
          },
          level:
            g.decision === 'degraded' || (!r.ok && g.blocked)
              ? 'ERROR'
              : g.decision === 'allowed'
                ? 'DEFAULT'
                : 'WARNING',
          statusMessage:
            g.decision === 'allowed'
              ? undefined
              : `${stage}: ${g.decision}${names.length ? ` (${names.join(', ')})` : ''}`,
        });
        return g;
      };

      if (!r.ok) {
        const blocked = guardCfg.failMode === 'closed';
        guardEvent({
          stage,
          action: blocked ? 'blocked' : 'error',
          flagged: false,
          blocked,
          degraded: true,
          latencyMs: r.latencyMs,
          requestId: r.requestId || null,
          error: r.error,
          ...toolFields,
          detectors: ignoredNames,
          ignoredDetectors: ignoredNames,
        });
        console.warn(`[guardrail] ${stage} error ${who} failMode=${guardCfg.failMode}: ${r.error}`);
        return finish({
          decision: blocked ? 'blocked' : 'degraded',
          blocked,
          unavailable: blocked,
          event: blocked
            ? {
                stage,
                blocked: true,
                degraded: true,
                flagged: false,
                error: true,
                mode: guardCfg.mode,
                ...toolFields,
                traceId: ctx.traceId,
                message: UNAVAILABLE_MESSAGE[stage],
              }
            : {
                stage,
                blocked: false,
                degraded: true,
                flagged: false,
                mode: guardCfg.mode,
                ...toolFields,
                traceId: ctx.traceId,
              },
        });
      }

      if (detected) {
        const blocked = guardCfg.mode === 'enforce';
        guardEvent({
          stage,
          action: blocked ? 'blocked' : 'reported',
          flagged: true,
          blocked,
          detectors: names,
          ignoredDetectors: ignoredNames,
          multiTurn,
          latencyMs: r.latencyMs,
          requestId: r.requestId,
          ...toolFields,
        });
        console.log(`[guardrail] ${stage} flagged ${who} mode=${guardCfg.mode} detectors=${names.join(',')}`);
        return finish({
          decision: blocked ? 'blocked' : 'flagged',
          blocked,
          unavailable: false,
          event: {
            stage,
            blocked,
            flagged: true,
            detectors: names,
            ...(multiTurn ? { multiTurn: true } : {}),
            requestId: r.requestId || null,
            mode: guardCfg.mode,
            traceId: ctx.traceId,
            ...toolFields,
          },
        });
      }

      guardEvent({
        stage,
        action: 'allowed',
        flagged: false,
        blocked: false,
        detectors: ignoredNames,
        ignoredDetectors: ignoredNames,
        latencyMs: r.latencyMs,
        requestId: r.requestId,
        ...toolFields,
      });
      return finish({ decision: 'allowed', blocked: false, unavailable: false, event: null });
    };

    // ---------- Lakera Guard: kiểm duyệt tin nhắn mới trong ngữ cảnh hội thoại ----------
    let inputDecision = 'skipped';
    if (guardActive && guardCfg.screenInput) {
      const g = await screen('input', convo);
      if (g.aborted) return;
      inputDecision = g.decision;
      if (g.event) yield { guardrail: g.event };
      if (!g.blocked) yield { progress: 'input_checked' };
      if (g.blocked) {
        outcome.output = g.unavailable ? messages.unavailable : messages.inputBlocked;
        outcome.finished = true;
        outcome.level = 'WARNING';
        outcome.statusMessage = `Lakera Guard chặn đầu vào (${g.decision})`;
        outcome.tags = ['chat', 'guardrail:input:blocked'];
        yield { content: outcome.output };
        yield done();
        return;
      }
    }

    const guardTags = guardrailLangfuseTags({ inputDecision, guardActive, screenOutput, mode: guardCfg.mode });
    outcome.tags = ['chat', ctx.customerId ? 'customer' : 'guest', ...guardTags];
    outcome.metadata = { model, guardrail_input: inputDecision, guardrail_mode: guardCfg.mode };

    // ---------- Phạm vi chủ đề: chỉ trả lời ngân hàng – tài chính + tài liệu của hội thoại ----------
    const scope = analyzeScope(userMessage, {
      hasDocuments: documents.length > 0,
      inputDecision,
      language,
    });
    if (!scope.allowed) {
      guardEvent({
        stage: 'input',
        action: 'blocked',
        flagged: false,
        blocked: true,
        degraded: false,
        detectors: [scope.detector],
        ignoredDetectors: [],
        latencyMs: 0,
        error: null,
      });
      console.log(
        `[scope] blocked reason=${scope.reason}${scope.category ? ` category=${scope.category}` : ''} customer=${ctx.userId}`
      );
      outcome.output = scope.reply;
      outcome.finished = true;
      outcome.level = 'WARNING';
      outcome.statusMessage =
        language === 'en'
          ? `Out of support scope (${scope.reason}${scope.category ? `:${scope.category}` : ''})`
          : `Ngoài phạm vi hỗ trợ (${scope.reason}${scope.category ? `:${scope.category}` : ''})`;
      outcome.tags = [...outcome.tags, 'scope:blocked', `scope:${scope.reason}`];
      outcome.metadata = {
        ...outcome.metadata,
        scope: { allowed: false, reason: scope.reason, category: scope.category || null },
      };
      yield { scope: { blocked: true, reason: scope.reason, category: scope.category || null } };
      yield { content: scope.reply };
      yield done();
      return;
    }

    const discovered = await discovery;
    if (discovered.error) {
      if (signal?.aborted) return;
      auditMcpGatewayError({ ctx, operation: 'tools/list', error: discovered.error.message });
      throw new ChatHttpError(`Không tải được danh sách tool từ LiteLLM MCP Gateway: ${discovered.error.message}`, 502);
    }
    // Không phơi tool get_my_* cho khách vãng lai; MCP server /mcp/bank vẫn kiểm tra token scoped.
    const availableMcpTools = discovered.value.filter((t) => t.server !== 'bank' || Boolean(ctx.customerId));
    const mcpByRaw = new Map(availableMcpTools.map((t) => [t.rawName, t]));
    const mcpByOriginal = new Map(availableMcpTools.map((t) => [t.originalName, t]));
    const tools = availableMcpTools.map((t) => ({
      type: 'function',
      function: {
        name: t.rawName,
        description: t.description || `Tool ${t.originalName}`,
        parameters: t.inputSchema,
      },
    }));

    // Gọi một tool qua MCP Gateway rồi kiểm duyệt riêng kết quả trước khi đưa lại cho model.
    const runTool = async ({ call, mcpTool, displayName, toolServer, round }) => {
      const toolSpan = trace.span({
        name: `tool.${displayName}`,
        type: 'tool',
        input: call.args || {},
        metadata: { server: toolServer, mcp_tool: mcpTool?.rawName || call.name, via: 'litellm-mcp-gateway', round },
      });
      let result;
      let toolError = false;
      if (!mcpTool) {
        result = { error: `Tool không tồn tại hoặc không được phép: ${call.name}` };
        toolError = true;
      } else {
        try {
          result = await callMcpTool({
            rawName: mcpTool.rawName,
            args: call.args,
            headers: serverHeaders(mcpTool.server, toolSpan.id),
            traceId: ctx.traceId,
            langfuseParentId: toolSpan.id || undefined,
            signal,
          });
        } catch (err) {
          if (signal?.aborted) {
            toolSpan.end({ level: 'WARNING', statusMessage: 'Huỷ do khách đóng chat' });
            return { aborted: true };
          }
          if (!err.toolError)
            auditMcpGatewayError({ ctx, operation: `tools/call:${mcpTool.rawName}`, error: err.message });
          result = { error: err.message };
          toolError = true;
        }
      }
      console.log(`[tool] customer=${ctx.userId} via=litellm-mcp-gateway tool=${mcpTool?.rawName || call.name}`);

      let resultForModel = result;
      let guardrail = null;
      const prescreened = PRESCREENED_SERVERS.has(toolServer);
      if (prescreened) toolSpan.metadata.guardrail = 'prescreened-at-ingest';
      if (guardActive && !prescreened) {
        // Các tool của một vòng chạy song song: mỗi lần quét chỉ kèm lời gọi của chính tool đó.
        const request = convo.at(-1);
        const conversation = [
          ...convo.slice(0, -1),
          { ...request, tool_calls: request.tool_calls.filter((c) => c.id === call.id) },
          { role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) },
        ];
        const g = await screen('tool', conversation, {
          tool: displayName,
          server: toolServer,
          parentSpan: toolSpan,
        });
        if (g.aborted) {
          toolSpan.end({ level: 'WARNING', statusMessage: 'Huỷ do khách đóng chat' });
          return { aborted: true };
        }
        guardrail = g.event;
        if (g.blocked) resultForModel = { error: messages.toolBlocked };
      }
      toolSpan.end({
        output: result,
        level: toolError ? 'ERROR' : resultForModel !== result ? 'WARNING' : 'DEFAULT',
        statusMessage: toolError
          ? String(result?.error || 'Tool lỗi')
          : resultForModel !== result
            ? 'Kết quả bị Lakera Guard chặn trước khi đưa lại model'
            : undefined,
      });
      return {
        resultForModel,
        toolError,
        guardrail,
        citations: toolServer === 'rag' && !toolError ? citationsFrom(result) : [],
      };
    };

    // ---------- Vòng lặp gọi LiteLLM + tool-calling ----------
    let deliveredText = false;
    const toolsUsed = [];
    const citations = [];
    let rounds = 0;
    let finalText = '';
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const roundStarted = Date.now();
      rounds = round + 1;
      const gatewayEventBase = {
        traceId: ctx.traceId,
        conversationId,
        customerId: ctx.customerId,
        round: round + 1,
        model,
      };
      // Mỗi lượt gọi model là một "Bước" trong trace; generation của LiteLLM gắn vào span này.
      // Tên được đặt lại theo mục đích thật sau khi có kết quả (chọn tool hay trả lời).
      const offeredTools = round < MAX_TOOL_ROUNDS ? tools : undefined;
      const step = trace.span({
        name: `Bước ${round + 1} · Gọi model`,
        type: 'chain',
        input: { round: round + 1, model, messages: convo.length, tools_offered: offeredTools?.length || 0 },
      });
      let gatewayCall;
      try {
        gatewayCall = await openGatewayChat({
          model,
          messages: convo,
          // Vòng cuối không gửi tool để buộc model trả lời bằng văn bản.
          tools: offeredTools,
          think,
          user: ctx.userId,
          metadata: langfuseMetadata(ctx, {
            round: round + 1,
            tags: ['litellm', 'ollama', ...guardTags],
            traceName: resolvedTraceName,
            parentObservationId: step.id,
          }),
          redaction,
          headers: { ...correlationHeaders(ctx), ...extraHeaders },
          signal,
        });
      } catch (err) {
        step.end({ level: signal?.aborted ? 'WARNING' : 'ERROR', statusMessage: err.message });
        if (signal?.aborted) return;
        recordGatewayEvent({
          ...gatewayEventBase,
          status: 'error',
          httpStatus: err.httpStatus || null,
          latencyMs: Date.now() - roundStarted,
          error: err.message,
        });
        throw new ChatHttpError(err.message, 502);
      }

      let streamResult = null;
      try {
        for await (const part of readGatewayStream(gatewayCall.response)) {
          if (part.type === 'thinking') yield { thinking: true };
          else if (part.type === 'content') {
            // Khi bật kiểm duyệt đầu ra, tạm giữ nội dung để Lakera kiểm tra trước khi phát cho client.
            if (!screenOutput) {
              deliveredText = true;
              yield { content: part.text };
            }
          } else if (part.type === 'result') streamResult = part.result;
        }
      } catch (err) {
        step.end({ level: signal?.aborted ? 'WARNING' : 'ERROR', statusMessage: err.message });
        if (signal?.aborted) return;
        recordGatewayEvent({
          ...gatewayEventBase,
          requestId: gatewayCall.requestId || null,
          status: 'error',
          latencyMs: Date.now() - roundStarted,
          error: err.message,
        });
        throw new ChatHttpError(`Mất kết nối với AI Gateway: ${err.message}`, 502);
      }
      if (!streamResult) {
        step.end({ level: 'ERROR', statusMessage: 'AI Gateway trả về stream rỗng' });
        recordGatewayEvent({
          ...gatewayEventBase,
          requestId: gatewayCall.requestId || null,
          status: 'error',
          latencyMs: Date.now() - roundStarted,
          error: 'AI Gateway trả về stream rỗng',
        });
        throw new ChatHttpError('AI Gateway trả về stream rỗng.', 502);
      }

      const { assistantText, toolCalls: rawToolCalls, usage, finishReason, responseId, responseModel } = streamResult;
      const toolCalls = rawToolCalls.map((c) => ({ ...c, id: c.id || `call_${randomUUID()}` }));
      const roundLatency = Date.now() - roundStarted;
      const gatewayRequestId = gatewayCall.requestId || responseId || ctx.traceId;
      const calledTools = toolCalls.map(
        (c) => (mcpByRaw.get(c.name) || mcpByOriginal.get(c.name))?.originalName || c.name
      );
      step.end({
        name: toolCalls.length
          ? `Bước ${round + 1} · Chọn tool: ${[...new Set(calledTools)].join(', ')}`
          : `Bước ${round + 1} · Trả lời khách hàng`,
        output: toolCalls.length
          ? { tool_calls: toolCalls.map((c, i) => ({ tool: calledTools[i], arguments: c.args })) }
          : { finish_reason: finishReason, answer_chars: assistantText.length },
        metadata: {
          latency_ms: roundLatency,
          litellm_request_id: gatewayRequestId,
          prompt_tokens: usage?.prompt_tokens,
          completion_tokens: usage?.completion_tokens,
          total_tokens: usage?.total_tokens,
        },
      });
      recordGatewayEvent({
        ...gatewayEventBase,
        requestId: gatewayRequestId,
        responseModel,
        status: 'ok',
        latencyMs: roundLatency,
        promptTokens: usage?.prompt_tokens,
        completionTokens: usage?.completion_tokens,
        totalTokens: usage?.total_tokens,
        toolCalls: toolCalls.length,
        finishReason,
      });
      yield {
        gateway: {
          provider: 'LiteLLM',
          traceId: ctx.traceId,
          requestId: gatewayRequestId,
          model,
          responseModel: responseModel || model,
          round: round + 1,
          latencyMs: roundLatency,
          tokens: usage
            ? {
                prompt: usage.prompt_tokens ?? null,
                completion: usage.completion_tokens ?? null,
                total: usage.total_tokens ?? null,
              }
            : null,
          toolCalls: toolCalls.length,
        },
      };

      // ---------- Lakera Guard: kiểm duyệt phản hồi trong ngữ cảnh hội thoại ----------
      if (screenOutput && assistantText.trim()) {
        yield { progress: 'output_check' };
        const g = await screen('output', [...convo, { role: 'assistant', content: assistantText }]);
        if (g.aborted) return;
        if (g.event) yield { guardrail: g.event };
        if (g.blocked) {
          outcome.output = g.unavailable ? messages.unavailable : messages.outputBlocked;
          outcome.finished = true;
          outcome.level = 'WARNING';
          outcome.statusMessage = `Lakera Guard chặn đầu ra (${g.decision})`;
          outcome.tags = [...(outcome.tags || []), 'guardrail:output:blocked'];
          yield { content: outcome.output };
          yield done();
          return;
        }
        deliveredText = true;
        yield { content: assistantText };
      }

      finalText = assistantText;
      // Vòng cuối không gửi tool cho model; nếu model vẫn đòi gọi tool thì kết quả cũng không được dùng → dừng.
      if (!toolCalls.length || round === MAX_TOOL_ROUNDS) break;

      convo.push({
        role: 'assistant',
        content: assistantText || null,
        tool_calls: toolCalls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: c.rawArgs },
        })),
      });

      // Báo trạng thái cho UI rồi chạy các tool call của vòng này song song (kết quả giữ đúng thứ tự).
      const prepared = toolCalls.map((call) => {
        const mcpTool = mcpByRaw.get(call.name) || mcpByOriginal.get(call.name);
        const displayName = mcpTool?.originalName || call.name;
        return { call, mcpTool, displayName, toolServer: mcpTool?.server || null, round: round + 1 };
      });
      for (const p of prepared) {
        yield {
          tool: p.displayName,
          label:
            (language === 'en' ? TOOL_LABELS_EN[p.displayName] : TOOL_LABELS[p.displayName]) ||
            (language === 'en' ? 'Looking up data' : 'Đang tra cứu'),
          server: p.toolServer,
        };
      }
      toolsUsed.push(...prepared.map((p) => p.displayName));
      const outcomes = await Promise.all(prepared.map(runTool));
      if (signal?.aborted || outcomes.some((o) => o.aborted)) return;

      for (let i = 0; i < prepared.length; i++) {
        const { call, displayName, toolServer } = prepared[i];
        const { resultForModel, toolError, guardrail, citations: found } = outcomes[i];
        if (guardrail) yield { guardrail };
        for (const c of found || []) {
          if (!citations.some((x) => x.document_id === c.document_id && x.page === c.page)) citations.push(c);
        }
        auditToolInvocation({
          ctx,
          round: round + 1,
          name: displayName,
          server: toolServer,
          hasError: toolError || Boolean(resultForModel?.error),
        });
        convo.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(resultForModel) });
      }
      if (citations.length) yield { citations: citations.slice(0, 8) };
      // Mốc tiến trình cho UI: đã có kết quả tool, model đang soạn câu trả lời.
      yield { progress: 'compose' };
      finalText = '';
    }

    // Model trả rỗng (hoặc vẫn đòi gọi tool sau vòng cuối): trả câu dự phòng thay vì để UI chờ mãi.
    if (!finalText.trim()) {
      finalText = messages.emptyReply;
      yield { content: deliveredText ? `\n\n${messages.emptyReply}` : messages.emptyReply };
    }
    outcome.output = finalText;
    outcome.finished = true;
    outcome.metadata = { ...outcome.metadata, rounds, tools: [...new Set(toolsUsed)] };
    persistTurn(finalText, toolsUsed, citations);
    yield done();
  }

  try {
    yield* turn();
  } catch (err) {
    outcome.error = err;
    throw err;
  } finally {
    // Đóng trace ở MỌI lối ra: hoàn tất, bị chặn, lỗi gateway, hoặc khách đóng chat giữa chừng.
    const aborted = Boolean(signal?.aborted) && !outcome.finished;
    try {
      trace.end({
        output: outcome.output,
        level: outcome.error ? 'ERROR' : aborted ? 'WARNING' : outcome.level || 'DEFAULT',
        statusMessage: outcome.error
          ? String(outcome.error.message || outcome.error).slice(0, 300)
          : aborted
            ? 'Khách hàng đã dừng hoặc đóng cuộc trò chuyện'
            : outcome.statusMessage,
        tags: outcome.tags,
        metadata: outcome.metadata,
      });
    } catch (err) {
      // Observability không bao giờ được làm hỏng lượt chat.
      console.warn(`[langfuse] Không đóng được trace: ${err.message}`);
    }
  }
}
