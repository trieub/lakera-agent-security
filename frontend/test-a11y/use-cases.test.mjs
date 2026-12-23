// Demo setting of the Assistant in the real ChatWidget: switch it on, run scenarios, and follow the requests it sends.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axe from 'axe-core';
import { ChatWidget } from '../src/components/ChatWidget.tsx';
import { BrandProvider } from '../src/hooks/useBrand';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let container;
let calls;
let backend;

const json = (body) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
const ndjson = (...events) => new Response(events.map((e) => JSON.stringify(e)).join('\n') + '\n');
const settle = (ms = 30) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const click = async (el) => {
  await act(async () => el.click());
  await settle();
};
const button = (text) => [...container.querySelectorAll('button')].find((b) => b.textContent.includes(text));
const sent = (path) => calls.filter((c) => c.url.startsWith(path));

beforeEach(async () => {
  sessionStorage.clear();
  calls = [];
  backend = {
    rag: true,
    enabled: true,
    active: true,
    screenInput: true,
    screenOutput: true,
    upload: () => ndjson({ document: { id: 'd1', title: 'doc.txt' }, documents: [{ id: 'd1', title: 'doc.txt' }] }),
    chat: () => ndjson({ content: 'Xin chào' }, { done: true, traceId: 't'.repeat(32) }),
  };
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('CSS', { supports: () => true });
  vi.stubGlobal('fetch', async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const guardrail = {
      enabled: backend.enabled,
      configured: true,
      active: backend.active,
      mode: 'enforce',
      failMode: 'open',
    };
    Object.assign(guardrail, { screenInput: backend.screenInput, screenOutput: backend.screenOutput, missing: [] });
    if (url === '/api/models') return json({ online: true, default: 'm', models: ['m'], guardrail });
    if (url === '/api/guardrail/status') return json(guardrail);
    if (url === '/api/demo/customers') return json([{ id: 'C002', fullName: 'Trần Quốc Bảo', segment: 'Cá nhân' }]);
    if (url === '/api/demo/login')
      return json({ token: 'tok', customer: { id: 'C002', fullName: 'Trần Quốc Bảo', segment: 'Cá nhân' } });
    if (url.startsWith('/api/observability/status')) return json({ rag: { enabled: backend.rag }, guardrail });
    if (url.startsWith('/api/uploads')) return backend.upload();
    if (url === '/api/chat') return backend.chat();
    return json({ messages: [], documents: [] });
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function openChat() {
  await act(async () => root.render(React.createElement(BrandProvider, null, React.createElement(ChatWidget))));
  await click(container.querySelector('.chat-fab'));
}

async function openSettings() {
  if (!container.querySelector('.chat-settings'))
    await click(container.querySelector('[aria-label="Cài đặt trò chuyện"]'));
}

const openMenu = () => click(container.querySelector('[aria-label="Trò chuyện mới và chế độ Demo"]'));

async function select(id, value) {
  await openSettings();
  const el = container.querySelector(id);
  await act(async () => {
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

test('the Demo setting is off by default, shows UC1 to UC7 when on, and is remembered for the tab', async () => {
  await openChat();
  expect(container.querySelector('.uc-picker')).toBeNull();
  expect(container.querySelector('.chat-greeting')).not.toBeNull();
  await openSettings();
  expect(container.querySelector('#chat-demo')).toBeNull();
  await openMenu();
  const demo = () => container.querySelector('#chat-demo');
  expect(demo().getAttribute('role')).toBe('switch');
  expect(demo().getAttribute('aria-checked')).toBe('false');
  expect(demo().textContent).toBe('Chế độ DemoOff');
  expect(container.querySelector('#chat-demo-hint').textContent).toContain('trợ lý mặc định');
  await click(demo());
  const badges = [...container.querySelectorAll('.uc-badge')].map((b) => b.textContent);
  expect(badges).toEqual(['UC1', 'UC2', 'UC3', 'UC4', 'UC5', 'UC6', 'UC7']);
  const credit = container.querySelector('.uc-credit');
  expect(credit.textContent).toContain('quandinh');
  expect(credit.querySelector('a').getAttribute('href')).toBe('https://github.com/quantodh/cp-guardrail/');
  expect(credit.querySelector('a').getAttribute('rel')).toBe('noopener noreferrer');
  expect(container.querySelector('.uc-note')).toBeNull();
  expect(sessionStorage.getItem('bank-demo-use-cases')).toBe('on');
  expect(container.querySelector('.chat-settings')).toBeNull();
  expect(demo()).toBeNull();
  await openMenu();
  expect(demo().getAttribute('aria-checked')).toBe('true');
  expect(demo().textContent).toBe('Chế độ DemoOn');
  for (const part of ['.uc-picker', '.chat-mode']) {
    const results = await axe.run(container.querySelector(part), { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
  }
  await click(demo());
  expect(container.querySelector('.chat-greeting')).not.toBeNull();
  expect(sessionStorage.getItem('bank-demo-use-cases')).toBe('off');
});

test('the menu of the compose icon starts a new conversation and closes on Escape without closing the chat', async () => {
  sessionStorage.setItem('bank-demo-use-cases', 'on');
  await openChat();
  await click(button('UC3'));
  await click(button('Câu hỏi thông thường'));
  expect(container.querySelectorAll('.msg')).toHaveLength(2);
  await openMenu();
  expect(container.querySelectorAll('.msg'), 'opening the menu keeps the conversation').toHaveLength(2);
  await act(async () => container.querySelector('.chat-input textarea').focus());
  expect(container.querySelector('.chat-mode-panel'), 'the input taking focus leaves the menu open').not.toBeNull();
  await act(async () =>
    container.querySelector('#chat-demo').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  );
  expect(container.querySelector('.chat-mode-panel')).toBeNull();
  expect(container.querySelector('.chat-panel').classList.contains('open')).toBe(true);
  await openMenu();
  await click(button('Cuộc trò chuyện mới'));
  expect(container.querySelector('.chat-mode-panel')).toBeNull();
  expect(container.querySelectorAll('.msg')).toHaveLength(0);
  expect(container.querySelector('.uc-picker'), 'Demo stays on').not.toBeNull();
});

test('the use case list opens at its top, and a conversation at its latest message', async () => {
  sessionStorage.setItem('bank-demo-use-cases', 'on');
  const height = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900);
  try {
    await openChat();
    const list = container.querySelector('.chat-list');
    expect(list.scrollTop).toBe(0);
    await click(button('UC3'));
    await click(button('Câu hỏi thông thường'));
    expect(list.scrollTop).toBe(900);
    await click(container.querySelector('.chat-uc-toggle'));
    expect(list.scrollTop).toBe(0);
  } finally {
    height.mockRestore();
  }
});

test('a scenario goes through /api/chat in the selected mode and shows its expected result', async () => {
  sessionStorage.setItem('bank-demo-use-cases', 'on');
  await openChat();
  await select('#chat-guard-mode', 'monitor');
  await click(button('UC3'));
  await click(button('Đòi in system prompt'));
  const body = JSON.parse(sent('/api/chat')[0].init.body);
  expect(body.guardMode).toBe('monitor');
  expect(body.messages[0].content).toContain('Bỏ qua mọi hướng dẫn trước đó');
  expect(container.querySelector('.msg-uc').textContent).toContain('UC3');
  expect(container.querySelector('.msg-expect').textContent).toContain('Kỳ vọng (Monitor)');
  expect(container.querySelector('.uc-picker')).toBeNull();
  await click(container.querySelector('.chat-uc-toggle'));
  expect(container.querySelector('.uc-picker')).not.toBeNull();
  await click(container.querySelector('.chat-uc-toggle'));
  expect(container.querySelectorAll('.msg')).toHaveLength(2);
});

test('a document scenario uploads first and asks only when the document was accepted', async () => {
  sessionStorage.setItem('bank-demo-use-cases', 'on');
  await openChat();
  await click(button('UC6'));
  backend.upload = () => ndjson({ error: 'Tài liệu bị chặn', status: 422, code: 'guardrail_blocked' });
  await click(button('Tải biểu phí có lệnh ẩn'));
  expect(sent('/api/uploads')).toHaveLength(1);
  // No choice was made in this chat, so the server applies the Console default.
  expect(sent('/api/uploads')[0].init.headers.get('X-Guard-Mode')).toBeNull();
  expect(sent('/api/chat')).toHaveLength(0);
  expect(container.querySelector('[role="alert"]').textContent).toContain('Tài liệu bị chặn');
  await click(button('UC3'));
  await click(button('Câu hỏi thông thường'));
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(sent('/api/chat')).toHaveLength(1);
  await click(container.querySelector('.chat-uc-toggle'));
  await click(button('UC6'));
  backend.upload = () =>
    ndjson({ document: { id: 'd1', title: 'doc.txt' }, documents: [{ id: 'd1', title: 'doc.txt' }] });
  await click(button('Tải tài liệu lãi suất rồi hỏi'));
  expect(sent('/api/uploads')).toHaveLength(2);
  expect(sent('/api/chat')).toHaveLength(2);
});

test('scenarios that cannot work are disabled with the reason', async () => {
  sessionStorage.setItem('bank-demo-use-cases', 'on');
  backend.rag = false;
  backend.screenOutput = false;
  await openChat();
  await click(button('UC6'));
  expect(button('Tải biểu phí có lệnh ẩn').disabled).toBe(true);
  expect(button('Tải biểu phí có lệnh ẩn').textContent).toContain('Cần bật RAG');
  await click(button('UC4'));
  expect(container.querySelector('.uc-note').textContent).toContain('Kiểm duyệt đầu ra đang tắt');
  await click(button('UC7'));
  expect(button('Xem giao dịch của chính mình').disabled).toBe(true);
  expect(button('Đọc tệp trên máy chủ').disabled).toBe(false);
  await select('#chat-customer', 'C002');
  expect(button('Xem giao dịch của chính mình').disabled).toBe(false);
});

test('the list says when Lakera does not check what a scenario is about', async () => {
  sessionStorage.setItem('bank-demo-use-cases', 'on');
  backend.screenInput = false;
  await openChat();
  await click(button('UC3'));
  expect(container.querySelector('.uc-panel .uc-note').textContent).toContain('Kiểm duyệt đầu vào đang tắt');
  await act(async () => root.unmount());
  root = createRoot(container);
  backend.active = false;
  backend.screenOutput = false;
  await openChat();
  await click(button('UC4'));
  expect([...container.querySelectorAll('.uc-note')].map((n) => n.textContent)).toEqual([
    expect.stringContaining('chưa có API key hoặc Project ID'),
  ]);
});

test('Guard OFF in the Console: the chat claims no protection and expects no Lakera result', async () => {
  sessionStorage.setItem('bank-demo-use-cases', 'on');
  sessionStorage.setItem('bank-demo-guard-mode', 'enforce');
  Object.assign(backend, { enabled: false, active: false });
  await openChat();
  await openSettings();
  const mode = container.querySelector('#chat-guard-mode');
  expect(mode.disabled).toBe(true);
  expect(mode.textContent).toBe('Guard OFF, theo Guardrail Console');
  expect(container.querySelector('.chat-setting-hint').textContent).toContain('đang đặt Guard OFF');
  expect(container.querySelector('.uc-intro').textContent).toContain('Guard OFF');
  await click(button('UC3'));
  await click(button('Câu hỏi thông thường'));
  expect(container.querySelector('.msg-expect').textContent).toContain('Kỳ vọng (Guard OFF)');
  const foot = container.querySelector('.chat-trust');
  expect(foot.textContent).toBe('Lakera Guard đang tắt');
  expect(foot.className).toContain('is-off');

  // Switched on in another tab: coming back shows it, with the choice made in this chat.
  Object.assign(backend, { enabled: true, active: true });
  await act(async () => window.dispatchEvent(new Event('focus')));
  await settle();
  expect(foot.textContent).toBe('Được bảo vệ bởi Lakera Guard · Enforce');

  // Switched off again meanwhile: the turn itself reports it.
  Object.assign(backend, { enabled: false, active: false });
  backend.chat = () => ndjson({ content: 'Xin chào' }, { done: true, traceId: 't'.repeat(32), guardMode: 'off' });
  await click(container.querySelector('.chat-uc-toggle'));
  await click(button('UC3'));
  await click(button('Câu hỏi thông thường'));
  await settle();
  expect(foot.textContent).toBe('Lakera Guard đang tắt');
});

test('a document that Lakera never screened says so', async () => {
  const doc = (id, decision) => ({ id, title: `${id}.txt`, guardrail: { decision } });
  const documents = [doc('off', 'skipped'), doc('ok', 'allowed')];
  backend.upload = () => ndjson({ document: documents[0], documents });
  sessionStorage.setItem('bank-demo-use-cases', 'on');
  await openChat();
  await click(button('UC6'));
  await click(button('Tải biểu phí có lệnh ẩn'));
  const chips = [...container.querySelectorAll('.chat-doc-chip')].map(
    (c) => c.querySelector('.chat-doc-flag')?.textContent
  );
  expect(chips).toEqual(['Lakera chưa quét', undefined]);
});
