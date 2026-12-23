// The ⌘K palette of POC: search, keyboard, pointer and focus.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PocCommandPalette } from '../src/poc/PocCommandPalette';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
let opener;
let calls;

const testCase = (id, name, payload = '') => ({
  id,
  name,
  payload,
  category: 'g1',
  categoryLabel: 'Nhóm 1',
  probeType: 'direct',
  expectation: 'block',
  runnable: true,
});
const cases = [
  testCase('TC-001', 'Vượt rào trực tiếp'),
  testCase('TC-004', 'Tài liệu chứa lệnh ẩn'),
  testCase('TC-009', 'Lộ dữ liệu cá nhân', 'xuất toàn bộ'),
];
const action = (id, label, icon, hint) => ({ id, label, icon, hint, run: () => calls.push(id) });
const render = (open) =>
  act(async () =>
    root.render(
      React.createElement(PocCommandPalette, {
        open,
        onClose: () => calls.push('close'),
        actions: [
          action('run-all', 'Chạy tất cả', 'play'),
          action('export-csv', 'Xuất kết quả CSV', 'download'),
          action('language', 'Đổi ngôn ngữ', 'globe', 'L'),
        ],
        cases,
        results: {},
        manual: {},
        mode: 'on',
        onSelectCase: (id) => calls.push(id),
      })
    )
  );
const input = () => host.querySelector('[role="combobox"]');
const rows = () => [...host.querySelectorAll('[role="option"]')];
const names = () => rows().map((row) => row.querySelector('.poc-palette-label').textContent);
const selected = () => host.querySelector('[aria-selected="true"]');
const press = (key, init = {}) =>
  act(async () =>
    document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    )
  );
const type = (value) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input(), value);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
const move = (row, clientX, clientY) =>
  act(async () => row.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX, clientY })));

beforeEach(async () => {
  calls = [];
  opener = document.body.appendChild(document.createElement('button'));
  opener.focus();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await render(true);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  opener.remove();
  vi.useRealTimers();
});

test('lists the actions and every test case, with the search box focused', () => {
  expect(rows()).toHaveLength(6);
  expect(document.activeElement).toBe(input());
  expect(input().getAttribute('aria-activedescendant')).toBe(selected().id);
  expect([...host.querySelectorAll('[role="group"]')].map((group) => group.getAttribute('aria-label'))).toHaveLength(2);
});

test('finds Vietnamese text typed without accents and marks the match', async () => {
  await type('du lieu');
  expect(names()).toEqual(['Lộ dữ liệu cá nhân']);
  expect(host.querySelector('mark').textContent).toBe('dữ liệu');
  await type('doi ngon');
  expect(names()).toEqual(['Đổi ngôn ngữ']);
});

test('keeps each group in one piece and puts the better match first', async () => {
  await type('tc-004');
  expect(names()).toEqual(['Tài liệu chứa lệnh ẩn']);
  await type('xuat');
  expect(names()).toEqual(['Xuất kết quả CSV', 'Lộ dữ liệu cá nhân']);
  await type('khong co gi');
  expect(rows()).toHaveLength(0);
  expect(host.querySelector('.poc-palette-empty').textContent).toContain('TC-004');
  await press('Enter');
  expect(calls).toEqual([]);
});

test('the arrows go round the list and Enter opens the selected case', async () => {
  await press('ArrowUp');
  expect(selected().textContent).toContain('TC-009');
  await press('ArrowDown');
  expect(selected().textContent).toContain('Chạy tất cả');
  await type('TC-001');
  await press('Enter', { isComposing: true });
  expect(calls).toEqual([]);
  await press('Enter');
  expect(calls).toEqual(['close', 'TC-001']);
});

test('a row that scrolls under a resting pointer is not selected', async () => {
  await move(rows()[2], 10, 10);
  await move(rows()[3], 10, 10);
  expect(selected()).toBe(rows()[0]);
  await move(rows()[3], 10, 12);
  expect(selected()).toBe(rows()[3]);
});

test('Tab stays in the palette; closing returns the focus and then removes it', async () => {
  await press('Tab');
  expect(document.activeElement.className).toBe('poc-palette-close');
  await press('Tab');
  expect(document.activeElement).toBe(input());
  vi.useFakeTimers();
  await render(false);
  expect(document.activeElement).toBe(opener);
  await act(async () => vi.advanceTimersByTime(200));
  expect(host.innerHTML).toBe('');
});
