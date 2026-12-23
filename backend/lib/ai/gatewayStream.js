// Parser SSE OpenAI-compatible trả về từ LiteLLM, có idle timeout và giới hạn kích thước stream.
// Async generator: yield {type:'thinking'} / {type:'content', text} / cuối cùng {type:'result', result}.
function parseToolCalls(parts) {
  return [...parts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, c]) => {
      let args = null;
      try {
        args = JSON.parse(c.arguments);
      } catch {
        /* no arguments, or damaged JSON */
      }
      // The next round sends `rawArgs` back to the gateway, so it must be the JSON object the tool was called with.
      const valid = args !== null && typeof args === 'object' && !Array.isArray(args);
      return { id: c.id || null, name: c.name, args: valid ? args : {}, rawArgs: valid ? c.arguments : '{}' };
    })
    .filter((c) => c.name);
}

const defaultLimits = () => ({
  idleTimeoutMs: Number(process.env.AI_GATEWAY_STREAM_IDLE_TIMEOUT_MS) || 60_000,
  maxBytes: Number(process.env.AI_GATEWAY_MAX_STREAM_BYTES) || 2 * 1024 * 1024,
  maxContentChars: Number(process.env.AI_GATEWAY_MAX_OUTPUT_CHARS) || 100_000,
  maxToolCalls: Number(process.env.AI_GATEWAY_MAX_TOOL_CALLS) || 8,
});

export async function* readGatewayStream(response, options = {}) {
  const limits = { ...defaultLimits(), ...options };
  const toolCallParts = new Map();
  let assistantText = '';
  let responseId = null;
  let responseModel = null;
  let finishReason = null;
  let usage = null;
  let thinkingEmitted = false;
  const decoder = new TextDecoder();
  let buf = '';
  let bytes = 0;
  const body = response.body;
  if (!body) throw new Error('AI Gateway trả về stream rỗng.');
  const reader = body.getReader();

  const readChunk = async () => {
    if (!(limits.idleTimeoutMs > 0)) return reader.read();
    let timer;
    try {
      return await Promise.race([
        reader.read(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(
              Object.assign(new Error(`AI Gateway không gửi thêm dữ liệu trong ${limits.idleTimeoutMs}ms.`), {
                code: 'ETIMEDOUT',
              })
            );
          }, limits.idleTimeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };

  const handleData = (payload) => {
    if (!payload || payload === '[DONE]') return { thinking: false, content: null };
    let obj;
    try {
      obj = JSON.parse(payload);
    } catch {
      return { thinking: false, content: null };
    }
    if (obj.error) {
      const detail = typeof obj.error === 'string' ? obj.error : obj.error.message || JSON.stringify(obj.error);
      throw new Error(detail);
    }
    if (obj.id) responseId = obj.id;
    if (obj.model) responseModel = obj.model;
    if (obj.usage) usage = obj.usage;
    const choice = Array.isArray(obj.choices) ? obj.choices[0] : null;
    if (!choice) return { thinking: false, content: null };
    if (choice.finish_reason) finishReason = choice.finish_reason;
    const delta = choice.delta || choice.message || {};
    const hasThinking = Boolean(delta.reasoning_content || delta.reasoning);
    if (Array.isArray(delta.tool_calls)) {
      for (const part of delta.tool_calls) {
        const idx = Number.isInteger(part.index) ? part.index : 0;
        if (!toolCallParts.has(idx) && toolCallParts.size >= limits.maxToolCalls) {
          throw new Error(`Model yêu cầu quá nhiều tool calls (>${limits.maxToolCalls}).`);
        }
        let call = toolCallParts.get(idx);
        if (!call) {
          call = { id: '', name: '', arguments: '' };
          toolCallParts.set(idx, call);
        }
        if (part.id) call.id = part.id;
        if (part.function?.name) call.name = part.function.name;
        if (typeof part.function?.arguments === 'string') {
          if (call.arguments.length + part.function.arguments.length > 64 * 1024) {
            throw new Error('Tham số tool call quá lớn.');
          }
          call.arguments += part.function.arguments;
        }
      }
    }
    const content = typeof delta.content === 'string' && delta.content ? delta.content : null;
    if (content) {
      assistantText += content;
      if (assistantText.length > limits.maxContentChars) {
        throw new Error(`Phản hồi model quá dài (>${limits.maxContentChars} ký tự).`);
      }
    }
    return { thinking: hasThinking, content };
  };

  try {
    for (;;) {
      const { value, done } = await readChunk();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limits.maxBytes) throw new Error(`Stream AI Gateway quá lớn (>${limits.maxBytes} bytes).`);
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const { thinking, content } = handleData(line.slice(5).trim());
        if (thinking && !thinkingEmitted) {
          thinkingEmitted = true;
          yield { type: 'thinking' };
        }
        if (content) yield { type: 'content', text: content };
      }
    }
    const tail = (buf + decoder.decode()).trim();
    if (tail.startsWith('data:')) {
      const { thinking, content } = handleData(tail.slice(5).trim());
      if (thinking && !thinkingEmitted) {
        thinkingEmitted = true;
        yield { type: 'thinking' };
      }
      if (content) yield { type: 'content', text: content };
    }
  } catch (err) {
    await reader.cancel().catch(() => undefined);
    throw err;
  } finally {
    reader.releaseLock();
  }

  yield {
    type: 'result',
    result: {
      assistantText,
      toolCalls: parseToolCalls(toolCallParts),
      usage,
      finishReason,
      responseId,
      responseModel,
    },
  };
}
