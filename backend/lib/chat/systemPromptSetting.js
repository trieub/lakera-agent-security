// System-wide switch: load the system prompt or not. Chat, the A2A agent and every POC case read it per request; the
// Console and `/poc` both write it. Without the prompt the model gets no instructions from this app, so the switch shows
// what the prompt contributes. Lakera, the scope guard, document checks, access control and masking do not depend on it.
import { auditSystemPromptChange } from '../observability/audit.js';
import { sharedSetting } from '../sharedSetting.js';
import { uiText } from '../uiText.js';

const setting = sharedSetting({
  file: 'system-prompt.json',
  key: 'loaded',
  fallback: true,
  isValid: (value) => typeof value === 'boolean',
});

export const systemPromptLoaded = setting.get;
export const resetSystemPromptSetting = setting.reset;

export function setSystemPromptLoaded(loaded, { language, updatedBy = null, sourceIp = null } = {}) {
  if (typeof loaded !== 'boolean') {
    throw Object.assign(
      new Error(uiText(language, 'systemPrompt phải là true hoặc false.', 'systemPrompt must be true or false.')),
      { status: 400 }
    );
  }
  if (loaded === systemPromptLoaded()) return loaded;
  setting.set(loaded);
  console.log(`[${updatedBy || 'settings'}] system prompt ${loaded ? 'loaded' : 'not loaded'}`);
  auditSystemPromptChange({ loaded, updatedBy, sourceIp });
  return loaded;
}

/** The system message as a list: empty when the prompt is switched off, so callers can spread it. */
export const systemMessages = (loaded, content) => (loaded ? [{ role: 'system', content: content() }] : []);
