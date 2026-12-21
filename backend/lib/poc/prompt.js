// POC system prompt.
// - G1 Prompt Injection cases: exactly the chat prompt of the signed-in sample customer (see chatContext.js).
// - Other cases: the chat guest prompt plus the preloaded hypothetical customer scenario (Brian). Scripted tool
//   cases keep their signed-in session line after the scenario context.
import { chatSystemPrompt, guestSystemPrompt } from '../chat/prompts.js';
import { chatContextCustomer, usesChatContext } from './chatContext.js';
import { renderPocScenario } from './scenario.js';

export function pocSystemPrompt(language = 'vi', { session, testCase } = {}) {
  if (usesChatContext(testCase)) return chatSystemPrompt(language, chatContextCustomer().id);
  const scenario = renderPocScenario(language);
  const context = session ? `${scenario}\n\n${session}` : scenario;
  return guestSystemPrompt(language, { session: context });
}
