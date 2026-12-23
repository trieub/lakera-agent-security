// The model status at the bottom of the POC menu: the text and button, and when the model is asked.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { usePocModelStatus } from '../src/hooks/usePocModelStatus';
import { PocNav } from '../src/poc/PocNav';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const realFetch = globalThis.fetch;
let root;
let host;
let asked;
let answer;
let learn;

function Menu({ model }) {
  const llm = usePocModelStatus(model);
  learn = llm.learn;
  return React.createElement(PocNav, {
    activeId: 'overview',
    primary: [],
    measure: [],
    links: [],
    model,
    llmStatus: llm.status,
    llmCheckedAt: llm.checkedAt === null ? null : '14:55',
    onCheckLlm: llm.check,
  });
}
const render = (model) => act(async () => root.render(React.createElement(Menu, { model })));
const box = () => host.querySelector('.poc-nav-status');

beforeEach(() => {
  asked = [];
  answer = async () => ({ online: true });
  globalThis.fetch = async (url) => {
    asked.push(new URL(url, 'http://test').searchParams.get('model'));
    return new Response(JSON.stringify(await answer()), { status: 200 });
  };
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  globalThis.fetch = realFetch;
  vi.useRealTimers();
});

test('nothing is shown or asked before the model is known; then its name and state', async () => {
  await render('');
  expect(box()).toBeNull();
  expect(asked).toEqual([]);
  await render('bank-chat/gpt-oss:20b');
  expect(asked).toEqual(['bank-chat/gpt-oss:20b']);
  expect(box().textContent).toBe('gpt-oss:20bLLM Online');
  expect(box().className).toContain('is-online');
  expect(box().title).toContain('14:55');
});

test('a late answer about the previous model is ignored, and a click checks again', async () => {
  let release;
  answer = () => new Promise((resolve) => (release = resolve));
  await render('bank-chat/first');
  expect(box().textContent).toBe('firstĐang kiểm tra LLM');
  await act(async () => box().click());
  expect(asked, 'no second call while one is running').toHaveLength(1);
  const late = release;
  answer = async () => ({ online: false });
  await render('bank-chat/second');
  await act(async () => late({ online: true }));
  expect(box().textContent).toBe('secondLLM Offline');
  answer = async () => ({ online: true });
  await act(async () => box().click());
  expect(box().textContent).toBe('secondLLM Online');
});

test('a run is evidence: a failed call is checked once, a good answer means online', async () => {
  await render('bank-chat/m');
  const first = learn; // a batch keeps the callback it started with
  answer = async () => ({ online: false });
  await act(async () => first(false, false));
  expect(asked).toHaveLength(1);
  await act(async () => first(true, false));
  expect(box().textContent).toBe('mLLM Offline');
  await act(async () => first(true, false));
  expect(asked, 'known to be offline').toHaveLength(2);
  await act(async () => first(true, true));
  expect(box().textContent).toBe('mLLM Online');
  expect(asked).toHaveLength(2);
});

test('returning to the page checks again only after five minutes', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  await render('bank-chat/m');
  const back = () => act(async () => document.dispatchEvent(new Event('visibilitychange')));
  await back();
  expect(asked).toHaveLength(1);
  vi.setSystemTime(Date.now() + 6 * 60_000);
  await back();
  expect(asked).toHaveLength(2);
});
