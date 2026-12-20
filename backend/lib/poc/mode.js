// Server-authoritative global Guardrails ON/OFF mode for the POC dashboard.
// Stored on the shared guardrail-config volume so every client and API request uses one mode
// (ON = Guard API screening enabled; OFF = bypass guardrails for model baseline).
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { configDir } from '../guardrailStore.js';
import { pocMessages } from './language.js';

const POC_MODES = ['on', 'off'];
const modeFile = () => path.join(configDir(), 'poc-mode.json');

export function getPocMode() {
  try {
    const { mode } = JSON.parse(readFileSync(modeFile(), 'utf8'));
    if (POC_MODES.includes(mode)) return mode;
  } catch {
    /* file absent/invalid: fail safe to ON */
  }
  return 'on';
}

export const resetPocMode = () => rmSync(modeFile(), { force: true });

export function setPocMode(mode, language) {
  if (!POC_MODES.includes(mode)) throw Object.assign(new Error(pocMessages(language).invalidMode), { status: 400 });
  const dir = configDir();
  mkdirSync(dir, { recursive: true });
  const file = modeFile();
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ mode, updatedAt: new Date().toISOString() })}\n`, { mode: 0o600 });
  renameSync(tmp, file);
  return mode;
}
