// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RestoreDefaultsButton } from '../src/components/RestoreDefaultsButton';
import { UiLanguageProvider } from '../src/hooks/useUiLanguage';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;
let reply;

function memoryStorage() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, String(value)) };
}

beforeEach(async () => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => reply)
  );
  vi.stubGlobal('alert', vi.fn());
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () =>
    root.render(React.createElement(UiLanguageProvider, null, React.createElement(RestoreDefaultsButton)))
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const press = () => act(async () => container.querySelector('button').click());

test('restore defaults in Chat deletes nothing until it is confirmed', async () => {
  vi.stubGlobal(
    'confirm',
    vi.fn(() => false)
  );
  await press();
  expect(window.confirm).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
  expect(sessionStorage.getItem('guardlab-reset')).toBeNull();
});

test('restore defaults in Chat names what could not be cleared and keeps the browser data', async () => {
  vi.stubGlobal(
    'confirm',
    vi.fn(() => true)
  );
  reply = new Response(JSON.stringify({ ok: false, cleared: ['settings'], failed: ['documents'] }));
  await press();
  const [url, init] = fetch.mock.calls[0];
  expect(url).toMatch(/^\/console\/api\/reset\?lang=/);
  expect(JSON.parse(init.body)).toEqual({ confirm: 'RESET' });
  expect(window.alert.mock.calls[0][0]).toMatch(/RAG/);
  expect(sessionStorage.getItem('guardlab-reset')).toBeNull();
  expect(container.querySelector('button').disabled).toBe(false);
});
