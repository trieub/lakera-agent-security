// The address of Ollama is chosen inside LiteLLM (gateway/ollama_target.py), so its rules are tested in Python.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');

test('gateway/ollama_target.py passes its own tests', (t) => {
  const run = spawnSync('python3', [path.join(ROOT, 'backend/test/gateway/ollama_target_test.py')], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (run.error?.code === 'ENOENT') return t.skip('python3 is not installed');
  assert.equal(run.status, 0, run.stderr);
});

test('the chart carries the same gateway files, and both gateways load the module with the backend key', () => {
  for (const file of ['ollama_target.py', 'pii_redaction.py', 'entrypoint.sh']) {
    assert.equal(read(`charts/bank-ai-guardrail/files/${file}`), read(`gateway/${file}`), file);
  }
  for (const file of ['gateway/config.yaml', 'charts/bank-ai-guardrail/templates/configmaps.yaml']) {
    assert.match(read(file), /callbacks: \["pii_redaction\.handler", "ollama_target\.handler"\]/);
  }
  for (const file of ['docker-compose.yml', 'charts/bank-ai-guardrail/templates/deployments.yaml']) {
    assert.match(read(file), /BANK_BACKEND_KEY/);
    assert.match(read(file), /OLLAMA_ALLOWED_HOSTS/);
  }
});
