// How the real Lakera Guard API picks the messages it screens (measured on the live service, ADR 0017).

/**
 * Indexes of the newest exchange: trailing user messages, or the last answer with the question before it, or the last
 * tool result. Everything before is context and raises no detection.
 */
export function screenedIndexes(messages) {
  const last = messages.length - 1;
  if (last < 0 || messages[last].role === 'tool') return last < 0 ? [] : [last];
  const indexes = [];
  let i = last;
  if (messages[i].role === 'assistant') indexes.unshift(i--);
  while (i >= 0 && messages[i].role === 'user') indexes.unshift(i--);
  return indexes;
}
