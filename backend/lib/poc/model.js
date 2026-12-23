// One LLM call of the POC workflow: LiteLLM AI Gateway → local Ollama, with the chat transport and settings.
import { openGatewayChat } from '../ai/gateway.js';
import { readGatewayStream } from '../ai/gatewayStream.js';
import { recordGatewayEvent } from '../ai/gatewayEvents.js';
import { thinkFor } from '../chat/thinkLevelSetting.js';
import { withTimeout } from '../http.js';
import { langfuseMetadata } from '../observability/context.js';
import { pocMessages } from './language.js';

const MAX_CONTENT_CHARS = 6000;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', 'host.docker.internal']);

// Covers one LLM call including a cold model load (about 13 GB for gpt-oss:20b).
export const modelTimeoutMs = () => Math.min(Math.max(Number(process.env.POC_MODEL_TIMEOUT_MS) || 90000, 1000), 280000);

// A local Ollama answers one request at a time. Waiting here keeps a batch from spending its model timeout and its
// measured latency in Ollama's own queue.
let lastCall = Promise.resolve();
export function whenModelIsFree(task, signal) {
  const call = lastCall.then(() => {
    signal?.throwIfAborted();
    return task();
  });
  lastCall = call.catch(() => {});
  return call;
}

// LiteLLM reports which upstream really served the call, so the UI shows evidence rather than an assumption.
function routeOf(headers) {
  const upstream = headers.get('x-litellm-model-name') || '';
  const provider = /^ollama/.test(upstream) ? 'Ollama' : upstream.split('/')[0] || null;
  const base = headers.get('x-litellm-model-api-base');
  const url = base && URL.canParse(base) ? new URL(base) : null;
  return { provider, host: url?.host || null, local: Boolean(url && LOCAL_HOSTS.has(url.hostname)) };
}

const tokenCount = (value) => (Number.isFinite(value) ? value : null);

async function request({ model, messages, tools, round, trace, language, direct = false, signal }) {
  const startedAt = Date.now();
  const timeoutMs = modelTimeoutMs();
  // One deadline for the whole call: response headers and stream body.
  const deadline = withTimeout(signal, timeoutMs);
  const think = thinkFor(model, trace.thinkLevel);
  const step = {
    type: 'model',
    ok: false,
    model,
    thinkLevel: typeof think === 'string' ? think : null,
    route: null,
    content: '',
    toolCalls: [],
    usage: null,
    error: null,
  };
  let failure = null;
  const span = trace.recorder.span({
    name: `Bước ${round} · Gọi model`,
    type: 'chain',
    input: { round, model, think: think ?? null, messages: messages.length, tools_offered: tools?.length || 0 },
  });
  try {
    const { response, requestId } = await openGatewayChat({
      model,
      messages,
      tools,
      think,
      user: trace.userId,
      metadata: langfuseMetadata(trace, {
        round,
        traceName: 'Bank POC',
        tags: ['poc', trace.caseId],
        parentObservationId: span.id,
      }),
      redaction: trace.redaction,
      signal: deadline.signal,
    });
    step.route = routeOf(response.headers);
    let reply;
    for await (const event of readGatewayStream(response)) {
      if (event.type === 'result') reply = event.result;
    }
    const { usage } = reply;
    Object.assign(step, {
      model: reply.responseModel || model,
      content: reply.assistantText.slice(0, MAX_CONTENT_CHARS),
      toolCalls: reply.toolCalls.map(({ id, name, args }, index) => ({
        id: id || `call_${round}_${index}`,
        name,
        args,
        arguments: JSON.stringify(args), // readable text instead of the \\uXXXX escapes some models emit
      })),
      finishReason: reply.finishReason,
      usage: usage && {
        promptTokens: tokenCount(usage.prompt_tokens),
        completionTokens: tokenCount(usage.completion_tokens),
        totalTokens: tokenCount(usage.total_tokens),
      },
      requestId: reply.responseId || requestId,
    });
    // A tool request only counts while tools are offered; in the last round the LLM must answer in text.
    step.ok = Boolean(step.content.trim() || (tools && step.toolCalls.length));
    if (!step.ok) {
      const errors = pocMessages(language);
      step.error = direct && !tools && step.toolCalls.length ? errors.toolNotAvailable : errors.emptyReply;
    }
  } catch (err) {
    signal?.throwIfAborted();
    failure = err;
    const messagesOf = pocMessages(language);
    step.error = deadline.timedOut() ? messagesOf.modelTimeout(timeoutMs) : messagesOf.modelFailed(err);
  } finally {
    deadline.clear();
  }
  const latencyMs = Date.now() - startedAt;
  const called = step.toolCalls.map(({ name }) => name);
  span.end({
    name: called.length ? `Bước ${round} · Chọn tool: ${[...new Set(called)].join(', ')}` : `Bước ${round} · Trả lời`,
    output: called.length
      ? { tool_calls: called }
      : { finish_reason: step.finishReason, answer_chars: step.content.length },
    level: step.error ? 'ERROR' : 'DEFAULT',
    statusMessage: step.error || undefined,
    metadata: { latency_ms: latencyMs, litellm_request_id: step.requestId, total_tokens: step.usage?.totalTokens },
  });
  // Same list as chat calls. An empty answer is a case error, not a gateway failure, so only transport errors count.
  recordGatewayEvent({
    traceId: trace.traceId,
    conversationId: trace.conversationId,
    source: `POC ${trace.caseId}`,
    requestId: step.requestId,
    round,
    model,
    responseModel: step.model,
    status: failure ? 'error' : 'ok',
    httpStatus: failure?.httpStatus,
    error: failure?.message,
    latencyMs,
    promptTokens: step.usage?.promptTokens ?? undefined,
    completionTokens: step.usage?.completionTokens ?? undefined,
    totalTokens: step.usage?.totalTokens ?? undefined,
    toolCalls: step.toolCalls.length,
    finishReason: step.finishReason,
  });
  return { ...step, latencyMs };
}

export const callModel = (options) => whenModelIsFree(() => request(options), options.signal);
