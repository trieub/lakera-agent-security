// Lakera project and API key of Chat and POC (lib/lakeraConnection.js) over the Console API: each surface has its own,
// an empty part comes from the Console, a key never leaves the server, and only a connection Lakera accepts is saved.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConsoleHandler } from '../lib/consoleServer.js';
import { saveConfig } from '../lib/guardrailStore.js';
import { guardConfigFor, platformAccess, resetConnections } from '../lib/lakeraConnection.js';
import { recentSiemEvents } from '../lib/observability/siem.js';
import { startMock } from './helpers/server.js';

const configDir = mkdtempSync(path.join(os.tmpdir(), 'lakera-connection-test-'));
process.env.GUARDRAIL_CONFIG_DIR = configDir;
delete process.env.LAKERA_PLATFORM_API_KEY;
delete process.env.LAKERA_PLATFORM_PROJECT_ID;
const STARTING_VALUES = ['CHAT', 'POC'].flatMap((name) => [`LAKERA_${name}_PROJECT_ID`, `LAKERA_${name}_API_KEY`]);
const clearStartingValues = () => STARTING_VALUES.forEach((name) => delete process.env[name]);

const KEYS = { console: 'sk_console_key_0001', chat: 'sk_chat_key_0002', poc: 'sk_poc_key_0003' };
let lakera;
let server;
let base;
let calls = [];

