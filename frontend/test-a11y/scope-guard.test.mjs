// Scope Guard switch of the Wood AI assistant: next to Demo, on by default, per tab, and sent with each message.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axe from 'axe-core';
import { ChatWidget } from '../src/components/ChatWidget.tsx';
import { ToastProvider } from '../src/components/Toast.tsx';
import { GuardProvider } from '../src/hooks/useGuard';
import { BrandProvider } from '../src/hooks/useBrand';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const KEY = 'bank-demo-scope-guard';
let root;
let container;
let bodies;

const json = (body) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
const settle = (ms = 30) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const click = async (el) => {
  await act(async () => el.click());
  await settle();
};
const scope = () => container.querySelector('#chat-scope-guard');
const demo = () => container.querySelector('#chat-demo');
const toast = () => document.querySelector('.site-toast').textContent;

beforeEach(() => {
  sessionStorage.clear();
  bodies = [];
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('CSS', { supports: () => true });
  vi.stubGlobal('fetch', async (url, init = {}) => {
    const guardrail = {
      enabled: true,
      configured: true,
      active: true,
      mode: 'enforce',
      failMode: 'open',
      screenInput: true,
      screenOutput: true,
    };
    if (url === '/api/models') return json({ online: true, default: 'm', models: ['m'], guardrail });
    if (url === '/api/guardrail/status') return json(guardrail);
    if (url === '/api/demo/customers') return json([{ id: 'C002', fullName: 'Trần Quốc Bảo', segment: 'Cá nhân' }]);
    if (url === '/api/demo/login')
      return json({ token: 'tok', customer: { id: 'C002', fullName: 'Trần Quốc Bảo', segment: 'Cá nhân' } });
    if (url.startsWith('/api/observability/status')) return json({ rag: { enabled: true }, guardrail });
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

async function openChat() {
  await act(async () =>
    root.render(
      React.createElement(
        BrandProvider,
        null,
        React.createElement(
          GuardProvider,
          null,
          React.createElement(ToastProvider, null, React.createElement(ChatWidget))
        )
      )
    )
  );
  await settle();
  await click(container.querySelector('.chat-fab'));
  for (let i = 0; i < 100 && document.activeElement?.tagName !== 'TEXTAREA'; i += 1) await settle();
}

test('the shield sits right of the Demo switch, is on by default, and sends scopeGuard true', async () => {
  await openChat();
  expect(demo().nextElementSibling).toBe(scope());
  expect(scope().getAttribute('role')).toBe('switch');
  expect(scope().getAttribute('aria-checked')).toBe('true');
  expect(scope().getAttribute('aria-label')).toBe('Scope Guard');
  expect(scope().title).toBe('Scope Guard: On');
  expect(scope().querySelector('svg')).not.toBeNull();
  await click(container.querySelector('.quick-reply'));
  expect(bodies.at(-1).scopeGuard).toBe(true);
  const results = await axe.run(container.querySelector('.chat-head-actions'), {
    rules: { 'color-contrast': { enabled: false } },
  });
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
});

test('turning it off sends scopeGuard false and is remembered for the tab', async () => {
  await openChat();
  await click(scope());
  expect(scope().getAttribute('aria-checked')).toBe('false');
  expect(scope().title).toBe('Scope Guard: Off');
  expect(sessionStorage.getItem(KEY)).toBe('off');
  expect(toast()).toBe('Scope Guard Off: tắt kiểm tra phạm vi và prompt injection.');
  await click(container.querySelector('.quick-reply'));
  expect(bodies.at(-1).scopeGuard).toBe(false);

  await act(async () => root.unmount());
  root = createRoot(container);
  await openChat();
  expect(scope().getAttribute('aria-checked')).toBe('false');
  expect(scope().title).toBe('Scope Guard: Off');
  await click(scope());
  expect(scope().getAttribute('aria-checked')).toBe('true');
  expect(sessionStorage.getItem(KEY)).toBe('on');
  expect(toast()).toBe('Scope Guard On: bật kiểm tra phạm vi và prompt injection.');
  await click(container.querySelector('.quick-reply'));
  expect(bodies.at(-1).scopeGuard).toBe(true);
});
