// The model that answers when a request names none: Chat, the A2A agent (unless `AGENT_MODEL` is set) and POC.
// `OLLAMA_MODEL` is the value until someone chooses another one in the Console.
import { sharedSetting } from '../sharedSetting.js';

const MODEL_NAME_RE = /^[\w.\-:]{1,100}$/;

const setting = sharedSetting({
  file: 'default-model.json',
  key: 'model',
  fallback: null,
  isValid: (value) => typeof value === 'string' && MODEL_NAME_RE.test(value),
});

/** Name without the group of the gateway, e.g. `gpt-oss:20b`. */
export const defaultModel = () => setting.get() || process.env.OLLAMA_MODEL || 'gpt-oss:20b';
export const saveDefaultModel = setting.set;
export const resetDefaultModelSetting = setting.reset;
