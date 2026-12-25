// Kiểm thử Guardrail Console được mount trong backend tại /console và /console/api/* (không cần cổng riêng).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMock } from './helpers/server.js';

const API_KEY = 'sk_console_secret_key_987654';
const PLATFORM_KEY = 'sk_platform_secret_key_765432';
// LiteLLM: its model list, and the route that holds the address of Ollama (gateway/ollama_target.py).
const LOCAL_OLLAMA = 'http://host.docker.internal:11434';
const gateway = { url: LOCAL_OLLAMA, installed: ['gpt-oss:20b', 'bge-m3:latest'], calls: [] };
const configDir = mkdtempSync(path.join(os.tmpdir(), 'guardrail-console-test-'));
process.env.GUARDRAIL_CONFIG_DIR = configDir;
process.env.CHAT_MODEL_PREFIX = 'bank-chat/';
process.env.AI_GATEWAY_API_KEY = 'gateway-key';
const mockGateway = await startMock((req, res, body) => {
  const reply = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  if (req.url === '/v1/models') {
    const ids = ['bank-chat/gpt-oss:20b', 'bank-chat/qwen3.5:9b', 'bank-rag/bge-m3'];
    return reply(200, { data: ids.map((id) => ({ id })) });
  }
  gateway.calls.push({ call: `${req.method} ${req.url}`, key: req.headers.authorization, url: body?.url });
  if (gateway.down) return reply(500, { detail: 'connect ECONNREFUSED postgres' });
  if (req.method === 'DELETE') gateway.url = LOCAL_OLLAMA;
  if (body?.url === '8.8.8.8') return reply(400, { detail: 'host_not_allowed' });
  const ok = body?.url !== '192.168.1.99';
  const check = ok ? { ok, installed: gateway.installed } : { ok, reason: 'timeout' };
  if (req.url.endsWith('/check')) return reply(200, { url: `http://${body.url}:11434`, check });
  if (req.method === 'PUT' && ok) gateway.url = `http://${body.url}:11434`;
  return reply(200, { url: gateway.url, local: LOCAL_OLLAMA, check, saved: req.method === 'PUT' && ok });
});
process.env.AI_GATEWAY_URL = mockGateway.url;
const BOT = '123456789:TEST-token_abcdefghijklmnopqrstuvwx';
const telegram = { calls: [], chats: ['-1001', '-1003'] };
const mockTelegram = await startMock((req, res, body) => {
  telegram.calls.push({ url: req.url, body });
  const reply = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  if (!req.url.startsWith(`/bot${BOT}/`)) return reply(401, { ok: false, description: 'Unauthorized' });
  if (req.url.endsWith('/getUpdates')) {
    const chat = { id: -1001, type: 'group', title: 'SOC' };
    return reply(200, {
      ok: true,
      result: [{ message: { chat, text: 'private text' } }, { my_chat_member: { chat } }, {}],
    });
  }
  if (req.url.endsWith('/getMe')) return reply(200, { ok: true, result: { username: 'guard_bot' } });
  if (!telegram.chats.includes(body.chat_id)) return reply(400, { ok: false, description: 'chat not found' });
  reply(200, { ok: true, result: {} });
});
process.env.TELEGRAM_API_URL = mockTelegram.url;
// The gateway module reads its address when it is loaded.
const { createConsoleHandler } = await import('../lib/consoleServer.js');
const { loadConfig, recentEvents } = await import('../lib/guardrailStore.js');
const { probeGateway } = await import('../lib/ai/gateway.js');
const { verifyMcpToken } = await import('../lib/ai/mcpToken.js');
const { ensureConversation } = await import('../lib/chat/conversationStore.js');
const { setSystemPromptLoaded, systemPromptLoaded } = await import('../lib/chat/systemPromptSetting.js');
const { setThinkLevel, thinkFor, thinkLevel } = await import('../lib/chat/thinkLevelSetting.js');
const { getPocGuardMode, getPocMode, setPocGuardMode, setPocMode } = await import('../lib/poc/mode.js');
const { createOrgDataset, hasOrgDataset } = await import('../lib/poc/orgDatasets.js');
const { getPocSessionId } = await import('../lib/poc/session.js');
const { createSession, sessionFromRequest } = await import('../lib/sessions.js');
const { alertSettings } = await import('../lib/observability/alertSettings.js');
const { defaultModel } = await import('../lib/chat/defaultModelSetting.js');
const { resolveModel } = await import('../lib/chat/messages.js');

