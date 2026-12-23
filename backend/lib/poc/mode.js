// Guard ON/OFF of the POC workbench (ON = Lakera screens the run; OFF = the same workflow without Lakera).
// The Console switch is the default of the whole system. POC keeps a value of its own only while it differs, so
// choosing the default again makes POC follow the Console. The value is server-wide: a run never chooses it.
import { loadConfig } from '../guardrailStore.js';
import { sharedSetting } from '../sharedSetting.js';
import { pocMessages } from './language.js';

const POC_MODES = ['on', 'off'];
const override = sharedSetting({
  file: 'poc-mode.json',
  key: 'mode',
  fallback: null,
  isValid: (value) => POC_MODES.includes(value),
});

/** A Console that never saved its settings has the guardrail on, so a missing file fails safe to ON. */
export const defaultPocMode = () => (loadConfig().enabled ? 'on' : 'off');
export const getPocMode = () => override.get() ?? defaultPocMode();
export const resetPocMode = override.reset;

export function setPocMode(mode, language) {
  if (!POC_MODES.includes(mode)) throw Object.assign(new Error(pocMessages(language).invalidMode), { status: 400 });
  if (mode === defaultPocMode()) override.reset();
  else override.set(mode);
  return mode;
}
