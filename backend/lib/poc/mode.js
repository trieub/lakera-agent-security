// Server-authoritative global Guardrails ON/OFF mode for the POC dashboard: every client and API request uses one mode
// (ON = Guard API screening enabled; OFF = bypass guardrails for model baseline). A missing file fails safe to ON.
import { sharedSetting } from '../sharedSetting.js';
import { pocMessages } from './language.js';

const POC_MODES = ['on', 'off'];
const setting = sharedSetting({
  file: 'poc-mode.json',
  key: 'mode',
  fallback: 'on',
  isValid: (value) => POC_MODES.includes(value),
});

export const getPocMode = setting.get;
export const resetPocMode = setting.reset;

export function setPocMode(mode, language) {
  if (!POC_MODES.includes(mode)) throw Object.assign(new Error(pocMessages(language).invalidMode), { status: 400 });
  return setting.set(mode);
}
