// The Guardrail Console page itself (backend/console-ui) in a browser DOM, with its API stubbed.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import axe from 'axe-core';
import { JSDOM } from 'jsdom';

const read = (name) => readFileSync(resolve(import.meta.dirname, '../../backend/console-ui', name), 'utf8');
const html = read('index.html');
const script = read('app.js');
const axeSource = axe.source;

const CONFIG = {
  enabled: true,
  hasApiKey: true,
  apiKeyMasked: 'abc••••xyz',
  hasPlatformApiKey: false,
  projectId: 'project-1',
  baseUrl: 'https://api.lakera.ai',
  mode: 'enforce',
  failMode: 'open',
  timeoutMs: 5000,
  screenInput: true,
  screenOutput: false,
  breakdown: true,
  ignoredDetectors: ['pii/name'],
};
const LOCAL = 'http://host.docker.internal:11434';
const MODEL = {
  ollama: {
    local: LOCAL,
    url: LOCAL,
    ok: true,
    error: null,
    models: [
      { name: 'gpt-oss:20b', installed: true },
      { name: 'qwen3.5:9b', installed: false },
    ],
  },
  defaultModel: 'gpt-oss:20b',
  chatModels: ['gpt-oss:20b', 'qwen3.5:9b'],
};
const EVENT = { ts: '2026-01-02T03:04:05Z', source: 'chat', stage: 'input', latencyMs: 300, detectors: [] };

let dom;
afterEach(() => dom?.window.close());

const settle = () => new Promise((done) => setTimeout(done, 20));

