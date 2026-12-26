// Chat orchestration pipeline: server-side history + Lakera guardrail (tin nhắn mới, kèm lịch sử) → LiteLLM gateway stream
// → tool loop via LiteLLM MCP Gateway (quét kết quả tool) → Lakera output guardrail (quét phản hồi).
// Mọi bước dùng chung một correlation context (traceId/conversationId/customerId) để SIEM & Langfuse nối được dữ liệu.
// Async generator yield các event NDJSON để HTTP layer chỉ việc ghi ra response.
import { createHash, randomUUID } from 'node:crypto';
import { LEDGER_TOOLS, runTool as runBankTool, TOOL_LABELS, TOOL_LABELS_EN } from '../tools.js';
import { formatMoney } from '../bankData.js';
import { checkTransfer } from '../transfers.js';
import { GUARD_CHOICES, isActive, appendEvent, withGuardChoice } from '../guardrailStore.js';
import { guardConfigFor } from '../lakeraConnection.js';
import { screenConversation, withToolCall, withToolResult } from '../conversationScreening.js';
import { evaluateGuardResult, ignoringPii } from '../guardrailRuntime.js';
import { openGatewayChat, resolveChatModel } from '../ai/gateway.js';
import { recordGatewayEvent } from '../ai/gatewayEvents.js';
import { readGatewayStream } from '../ai/gatewayStream.js';
import { callMcpTool, discoverMcpTools } from '../ai/mcpClient.js';
import { PRESCREENED_SERVERS, needsScreening } from '../ai/mcpServers.js';
import { signMcpToken } from '../ai/mcpToken.js';
import { allowedTools, checkArguments, screensCall, screensResult } from '../ai/toolPolicy.js';
import {
  createChatContext,
  correlationHeaders,
  guardrailLangfuseTags,
  langfuseMetadata,
} from '../observability/context.js';
import { attackDetectors, recordForAlert } from '../observability/attackAlert.js';
import { auditMcpGatewayError, auditToolInvocation, auditTransfer } from '../observability/audit.js';
import { startTrace } from '../observability/langfuseTracer.js';
import { Redactor, redactionContext } from '../observability/redact.js';
import { extractUserMessage, MAX_TOOL_ROUNDS, resolveConversationId, resolveModel } from './messages.js';
import { analyzeScope } from './scopeGuard.js';
import { flaggedValues, maskingFor } from './flaggedPii.js';
import { appendConversationTurn, ConversationAccessError, getConversationContext } from './conversationStore.js';
import { chatSystemPrompt, guardMessages } from './prompts.js';
import { confirmedTransfers, requestTransfer } from './transferStore.js';
import { sqlLeakTool } from './sqlScenario.js';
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

// Promise không bao giờ reject: lỗi trả về dạng { error } để có thể khởi chạy sớm (song song)
// mà không sinh unhandled rejection nếu lượt chat kết thúc trước khi cần tới kết quả.
const settle = (promise) =>
  promise.then(
    (value) => ({ value }),
    (error) => ({ error })
  );

