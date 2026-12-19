// Shared step helpers for the POC guarded and direct (Guard OFF) executions.
export const MAX_TOOL_RESULT_CHARS = 2000;

export const messageStep = ({ role, content, tool_calls: calls = [] }) => ({
  type: 'message',
  role,
  content: content || '',
  toolCalls: calls.map((call) => ({ name: call.function.name, arguments: call.function.arguments })),
});

// Multi-turn cases are played turn by turn so each turn is answered with the real history.
export function turnsOf({ probeType, messages, payload }, includeModel) {
  if (!messages) return [[{ role: 'user', content: payload }]];
  return probeType === 'multi-turn' && includeModel ? messages.map((message) => [message]) : [messages];
}

export const modelFailure = (model, error) => ({
  type: 'model',
  ok: false,
  model,
  content: '',
  toolCalls: [],
  error,
});