const CASES = ['TC-001', 'TC-002', 'TC-025'].map((id) => ({ id, name: `Case ${id}` }));
async function open({
  connections = { chat: { configured: true }, poc: { configured: true }, consoleCases: [] },
  config = {},
  status = { configured: true, active: true, missing: [] },
  events = [],
  language = 'vi',
  connectionTest = null,
} = {}) {
  const calls = [];
  const saved = { ...CONFIG, ...config };
  dom = new JSDOM(html, { url: 'http://localhost/console/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  window.localStorage.setItem('guardlab-language', language);
  window.scrollTo = () => {};
  window.Element.prototype.scrollIntoView = () => {};
  window.HTMLCanvasElement.prototype.getContext = () => null;
  window.fetch = async (url, init = {}) => {
    const path = new URL(url, 'http://localhost').pathname.replace('/console/api', '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method || 'GET', path, body });
    const reply = (data, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => data });
    if (path === '/events') return reply({ events });
    if (path === '/screen') return reply({ ok: true, detected: false, latencyMs: 10, requestId: 'req-1' });
    if (path === '/test') {
      const testedAt = new Date().toISOString();
      return reply(
        body.apiKey === 'sk_good_key'
          ? { ok: true, latencyMs: 120, testedAt }
          : { ok: false, error: 'Lakera 401', testedAt }
      );
    }
    if (path === '/model' && init.method === 'PUT') {
      if (body.url === '192.168.1.99') return reply({ error: 'Cannot reach Ollama' }, false);
      return reply({ ok: true, ollama: { ...MODEL.ollama, url: `http://${body.url}:11434` } });
    }
    if (path === '/model') return reply(structuredClone(MODEL));
    if (path === '/default-model') return reply({ ok: true, defaultModel: body.defaultModel });
    if (path === '/lakera/cases') {
      if (init.method === 'PUT') return reply({ ...connections, consoleCases: body.cases });
      return reply({ cases: CASES });
    }
    if (init.method === 'PUT') {
      if (body.timeoutMs === 600) return reply({ error: 'refused' }, false);
      const { apiKey, ...rest } = body;
      Object.assign(saved, rest, apiKey && { hasApiKey: true, apiKeyMasked: 'sk_••••_key' });
    }
    return reply({
      config: { ...saved },
      status,
      connectionTest,
      systemPrompt: true,
      thinkLevel: 'medium',
      connections,
    });
  };
  window.eval(script);
  await settle();
  const $ = (id) => window.document.getElementById(id);
  const type = (id, value) => {
    $(id).value = value;
    $(id).dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const click = async (target) => {
    (typeof target === 'string' ? $(target) : target).click();
    await settle();
  };
  return { window, document: window.document, $, type, click, calls };
}

test('the save bar appears only for real changes, names them, and only they are sent', async () => {
  const { $, document, type, click, calls } = await open();
  expect($('save-bar').hidden).toBe(true);

  await click('f-screenOutput');
  type('f-timeout', '8000');
  expect($('save-bar').hidden).toBe(false);
  expect($('dirty-badge').textContent).toBe('2 thay đổi chưa lưu');
  expect($('dirty-list').textContent).toBe('Thời gian chờ, Kiểm duyệt đầu ra');
  expect($('flow-output').className).toContain('is-enforce');
  expect($('screen-note').textContent).toContain('cấu hình đã lưu');

  // Putting a value back by hand is not a change.
  type('f-timeout', '5000');
  expect($('dirty-badge').textContent).toBe('1 thay đổi chưa lưu');

  document.dispatchEvent(
    new dom.window.KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
  );
  await settle();
  expect(calls.filter((c) => c.method === 'PUT')).toEqual([
    { method: 'PUT', path: '/config', body: { screenOutput: true } },
  ]);
  expect($('save-bar').hidden).toBe(true);
  expect($('form-msg').className).toBe('banner success');

  // Nothing left to save.
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
  await settle();
  expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
});

test('the key icon holds the Lakera connection and saves it only after Lakera accepted it', async () => {
  const { $, document, window, type, click, calls } = await open();
  const menu = $('lakera-menu');
  const sent = () => calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.path, c.body]);
  expect($('lakera-form').contains($('f-apiKey'))).toBe(true);
  menu.open = true;
  await settle();
  expect($('f-projectId').value).toBe('project-1');
  expect($('f-apiKey').placeholder).toBe('abc••••xyz');
  expect($('lakera-btn').hidden, 'nothing to save').toBe(true);

  // Refused: nothing is saved, the reason and the input stay, and the saved connection is not called broken.
  type('f-projectId', 'project-2');
  type('f-apiKey', 'sk_wrong_key');
  expect($('lakera-btn').textContent).toBe('Kiểm tra và lưu');
  expect($('save-bar').hidden, 'not part of the policy form').toBe(true);
  await click('lakera-btn');
  expect(sent()).toEqual([['POST', '/test', { projectId: 'project-2', apiKey: 'sk_wrong_key' }]]);
  expect($('test-result').querySelector('[role="alert"]').textContent).toBe('Chưa lưu. Lakera 401');
  expect(menu.open).toBe(true);
  expect($('f-apiKey').value).toBe('sk_wrong_key');
  expect($('connection-status').textContent).toBe('Chưa kiểm tra');

  // Coming back from another tab, for example with the key, keeps what was typed.
  document.dispatchEvent(new window.Event('visibilitychange'));
  await settle();
  expect($('f-projectId').value).toBe('project-2');

  type('f-apiKey', 'sk_good_key');
  await click('lakera-btn');
  const body = { projectId: 'project-2', apiKey: 'sk_good_key' };
  expect(sent().slice(1)).toEqual([
    ['POST', '/test', body],
    ['PUT', '/config', body],
  ]);
  expect(menu.open).toBe(false);
  expect($('toast').textContent).toBe('Đã lưu kết nối Lakera của Console');
  expect($('connection-status').textContent).toBe('Đã kết nối');
  expect($('test-result').textContent).toBe('');
  expect($('lakera-btn').hidden).toBe(true);
  expect($('f-apiKey').value).toBe('');
  expect($('f-apiKey').placeholder).toBe('sk_••••_key');
});

test('an empty project is refused, and closing the panel drops what was not saved', async () => {
  const { $, type, click, calls } = await open();
  $('lakera-menu').open = true;
  type('f-projectId', '');
  await click('lakera-btn');
  expect($('test-result').textContent).toBe('Chưa lưu. Cần cả Project ID và API key.');
  expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  $('lakera-menu').open = false;
  await settle();
  expect($('f-projectId').value).toBe('project-1');
  expect($('test-result').textContent).toBe('');
});

test('the Console chooses which POC cases use its connection, without a Guard call', async () => {
  const own = { projectId: 'project-own', apiKeyMasked: 'sk_••••0003', configured: true };
  const { $, document, click, calls } = await open({
    connections: { chat: own, poc: own, consoleCases: ['TC-002'] },
  });
  const menu = $('lakera-menu');
  const boxes = () => [...$('case-list').querySelectorAll('input')];
  const picked = () => boxes().flatMap((box) => (box.checked ? box.value : []));
  const sent = () => calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.path, c.body]);
  menu.open = true;
  await settle();
  expect(picked()).toEqual(['TC-002']);
  expect($('cases-count').textContent).toBe('1/3');
  expect($('cases-all').indeterminate).toBe(true);
  expect($('case-list').textContent).toContain('TC-025, 026');
  expect($('lakera-btn').hidden).toBe(true);

  await click(boxes()[2]);
  expect($('lakera-btn').textContent).toBe('Lưu');
  // Another language changes the names, not the choice that is not saved yet.
  await click(document.querySelector('[data-lang-choice="en"]'));
  expect(picked()).toEqual(['TC-002', 'TC-025']);
  await click(document.querySelector('[data-lang-choice="vi"]'));
  await click('lakera-btn');
  expect(sent()).toEqual([['PUT', '/lakera/cases', { cases: ['TC-002', 'TC-025'] }]]);
  expect(menu.open).toBe(false);
  expect($('toast').textContent).toBe('Đã lưu: 2 test case POC dùng Lakera của Console');

  // Closing drops what was not saved; "all" chooses and clears every case.
  menu.open = true;
  await settle();
  await click('cases-all');
  expect(picked()).toHaveLength(3);
  menu.open = false;
  await settle();
  menu.open = true;
  await settle();
  expect(picked()).toEqual(['TC-002', 'TC-025']);
});

