// RAG (rag-service + bge-m3) is optional: the minimal bootstrap runs without it (RAG_ENABLED=false).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');

test('RAG_ENABLED=false: uploads are refused with a clear 4xx, status reports disabled, no network call', async () => {
  process.env.RAG_ENABLED = 'false';
  process.env.RAG_SERVICE_URL = 'http://127.0.0.1:9'; // would fail if anything tried to connect
  const rag = await import('../lib/rag/client.js');
  assert.equal(rag.ragEnabled(), false);
  await assert.rejects(
    rag.uploadToRag({ buffer: Buffer.from('x'), filename: 'a.txt', owner: 'guest', conversationId: 'conv-1' }),
    (err) => err.status === 409 && err.code === 'rag_disabled' && err.message === rag.RAG_DISABLED_MESSAGE
  );
  await assert.rejects(rag.deleteFromRag({ documentId: 'doc-1', owner: 'guest', conversationId: 'conv-1' }), {
    status: 404,
  });
  const status = await rag.probeRag();
  assert.equal(status.enabled, false);
  assert.equal(status.online, false);
  assert.equal(status.error, null);
  process.env.RAG_ENABLED = 'true';
  assert.equal(rag.ragEnabled(), true);
  delete process.env.RAG_ENABLED;
  assert.equal(rag.ragEnabled(), true, 'unset means enabled (Helm, direct runs)');
});

test('gateway entrypoint drops only the rag MCP server when RAG_ENABLED=false', () => {
  const config = read('gateway/config.yaml');
  assert.equal(config.match(/# >>> rag-mcp/g)?.length, 1);
  assert.equal(config.match(/# <<< rag-mcp/g)?.length, 1);
  const entrypoint = read('gateway/entrypoint.sh');
  const sedLine = entrypoint.match(/sed '([^']+)'/)[1];
  const stripped = execFileSync('sed', [sedLine, path.join(ROOT, 'gateway/config.yaml')], { encoding: 'utf8' });
  assert.doesNotMatch(stripped, /rag-service:8301\/mcp/);
  assert.match(stripped, /mcp-server:8101\/mcp\/public/);
  assert.match(stripped, /mcp-server:8101\/mcp\/bank/);
  assert.match(stripped, /agents:/, 'the rest of the config is kept');
  assert.match(entrypoint, /RAG_ENABLED:-true/, 'unset keeps RAG (Helm)');
});

test('Compose: rag-service only in profile rag, the gateway starts without it, RAG_ENABLED defaults to false', () => {
  const compose = read('docker-compose.yml');
  const service = compose.slice(compose.indexOf('\n  rag-service:\n'), compose.indexOf('\n  bank-agent:\n'));
  assert.match(service, /profiles: \['rag'\]/);
  assert.match(compose, /rag-service:\n {8}condition: service_healthy\n(?: {8}#.*\n)* {8}required: false/);
  assert.equal(compose.match(/RAG_ENABLED: \$\{RAG_ENABLED:-false\}/g)?.length, 3, 'ai-gateway, bank-agent, backend');
  const bootstrap = read('scripts/bootstrap.sh');
  assert.match(bootstrap, /--profile rag --profile observability --profile siem/);
  assert.match(bootstrap, /export RAG_ENABLED=true/);
  assert.match(bootstrap, /export RAG_ENABLED=false/);
  // --rag: core + RAG only, without the observability/SIEM profiles.
  assert.match(bootstrap, /--rag\) WITH_RAG=1/);
  assert.match(bootstrap, /compose\(\) \{ "\$\{CORE_ENV\[@\]\}" "\$\{COMPOSE\[@\]\}" --profile rag "\$@"; \}/);
});