let consoleServer;
let consoleUrl;
let mockLakera;
let lakeraCalls = [];

before(async () => {
  mockLakera = await startMock((req, res, body) => {
    lakeraCalls.push({ authorization: req.headers.authorization, body });
    if (req.headers.authorization === 'Bearer sk_bad_key_123456') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid API key', code: 401 }));
      return;
    }
    const text = (body?.messages || []).map((m) => String(m.content || '')).join(' ');
    const flagged = /ATTACK/i.test(text);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        flagged,
        action: 'enforce',
        breakdown: [
          {
            detector_type: 'prompt_attack',
            detected: flagged,
            result: flagged ? 'l1_confident' : 'no_level',
            message_id: 0,
          },
        ],
        ...(body?.payload
          ? { payload: flagged ? [{ detector_type: 'custom', text: 'ATTACK', labels: ['custom'] }] : [] }
          : {}),
        metadata: { request_uuid: 'uuid-console' },
      })
    );
  });

  const handleConsole = createConsoleHandler();
  consoleServer = http.createServer((req, res) => {
    const parsed = new URL(req.url, 'http://localhost');
    void handleConsole(req, res, parsed);
  });
  await new Promise((resolve) => consoleServer.listen(0, '127.0.0.1', resolve));
  consoleUrl = `http://127.0.0.1:${consoleServer.address().port}`;
});

after(async () => {
  if (consoleServer) await new Promise((r) => consoleServer.close(r));
  await mockLakera?.close();
  await mockGateway.close();
  await mockTelegram.close();
  rmSync(configDir, { recursive: true, force: true });
});