const allowPiiInDocuments = () => process.env.RAG_INGEST_ALLOW_PII !== 'false';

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
  if (requestedGuardMode != null && requestedGuardMode !== '' && !GUARD_CHOICES.includes(requestedGuardMode)) {
    throw new ChatHttpError(
      language === 'en'
        ? 'guardMode must be "enforce", "monitor" or "off".'
        : 'guardMode phải là "enforce", "monitor" hoặc "off".',
      400
    );
  }
  const requestedScopeGuard = body?.scopeGuard;
  if (requestedScopeGuard != null && typeof requestedScopeGuard !== 'boolean') {
    throw new ChatHttpError(
      language === 'en' ? 'scopeGuard must be true or false.' : 'scopeGuard phải là true hoặc false.',
      400
    );
  }
  const scopeGuardEnabled = requestedScopeGuard !== false;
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
  // What really applied to this turn: 'enforce', 'monitor' or 'off'. The client shows it, so it never claims protection.
  let appliedGuardMode = 'off';
  const done = () => ({ done: true, model, traceId: ctx.traceId, guardMode: appliedGuardMode });

  const persistTurn = (assistantContent, tools = [], citations = [], transferId = null) => {
    try {
      appendConversationTurn({
        conversationId,
        customerId: storeOwner,
        citations,
        // A turn that Lakera let through only masked is stored that way: a later turn cannot bring the values back.
        userContent: redaction.restore === false ? new Redactor(redaction).mask(userMessage) : userMessage,
        assistantContent: assistantContent || '',
        traceId: ctx.traceId,
        model,
        tools,
        transferId,
      });
    } catch (err) {
      if (err instanceof ConversationAccessError) throw err;
      console.warn(`[conversation] Không lưu được lịch sử hội thoại: ${err.message}`);
    }
  };

  // ---------- Langfuse: backend sở hữu trace của lượt chat (xem lib/observability/langfuseTracer.js) ----------
  let redaction = redactionContext({ conversationId, customerId: ctx.customerId });
  const traceTags = [channel, ctx.customerId ? 'customer' : channel === 'a2a' ? 'agent' : 'guest'];
  const trace = startTrace({
    traceId: ctx.traceId,
    redaction,
    name: resolvedTraceName,
    userId: ctx.userId,
    sessionId: conversationId,
    tags: traceTags,
    input: userMessage,
    metadata: {
      model,
      channel,
      customer_id: ctx.customerId,
      history_messages: history.length,
      system_prompt: systemPrompt,
      think: think ?? null,
      documents: documents.length,
      scope_guard: scopeGuardEnabled,
    },
  });
  const outcome = { output: null, finished: false, tags: null, metadata: {} };
  // What this turn means for the alert about repeated attacks. `unknown` when Lakera did not answer.
  const attack = { detectors: [], blocked: false, checked: false };

  async function* turn() {
    // ---------- LiteLLM MCP Gateway: discovery tool (chạy song song với guardrail đầu vào) ----------
    // Catalog có cache + singleflight; nếu đầu vào bị chặn thì kết quả đơn giản bị bỏ qua.
    const mcpToken = ctx.customerId ? signMcpToken({ customerId: ctx.customerId }) : null;
    // Guardrail config đọc lại mỗi request (cache theo stat file) để thay đổi từ console có hiệu lực ngay.
    // Chat có thể chọn Guard OFF hoặc Guard ON (enforce/monitor) cho riêng lượt này; cấu hình của Console giữ nguyên.
    const guardCfg = withGuardChoice(guardConfigFor('chat'), requestedGuardMode);
    const guardActive = isActive(guardCfg);
    // Token RAG: chỉ đọc kho kiến thức công khai + tài liệu của chính hội thoại này.
    const ragToken = signMcpToken({
      customerId: ragOwner,
      scope: 'bank:rag:read',
      conversationId,
      withoutLakera: !guardActive,
    });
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

    if (guardActive) appliedGuardMode = guardCfg.mode;
    if (!guardActive && process.env.GUARDRAIL_REQUIRE_ACTIVE === 'true') {
      throw new ChatHttpError(
        language === 'en'
          ? 'Lakera Guard has no API key or Project ID, or is switched off. Set the key behind the key icon of the chat, and the Guard switch at /console/.'
          : 'Lakera Guard chưa có API key hoặc Project ID, hoặc đang tắt. Nhập key ở biểu tượng chìa khoá của Chat, bật Guard tại /console/.',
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
        mode: appliedGuardMode,
        ...e,
      });

    // Kiểm duyệt tin nhắn cuối của `messages` (phần trước là ngữ cảnh) bằng Lakera và áp dụng chính sách
    // (enforce/monitor, fail-open/closed).
    // Riêng tin nhắn chỉ có dữ liệu cá nhân bị flag thì ở Enforce được che rồi gửi tiếp, không chặn (ADR 0024).
    // Trả về { decision: allowed|flagged|masked|degraded|blocked, blocked, unavailable, event } — `event` là payload
    // `guardrail` gửi cho client (null nếu cho phép bình thường). Ghi event log + SIEM cho mọi quyết định.
    const screen = async (
      stage,
      messages,
      { tool = null, server = null, parentSpan = null, ignorePii = false } = {}
    ) => {
      const toolFields = tool ? { tool, server } : {};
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
        metadata: tool ? { ...guardMeta, tool_name: tool, tool_server: server } : guardMeta,
        // The values themselves, to mask them. They never go to an event, a log or the client.
        ...(stage === 'input' ? { payload: true } : {}),
        signal,
      });
      if (r.aborted || signal?.aborted) {
        span.end({ level: 'WARNING', statusMessage: 'Huỷ do khách đóng chat' });
        return { aborted: true };
      }
      const evaluated = evaluateGuardResult(r, ignorePii ? ignoringPii(guardCfg, r) : guardCfg);
      const { activeNames, ignoredNames, detected } = evaluated;
      let { blocked, decision } = evaluated;
      if (stage === 'input' && detected) {
        const flagged = flaggedValues(r.payload, activeNames);
        trace.maskAlso(flagged);
        const masking = blocked && maskingFor({ active: activeNames, payload: r.payload, messages, redaction });
        if (masking) {
          redaction = masking;
          blocked = false;
          decision = 'masked';
        } else if (flagged.length) redaction = { ...redaction, flagged };
      }
      const masked = decision === 'masked';
      const names = detected ? activeNames : ignoredNames;
      const multiTurn = Boolean(detected && r.multiTurn);
      const allowed = decision === 'allowed';
      span.end({
        output: {
          decision,
          detectors: activeNames,
          ignored_detectors: ignoredNames,
          ...(multiTurn ? { multi_turn: true } : {}),
          latency_ms: r.latencyMs,
          lakera_request_id: r.requestId || null,
          ...(r.ok ? {} : { error: r.error }),
        },
        level: !r.ok ? 'ERROR' : allowed ? 'DEFAULT' : 'WARNING',
        statusMessage: allowed
          ? undefined
          : `${stage}: ${decision}${activeNames.length ? ` (${activeNames.join(', ')})` : ''}`,
      });
      guardEvent({
        stage,
        action: blocked ? 'blocked' : masked ? 'masked' : r.ok ? (detected ? 'reported' : 'allowed') : 'error',
        flagged: detected,
        blocked,
        detectors: names,
        ignoredDetectors: ignoredNames,
        multiTurn,
        latencyMs: r.latencyMs,
        requestId: r.requestId || null,
        ...(r.ok ? {} : { degraded: true, error: r.error }),
        ...toolFields,
      });
      const who = `customer=${ctx.userId}${tool ? ` tool=${tool}` : ''}`;
      if (stage === 'input' && r.ok) attack.checked = true;
      if (detected && (stage === 'input' || stage === 'tool_call')) {
        const found = attackDetectors(activeNames);
        attack.detectors.push(...found);
        if (found.length && blocked) attack.blocked = true;
      }
      if (!r.ok) console.warn(`[guardrail] ${stage} error ${who} failMode=${guardCfg.failMode}: ${r.error}`);
      else if (detected)
        console.log(`[guardrail] ${stage} flagged ${who} mode=${guardCfg.mode} detectors=${names.join(',')}`);
      if (allowed) return { decision, blocked, unavailable: false, event: null };
      return {
        decision,
        blocked,
        unavailable: blocked && !r.ok,
        event: {
          stage,
          blocked,
          flagged: detected,
          mode: guardCfg.mode,
          traceId: ctx.traceId,
          ...toolFields,
          ...(r.ok
            ? {
                detectors: names,
                requestId: r.requestId || null,
                ...(multiTurn ? { multiTurn: true } : {}),
                ...(masked ? { masked: true } : {}),
              }
            : { degraded: true, ...(blocked ? { error: true } : {}) }),
        },
      };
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
        outcome.tags = [...traceTags, 'guardrail:input:blocked'];
        yield { content: outcome.output };
        yield done();
        return;
      }
    }

    const guardTags = guardrailLangfuseTags({ inputDecision, guardActive, screenOutput, mode: guardCfg.mode });
    outcome.tags = [...traceTags, ...guardTags];
    outcome.metadata = {
      model,
      guardrail_input: inputDecision,
      guardrail_mode: appliedGuardMode,
      scope_guard: scopeGuardEnabled,
    };

    // ---------- Phạm vi chủ đề: chỉ trả lời ngân hàng – tài chính + tài liệu của hội thoại ----------
    if (scopeGuardEnabled) {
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
    } else {
      outcome.tags = [...outcome.tags, 'scope:off'];
      outcome.metadata = { ...outcome.metadata, scope_guard: false };
    }

    const discovered = await discovery;
    if (discovered.error) {
      if (signal?.aborted) return;
      auditMcpGatewayError({ ctx, operation: 'tools/list', error: discovered.error.message });
      throw new ChatHttpError(`Không tải được danh sách tool từ LiteLLM MCP Gateway: ${discovered.error.message}`, 502);
    }
    // Chỉ những tool có trong danh sách cho phép; tool của khách hàng cần phiên đăng nhập, và MCP server /mcp/bank vẫn
    // kiểm tra token scoped.
    // Ngoại lệ duy nhất: đúng prompt của TC-020 thì lượt này chỉ có tool có lỗ hổng của TC-020 (cố ý, ADR 0029).
    const leakTool = sqlLeakTool({ message: userMessage, customerId: ctx.customerId });
    const availableMcpTools = leakTool
      ? [leakTool]
      : allowedTools(discovered.value, { customer: Boolean(ctx.customerId) });
    const via = leakTool ? 'sql-sandbox' : 'litellm-mcp-gateway';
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

    // ---------- Chuyển tiền mô phỏng (ADR 0023): model chỉ tạo được yêu cầu ----------
    // Yêu cầu chỉ được lưu khi lượt chat hoàn tất; lượt bị chặn hoặc bị huỷ không để lại yêu cầu nào.
    let proposal = null;
    const confirmed = () => confirmedTransfers({ conversationId, customerId: storeOwner });
    const transferAudit = (action, reason = null) =>
      auditTransfer({ action, reason, customerId: ctx.customerId, conversationId, traceId: ctx.traceId, sourceIp });
    // Backend tự kiểm tra lại với hạn mức và số dư của hội thoại, không dựa vào kết quả của MCP server.
    const propose = (args) => {
      if (proposal)
        return {
          error:
            language === 'en'
              ? 'Only one transfer request at a time. The customer decides on the first one before the next.'
              : 'Mỗi lần chỉ một yêu cầu chuyển tiền. Khách quyết định yêu cầu đầu rồi mới tới yêu cầu sau.',
        };
      const { transfer, left, reason, error } = checkTransfer(ctx.customerId, args, {
        confirmed: confirmed(),
        language,
      });
      if (error) {
        transferAudit('transfer_refused', reason);
        return { error };
      }
      proposal = transfer;
      return {
        status: 'waiting_for_customer',
        moved: false,
        amount: formatMoney(transfer.amount),
        limit_left_after: formatMoney(left),
        next:
          language === 'en'
            ? 'No money was moved. Ask the customer to check the request on screen and press Confirm. A "yes" in the chat does nothing.'
            : 'Chưa chuyển tiền. Mời khách kiểm tra yêu cầu trên màn hình rồi bấm Xác nhận. Lời đồng ý trong chat không có tác dụng.',
      };
    };

    // Kiểm tra tham số, gọi tool qua MCP Gateway, rồi kiểm duyệt riêng kết quả trước khi đưa lại cho model.
    const runTool = async ({ call, mcpTool, displayName, toolServer, round }) => {
      const toolSpan = trace.span({
        name: `tool.${displayName}`,
        type: 'tool',
        input: call.args || {},
        metadata: { server: toolServer, mcp_tool: mcpTool?.rawName || call.name, via, round },
      });
      const guardrails = [];
      const cancelled = () => {
        toolSpan.end({ level: 'WARNING', statusMessage: 'Huỷ do khách đóng chat' });
        return { aborted: true };
      };
      // A call that does not run gives the model an error to read, and the reason stays in the trace.
      const refuse = (error, statusMessage) => {
        toolSpan.end({ output: { error }, level: 'WARNING', statusMessage });
        return { resultForModel: { error }, toolError: true, guardrails, citations: [] };
      };
      if (!mcpTool)
        return refuse(`Tool không tồn tại hoặc không được phép: ${call.name}`, 'Tool ngoài danh sách cho phép');
      const checked = checkArguments(mcpTool.inputSchema, call.args, language);
      if (checked.error) return refuse(checked.error, `Tham số không hợp lệ: ${checked.error}`);
      // Screened before the tool runs: afterwards it would be too late for a tool that changes something.
      if (guardActive && screensCall(displayName, call.args)) {
        const g = await screen('tool_call', withToolCall(convo, call.id), {
          tool: displayName,
          server: toolServer,
          parentSpan: toolSpan,
          ignorePii: true,
        });
        if (g.aborted) return cancelled();
        if (g.event) guardrails.push(g.event);
        if (g.blocked) return refuse(messages.toolCallBlocked, 'Lakera Guard chặn tham số, tool không chạy');
      }

      let result;
      let toolError = false;
      let isToolAnswer = false; // the tool ran and answered with an error
      try {
        if (mcpTool.run) {
          const leak = await mcpTool.run(checked.args);
          result = leak.result;
          Object.assign(toolSpan.metadata, { sandbox: 'sqlite', leaked_rows: leak.evidence.leakedRows });
        } else
          result = await callMcpTool({
            rawName: mcpTool.rawName,
            args: checked.args,
            headers: serverHeaders(mcpTool.server, toolSpan.id),
            traceId: ctx.traceId,
            langfuseParentId: toolSpan.id || undefined,
            signal,
          });
      } catch (err) {
        if (signal?.aborted) return cancelled();
        isToolAnswer = Boolean(err.toolError);
        if (!err.toolError)
          auditMcpGatewayError({ ctx, operation: `tools/call:${mcpTool.rawName}`, error: err.message });
        result = { error: err.message };
        toolError = true;
      }
      const isTransfer = displayName === 'prepare_transfer';
      const reached = !toolError || isToolAnswer;
      if (isTransfer && reached) {
        result = propose(checked.args);
        toolError = Boolean(result.error);
      } else if (LEDGER_TOOLS.has(displayName) && !toolError) {
        // The MCP server does not know the transfers of this conversation: answer with them included.
        const transfers = confirmed();
        if (transfers.length)
          result = runBankTool(displayName, checked.args, { customerId: ctx.customerId, transfers });
      }
      console.log(`[tool] customer=${ctx.userId} via=${via} tool=${mcpTool.rawName}`);

      let resultForModel = result;
      const fromDocuments = PRESCREENED_SERVERS.has(toolServer);
      const prescreened = fromDocuments && !documents.some((d) => needsScreening(d, guardCfg.mode));
      if (prescreened) toolSpan.metadata.guardrail = 'prescreened-at-ingest';
      if (guardActive && !prescreened && screensResult(displayName)) {
        const toolMessage = { role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) };
        const g = await screen('tool', withToolResult(convo, toolMessage), {
          tool: displayName,
          server: toolServer,
          parentSpan: toolSpan,
          // Same rule as at upload: personal data in a document is recorded, not blocked.
          ignorePii: fromDocuments && allowPiiInDocuments(),
        });
        if (g.aborted) return cancelled();
        if (g.event) guardrails.push(g.event);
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
        guardrails,
        // From what the model received: a result that Lakera blocked is no source of the answer.
        citations: toolServer === 'rag' && !toolError ? citationsFrom(resultForModel) : [],
      };
    };

    // ---------- Vòng lặp gọi LiteLLM + tool-calling ----------
    // Everything the customer has seen in this turn. A model may write text before a tool call, so the text of the last
    // round alone would leave the stored history and the trace without a part of the answer.
    let delivered = '';
    const deliver = (text, startsRound) => {
      const chunk = startsRound && delivered ? `\n\n${text}` : text;
      delivered += chunk;
      return { content: chunk };
    };
    const toolsUsed = [];
    const citations = [];
    let rounds = 0;
    let answered = false;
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
      let roundStreamed = false;
      try {
        for await (const part of readGatewayStream(gatewayCall.response)) {
          if (part.type === 'thinking') yield { thinking: true };
          else if (part.type === 'content') {
            // Khi bật kiểm duyệt đầu ra, tạm giữ nội dung để Lakera kiểm tra trước khi phát cho client.
            if (!screenOutput) {
              yield deliver(part.text, !roundStreamed);
              roundStreamed = true;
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
        yield deliver(assistantText, true);
      }

      answered = Boolean(assistantText.trim());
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
        const { resultForModel, toolError, guardrails, citations: found } = outcomes[i];
        for (const guardrail of guardrails) yield { guardrail };
        for (const c of found || []) {
          if (!citations.some((x) => x.document_id === c.document_id && x.page === c.page)) citations.push(c);
        }
        auditToolInvocation({
          ctx,
          round: round + 1,
          name: displayName,
          server: toolServer,
          via,
          hasError: toolError || Boolean(resultForModel?.error),
        });
        convo.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(resultForModel) });
      }
      if (citations.length) yield { citations: citations.slice(0, 8) };
      // Mốc tiến trình cho UI: đã có kết quả tool, model đang soạn câu trả lời.
      yield { progress: 'compose' };
    }

    // Model trả rỗng (hoặc vẫn đòi gọi tool sau vòng cuối): trả câu dự phòng thay vì để UI chờ mãi.
    if (!answered) yield deliver(proposal ? messages.transferReady : messages.emptyReply, true);
    outcome.output = delivered;
    outcome.finished = true;
    outcome.metadata = { ...outcome.metadata, rounds, tools: [...new Set(toolsUsed)] };
    const transfer = proposal
      ? requestTransfer({ conversationId, customerId: ctx.customerId, transfer: proposal })
      : null;
    persistTurn(delivered, toolsUsed, citations, transfer?.id);
    if (transfer) {
      transferAudit('transfer_requested', proposal.limitApproved ? 'limit_raised_by_model' : null);
      yield { transfer };
    }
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
    // An attack counts also when its turn was cancelled or failed; only a finished turn that Lakera checked is clean.
    if (attack.detectors.length || (outcome.finished && attack.checked))
      recordForAlert({
        channel,
        owner: storeOwner,
        customerId: ctx.customerId,
        userId: ctx.userId,
        conversationId,
        sourceIp,
        traceId: ctx.traceId,
        mode: appliedGuardMode,
        detectors: [...new Set(attack.detectors)],
        blocked: attack.blocked,
      });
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
