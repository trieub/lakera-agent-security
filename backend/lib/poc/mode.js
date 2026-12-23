// Guard of the POC workbench: ON/OFF (ON = Lakera screens the run; OFF = the same workflow without Lakera), and Enforce
// or Monitor for every case that has no mode of its own.
// The Console holds the defaults of the whole system. POC keeps a value of its own only while it differs, so choosing
// the default again makes POC follow the Console. Both values are server-wide; a run may choose its own mode, which also
// switches Guard on for that run.
import { loadConfig } from '../guardrailStore.js';
import { sharedSetting } from '../sharedSetting.js';
import { pocMessages } from './language.js';

const POC_MODES = ['on', 'off'];
export const POC_GUARD_MODES = ['enforce', 'monitor'];

/** A POC value that overrides `fallback()`, the Console value, only while the two differ. */
function pocSetting({ file, key, values, fallback, invalid }) {
  const override = sharedSetting({ file, key, fallback: null, isValid: (value) => values.includes(value) });
  return {
    get: () => override.get() ?? fallback(),
    set(value, language) {
      if (!values.includes(value)) throw Object.assign(new Error(pocMessages(language)[invalid]), { status: 400 });
      if (value === fallback()) override.reset();
      else override.set(value);
      return value;
    },
    reset: override.reset,
  };
}

/** A Console that never saved its settings has the guardrail on, so a missing file fails safe to ON. */
export const defaultPocMode = () => (loadConfig().enabled ? 'on' : 'off');
export const defaultPocGuardMode = () => loadConfig().mode;

const onOff = pocSetting({
  file: 'poc-mode.json',
  key: 'mode',
  values: POC_MODES,
  fallback: defaultPocMode,
  invalid: 'invalidMode',
});
const guardMode = pocSetting({
  file: 'poc-guard-mode.json',
  key: 'guardMode',
  values: POC_GUARD_MODES,
  fallback: defaultPocGuardMode,
  invalid: 'invalidGuardMode',
});

export const getPocMode = onOff.get;
/** ON or OFF of one run: a case that chose Enforce or Monitor is screened even while POC is on Guard OFF. */
export const pocModeOf = (caseGuardMode) => (caseGuardMode ? 'on' : getPocMode());
export const setPocMode = onOff.set;
export const getPocGuardMode = guardMode.get;
export const setPocGuardMode = guardMode.set;

export function resetPocMode() {
  onOff.reset();
  guardMode.reset();
}