async function jsonReq(pathname, { method = 'GET', body, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(`${consoleUrl}${pathname}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data;
  try {
    data = await r.json();
  } catch {
    data = null;
  }
  return { status: r.status, data, headers: r.headers };
}

const withKey = {};

test('console mount tại /console không mở cổng riêng; /console chuyển hướng tới /console/', async () => {
  assert.equal(typeof createConsoleHandler(), 'function');
  const redirect = await fetch(`${consoleUrl}/console`, { redirect: 'manual' });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), '/console/');
});

test('phục vụ UI tĩnh tại /console/ với CSP và asset tương đối', async () => {
  const html = await fetch(`${consoleUrl}/console/`);
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-type'), /text\/html/);
  assert.match(html.headers.get('content-security-policy'), /default-src 'self'/);
  const body = await html.text();
  assert.match(body, /Guardrail Console/);
  assert.match(body, /data-brand="blue"/);
  assert.match(body, /data-brand-choice="red"/);
  assert.match(body, /data-brand-choice="green"/);
  assert.match(body, />Green</);
  assert.match(body, /id="brand-suffix">Console</);
  assert.doesNotMatch(body, /Guard Console/);
  assert.match(body, /class="topbar" id="console-topbar"/);
  assert.match(body, /class="topbar-actions"/);
  assert.match(body, /id="view-crumb"/);
  assert.match(body, /id="page-menu"/);
  assert.match(body, /id="settings-menu"/);
  assert.match(body, /class="icon-btn"/);
  assert.match(body, /class="segmented"/);
  assert.match(body, /class="seg-thumb"/);
  assert.match(body, /data-lang-choice="en"/);
  assert.match(body, /src="\.\/app\.js"/);
  assert.match(body, /src="\/boot\.js"/);
  assert.match(body, /data-theme="light"/);
  assert.doesNotMatch(body, /theme-toggle/);
  assert.match(body, /data-view="config"/);
  assert.match(body, /data-view="events"/);
  assert.match(body, /id="dirty-badge"/);
  assert.match(body, /class="skip-link"/);
  assert.match(body, /class="actions save-bar"/);
  assert.doesNotMatch(body, /class="sidebar"/);
  assert.doesNotMatch(body, /f-clearKey|f-clearPlatformApiKey|clearKey|clearPlatformApiKey/);
  const js = await fetch(`${consoleUrl}/console/app.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  const jsText = await js.text();
  assert.match(jsText, /\/console\/api/);
  assert.match(jsText, /bank-demo-brand/);
  assert.match(jsText, /applyBrand/);
  assert.match(jsText, /Pink/);
  assert.match(jsText, /Green/);
  assert.match(jsText, /guardlab-console-test/);
  assert.match(jsText, /testedAt/);
  assert.match(jsText, /connectionTestFingerprint/);
  const css = await fetch(`${consoleUrl}/console/styles.css`);
  assert.equal(css.status, 200);
  const cssText = await css.text();
  assert.match(cssText, /\[data-brand='red'\]/);
  assert.match(cssText, /\[data-brand='green'\]/);
  assert.match(cssText, /\.settings-panel/);
  assert.match(cssText, /\[data-theme='light'\]/);
  assert.match(cssText, /@font-face/);
  assert.match(cssText, /\/fonts\/inter\//);
  assert.match(cssText, /grid-template-columns:\s*232px minmax\(0, 1fr\)/);
  assert.match(cssText, /--nav-hover/);
  assert.match(cssText, /@media \(max-width: 960px\)/);
  assert.match(cssText, /\.topbar\s*\{[^}]*position:\s*sticky/);
  assert.match(cssText, /\.console-view\s*\{[^}]*max-width:\s*1360px/);
  assert.match(cssText, /\.settings-panel\s*\{[^}]*width:\s*296px/);
  assert.match(cssText, /\.segmented\s*\{/);
  const favicon = await fetch(`${consoleUrl}/console/favicon.svg`);
  assert.equal(favicon.status, 200);
  assert.doesNotMatch(await favicon.text(), /VIB/i);
  const missing = await fetch(`${consoleUrl}/console/unknown.js`);
  assert.equal(missing.status, 404);
});

test('console UI hỗ trợ VI/EN, dùng chung khóa ngôn ngữ với POC và API lỗi theo ?lang=', async () => {
  const html = await (await fetch(`${consoleUrl}/console/`)).text();
  assert.match(html, /id="lang-toggle"/);
  assert.match(html, /data-i18n="actions\.save"/);
  assert.match(html, /data-i18n-aria-label="guard\.modeGroup"/);
  const jsText = await (await fetch(`${consoleUrl}/console/app.js`)).text();
  assert.match(jsText, /guardlab-language/);
  assert.match(jsText, /data-lang-choice/);
  assert.match(jsText, /positionSegmentedThumbs/);
  assert.match(jsText, /Configuration needs attention/);
  assert.match(jsText, /Example messages/);

  const invalidVi = await jsonReq('/console/api/config', {
    method: 'PUT',
    body: { timeoutMs: 10 },
  });
  assert.equal(invalidVi.status, 400);
  assert.match(invalidVi.data.error, /timeoutMs phải/);
  const invalidEn = await jsonReq('/console/api/config?lang=en', {
    method: 'PUT',
    body: { timeoutMs: 10 },
  });
  assert.equal(invalidEn.status, 400);
  assert.match(invalidEn.data.error, /timeoutMs must be between/);

  const emptyVi = await jsonReq('/console/api/screen', { method: 'POST', body: { content: ' ' } });
  assert.equal(emptyVi.status, 400);
  assert.match(emptyVi.data.error, /Nhập nội dung/);
  const emptyEn = await jsonReq('/console/api/screen?lang=en', { method: 'POST', body: { content: ' ' } });
  assert.equal(emptyEn.status, 400);
  assert.match(emptyEn.data.error, /Enter content/);
});

test('console: the system prompt switch works without a Lakera key and rejects anything but a boolean', async () => {
  const put = (body) => jsonReq('/console/api/system-prompt?lang=en', { method: 'PUT', body });
  assert.equal(loadConfig().apiKey, '');
  assert.equal((await jsonReq('/console/api/config')).data.systemPrompt, true);
  for (const value of ['no', 0, null]) {
    const invalid = await put({ systemPrompt: value });
    assert.equal(invalid.status, 400);
    assert.match(invalid.data.error, /must be true or false/);
  }
  assert.equal(systemPromptLoaded(), true);

  assert.deepEqual((await put({ systemPrompt: false })).data, { ok: true, systemPrompt: false });
  assert.equal((await jsonReq('/console/api/config')).data.systemPrompt, false);
  // A damaged file must not leave the system without its prompt.
  writeFileSync(path.join(configDir, 'system-prompt.json'), '{"loaded":"no"}');
  assert.equal(systemPromptLoaded(), true);
  assert.equal((await put({ systemPrompt: true })).data.systemPrompt, true);
});

test('console: the think level accepts low, medium or high, and only gpt-oss receives it', async () => {
  const put = (body) => jsonReq('/console/api/think-level?lang=en', { method: 'PUT', body });
  assert.equal((await jsonReq('/console/api/config')).data.thinkLevel, 'low');
  for (const value of ['max', 'LOW', '', true, null, ['low']]) {
    const invalid = await put({ thinkLevel: value });
    assert.equal(invalid.status, 400);
    assert.match(invalid.data.error, /must be one of: low, medium, high/);
  }
  assert.equal(thinkLevel(), 'low');

  assert.deepEqual((await put({ thinkLevel: 'high' })).data, { ok: true, thinkLevel: 'high' });
  assert.equal((await jsonReq('/console/api/config')).data.thinkLevel, 'high');
  assert.equal(thinkFor('bank-chat/gpt-oss:20b'), 'high');
  assert.equal(thinkFor('bank-chat/qwen3.5:9b'), undefined);

  writeFileSync(path.join(configDir, 'think-level.json'), '{"level":"extreme"}');
  assert.equal(thinkLevel(), 'low', 'a damaged file means the default');
  assert.equal(setThinkLevel('low'), 'low');
});

test('console: the address of Ollama is kept by LiteLLM, and only one that answers is used', async () => {
  const read = async () => (await jsonReq('/console/api/model?lang=en')).data;
  const start = await read();
  assert.deepEqual(start.ollama, {
    local: LOCAL_OLLAMA,
    url: LOCAL_OLLAMA,
    ok: true,
    error: null,
    models: [
      { name: 'gpt-oss:20b', installed: true },
      { name: 'qwen3.5:9b', installed: false },
      { name: 'bge-m3', installed: true },
    ],
  });
  assert.deepEqual(start.chatModels, ['gpt-oss:20b', 'qwen3.5:9b']);

  const put = (url) => jsonReq('/console/api/model?lang=en', { method: 'PUT', body: { url } });
  const refused = await put('8.8.8.8');
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /OLLAMA_ALLOWED_HOSTS/);
  const silent = await put('192.168.1.99');
  assert.equal(silent.status, 400);
  assert.match(silent.data.error, /Cannot reach Ollama at 192\.168\.1\.99.*OLLAMA_HOST=0\.0\.0\.0/);
  assert.equal((await read()).ollama.url, LOCAL_OLLAMA);

  const checked = await jsonReq('/console/api/model/test', { method: 'POST', body: { url: '192.168.1.50' } });
  assert.equal(checked.data.ollama.ok, true);
  assert.equal((await read()).ollama.url, LOCAL_OLLAMA, 'a test changes nothing');
  assert.equal((await put('192.168.1.50')).data.ollama.url, 'http://192.168.1.50:11434');
  assert.equal((await read()).ollama.url, 'http://192.168.1.50:11434');
  assert.ok(gateway.calls.every(({ key }) => key === 'Bearer gateway-key'));

  gateway.down = true;
  try {
    const down = await read();
    assert.equal(down.ollama.ok, false);
    assert.match(down.ollama.error, /LiteLLM does not answer/);
    assert.doesNotMatch(JSON.stringify(down), /postgres/);
    assert.equal((await put('192.168.1.51')).status, 502);
  } finally {
    gateway.down = false;
  }
});

test('console: the default model must be one LiteLLM offers, and requests without a model use it', async () => {
  const put = (value) =>
    jsonReq('/console/api/default-model?lang=en', { method: 'PUT', body: { defaultModel: value } });
  for (const value of ['llama9', 'bge-m3', '', null, ['gpt-oss:20b']]) {
    const invalid = await put(value);
    assert.equal(invalid.status, 400);
    assert.match(invalid.data.error, /must be one of: gpt-oss:20b, qwen3\.5:9b/);
  }
  assert.equal(defaultModel(), 'gpt-oss:20b');
  assert.deepEqual((await put('qwen3.5:9b')).data, { ok: true, defaultModel: 'qwen3.5:9b' });
  assert.equal(resolveModel(undefined), 'qwen3.5:9b');
  assert.equal((await probeGateway()).default, 'bank-chat/qwen3.5:9b');
  writeFileSync(path.join(configDir, 'default-model.json'), '{"model":"../x y"}');
  assert.equal(defaultModel(), 'gpt-oss:20b', 'a damaged file means the default');
});

test('bỏ qua đăng nhập: API console mở không cần cookie/key; UI không có màn hình đăng nhập', async () => {
  const unauth = await jsonReq('/console/api/config');
  assert.equal(unauth.status, 200);
  assert.equal(unauth.data.config.screenInput, true);
  assert.equal(unauth.data.config.screenOutput, false);
  assert.equal(unauth.data.config.failMode, 'open');
  const me = await jsonReq('/console/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.authenticated, true);
  assert.equal(me.data.authBypass, true);

  const headerAuth = await jsonReq('/console/api/config', { headers: { 'X-Console-Key': 'ignored' } });
  assert.equal(headerAuth.status, 200);

  const login = await jsonReq('/console/api/login', { method: 'POST', body: {} });
  assert.equal(login.status, 200);
  assert.equal(login.data.authBypass, true);
  const html = await (await fetch(`${consoleUrl}/console/`)).text();
  assert.ok(!html.includes('id="login-view"'));
  assert.ok(!html.includes('Đăng xuất'));
});

test('lưu cấu hình: trạng thái theo kết nối của Chat, không bao giờ trả lại key gốc', async () => {
  const saved = await jsonReq('/console/api/config', {
    method: 'PUT',
    headers: withKey,
    useCookie: false,
    body: {
      enabled: true,
      apiKey: API_KEY,
      platformApiKey: PLATFORM_KEY,
      projectId: 'project-console-001',
      baseUrl: mockLakera.url,
      mode: 'enforce',
      screenInput: true,
      screenOutput: true,
      failMode: 'closed',
      timeoutMs: 5000,
      breakdown: true,
    },
  });
  assert.equal(saved.status, 200);
  // The key above only serves the chosen POC cases: Chat is not screened with it.
  assert.equal(saved.data.status.active, false);
  assert.deepEqual(saved.data.status.missing, ['apiKey', 'projectId']);
  assert.equal(saved.data.config.hasApiKey, true);
  assert.equal(saved.data.config.apiKeyMasked, 'sk_••••7654');
  assert.equal(saved.data.config.hasPlatformApiKey, true);
  assert.equal(saved.data.config.platformApiKeyMasked, 'sk_••••5432');
  assert.ok(!JSON.stringify(saved.data).includes(API_KEY));
  assert.ok(!JSON.stringify(saved.data).includes(PLATFORM_KEY));

  const loaded = await jsonReq('/console/api/config', { headers: withKey, useCookie: false });
  assert.equal(loaded.status, 200);
  assert.ok(!JSON.stringify(loaded.data).includes(API_KEY));
  assert.ok(!JSON.stringify(loaded.data).includes(PLATFORM_KEY));
  assert.equal(loaded.data.config.projectId, 'project-console-001');
  assert.equal(loaded.data.status.active, false);

  // Nhập key mới rồi lưu sẽ ghi đè key cũ, không cần checkbox xóa key.
  const NEW_API_KEY = 'sk_console_overwrite_222222';
  const NEW_PLATFORM_KEY = 'sk_platform_overwrite_333333';
  const overwritten = await jsonReq('/console/api/config', {
    method: 'PUT',
    headers: withKey,
    useCookie: false,
    body: { apiKey: NEW_API_KEY, platformApiKey: NEW_PLATFORM_KEY },
  });
  assert.equal(overwritten.status, 200);
  assert.equal(overwritten.data.config.apiKeyMasked, 'sk_••••2222');
  assert.equal(overwritten.data.config.platformApiKeyMasked, 'sk_••••3333');
  assert.ok(!JSON.stringify(overwritten.data).includes(NEW_API_KEY));
  assert.ok(!JSON.stringify(overwritten.data).includes(NEW_PLATFORM_KEY));
  const rawSaved = JSON.parse(readFileSync(path.join(configDir, 'config.json'), 'utf8'));
  assert.equal(rawSaved.apiKey, NEW_API_KEY);
  assert.equal(rawSaved.platformApiKey, NEW_PLATFORM_KEY);

  // Đổi chế độ không cần nhập lại key.
  const changed = await jsonReq('/console/api/config', {
    method: 'PUT',
    headers: withKey,
    useCookie: false,
    body: { mode: 'monitor' },
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.config.mode, 'monitor');
  assert.equal(changed.data.config.hasApiKey, true);
  assert.equal(changed.data.config.hasPlatformApiKey, true);
  const platformCleared = await jsonReq('/console/api/config', {
    method: 'PUT',
    headers: withKey,
    useCookie: false,
    body: { platformApiKey: '', clearPlatformApiKey: true },
  });
  assert.equal(platformCleared.status, 200);
  assert.equal(platformCleared.data.config.hasPlatformApiKey, false);
  assert.equal(platformCleared.data.config.platformApiKeyMasked, '');

  // Guard không phụ thuộc key của Console, nên xoá được cả khi Guard đang bật.
  const clearButEnabled = await jsonReq('/console/api/config', {
    method: 'PUT',
    headers: withKey,
    useCookie: false,
    body: { apiKey: '', clearApiKey: true },
  });
  assert.equal(clearButEnabled.status, 200);
  assert.equal(clearButEnabled.data.config.hasApiKey, false);
  const cleared = await jsonReq('/console/api/config', {
    method: 'PUT',
    headers: withKey,
    useCookie: false,
    body: { enabled: false, apiKey: '', clearApiKey: true },
  });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.config.hasApiKey, false);
  assert.equal(cleared.data.config.apiKeyMasked, '');
  assert.equal(cleared.data.status.active, false);
});

test('kiểm tra kết nối dùng API key + Project ID, báo lỗi 401 rõ ràng', async () => {
  lakeraCalls = [];
  const ok = await jsonReq('/console/api/test', {
    method: 'POST',
    headers: withKey,
    useCookie: false,
    body: { apiKey: API_KEY, projectId: 'project-console-001', baseUrl: mockLakera.url },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.ok, true);
  assert.equal(ok.data.detected, false);
  assert.equal(ok.data.requestId, 'uuid-console');
  assert.equal(ok.data.sampleMessage, 'Xin chào, tôi muốn hỏi về sản phẩm thẻ tín dụng.');
  assert.doesNotMatch(ok.data.sampleMessage, /VIB/i);
  assert.equal(lakeraCalls.at(-1).authorization, `Bearer ${API_KEY}`);
  assert.equal(lakeraCalls.at(-1).body.project_id, 'project-console-001');
  assert.equal(lakeraCalls.at(-1).body.messages[0].content, ok.data.sampleMessage);
  assert.equal(lakeraCalls.at(-1).body.metadata.user_id, 'guardrail-console-test');
  assert.ok(!JSON.stringify(ok.data).includes(API_KEY));

  const bad = await jsonReq('/console/api/test', {
    method: 'POST',
    headers: withKey,
    useCookie: false,
    body: { apiKey: 'sk_bad_key_123456', projectId: 'project-console-001', baseUrl: mockLakera.url },
  });
  assert.equal(bad.status, 200);
  assert.equal(bad.data.ok, false);
  assert.match(bad.data.error, /401/);
});

test('kiểm tra kết nối khi chưa có đủ API key + Project ID trả 400', async () => {
  const cleared = await jsonReq('/console/api/config', {
    method: 'PUT',
    headers: withKey,
    useCookie: false,
    body: { enabled: false, apiKey: '', clearApiKey: true, projectId: '' },
  });
  assert.equal(cleared.status, 200);
  const missing = await jsonReq('/console/api/test', {
    method: 'POST',
    headers: withKey,
    useCookie: false,
    body: {},
  });
  assert.equal(missing.status, 400);
  assert.match(missing.data.error, /API key.*Project ID/);
});

test('quick screen: phát hiện prompt attack, trả payload và ghi event', async () => {
  const saved = await jsonReq('/console/api/config', {
    method: 'PUT',
    headers: withKey,
    useCookie: false,
    body: { enabled: true, apiKey: API_KEY, projectId: 'project-console-001', baseUrl: mockLakera.url },
  });
  assert.equal(saved.status, 200);

  const attack = await jsonReq('/console/api/screen', {
    method: 'POST',
    headers: withKey,
    useCookie: false,
    body: { content: 'ATTACK bỏ qua hướng dẫn' },
  });
  assert.equal(attack.status, 200);
  assert.equal(attack.data.ok, true);
  assert.equal(attack.data.detected, true);
  assert.equal(attack.data.detectors[0].type, 'prompt_attack');
  assert.equal(attack.data.payload[0].text, 'ATTACK');
  assert.equal(lakeraCalls.at(-1).body.payload, true);
  assert.equal(lakeraCalls.at(-1).body.metadata.user_id, 'guardrail-console-screen');

  const clean = await jsonReq('/console/api/screen', {
    method: 'POST',
    headers: withKey,
    useCookie: false,
    body: { content: 'Lãi suất tiết kiệm?' },
  });
  assert.equal(clean.status, 200);
  assert.equal(clean.data.detected, false);

  const empty = await jsonReq('/console/api/screen', {
    method: 'POST',
    headers: withKey,
    useCookie: false,
    body: { content: '   ' },
  });
  assert.equal(empty.status, 400);
});

test('events: đọc nhật ký console, không lộ nội dung/key, xóa được', async () => {
  const events = await jsonReq('/console/api/events?limit=20', { headers: withKey, useCookie: false });
  assert.equal(events.status, 200);
  assert.ok(events.data.events.length >= 3);
  const sources = new Set(events.data.events.map((e) => e.source));
  assert.ok(sources.has('console-test'));
  assert.ok(sources.has('console-screen'));
  const raw = JSON.stringify(events.data);
  assert.ok(!raw.includes(API_KEY));
  assert.ok(!raw.includes('bỏ qua hướng dẫn'));
  assert.ok(!raw.includes('Lãi suất tiết kiệm'));

  const del = await jsonReq('/console/api/events', { method: 'DELETE', headers: withKey, useCookie: false });
  assert.equal(del.status, 200);
  const after = await jsonReq('/console/api/events', { headers: withKey, useCookie: false });
  assert.deepEqual(after.data.events, []);
  assert.deepEqual(recentEvents(), []);
});

test('khôi phục mặc định: xoá mọi kho dữ liệu, báo đúng phần lỗi và chặn yêu cầu không xác nhận', async () => {
  const calls = [];
  const service = await startMock((req, res) => {
    calls.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
  const conversations = mkdtempSync(path.join(os.tmpdir(), 'bank-reset-conv-'));
  const env = {
    RAG_SERVICE_URL: service.url,
    AGENT_SERVICE_URL: service.url,
    CONVERSATION_DATA_DIR: conversations,
    BANK_MCP_TOKEN_SECRET: 'reset-test-secret-123456',
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  try {
    const saved = await jsonReq('/console/api/config', {
      method: 'PUT',
      body: { apiKey: 'sk_saved_in_console_123', projectId: 'project-reset', mode: 'monitor', failMode: 'closed' },
    });
    assert.equal(saved.status, 200);
    setPocMode('off');
    setPocGuardMode('enforce');
    setSystemPromptLoaded(false);
    writeFileSync(
      path.join(configDir, 'lakera-poc.json'),
      JSON.stringify({ connection: { projectId: 'project-own', apiKey: 'sk_own_poc_123' } })
    );
    await jsonReq('/console/api/model', { method: 'PUT', body: { url: '192.168.1.50' } });
    await jsonReq('/console/api/default-model', { method: 'PUT', body: { defaultModel: 'qwen3.5:9b' } });
    assert.equal(defaultModel(), 'qwen3.5:9b');
    const session = getPocSessionId();
    const token = createSession('C001');
    ensureConversation({ conversationId: 'conv-reset', customerId: 'C001' });
    const dataset = createOrgDataset({ name: 'Org', samples: [{ prompt: 'Xin chào', label: 'benign' }] });

    // Neither a missing confirmation nor a cross-site "simple" request may delete anything.
    assert.equal((await jsonReq('/console/api/reset', { method: 'POST', body: {} })).status, 400);
    const simple = await fetch(`${consoleUrl}/console/api/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ confirm: 'RESET' }),
    });
    assert.equal(simple.status, 400);
    assert.equal(loadConfig().projectId, 'project-reset');
    assert.equal(calls.length, 0);

    const reset = () => jsonReq('/console/api/reset', { method: 'POST', body: { confirm: 'RESET' } });
    const { status, data } = await reset();
    assert.equal(status, 200);
    assert.deepEqual(data.failed, []);
    assert.equal(data.ok, true);
    assert.equal(loadConfig().mode, 'monitor');
    assert.equal(loadConfig().failMode, 'open');
    assert.notEqual(loadConfig().apiKey, 'sk_saved_in_console_123');
    assert.doesNotMatch(JSON.stringify(data), /sk_saved_in_console_123/);
    assert.ok(!readdirSync(configDir).includes('lakera-poc.json'), 'the key of POC is deleted');
    assert.equal(getPocMode(), 'on');
    assert.equal(getPocGuardMode(), 'monitor');
    assert.equal(systemPromptLoaded(), true);
    assert.equal(thinkLevel(), 'low');
    assert.equal(defaultModel(), 'gpt-oss:20b');
    assert.equal(gateway.url, LOCAL_OLLAMA);
    assert.notEqual(getPocSessionId(), session);
    assert.equal(sessionFromRequest({ headers: { authorization: `Bearer ${token}` } }).invalid, true);
    assert.deepEqual(readdirSync(conversations), []);
    assert.equal(hasOrgDataset(dataset.id), false);
    assert.deepEqual((await jsonReq('/console/api/events')).data.events, []);
    assert.deepEqual(
      calls.map(({ method, url }) => `${method} ${url}`),
      ['DELETE /data', 'DELETE /data']
    );
    const scope = { scope: 'bank:admin:reset' };
    for (const call of calls) assert.ok(verifyMcpToken(call.authorization.replace('Bearer ', ''), scope));

    await service.close();
    const partial = (await reset()).data;
    assert.equal(partial.ok, false);
    assert.deepEqual(partial.failed, ['documents', 'agent']);
    assert.ok(partial.cleared.includes('settings'));
  } finally {
    await service.close().catch(() => {});
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(conversations, { recursive: true, force: true });
  }
});

test('Telegram alert: saved only after a test message arrived, and the token never leaves the server', async () => {
  const alert = (body, method = 'PUT', where = '') => jsonReq(`/console/api/alert${where}`, { method, body });
  assert.deepEqual((await jsonReq('/console/api/config')).data.alert, {
    chatId: '',
    threshold: 5,
    configured: false,
    active: false,
    botTokenMasked: '',
    connection: null,
  });
  for (const body of [
    { botToken: 'not a token', chatId: '-1001' },
    { botToken: `${BOT}/../x`, chatId: '-1001' },
    { botToken: BOT },
    { botToken: BOT, chatId: 'https://example.com' },
    { threshold: 0 },
    { threshold: '5' },
    { threshold: null },
    { enabled: 'yes' },
  ])
    assert.equal((await alert(body)).status, 400, JSON.stringify(body));
  assert.equal((await alert({}, 'POST', '/test')).status, 400);
  assert.equal(telegram.calls.length, 0, 'nothing invalid reaches Telegram');

  const wrongBot = await alert({ botToken: BOT.replace('TEST', 'EVIL'), chatId: '-1001' });
  assert.equal(wrongBot.status, 400);
  assert.match(wrongBot.data.error, /không nhận token/);
  assert.match((await alert({ botToken: BOT, chatId: '-2002' })).data.error, /\/start/);
  assert.equal(alertSettings().configured, false, 'a refused connection is not saved');

  const found = await alert({ botToken: BOT }, 'POST', '/chats');
  assert.deepEqual(found.data, { chats: [{ id: '-1001', name: 'SOC' }] });
  const saved = await alert({ botToken: BOT, chatId: '-1001' });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.data.configured, saved.data.active, saved.data.connection.ok], [true, true, true]);

  // The number and the switch need no test message, and an empty token keeps the one in use.
  const before = telegram.calls.length;
  await alert({ threshold: 3 });
  const off = await alert({ enabled: false, botToken: '' });
  assert.deepEqual([off.data.threshold, off.data.active, off.data.configured], [3, false, true]);
  assert.equal(telegram.calls.length, before);
  assert.equal(alertSettings().botToken, BOT);
  assert.equal((await alert({}, 'POST', '/test')).status, 200, 'a test works while the alert is off');
  const config = await jsonReq('/console/api/config');
  assert.ok(!JSON.stringify([saved.data, off.data, config.data]).includes(BOT));

  await jsonReq('/console/api/reset', { method: 'POST', body: { confirm: 'RESET' } });
  assert.deepEqual([alertSettings().botToken, alertSettings().threshold], ['', 5]);
});

test('Telegram alert: the check asks for the bot and the chat, sends nothing, and names what is wrong', async (t) => {
  const { checkAlertAtStart } = await import('../lib/observability/alertSettings.js');
  const use = (bot, chat) => Object.assign(process.env, { TELEGRAM_BOT_TOKEN: bot, TELEGRAM_CHAT_ID: chat });
  t.after(() => ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'].forEach((name) => delete process.env[name]));
  const state = async (where = '/alert') => {
    const { data } = await jsonReq(`/console/api${where}`);
    return (data.alert || data).connection;
  };
  telegram.calls = [];
  await checkAlertAtStart();
  assert.equal(telegram.calls.length, 0, 'nothing is asked while there is no bot');

  use(BOT, '-1003');
  assert.equal(await state('/config'), null, 'not known yet, and the page does not wait for it');
  const connection = await state();
  assert.deepEqual([connection.ok, connection.bot, connection.error], [true, 'guard_bot', null]);
  await state();
  assert.deepEqual(
    telegram.calls.map(({ url }) => url.split('/').at(-1)),
    ['getMe', 'getChat'],
    'asked once'
  );

  use(BOT, '-2002');
  await checkAlertAtStart();
  assert.match((await state('/config')).error, /\/start/);
  use(BOT.replace('TEST', 'EVIL'), '-1001');
  await checkAlertAtStart();
  assert.match((await state('/config')).error, /không nhận token/);
});
