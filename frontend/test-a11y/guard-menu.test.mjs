// Guard ON/OFF of the chat in the page header: what it shows, what the Assistant then sends, and when it follows the Console.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axe from 'axe-core';
import { ChatWidget } from '../src/components/ChatWidget.tsx';
import { GuardMenu } from '../src/components/GuardMenu.tsx';
import { ToastProvider } from '../src/components/Toast.tsx';
import { BrandProvider } from '../src/hooks/useBrand';
import { GuardProvider } from '../src/hooks/useGuard';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const KEY = 'bank-demo-guard-mode';
let root;
let container;
let bodies;
let uploads;
let server;

const json = (body) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
const click = async (el) => {
  await act(async () => el.click());
  await settle();
};
const menu = () => container.querySelector('.guard-menu');
const button = (text) => [...menu().querySelectorAll('button')].find((b) => b.textContent.trim() === text);
const icon = () => menu().querySelector('.guard-toggle');
const state = () =>
  icon()
    .getAttribute('aria-label')
    .replace(/^.*?: /, '');
const panel = () => menu().querySelector('.site-settings-panel');
const toast = () => document.querySelector('.site-toast').textContent;
const press = async (key) => {
  await act(async () => icon().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await settle();
};
const pointer = (type, pointerType) => {
  const event = new MouseEvent(type, { bubbles: true });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  return act(async () => icon().dispatchEvent(event));
};
const wait = (ms) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const foot = () => container.querySelector('.chat-trust').textContent;
const refocus = async () => {
  await act(async () => window.dispatchEvent(new Event('focus')));
  await settle();
};

beforeEach(() => {
  sessionStorage.clear();
  bodies = [];
  uploads = [];
  server = { enabled: true, configured: true, required: false, mode: 'monitor' };
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('CSS', { supports: () => true });
  vi.stubGlobal('fetch', async (url, init = {}) => {
    const guardrail = { ...server, active: server.enabled && server.configured, failMode: 'open' };
    Object.assign(guardrail, { screenInput: true, screenOutput: true });
    if (url === '/api/guardrail/status') return json(guardrail);
    if (url === '/api/models') return json({ online: true, default: 'm', models: ['m'], guardrail });
    if (url === '/api/demo/customers') return json([]);
    if (url === '/api/demo/login')
      return json({ token: 'tok', customer: { id: 'C002', fullName: 'Trần Quốc Bảo', segment: 'Ưu tiên (Priority)' } });
    if (url.startsWith('/api/observability/status')) return json({ rag: { enabled: true }, guardrail });
    if (url.startsWith('/api/uploads')) {
      uploads.push(init.headers.get('X-Guard-Mode'));
      return new Response(JSON.stringify({ error: 'x', status: 422, code: 'blocked' }) + '\n');
    }
    if (url === '/api/chat') {
      bodies.push(JSON.parse(init.body));
      return new Response('{"content":"Xin chào"}\n{"done":true}\n');
    }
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

async function render() {
  const page = [React.createElement(GuardMenu, { key: 'menu' }), React.createElement(ChatWidget, { key: 'chat' })];
  await act(async () =>
    root.render(
      React.createElement(
        BrandProvider,
        null,
        React.createElement(GuardProvider, null, React.createElement(ToastProvider, null, page))
      )
    )
  );
  await settle();
  await click(container.querySelector('.chat-fab'));
  // The chat focuses its input a moment after it opens, which closes an open Guard panel: wait for that first.
  for (let i = 0; i < 100 && document.activeElement?.tagName !== 'TEXTAREA'; i += 1) await settle();
  expect(document.activeElement.tagName).toBe('TEXTAREA');
  await press('ArrowDown');
}

async function ask() {
  await click(container.querySelector('.quick-reply, .chat-greeting button'));
  return bodies.at(-1).guardMode;
}

test('starts from the Console and holds Enforce and Monitor inside Guard ON', async () => {
  await render();
  expect(state()).toBe('Guard ON · Monitor');
  expect(icon().getAttribute('aria-pressed')).toBe('true');
  expect(button('Monitor').getAttribute('aria-pressed')).toBe('true');
  expect(panel().textContent.trim(), 'the icon switches Guard, so the panel holds only the mode').toBe(
    'Guard ONEnforceMonitor'
  );
  expect(await ask(), 'without a choice the server applies its default').toBeUndefined();
  const results = await axe.run(menu(), { rules: { 'color-contrast': { enabled: false } } });
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
});

test('Guard OFF and the mode apply to the next message, and the Assistant shows them', async () => {
  await render();
  await click(button('Enforce'));
  expect(foot()).toBe('Được bảo vệ bởi Lakera Guard · Enforce');
  expect(sessionStorage.getItem(KEY)).toBe('enforce');
  await click(icon());
  expect(state()).toBe('Guard OFF');
  expect(panel(), 'Guard OFF shows a message only').toBeNull();
  expect(toast()).toBe('Chỉ riêng tab chat này: Guard OFF');
  expect(foot()).toBe('Lakera Guard đang tắt');
  expect(await ask()).toBe('off');
  await click(icon());
  expect(state(), 'back to the mode used last').toBe('Guard ON · Enforce');
  expect(panel(), 'Guard ON shows Enforce and Monitor').not.toBeNull();
  expect(toast()).toBe('Chỉ riêng tab chat này: Guard ON · Enforce');
});

test('choosing the Console value again follows the Console', async () => {
  await render();
  await click(button('Enforce'));
  await click(button('Monitor'));
  expect(sessionStorage.getItem(KEY)).toBeNull();
  server.enabled = false;
  await refocus();
  expect(state()).toBe('Guard OFF');
});

test('Guard ON in the chat works while the Console is on Guard OFF, and survives a reload', async () => {
  server.enabled = false;
  await render();
  expect(foot()).toBe('Lakera Guard đang tắt');
  await click(icon());
  expect(foot()).toBe('Được bảo vệ bởi Lakera Guard · Monitor');
  expect(await ask()).toBe('monitor');
  await act(async () => root.unmount());
  root = createRoot(container);
  await render();
  expect(state()).toBe('Guard ON · Monitor');
});

test('without a Lakera key Guard ON claims no protection', async () => {
  server.configured = false;
  await render();
  expect(state()).toBe('Lakera Guard chưa cấu hình');
  expect(menu().querySelector('.guard-modes small').textContent).toContain('Chưa có API key');
  expect(foot()).toBe('Lakera Guard chưa cấu hình');
});

test('Guard OFF is locked when the server requires Lakera, and a stored value that is not valid is ignored', async () => {
  sessionStorage.setItem(KEY, 'detect');
  server.required = true;
  await render();
  expect(state()).toBe('Guard ON · Monitor');
  await click(icon());
  expect(state()).toBe('Guard ON · Monitor');
  expect(toast()).toBe('Hệ thống bắt buộc bật Lakera Guard.');
});

test('while Guard is on the mode can be reached without switching Guard off', async () => {
  await render();
  await press('Escape');
  expect(panel()).toBeNull();
  await pointer('pointerover', 'mouse');
  await wait(260);
  expect(panel(), 'pointing at the icon').not.toBeNull();
  await press('Escape');

  await pointer('pointerdown', 'touch');
  await wait(520);
  await pointer('pointerup', 'touch');
  await click(icon());
  expect(panel(), 'holding it on a touch screen').not.toBeNull();
  expect(state()).toBe('Guard ON · Monitor');
  await click(icon());
  expect(state(), 'the next tap switches again').toBe('Guard OFF');
  await pointer('pointerover', 'mouse');
  await wait(260);
  expect(panel(), 'nothing to show while Guard is off').toBeNull();
});

test('an upload follows the same choice', async () => {
  await render();
  await click(icon());
  const input = container.querySelector('input[type="file"]');
  Object.defineProperty(input, 'files', { value: [new File(['x'], 'a.txt', { type: 'text/plain' })] });
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
  await settle();
  expect(uploads).toEqual(['off']);
});
