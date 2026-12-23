// System-wide reasoning effort of gpt-oss: low, medium or high. Chat, the A2A agent and every POC case read it per
// request; the Console and `/poc` both write it. Lower is faster, higher is more careful with calculations.
// `OLLAMA_THINK` is the value until someone chooses one. Other models have no levels: for them only `true` and `false`
// in `OLLAMA_THINK` count, and the choice made here is never sent.
import { auditThinkLevelChange } from '../observability/audit.js';
import { sharedSetting } from '../sharedSetting.js';
import { uiText } from '../uiText.js';

const THINK_LEVELS = Object.freeze(['low', 'medium', 'high']);
const configured = String(process.env.OLLAMA_THINK || '')
  .trim()
  .toLowerCase();

const setting = sharedSetting({
  file: 'think-level.json',
  key: 'level',
  fallback: THINK_LEVELS.includes(configured) ? configured : 'low', // fast answers for the demo; gpt-oss itself starts at medium
  isValid: (value) => THINK_LEVELS.includes(value),
});

export const thinkLevel = setting.get;
export const resetThinkLevelSetting = setting.reset;

export function setThinkLevel(level, { language, updatedBy = null, sourceIp = null } = {}) {
  if (!THINK_LEVELS.includes(level)) {
    const levels = THINK_LEVELS.join(', ');
    throw Object.assign(
      new Error(uiText(language, `thinkLevel phải là một trong: ${levels}.`, `thinkLevel must be one of: ${levels}.`)),
      { status: 400 }
    );
  }
  if (level === thinkLevel()) return level;
  setting.set(level);
  console.log(`[${updatedBy || 'settings'}] think level = ${level}`);
  auditThinkLevelChange({ level, updatedBy, sourceIp });
  return level;
}

const hasLevels = (model) => /gpt-oss/i.test(String(model));

/** The `think` value to send with a request for this model; undefined leaves the model's own default. */
export function thinkFor(model, level = thinkLevel()) {
  if (hasLevels(model)) return level;
  return { true: true, false: false }[configured];
}
