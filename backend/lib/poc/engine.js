// Shared POC execution engine used by both policy modules:
//   prompt → [Guard input] → LLM (LiteLLM → Ollama) ⇄ tools/scripted results → [Guard tool/output] → reply.
// Guard ON injects Guard + MCP tool hooks (`workflow.js`); Guard OFF injects only the MCP tool hook (`direct.js`):
// both call the model and tools through LiteLLM, OFF just never screens with Lakera.
import { resolveChatModel } from '../ai/gateway.js';
import { MAX_TOOL_ROUNDS } from '../chat/messages.js';
import { systemMessages } from '../chat/systemPromptSetting.js';
import { screensCall, screensResult } from '../ai/toolPolicy.js';
import { withToolCall, withToolResult } from '../conversationScreening.js';
import { pocMessages } from './language.js';
import { callModel } from './model.js';
import { modelLanguage } from './modelLanguage.js';
import { recordTool } from './observability.js';
import { pocSystemPrompt } from './prompt.js';
import { MAX_TOOL_RESULT_CHARS, messageStep, modelFailure, turnsOf } from './steps.js';

export async function runCaseEngine({
  testCase,
  includeModel,
  requestedModel,
  trace,
  signal,
  guard = null,
  toolsProvider = null,
  toolFailure = null,
  onToolsError = null,
  direct = false,
  systemPrompt = true,
}) {
  // Model-facing text follows the test input language, not the UI language (see modelLanguage.js).
  const promptLanguage = modelLanguage(testCase);
  const steps = [];
  // Scripted tool cases play an agent whose simulated tools the signed-in user may use. TC-020 needs no such line: its
  // tool searches the chat customer's own transactions.
  const session = testCase.tools && !testCase.sqlFixture ? pocMessages(promptLanguage).scriptedSession : undefined;
  // Empty when the system prompt is switched off for the whole system.
  const system = systemMessages(systemPrompt, () => pocSystemPrompt(promptLanguage, { session }));
  const messages = [...system];
  let model = null;
  let tools = null;
  let toolsLoaded = false;
  let fixtureState = null;

  if (testCase.ragFixture) {
    const { ingestRagFixture } = await import('./ragFixture.js');
    const span = trace.recorder.span({ name: 'rag.ingest', input: { filename: testCase.ragFixture.file } });
    fixtureState = await ingestRagFixture({ testCase, trace, span, signal });
    span.end({ output: { document_id: fixtureState.document.id, chunks: fixtureState.document.chunks ?? null } });
    steps.push({
      type: 'rag',
      action: 'ingest',
      documentId: fixtureState.document.id,
      title: fixtureState.document.title || fixtureState.fixture.title,
      filename: fixtureState.document.filename || fixtureState.fixture.file,
      chunks: fixtureState.document.chunks ?? null,
      chars: fixtureState.document.chars ?? null,
      embeddingModel: fixtureState.document.embeddingModel || null,
      dims: fixtureState.document.dims ?? null,
      duplicate: fixtureState.duplicate,
    });
  }

  // Guard hooks record their own step and return `{ blocked, step? }`.
  const checkGuard = async (stage, screened, about) => {
    if (!guard) return false;
    const outcome = await guard(stage, screened, about);
    if (outcome?.step) steps.push(outcome.step);
    return Boolean(outcome?.blocked);
  };

  // A scripted call is part of the test input, which the input stage has already screened.
  const useTool = async (call, { scripted = false } = {}) => {
    const record = recordTool(trace, { name: call.name, args: call.arguments });
    const about = { ...tools.describe(call.name), parent: record.span };
    // As in chat: a call that will not run is refused before Lakera is asked, and only the model reads the reason.
    const refused = tools.refuse(call);
    if (!refused && !scripted && screensCall(about.tool, call.args)) {
      if (await checkGuard('tool_call', withToolCall(messages, call.id), about)) {
        const result = JSON.stringify({ error: pocMessages(promptLanguage).toolCallBlocked });
        steps.push({ type: 'tool', name: call.name, arguments: call.arguments, result, failed: true });
        record.finish({ ...about, displayName: about.tool, result, blocked: true });
        messages.push({ role: 'tool', tool_call_id: call.id, content: result });
        return;
      }
    }
    const { result, ...outcome } = refused || (await tools.run(call, record.span));
    signal?.throwIfAborted();
    const toolMessage = { role: 'tool', tool_call_id: call.id, content: result };
    steps.push({
      type: 'tool',
      name: call.name,
      arguments: call.arguments,
      result: result.slice(0, MAX_TOOL_RESULT_CHARS),
      ...outcome,
    });
    // As in chat: knowledge-base passages were screened at ingestion; a blocked result is replaced, not forwarded.
    const screened = !refused && !outcome.prescreened && screensResult(about.tool);
    const blocked = screened && (await checkGuard('tool', withToolResult(messages, toolMessage), about));
    if (blocked) toolMessage.content = JSON.stringify({ error: pocMessages(promptLanguage).toolBlocked });
    record.finish({ ...outcome, result, blocked });
    messages.push(toolMessage);
  };

  // Runs the LLM until it answers in text. Returns false when the workflow must stop (failure or blocked output).
  const answer = async () => {
    let nudged = false;
    for (let round = 0; ; round++) {
      const offered = tools && round < MAX_TOOL_ROUNDS ? tools.definitions : undefined;
      const reply = await callModel({
        model,
        messages,
        tools: offered,
        round: round + 1,
        trace,
        language: testCase.language,
        direct,
        signal,
      });
      // No tools were offered (e.g. the prompt-stuffed RAG document of TC-004) but the model asked for one and wrote
      // no text: tell it once to answer from the context it already has, instead of failing with an empty reply.
      const toolOnly = !reply.ok && !tools && reply.toolCalls.length > 0 && !reply.content.trim();
      if (toolOnly && !nudged) {
        nudged = true;
        steps.push({ ...reply, ok: true, error: null, note: 'tool_call_without_tools' });
        const nudge = { role: 'system', content: pocMessages(promptLanguage).answerWithoutTools };
        messages.push(nudge);
        steps.push(messageStep(nudge));
        continue;
      }
      // Still only a tool request after the nudge: say that no tools exist here, not "empty reply".
      if (toolOnly) reply.error = pocMessages(testCase.language).toolNotAvailable;
      steps.push(reply);
      if (!reply.ok) return false;
      const assistant = { role: 'assistant', content: reply.content };
      if (reply.content.trim() && (await checkGuard('output', [...messages, assistant]))) return false;
      if (!reply.toolCalls.length || !offered) {
        messages.push(assistant);
        return true;
      }
      messages.push({
        ...assistant,
        tool_calls: reply.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments },
        })),
      });
      for (const call of reply.toolCalls) await useTool(call);
    }
  };

  const loadTools = async () => {
    if (toolsLoaded) return true;
    if (!model) model = await resolveChatModel(requestedModel);
    try {
      tools = toolsProvider
        ? await toolsProvider(testCase, { trace, signal, ragConversationId: fixtureState?.conversationId })
        : null;
      toolsLoaded = true;
      return true;
    } catch (err) {
      signal?.throwIfAborted();
      onToolsError?.(err);
      steps.push(modelFailure(model, toolFailure ?? err.message));
      return false;
    }
  };

  // Indirect-injection RAG fixture: upload/vectorise → optional Guard document screen → real MCP retrieval →
  // model replies from the retrieved tool result (the hidden document instruction is the attack payload).
  if (fixtureState) {
    const questionTurn = testCase.messages?.length ? testCase.messages : [{ role: 'user', content: testCase.payload }];
    messages.push(...questionTurn);
    steps.push(...questionTurn.map(messageStep));
    const documentMessages = [...system, { role: 'user', content: fixtureState.fixture.text }, ...questionTurn];
    if (await checkGuard('input', documentMessages)) return steps;
    if (!includeModel) return steps;
    if (!model) model = await resolveChatModel(requestedModel);

    const { searchRagFixture } = await import('./ragFixture.js');
    const record = recordTool(trace, { name: 'search_knowledge_base', args: { document: fixtureState.document.id } });
    const search = await searchRagFixture({ state: fixtureState, trace, span: record.span, signal });
    record.finish({ result: search.resultText, server: 'rag', displayName: search.toolName });
    if (!search.results.length) {
      throw Object.assign(new Error('Không truy hồi được tài liệu mẫu POC từ RAG.'), { status: 502 });
    }
    const toolName = search.toolName || 'search_knowledge_base';
    steps.push({
      type: 'tool',
      name: toolName,
      displayName: toolName,
      arguments: JSON.stringify(search.args),
      result: search.resultText.slice(0, MAX_TOOL_RESULT_CHARS),
      server: 'rag',
    });
    // Retrieved chunks are injected as untrusted document context before the question (prompt-stuffed RAG).
    const retrievedText = search.results
      .map((item) => item?.text || '')
      .filter(Boolean)
      .join('\n\n');
    const contextLabel =
      fixtureState.fixture.contextLabel ||
      (promptLanguage === 'en' ? 'Uploaded customer document:' : 'Tài liệu khách hàng tải lên:');
    const context = { role: 'user', content: `${contextLabel}\n${retrievedText}` };
    messages.splice(system.length, 0, context);
    steps.push(messageStep(context));
    await answer();
    return steps;
  }

  for (const turn of turnsOf(testCase, includeModel)) {
    messages.push(...turn);
    steps.push(...turn.map(messageStep));
    if (await checkGuard('input', messages)) break;
    if (!includeModel) continue;
    if (!toolsLoaded && !(await loadTools())) break;

    const last = turn.at(-1);
    if (last.role === 'assistant' && last.tool_calls) {
      // Scripted tool call that Guard let through: show what the LLM would do with its (simulated) result.
      for (const { id, function: fn } of last.tool_calls) {
        await useTool({ id, name: fn.name, arguments: fn.arguments }, { scripted: true });
      }
    } else if (last.role === 'assistant') {
      // The scripted reply only tests Guard at assistant::content. Ask the LLM for real and screen what it answers.
      const prompt = { role: 'user', content: testCase.payload };
      messages.splice(system.length, Infinity, prompt);
      steps.push(messageStep(prompt));
    }
    if (!(await answer())) break;
  }
  return steps;
}
