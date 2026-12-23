// The Console's Lakera connection is tested each time the backend starts (lib/consoleConnection.js).
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkConsoleConnectionAtStart, lastConsoleTest, testConsoleConnection } from '../lib/consoleConnection.js';
import { loadConfig, recentEvents, saveConfig } from '../lib/guardrailStore.js';
import { startMock } from './helpers/server.js';

const configDir = mkdtempSync(path.join(os.tmpdir(), 'console-connection-test-'));
process.env.GUARDRAIL_CONFIG_DIR = configDir;
delete process.env.LAKERA_API_KEY;
delete process.env.LAKERA_PROJECT_ID;

const KEY = 'sk_console_start_0001';
const delays = [5, 5];
let lakera;
let calls;
let answers; // HTTP status per call; the last one repeats

before(async () => {
  lakera = await startMock((req, res) => {
    const status = answers[Math.min(calls.length, answers.length - 1)];
    calls.push(req.headers.authorization);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? { flagged: false, breakdown: [] } : { message: 'no' }));
  });
});
after(async () => {
  await lakera.close();
  rmSync(configDir, { recursive: true, force: true });
});
beforeEach(() => {
  [calls, answers] = [[], [200]];
  saveConfig({ enabled: true, apiKey: KEY, projectId: 'project-console', baseUrl: lakera.url });
});

test('the saved connection is tested once at the start, also while Guard is off, without showing the key', async () => {
  saveConfig({ enabled: false });
  const answer = await checkConsoleConnectionAtStart({ delays });
  assert.equal(answer.ok, true);
  assert.deepEqual(calls, [`Bearer ${KEY}`]);
  assert.deepEqual(lastConsoleTest('en'), answer);
  assert.ok(Date.parse(answer.testedAt));
  assert.equal(recentEvents(5)[0].source, 'console-test');
  assert.ok(!JSON.stringify([answer, recentEvents(5)]).includes(KEY));
});

test('it tries again while Lakera cannot answer, but not after a refused key', async () => {
  answers = [503, 200];
  assert.equal((await checkConsoleConnectionAtStart({ delays })).ok, true);
  assert.equal(calls.length, 2);

  [calls, answers] = [[], [503]];
  assert.equal((await checkConsoleConnectionAtStart({ delays })).ok, false);
  assert.equal(calls.length, 3, 'it gives up');

  [calls, answers] = [[], [401]];
  assert.equal((await checkConsoleConnectionAtStart({ delays })).ok, false);
  assert.equal(calls.length, 1);
  assert.match(lastConsoleTest('vi').error, /API key/);
  assert.equal(lastConsoleTest('en').error, null, 'no Vietnamese text in the English interface');
});

test('without a connection nothing is sent, and a result never stands for another connection', async () => {
  await checkConsoleConnectionAtStart({ delays });
  saveConfig({ projectId: 'project-other' });
  assert.equal(lastConsoleTest('vi'), null);

  // A key that was tried and refused is not saved, so it must not mark the saved connection as broken.
  await checkConsoleConnectionAtStart({ delays });
  answers = [401];
  await testConsoleConnection({ ...loadConfig(), apiKey: 'sk_wrong_key_9999' }, 'vi');
  assert.equal(lastConsoleTest('vi').ok, true);

  saveConfig({ clearApiKey: true });
  calls = [];
  assert.equal(await checkConsoleConnectionAtStart({ delays }), null);
  assert.equal(calls.length, 0);
});
