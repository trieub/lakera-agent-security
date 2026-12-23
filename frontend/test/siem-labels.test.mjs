// Every audit event the backend emits needs a readable name in the gateway panel, in both languages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { SIEM_ACTION_LABELS } from '../src/lib/chatText.ts';

const BACKEND = new URL('../../backend/', import.meta.url);
const read = (file) => readFileSync(new URL(file, BACKEND), 'utf8');
const sources = [
  'server.js',
  'lib/internal.js',
  ...readdirSync(new URL('lib/observability/', BACKEND)).map((name) => `lib/observability/${name}`),
].map(read);

test('SIEM actions have a Vietnamese and an English label', () => {
  const actions = new Set(
    sources.flatMap((text) => [...text.matchAll(/\baction: '([a-z]+(?:_[a-z]+)+)'/g)].map((m) => m[1]))
  );
  for (const stage of ['input', 'output', 'tool_call', 'tool', 'document'])
    for (const action of ['allowed', 'blocked', 'reported', 'error']) actions.add(`guardrail_${stage}_${action}`);
  assert.ok(actions.size > 25, `found ${actions.size}`);
  for (const [language, labels] of Object.entries(SIEM_ACTION_LABELS))
    assert.deepEqual(
      [...actions].filter((action) => !labels[action]),
      [],
      language
    );
});