test('a refused save keeps the changes and shows the reason until it is closed', async () => {
  const { $, type, click } = await open();
  type('f-timeout', '600');
  await click('save-btn');
  expect($('form-msg').hidden).toBe(false);
  expect($('form-msg-text').textContent).toBe('refused');
  expect($('save-bar').hidden).toBe(false);
  await click('form-msg-close');
  expect($('form-msg').hidden).toBe(true);
  await click('reload-btn');
  expect($('f-timeout').value).toBe('5000');
  expect($('save-bar').hidden).toBe(true);
});

test('leaving the page asks first only while something is unsaved', async () => {
  const { window, type } = await open();
  const leave = () => !window.dispatchEvent(new window.Event('beforeunload', { cancelable: true }));
  expect(leave()).toBe(false);
  type('f-ignoredDetectors', 'pii/name, pii/email');
  expect(leave()).toBe(true);
});

test('Chat and POC without a connection are named with a link, and the path does not claim to screen', async () => {
  const none = { projectId: '', apiKeyMasked: '', configured: false };
  const { $ } = await open({
    connections: { chat: none, poc: none, consoleCases: [] },
    status: { configured: false, active: false, missing: ['apiKey', 'projectId'] },
  });
  expect($('readiness-title').textContent).toBe('Cần hoàn tất cấu hình');
  expect($('readiness-sub').textContent).toBe('Chưa có kết nối Lakera: Chat, POC');
  const links = [...$('readiness-sub').querySelectorAll('a')];
  expect(links.map((link) => link.getAttribute('href'))).toEqual(['/', '/poc']);
  expect($('flow-input').className).toContain('is-off');
  expect($('flow-input').textContent).toContain('Chưa hoạt động');
});

test('the quick check needs the connection of the Console', async () => {
  const { $, type } = await open({ config: { hasApiKey: false, projectId: '' } });
  expect($('readiness-title').textContent, 'Chat and POC do not need it').toBe('Guardrail đang hoạt động');
  type('screen-input', 'xin chào');
  expect($('screen-btn').disabled).toBe(true);
});

test('the page warns when the guardrail is on but both screening steps are off', async () => {
  const { $ } = await open({ config: { screenInput: false } });
  expect($('readiness-title').textContent).toBe('Guardrail bật nhưng chưa kiểm duyệt');
  expect($('readiness-orb').className).toContain('is-warn');
});

test('Guard ON/OFF applies at once, locks the screening switches and keeps unsaved edits', async () => {
  const { $, type, click, calls } = await open();
  const icon = $('guard-toggle');
  expect(icon.getAttribute('aria-pressed')).toBe('true');
  expect(icon.title).toBe('Guard ON · Enforce');
  type('f-timeout', '8000');

  await click(icon);
  expect(calls.filter((c) => c.method === 'PUT')).toEqual([
    { method: 'PUT', path: '/config', body: { enabled: false } },
  ]);
  expect(icon.getAttribute('aria-pressed')).toBe('false');
  expect(icon.title).toBe('Guard OFF');
  expect($('guard-panel').hidden, 'Guard OFF shows a message only').toBe(true);
  expect($('toast').textContent).toBe('Mặc định của toàn hệ thống: Guard OFF');
  expect($('readiness-title').textContent).toBe('Guardrail đang tắt');
  expect($('f-screenInput').disabled).toBe(true);
  expect($('flow-input').className).toContain('is-off');
  expect($('f-timeout').value).toBe('8000');
  expect($('dirty-badge').textContent).toBe('1 thay đổi chưa lưu');

  await click(icon);
  expect(calls.filter((c) => c.method === 'PUT').at(-1).body).toEqual({ enabled: true });
  expect($('guard-panel').hidden, 'Guard ON shows Enforce and Monitor').toBe(false);
  expect($('f-screenInput').disabled).toBe(false);
  expect($('toast').textContent).toBe('Mặc định của toàn hệ thống: Guard ON · Enforce');
});

