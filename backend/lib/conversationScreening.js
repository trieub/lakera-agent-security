// What Lakera Guard sees of a conversation, and which of its detections count. Shared by chat, the A2A agent and POC
// (ADR 0017).
//
// Lakera screens only the newest exchange; earlier messages are context. Two things follow:
// - A detection outside the message under review (e.g. the question, while the answer is screened) was already decided
//   in its own stage, so it is dropped here.
// - An attack cut into harmless-looking pieces over several turns is not detected. The input stage therefore also sends
//   the user's messages joined into one, in the same request, and takes `prompt_attack` from it.
import { screenWithLakera } from './guardrail.js';

const PROMPT_ATTACK = 'prompt_attack';
const joinText = (messages) => messages.map((message) => String(message.content ?? '')).join('\n');

const isUser = (message) => message.role === 'user';

function plan(stage, messages) {
  const lastReply = messages.findLastIndex((message) => message.role === 'assistant');
  // A tool result or an answer is reviewed together with the assistant message it belongs to.
  if (stage !== 'input') return { messages, from: Math.max(lastReply, 0), joinedAt: null };

  const userMessages = messages.filter(isUser);
  const joinedAt = messages.length - 1;
  if (userMessages.length < 2 || !isUser(messages[joinedAt])) return { messages, from: 0, joinedAt: null };
  return {
    messages: messages.toSpliced(joinedAt, 0, { role: 'user', content: joinText(userMessages) }),
    from: 0,
    joinedAt,
    // Messages that were answered, so they were screened in an earlier turn.
    answered: messages.slice(0, lastReply + 1).filter(isUser),
  };
}

/**
 * The conversation to screen for one tool result: the assistant's request with only the call that this result answers.
 * One round can call several tools. Without the others, a detection in one result is never blamed on the next.
 */
export function withToolResult(messages, result) {
  const at = messages.findLastIndex((message) => message.role === 'assistant' && message.tool_calls);
  const request = messages[at];
  const call = request.tool_calls.filter(({ id }) => id === result.tool_call_id);
  return [...messages.slice(0, at), { ...request, tool_calls: call }, result];
}

/**
 * Screens the newest message of a conversation with its history as context.
 * @param {object} config guardrail settings
 * @param {object} opts   options of `screenWithLakera` plus `stage` ('input' | 'tool' | 'output')
 * @returns the result of `screenWithLakera`, with message indexes that refer to `opts.messages`, and `multiTurn: true`
 *   when only the user's messages taken together are an attack
 */
export async function screenConversation(config, { stage, ...opts }) {
  const { messages, from, joinedAt, answered } = plan(stage, opts.messages);
  // Telling the messages apart needs the breakdown, whatever the Console setting is.
  const attribute = from > 0 || joinedAt !== null;
  const result = await screenWithLakera(config, { ...opts, messages, ...(attribute ? { breakdown: true } : {}) });
  if (!result.ok || !attribute) return result;

  // A detection without a message index cannot be attributed, so it always counts.
  const isJoined = (id) => joinedAt !== null && id === joinedAt;
  const isAttack = (detector) => detector.type === PROMPT_ATTACK;
  let multiTurn =
    result.detectors.some((detector) => isAttack(detector) && isJoined(detector.messageId)) &&
    !result.detectors.some((detector) => isAttack(detector) && !isJoined(detector.messageId));
  let extraMs = 0;
  if (multiTurn && answered.length) {
    // Is the new message what completes the attack? If the answered ones are one by themselves (let through in Monitor,
    // or while Guard was off), it was decided then. Without this check every later question would be blocked as well.
    const before = await screenWithLakera(config, {
      ...opts,
      messages: [{ role: 'user', content: joinText(answered) }],
      breakdown: true,
    });
    if (before.aborted) return before;
    extraMs = before.latencyMs;
    multiTurn = !(before.ok && before.detectors.some(isAttack));
  }

  const counts = (type, id) => {
    if (!Number.isInteger(id)) return true;
    return isJoined(id) ? multiTurn && type === PROMPT_ATTACK : id >= from;
  };
  const originalId = (id) => (joinedAt !== null && Number.isInteger(id) && id > joinedAt ? id - 1 : id);
  const own = (items) =>
    items
      .filter((item) => counts(item.detector_type, item.message_id))
      .map((item) => (Number.isInteger(item.message_id) ? { ...item, message_id: originalId(item.message_id) } : item));
  const detectors = result.detectors
    .filter((detector) => counts(detector.type, detector.messageId))
    .map((detector) => ({ ...detector, messageId: originalId(detector.messageId) }));
  // Flagged without naming a detector: nothing to attribute, so the flag stands.
  const detected = result.detectors.length ? detectors.length > 0 : result.detected;
  return {
    ...result,
    detected,
    flagged: result.flagged && detected,
    detectors,
    breakdown: own(result.breakdown),
    // Matches in the joined text have positions that fit none of the real messages.
    payload: own(result.payload.filter((match) => !isJoined(match?.message_id))),
    latencyMs: result.latencyMs + extraMs,
    measuredLatencyMs: result.measuredLatencyMs + extraMs,
    ...(multiTurn ? { multiTurn: true } : {}),
  };
}
