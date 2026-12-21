// Regression test: changing the interface language must only save the language, never rewrite the brand preference.
import { afterEach, expect, test, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SiteSettingsMenu } from '../src/components/SiteSettingsMenu';
import { BrandProvider, useBrand } from '../src/hooks/useBrand';
import { UiLanguageProvider, useUiLanguage } from '../src/hooks/useUiLanguage';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function Probe() {
  const { brand } = useBrand();
  const { language } = useUiLanguage();
  return React.createElement('output', { id: 'probe' }, `${brand}|${language}`);
}

function memoryStorage() {
  const data = new Map();
  const writes = [];
  return {
    writes,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      writes.push(`${key}=${value}`);
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
    clear: () => {
      data.clear();
      writes.length = 0;
    },
  };
}

const cleanups = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()();
  vi.unstubAllGlobals();
});

test('language switch keeps the selected brand and only writes the language key', async () => {
  const storage = memoryStorage();
  vi.stubGlobal('localStorage', storage);
  storage.setItem('bank-demo-brand', 'green');
  storage.setItem('guardlab-language', 'vi');
  storage.writes.length = 0;

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  cleanups.push(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  await act(async () => {
    root.render(
      React.createElement(
        UiLanguageProvider,
        null,
        React.createElement(BrandProvider, null, React.createElement(Probe), React.createElement(SiteSettingsMenu))
      )
    );
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
  expect(container.querySelector('#probe').textContent).toBe('green|vi');
  expect(storage.writes).toEqual([]);

  const en = Array.from(container.querySelectorAll('.site-settings-panel button')).find(
    (button) => button.textContent === 'EN'
  );
  await act(async () => {
    en.click();
    await new Promise((resolve) => setTimeout(resolve, 25));
  });

  expect(container.querySelector('#probe').textContent).toBe('green|en');
  expect(storage.getItem('bank-demo-brand')).toBe('green');
  expect(storage.getItem('guardlab-language')).toBe('en');
  expect(storage.writes).toEqual(['guardlab-language=en']);
  expect(container.querySelector('.site-settings-row.is-brand button[aria-pressed="true"]').textContent).toBe(
    'Green'
  );
  expect(document.title).toBe('Green – Demo interface & Virtual Assistant');
});
