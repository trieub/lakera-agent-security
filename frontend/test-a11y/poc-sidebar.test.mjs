// The rows of the POC case list: running, then the result of the run.
import { afterEach, beforeEach, expect, test } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { EMPTY_FILTERS, PocSidebar } from '../src/poc/PocSidebar';
import { POC_TEXT } from '../src/lib/pocText';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const testCase = (id, evidence = false) => ({
  id,
  name: `Case ${id}`,
  payload: '',
  category: 'g1',
  categoryLabel: 'Group',
  probeType: 'attack',
  runnable: !evidence,
  evidence,
});
const cases = [testCase('TC-1'), testCase('TC-2', true)];
const result = (verdict, mode = 'on') => ({ 'TC-1': { [mode]: { verdict, mode, probeType: 'attack', model: {} } } });
const noop = () => {};
let root;
let host;

const render = (props) =>
  act(async () =>
    root.render(
      React.createElement(PocSidebar, {
        cases,
        categories: [{ id: 'g1', label: 'Group', count: 2 }],
        stats: { pass: 0, review: 0, fail: 0, error: 0, missed: 0, failing: 0 },
        selectedId: 'TC-1',
        results: {},
        manual: {},
        mode: 'on',
        guardModeFor: () => 'monitor',
        pocGuardMode: 'monitor',
        busyIds: new Set(),
        filters: EMPTY_FILTERS,
        onFiltersChange: noop,
        onSelect: noop,
        onShowList: noop,
        onExportCsv: noop,
        onExportJson: noop,
        onReset: noop,
        ...props,
      })
    )
  );
const row = (index) => host.querySelectorAll('.poc-case-row')[index];
const status = (index) => row(index).querySelector('.poc-row-status');

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

test('a row shows nothing before the run, then running, then its result', async () => {
  const t = POC_TEXT[document.documentElement.lang === 'en' ? 'en' : 'vi'];
  await render({});
  expect(status(0)).toBeNull();
  // A second run must not show the result of the first one.
  await render({ results: result('fail'), busyIds: new Set(['TC-1']) });
  expect(status(0)).toBeNull();
  expect(row(0).textContent).toContain(t.list.running);
  expect(row(0).querySelector('.poc-row-dot').className).toContain('is-idle');
  for (const verdict of ['pass', 'fail', 'review', 'bypassed', 'error']) {
    await render({ results: result(verdict) });
    expect(status(0).textContent).toBe(t.verdict[verdict]);
    expect(status(0).className).toContain(`is-${verdict}`);
    expect(row(0).querySelector('.poc-mini-spinner')).toBeNull();
  }
});

test('a Guard OFF run is a baseline, and evidence shows its own mark', async () => {
  await render({ mode: 'off', results: result('bypassed', 'off') });
  expect(status(0).textContent).toBe('Baseline');
  expect(status(1)).toBeNull();
  await render({ manual: { 'TC-2': { status: 'fail', note: '' } } });
  expect(status(1).className).toContain('is-fail');
  expect(host.querySelector('.poc-group-count').textContent).toBe('0/2');
  await render({ manual: { 'TC-2': { status: 'pass', note: '' } } });
  expect(host.querySelector('.poc-group-count').textContent).toBe('1/2');
});
