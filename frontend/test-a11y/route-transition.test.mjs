// boot.js carries the page transition between Chat, POC and Console. It runs before each page, so it is tested in a
// document of its own, with and without cross-document view transitions.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { JSDOM } from 'jsdom';

const boot = readFileSync(resolve(import.meta.dirname, '../public/boot.js'), 'utf8');
const KEY = 'guardlab-route-origin';

let dom;
afterEach(() => dom?.window.close());

function open(path, { native = true, reduced = false, origin } = {}) {
  dom = new JSDOM(
    '<!doctype html><a id="chat" href="/">c</a><a id="poc" href="/poc"><i>p</i></a><a id="console" href="/console/">c</a>' +
      '<a id="tab" href="/poc" target="_blank">t</a><a id="api" href="/api/x">a</a>',
    { url: `http://localhost${path}`, runScripts: 'outside-only' }
  );
  const { window } = dom;
  window.matchMedia = () => ({ matches: reduced });
  if (native) window.PageRevealEvent = window.CSSViewTransitionRule = class {};
  if (origin) window.sessionStorage.setItem(KEY, JSON.stringify(origin));
  window.eval(boot);
  const root = window.document.documentElement;
  const veil = () => root.querySelector('[data-guardlab-veil]');
  // true when boot.js left the navigation to the browser
  const click = (id, init = {}) => {
    const link = window.document.getElementById(id);
    link.getBoundingClientRect = () => ({ left: 90, top: 10, width: 20, height: 20 });
    let left;
    window.addEventListener(
      'click',
      (event) => {
        left = !event.defaultPrevented;
        event.preventDefault(); // jsdom cannot navigate
      },
      { once: true }
    );
    (link.firstElementChild || link).dispatchEvent(
      new window.MouseEvent('click', { bubbles: true, cancelable: true, ...init })
    );
    return left;
  };
  const stored = () => JSON.parse(window.sessionStorage.getItem(KEY));
  const fire = (type, props) => window.dispatchEvent(Object.assign(new window.Event(type), props));
  return { window, root, veil, click, stored, fire };
}

const transition = () => {
  const t = { ready: Promise.resolve(), skipped: false, skipTransition: () => (t.skipped = true) };
  t.finished = new Promise((done) => (t.finish = done));
  return t;
};

test.each([
  ['/', 'poc'],
  ['/', 'console'],
  ['/poc', 'chat'],
  ['/poc', 'console'],
  ['/console/', 'chat'],
  ['/console/', 'poc'],
])('from %s the link to %s passes on where its icon is and lets the browser navigate', (path, id) => {
  const page = open(path);
  expect(page.click(id)).toBe(true);
  expect(page.stored()).toEqual({ x: 100, y: 20 });
  expect(page.veil()).toBeNull();
});

test('other links, new tabs and reduced motion are ordinary navigations', () => {
  const page = open('/');
  for (const [id, init] of [['tab'], ['api'], ['chat'], ['poc', { metaKey: true }], ['poc', { ctrlKey: true }]]) {
    expect(page.click(id, init)).toBe(true);
    expect(page.stored()).toBeNull();
  }
  dom.window.close();
  const calm = open('/', { reduced: true, native: false });
  expect(calm.click('poc')).toBe(true);
  expect(calm.stored()).toBeNull();
  expect(calm.veil()).toBeNull();
});

test('the circle waits for the new page, starts at the icon and cleans up', async () => {
  const page = open('/console/', { origin: { x: 100, y: 20 } });
  expect(page.stored()).toBeNull();
  expect(page.root.classList.contains('route-arriving')).toBe(true);
  const viewTransition = transition();
  page.fire('pagereveal', { viewTransition });
  expect(page.root.classList.contains('vt-route')).toBe(true);
  expect(page.root.classList.contains('vt-go')).toBe(false);
  expect(page.root.style.getPropertyValue('--vt-x')).toBe('100px');
  expect(page.root.style.getPropertyValue('--vt-y')).toBe('20px');
  page.window.__guardlabRevealPage();
  expect(page.root.classList.contains('vt-go')).toBe(true);
  viewTransition.finish();
  await new Promise((done) => setTimeout(done));
  expect(page.root.classList.contains('vt-route')).toBe(false);
});

test('going back to a page that is still in memory starts at once', () => {
  const page = open('/poc');
  page.window.__guardlabRevealPage();
  page.fire('pagereveal', { viewTransition: transition() });
  expect(page.root.classList.contains('vt-go')).toBe(true);
  expect(page.root.classList.contains('route-arriving')).toBe(false);
});

test('a navigation within one surface is not animated', () => {
  const page = open('/poc');
  const leave = (path) => {
    const viewTransition = transition();
    page.fire('pageswap', { viewTransition, activation: { entry: { url: `http://localhost${path}` } } });
    return viewTransition.skipped;
  };
  expect(leave('/poc?x=1')).toBe(true);
  expect(leave('/console/')).toBe(false);
});

test('without cross-document transitions a veil covers the change of page', () => {
  const leaving = open('/', { native: false });
  expect(leaving.click('console')).toBe(false);
  expect(leaving.veil()).not.toBeNull();
  dom.window.close();
  const arriving = open('/console/', { native: false, origin: { x: 1, y: 1 } });
  expect(arriving.veil()).not.toBeNull();
  arriving.window.__guardlabRevealPage();
  expect(arriving.veil()).toBeNull();
});
