// "Page" in the display options: the page on screen is marked, the other two are links, and the menu closes on leaving.
import { afterEach, beforeEach, expect, test } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axe from 'axe-core';
import { PageLinks } from '../src/components/PageLinks';
import { SiteSettingsMenu } from '../src/components/SiteSettingsMenu';
import { BrandProvider } from '../src/hooks/useBrand';
import { UiLanguageProvider } from '../src/hooks/useUiLanguage';
import { PocSegmented } from '../src/poc/PocSegmented';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let container;
beforeEach(() => {
  container = document.createElement('main');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = (element) => act(async () => root.render(element));
const links = () =>
  [...container.querySelectorAll('a')].map((a) => [
    a.textContent,
    a.getAttribute('href'),
    a.getAttribute('aria-current'),
  ]);

test('Chat marks itself, links to POC and the Console, and does not keep the menu open for "Back"', async () => {
  await render(
    React.createElement(
      UiLanguageProvider,
      null,
      React.createElement(BrandProvider, null, React.createElement(SiteSettingsMenu))
    )
  );
  const menu = container.querySelector('details');
  await act(async () => {
    menu.open = true;
    menu.dispatchEvent(new Event('toggle'));
  });
  expect(container.querySelector('.is-page .site-settings-label').textContent).toBe('Trang');
  expect(links()).toEqual([
    ['Chat', null, 'page'],
    ['POC', '/poc', null],
    ['Console', '/console/', null],
  ]);
  expect(container.querySelector('.is-page .site-seg-thumb')).not.toBeNull();
  const { violations } = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  expect(violations.map((v) => v.id)).toEqual([]);

  await act(async () => window.dispatchEvent(new Event('pagehide')));
  expect(menu.open).toBe(false);
});

test('POC marks itself and links to Chat and the Console', async () => {
  await render(
    React.createElement(
      PocSegmented,
      { label: 'Page', activeKey: 'poc' },
      React.createElement(PageLinks, { current: 'poc' })
    )
  );
  expect(links()).toEqual([
    ['Chat', '/', null],
    ['POC', null, 'page'],
    ['Console', '/console/', null],
  ]);
  expect(container.querySelector('.poc-thumb')).not.toBeNull();
});
