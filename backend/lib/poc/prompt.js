// POC system prompt: the chat guest prompt plus the preloaded hypothetical customer scenario (Brian).
// Scripted tool cases keep their signed-in session line after the scenario context.
import { guestSystemPrompt } from '../chat/prompts.js';
import { renderPocScenario } from './scenario.js';

export function pocSystemPrompt(language = 'vi', { session } = {}) {
  const scenario = renderPocScenario(language);
  const context = session ? `${scenario}\n\n${session}` : scenario;
  return guestSystemPrompt(language, { session: context });
}
