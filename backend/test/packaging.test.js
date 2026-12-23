// Packaging contracts that no unit test would notice: files copied into images and networks joined in Compose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// The MCP image copies individual backend modules, so every file it imports must be listed in its Dockerfile.
test('mcp/Dockerfile copies every module the MCP server imports, and nothing that is missing', () => {
  const copied = readFileSync(path.join(ROOT, 'mcp', 'Dockerfile'), 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('COPY '))
    .flatMap((line) => line.split(/\s+/).slice(1, -1));
  for (const source of copied) assert.ok(existsSync(path.join(ROOT, source)), `${source} does not exist`);

  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = readFileSync(path.join(ROOT, file), 'utf8');
    for (const [, specifier] of source.matchAll(/from '(\.[^']+)'/g)) {
      visit(path.join(path.dirname(file), specifier));
    }
  };
  visit('mcp/server.js');
  for (const file of seen) {
    assert.ok(
      copied.some((source) => file === source || file.startsWith(`${source}/`)),
      `${file} is imported but not copied into the image`
    );
  }
});

// A service outside the target's network fails silently: spans and audit events are dropped after a few retries.
// They were once passed to the RAG service, which never calls the Platform API, so the key in .env had no effect.
test('docker-compose passes the Lakera Platform settings to the backend, the only service that uses them', () => {
  const compose = readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
  const services = compose.split(/^services:$/m)[1].split(/^ {2}(?=[a-z][\w-]*:$)/m);
  const using = services.filter((s) => s.includes('LAKERA_PLATFORM_API_KEY:')).map((s) => s.split(':')[0]);
  assert.deepEqual(using, ['backend']);
});

// A service of the chat pipeline without the project of Chat would screen with the one of the Console.
test('the starting Lakera connections reach the services that use them, in Compose and Helm', () => {
  const compose = readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
  const services = compose.split(/^services:$/m)[1].split(/^ {2}(?=[a-z][\w-]*:$)/m);
  const chart = path.join(ROOT, 'charts/bank-ai-guardrail/templates');
  const deployments = readFileSync(path.join(chart, 'deployments.yaml'), 'utf8').split(/^---$/m);
  const secret = readFileSync(path.join(chart, 'secret.yaml'), 'utf8');
  for (const [surface, users] of Object.entries({ CHAT: ['backend', 'bank-agent', 'rag-service'], POC: ['backend'] })) {
    for (const name of [`LAKERA_${surface}_PROJECT_ID`, `LAKERA_${surface}_API_KEY`]) {
      const using = services.filter((s) => s.includes(`${name}: \${${name}:-}`)).map((s) => s.split(':')[0]);
      assert.deepEqual(using.sort(), users, name);
      assert.equal(deployments.filter((s) => s.includes(`- name: ${name}\n`)).length, users.length, name);
      assert.ok(secret.includes(`  ${name}: `), name);
    }
  }
});

test('docker-compose: every service that sends traces or audit events can reach Langfuse and Elasticsearch', () => {
  const compose = readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
  const services = compose.slice(compose.indexOf('\nservices:\n'), compose.indexOf('\nvolumes:\n'));
  const blocks = new Map(
    services
      .split(/\n(?= {2}[a-z][a-z0-9-]*:\n)/)
      .slice(1)
      .map((block) => [block.trim().split(':')[0], block])
  );
  const networksOf = (name) =>
    /^ {4}networks: \[([^\]]+)\]/m
      .exec(blocks.get(name))?.[1]
      .split(',')
      .map((network) => network.trim()) || [];

  for (const target of ['langfuse-web', 'elasticsearch']) {
    const senders = [...blocks].filter(([name, block]) => name !== target && block.includes(`http://${target}:`));
    assert.ok(senders.length >= 4, `expected several services to use ${target}`);
    for (const [name] of senders) {
      assert.ok(
        networksOf(name).some((network) => networksOf(target).includes(network)),
        `${name} is configured to use ${target} but shares no network with it`
      );
    }
  }
});