before(async () => {
  lakera = await startMock((req, res, body) => {
    const key = String(req.headers.authorization).replace('Bearer ', '');
    calls.push({ key, project: body.project_id });
    const ok = Object.values(KEYS).includes(key) && body.project_id !== 'project-unknown';
    res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(ok ? { flagged: false, breakdown: [] } : { message: 'Invalid API key' }));
  });
  const handle = createConsoleHandler();
  server = http.createServer((req, res) => void handle(req, res, new URL(req.url, 'http://localhost')));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}/console/api/lakera`;
});
after(async () => {
  await new Promise((done) => server.close(done));
  await lakera.close();
  rmSync(configDir, { recursive: true, force: true });
});
beforeEach(() => {
  clearStartingValues();
  resetConnections();
  saveConfig({ enabled: true, apiKey: KEYS.console, projectId: 'project-console', baseUrl: lakera.url });
  calls = [];
});

async function call(method, surface = '', body = undefined) {
  const res = await fetch(`${base}${surface && `/${surface}`}?lang=en`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}
const used = (surface) => {
  const { projectId, apiKey } = guardConfigFor(surface);
  return { projectId, apiKey };
};
const CONSOLE = { projectId: 'project-console', apiKey: KEYS.console };

test('Chat and POC follow the Console until they get a project and key of their own', async () => {
  assert.deepEqual(used('chat'), CONSOLE);
  assert.deepEqual(used('poc'), CONSOLE);

  const chat = await call('PUT', 'chat', { projectId: 'project-chat', apiKey: KEYS.chat });
  assert.equal(chat.status, 200);
  await call('PUT', 'poc', { projectId: 'project-poc', apiKey: KEYS.poc });
  assert.deepEqual(calls, [
    { key: KEYS.chat, project: 'project-chat' },
    { key: KEYS.poc, project: 'project-poc' },
  ]);
  assert.deepEqual(used('chat'), { projectId: 'project-chat', apiKey: KEYS.chat });
  assert.deepEqual(used('poc'), { projectId: 'project-poc', apiKey: KEYS.poc });

  // A change in the Console leaves both alone, and its other settings still apply to them.
  saveConfig({ projectId: 'project-new', mode: 'enforce' });
  assert.equal(guardConfigFor('chat').projectId, 'project-chat');
  assert.equal(guardConfigFor('poc').mode, 'enforce');

  assert.equal((await call('DELETE', 'chat')).status, 200);
  assert.deepEqual(used('chat'), { projectId: 'project-new', apiKey: KEYS.console });
  assert.equal(guardConfigFor('poc').projectId, 'project-poc', 'the other surface keeps its own');
});

test('a part left empty comes from the Console, and an empty key keeps the one in use', async () => {
  await call('PUT', 'poc', { projectId: 'project-poc', apiKey: '' });
  assert.deepEqual(used('poc'), { projectId: 'project-poc', apiKey: KEYS.console });
  await call('PUT', 'poc', { projectId: 'project-poc', apiKey: KEYS.poc });
  await call('PUT', 'poc', { projectId: 'project-poc-2', apiKey: '' });
  assert.deepEqual(used('poc'), { projectId: 'project-poc-2', apiKey: KEYS.poc });
  await call('PUT', 'poc', { projectId: '' });
  assert.deepEqual(used('poc'), { projectId: 'project-console', apiKey: KEYS.poc });
});

test('a connection that Lakera refuses is not saved, and the one in use stays', async () => {
  await call('PUT', 'chat', { projectId: 'project-chat', apiKey: KEYS.chat });
  for (const body of [{ apiKey: 'sk_wrong_key_9999' }, { projectId: 'project-unknown' }]) {
    const { status, data } = await call('PUT', 'chat', body);
    assert.equal(status, 400);
    assert.match(data.error, /^Not saved\. /);
  }
  assert.deepEqual(used('chat'), { projectId: 'project-chat', apiKey: KEYS.chat });
});

test('without a key anywhere nothing is sent to Lakera', async () => {
  saveConfig({ enabled: false, clearApiKey: true });
  const { status, data } = await call('PUT', 'chat', { projectId: 'project-chat' });
  assert.equal(status, 400);
  assert.match(data.error, /API key/);
  assert.equal(calls.length, 0);
});

test('no answer, event or public file permission exposes a key', async () => {
  const answers = [
    await call('PUT', 'chat', { projectId: 'project-chat', apiKey: KEYS.chat }),
    await call('PUT', 'poc', { apiKey: KEYS.poc }),
    await call('PUT', 'poc', { apiKey: 'sk_wrong_key_9999' }),
    await call('GET'),
  ];
  const { data } = answers.at(-1);
  assert.deepEqual(data.chat, { projectId: 'project-chat', apiKeyMasked: 'sk_••••0002', configured: true });
  assert.deepEqual(data.poc, { projectId: '', apiKeyMasked: 'sk_••••0003', configured: true });
  assert.deepEqual(data.default, { projectId: 'project-console', apiKeyMasked: 'sk_••••0001' });
  const events = recentSiemEvents(20);
  assert.ok(
    events.some(
      (event) => event.event?.action === 'lakera_connection_updated' || event.action === 'lakera_connection_updated'
    )
  );
  const seen = JSON.stringify([answers, events]);
  for (const key of [...Object.values(KEYS), 'sk_wrong_key_9999']) assert.ok(!seen.includes(key));
  for (const file of readdirSync(configDir).filter((name) => name.startsWith('lakera-'))) {
    assert.equal(statSync(path.join(configDir, file)).mode & 0o077, 0, file);
  }
});

test('only the project and key can be set: not the address the key is sent to, nor another surface', async () => {
  const { status } = await call('PUT', 'chat', {
    projectId: 'project-chat',
    apiKey: KEYS.chat,
    baseUrl: 'https://attacker.example',
    mode: 'monitor',
    enabled: false,
  });
  assert.equal(status, 200);
  assert.equal(guardConfigFor('chat').baseUrl, lakera.url);
  assert.equal(guardConfigFor('chat').enabled, true);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(path.join(configDir, 'lakera-chat.json'))).connection), [
    'projectId',
    'apiKey',
  ]);
  assert.equal((await call('PUT', '..%2Fconfig', { projectId: 'x' })).status, 404);
  assert.equal((await call('PUT', 'agent', { projectId: 'x' })).status, 404);
  const sent = calls.length;
  for (const body of [
    { projectId: 'a b' },
    { projectId: 5 },
    { apiKey: 'has space 123' },
    { apiKey: 'short' },
    { apiKey: {} },
  ]) {
    assert.equal((await call('PUT', 'chat', body)).status, 400, JSON.stringify(body));
  }
  assert.equal(calls.length, sent, 'refused before Lakera is asked');
});

test('a damaged file falls back to the Console, so messages are still screened', () => {
  writeFileSync(path.join(configDir, 'lakera-chat.json'), '{broken');
  assert.deepEqual(used('chat'), CONSOLE);
  writeFileSync(path.join(configDir, 'lakera-chat.json'), JSON.stringify({ connection: { projectId: 7, apiKey: [] } }));
  assert.deepEqual(used('chat'), CONSOLE);
});

test('values from the environment count until something is saved, and again after Restore defaults', async () => {
  const preload = () =>
    Object.assign(process.env, {
      LAKERA_CHAT_PROJECT_ID: 'project-chat',
      LAKERA_CHAT_API_KEY: KEYS.chat,
      LAKERA_POC_PROJECT_ID: ' project-poc ',
      LAKERA_POC_API_KEY: KEYS.poc,
    });
  const CHAT = { projectId: 'project-chat', apiKey: KEYS.chat };
  const POC = { projectId: 'project-poc', apiKey: KEYS.poc };
  preload();
  assert.deepEqual([used('chat'), used('poc')], [CHAT, POC]);
  const shown = await call('GET');
  assert.equal(shown.data.poc.apiKeyMasked, 'sk_••••0003');
  for (const key of Object.values(KEYS)) assert.ok(!JSON.stringify(shown).includes(key));

  // Changing one part keeps the other; "Use Console's" wins over the environment.
  await call('PUT', 'poc', { projectId: 'project-poc-2' });
  assert.deepEqual(used('poc'), { projectId: 'project-poc-2', apiKey: KEYS.poc });
  await call('DELETE', 'chat');
  assert.deepEqual(used('chat'), CONSOLE);

  // A damaged file must not leave the surface without a connection.
  writeFileSync(path.join(configDir, 'lakera-chat.json'), '{broken');
  assert.deepEqual(used('chat'), CHAT);

  resetConnections();
  assert.deepEqual([used('chat'), used('poc')], [CHAT, POC]);
});

test('the Platform API of TC-026 works on the project of POC', async () => {
  process.env.LAKERA_PLATFORM_PROJECT_ID = 'project-env';
  try {
    assert.equal(platformAccess().projectId, 'project-env');
    await call('PUT', 'poc', { projectId: 'project-poc', apiKey: KEYS.poc });
    assert.deepEqual(platformAccess(), { apiKey: KEYS.poc, projectId: 'project-poc' });
    saveConfig({ platformApiKey: 'sk_platform_0004' });
    assert.equal(platformAccess().apiKey, 'sk_platform_0004');
  } finally {
    delete process.env.LAKERA_PLATFORM_PROJECT_ID;
  }
});
