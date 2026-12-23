// The key icon of Chat and POC: project and API key of the surface, checked by the server before they are saved.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axe from 'axe-core';
import { LakeraMenu } from '../src/components/LakeraMenu.tsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let host;
let calls;
let notes;
let changes;
let store;
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
const view = (own) => ({ projectId: own.projectId, apiKeyMasked: own.apiKey && 'sk_••••0003', configured: true });
const answer = () => ({
  default: { projectId: 'project-console', apiKeyMasked: 'sk_••••0001' },
  chat: view({ projectId: '', apiKey: '' }),
  poc: view(store),
});

beforeEach(() => {
  [calls, notes, changes] = [[], [], []];
  store = { projectId: '', apiKey: '' };
  vi.stubGlobal('fetch', async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push([init.method ?? 'GET', url, body]);
    if (body?.apiKey === 'sk_wrong_key') {
      return new Response(JSON.stringify({ error: 'Chưa lưu. API key không hợp lệ' }), { status: 400 });
    }
    if (body) store = { projectId: body.projectId, apiKey: body.apiKey || store.apiKey };
    if (init.method === 'DELETE') store = { projectId: '', apiKey: '' };
    return new Response(JSON.stringify(answer()));
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = (props = {}) =>
  act(async () =>
    root.render(
      React.createElement(LakeraMenu, {
        surface: 'poc',
        language: 'vi',
        buttonClass: 'poc-icon-btn',
        menuClass: 'poc-menu',
        panelClass: 'poc-menu-panel',
        notify: (text) => notes.push(text),
        onChange: (next) => changes.push(next.poc),
        ...props,
      })
    )
  );
const menu = () => host.querySelector('details');
const open = async () => {
  await act(async () => {
    menu().open = true;
    menu().dispatchEvent(new Event('toggle'));
  });
  await settle();
};
const [project, key] = [
  () => host.querySelector('input[type="text"]'),
  () => host.querySelector('input[type="password"]'),
];
const type = (input, value) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const button = (text) => [...host.querySelectorAll('button')].find((b) => b.textContent === text);
const press = async (text) => {
  await act(async () => button(text).click());
  await settle();
};

test('an own project and key are saved together, and the key is never shown', async () => {
  await render();
  expect(calls).toEqual([]); // nothing is read before the panel opens
  await open();
  expect(host.querySelector('.lakera-head span').textContent).toBe('Theo Console');
  expect(project().placeholder).toBe('project-console');
  expect(key().placeholder).toBe('sk_••••0001');
  expect(button('Kiểm tra và lưu').disabled).toBe(true);
  expect(button('Theo Console')).toBeUndefined();

  await type(project(), 'project-poc');
  await type(key(), 'sk_poc_key_0003');
  await press('Kiểm tra và lưu');
  const body = { projectId: 'project-poc', apiKey: 'sk_poc_key_0003' };
  expect(calls.at(-1)).toEqual(['PUT', '/console/api/lakera/poc?lang=vi', body]);
  expect(notes).toEqual(['POC dùng kết nối Lakera riêng']);
  expect(changes).toEqual([{ projectId: 'project-poc', apiKeyMasked: 'sk_••••0003', configured: true }]);
  expect(menu().open).toBe(false);

  await open();
  expect(host.querySelector('.lakera-head span').textContent).toBe('Dùng riêng');
  expect(project().value).toBe('project-poc');
  expect(key().value).toBe('');
  expect(key().placeholder).toBe('sk_••••0003');
  const { violations } = await axe.run(host, { rules: { 'color-contrast': { enabled: false } } });
  expect(violations.map((v) => v.id)).toEqual([]);

  await press('Theo Console');
  expect(calls.at(-1).slice(0, 2)).toEqual(['DELETE', '/console/api/lakera/poc?lang=vi']);
  expect(notes.at(-1)).toBe('POC dùng kết nối Lakera của Console');
});

test('a refused key keeps the panel open with the reason and the input', async () => {
  await render();
  await open();
  await type(key(), 'sk_wrong_key');
  await press('Kiểm tra và lưu');
  expect(host.querySelector('[role="alert"]').textContent).toBe('Chưa lưu. API key không hợp lệ');
  expect(menu().open).toBe(true);
  expect(key().value).toBe('sk_wrong_key');
  expect(changes).toEqual([]);
});

test('locked while a case runs', async () => {
  await render({ disabled: true });
  await open();
  expect(project().disabled && key().disabled).toBe(true);
});
