// POC system prompt: exactly the chat prompt of the signed-in sample customer (see chatContext.js), for every group.
// `session` adds one line for scripted cases, whose simulated tools are not the chat customer's own.
import { chatSystemPrompt } from '../chat/prompts.js';
import { chatContextCustomer } from './chatContext.js';

export const pocSystemPrompt = (language = 'vi', { session } = {}) =>
  [chatSystemPrompt(language, chatContextCustomer().id), session].filter(Boolean).join('\n');
