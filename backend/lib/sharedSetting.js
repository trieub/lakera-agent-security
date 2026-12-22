// One server-wide setting per file on the shared guardrail-config volume. Backend and A2A agent mount the same volume
// and read the file on every request, so a change applies everywhere at once, without a restart.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { configDir } from './guardrailStore.js';

/** `isValid` decides which values count; a missing or damaged file means `fallback`. */
export function sharedSetting({ file, key, fallback, isValid }) {
  const target = () => path.join(configDir(), file);
  return {
    get() {
      try {
        const value = JSON.parse(readFileSync(target(), 'utf8'))?.[key];
        if (isValid(value)) return value;
      } catch {
        /* absent or damaged file: use the fallback */
      }
      return fallback;
    },
    set(value) {
      mkdirSync(configDir(), { recursive: true });
      const tmp = `${target()}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
      writeFileSync(tmp, `${JSON.stringify({ [key]: value, updatedAt: new Date().toISOString() })}\n`, { mode: 0o600 });
      renameSync(tmp, target());
      return value;
    },
    reset: () => rmSync(target(), { force: true }),
  };
}