test('Enforce and Monitor sit in Guard ON, apply at once and exist only there', async () => {
  const { $, document, type, click, calls } = await open();
  const mode = (name) => document.querySelector(`[data-mode-choice="${name}"]`);
  expect($('guard-panel').contains(mode('monitor'))).toBe(true);
  expect(document.querySelector('#config-form').textContent).not.toMatch(/Khi phát hiện rủi ro|Enforce|Monitor/);
  type('f-timeout', '8000');
  await click(mode('monitor'));
  expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ mode: 'monitor' }]);
  expect(mode('monitor').getAttribute('aria-pressed')).toBe('true');
  expect($('guard-modes').className, 'coloured by mode, as in POC').toContain('is-monitor');
  expect($('guard-mode-note').hidden, 'only a warning is shown').toBe(true);
  expect($('flow-input').className).toContain('is-monitor');
  expect($('toast').textContent).toContain('Guard ON · Monitor');
  expect($('dirty-list').textContent, 'the unsaved edit stays').toBe('Thời gian chờ');
});

test('the down arrow opens the mode without switching Guard off, and Escape closes it', async () => {
  const { $, window, calls } = await open();
  const press = (key) => $('guard-toggle').dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
  press('ArrowDown');
  expect($('guard-panel').hidden).toBe(false);
  expect($('guard-toggle').getAttribute('aria-expanded')).toBe('true');
  press('Escape');
  expect($('guard-panel').hidden).toBe(true);
  expect(calls.filter((c) => c.method === 'PUT')).toEqual([]);
});

test('Guard ON without a Lakera key warns in the menu', async () => {
  const { $ } = await open({ config: { hasApiKey: false }, status: { active: false, missing: ['apiKey'] } });
  expect($('guard-toggle').className).toContain('is-warn');
  expect($('guard-mode-note').hidden).toBe(false);
  expect($('guard-mode-note').textContent).toContain('thiếu API key');
});

test('the test at the start of the backend is shown, unless this browser has a newer one', async () => {
  const at = (time) => new Date(time).toISOString();
  const { $, calls } = await open({ connectionTest: { ok: true, latencyMs: 90, testedAt: at(1_000) } });
  expect($('connection-status').textContent).toBe('Đã kết nối');
  expect($('test-result').textContent).toBe('');
  expect($('lakera-btn').hidden).toBe(true);
  $('lakera-form').requestSubmit(); // Enter in a field, with nothing to save
  await settle();
  expect(calls.some((c) => c.path === '/test')).toBe(false);
});

test('a failed connection shows its reason and a button to test again, not as a fault of Chat and POC', async () => {
  const { $, document, window, click } = await open({
    connectionTest: { ok: false, error: 'Lakera 503', testedAt: new Date(1_000).toISOString() },
  });
  $('lakera-menu').open = true;
  await settle();
  expect($('connection-status').textContent).toBe('Lỗi kết nối');
  expect($('test-result').textContent).toBe('Lakera 503');
  expect($('readiness-orb').className).toContain('is-ok');
  expect($('lakera-btn').textContent).toBe('Kiểm tra kết nối');
  await click('lakera-btn'); // refused by the mock, and newer than the test at the start
  expect($('test-result').textContent).toBe('Lakera 401');
  document.dispatchEvent(new window.Event('visibilitychange'));
  await settle();
  expect($('test-result').textContent).toBe('Lakera 401');
});

test('a screened message leads to its entry in the log', async () => {
  const { $, document, type, click } = await open({ events: [{ ...EVENT, action: 'allowed', requestId: 'req-1' }] });
  expect($('screen-btn').disabled).toBe(true);
  type('screen-input', 'xin chào');
  await click('screen-btn');
  await click($('screen-result').querySelector('.link-btn'));
  expect(document.querySelector('.console-view[data-view="events"]').hidden).toBe(false);
  expect($('events-search').value).toBe('req-1');
  expect($('events-body').querySelectorAll('[data-copy]')).toHaveLength(1);
});

test('a blocked call is counted once, not also as flagged', async () => {
  const { $, document, click } = await open({
    events: [
      { ...EVENT, action: 'blocked', blocked: true, flagged: true, requestId: 'a' },
      { ...EVENT, action: 'reported', flagged: true, requestId: 'b' },
      { ...EVENT, action: 'allowed', requestId: 'c' },
    ],
  });
  await click(document.querySelector('.view-tab[data-view="events"]'));
  const counts = ['total', 'blocked', 'flagged', 'allowed', 'error'].map((id) => $(`event-${id}`).textContent);
  expect(counts).toEqual(['3', '1', '1', '1', '0']);
  await click(document.querySelector('[data-filter="reported"]'));
  expect([...$('events-body').querySelectorAll('[data-copy]')].map((b) => b.dataset.copy)).toEqual(['b']);
});

test('both views have no automatically detectable accessibility violations in either language', async () => {
  for (const language of ['vi', 'en']) {
    const { window, document, click } = await open({
      language,
      events: [{ ...EVENT, action: 'allowed', requestId: 'a' }],
    });
    window.eval(axeSource);
    const check = async () => {
      const result = await window.axe.run(document, { rules: { 'color-contrast': { enabled: false } } });
      return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`);
    };
    await click('f-screenOutput');
    expect(await check()).toEqual([]);
    document.getElementById('lakera-menu').open = true;
    expect(await check()).toEqual([]);
    await click(document.querySelector('.view-tab[data-view="events"]'));
    expect(await check()).toEqual([]);
    window.close();
  }
});

test('Ollama can move to another machine, and an address that does not answer changes nothing', async () => {
  const { $, document, window, type, click, calls } = await open();
  const puts = () => calls.filter((c) => c.method === 'PUT').map(({ path, body }) => [path, body]);
  expect($('ollama-status').textContent).toBe('Đang dùng host.docker.internal:11434');
  expect($('ollama-address').hidden).toBe(true);
  expect($('ollama-btn').textContent).toBe('Kiểm tra lại');
  expect($('ollama-missing').textContent).toContain('ollama pull qwen3.5:9b');

  await click(document.querySelector('input[name="ollamaPlace"][value="remote"]'));
  expect(document.activeElement).toBe($('f-ollamaUrl'));
  expect($('ollama-btn').disabled).toBe(true);
  type('f-ollamaUrl', '192.168.1.99');
  expect($('ollama-btn').textContent).toBe('Kiểm tra và áp dụng');
  await click('ollama-btn');
  expect($('ollama-error').textContent).toBe('Cannot reach Ollama');
  expect($('f-ollamaUrl').value).toBe('192.168.1.99');
  expect($('ollama-status').textContent).toBe('Đang dùng host.docker.internal:11434');

  type('f-ollamaUrl', '192.168.1.50');
  $('f-ollamaUrl').dispatchEvent(
    new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  );
  await settle();
  expect($('ollama-error').hidden).toBe(true);
  expect($('ollama-status').textContent).toBe('Đang dùng 192.168.1.50:11434');
  expect($('f-ollamaUrl').value).toBe('192.168.1.50:11434');
  expect($('ollama-btn').textContent).toBe('Kiểm tra lại');

  // Back to this machine.
  await click(document.querySelector('input[name="ollamaPlace"][value="local"]'));
  expect($('ollama-btn').textContent).toBe('Kiểm tra và áp dụng');
  expect(puts()).toEqual([
    ['/model', { url: '192.168.1.99' }],
    ['/model', { url: '192.168.1.50' }],
  ]);
  // It is not part of the form with the Save button.
  expect($('save-bar').hidden).toBe(true);
});

test('the default model applies at once and marks models that are not installed', async () => {
  const { $, window, calls } = await open({ language: 'en' });
  const select = $('f-defaultModel');
  expect([...select.options].map((option) => option.textContent)).toEqual([
    'gpt-oss:20b',
    'qwen3.5:9b (not installed)',
  ]);
  select.value = 'qwen3.5:9b';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  await settle();
  expect(calls.at(-1)).toEqual({ method: 'PUT', path: '/default-model', body: { defaultModel: 'qwen3.5:9b' } });
  expect(select.value).toBe('qwen3.5:9b');
  expect($('toast').textContent).toBe('Default model: qwen3.5:9b');
});
