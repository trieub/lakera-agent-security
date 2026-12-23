// The gauge of the POC overview: one notch per runnable case, and a figure that means something before the first run.
import { afterEach, expect, test, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PocOverview } from '../src/poc/PocOverview';
import { pocStats } from '../src/lib/pocFormat';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let unmount;
afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const makeCase = (id, runnable = true) => ({
  id,
  language: 'vi',
  name: `Case ${id}`,
  category: 'pii',
  probeType: 'user',
  expectation: 'block',
  runnable,
  evidence: !runnable,
});
const cases = [makeCase('TC-001'), makeCase('TC-002'), makeCase('TC-003'), makeCase('TC-004', false)];
const result = (caseId, verdict) => ({
  caseId,
  verdict,
  mode: 'on',
  outcome: 'flagged',
  startedAt: '2026-01-01T00:00:00Z',
  durationMs: 100,
  steps: [],
  model: { ok: true },
});

async function mount(results, busy = []) {
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }));
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  unmount = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  await act(async () => {
    root.render(
      React.createElement(PocOverview, {
        stats: pocStats(cases, results, {}, 'on'),
        mode: 'on',
        cases,
        categories: [{ id: 'pii', label: 'PII' }],
        results,
        manual: {},
        busyIds: new Set(busy),
        locked: false,
        running: false,
        progress: null,
        controls: null,
      })
    );
  });
  return container;
}

test('before the first run the gauge counts the cases that ran, not an empty pass rate', async () => {
  const page = await mount({}, ['TC-002']);
  const dial = page.querySelector('.poc-dial');
  expect(dial.getAttribute('aria-label')).toBe('Đã chạy 0/3');
  expect(dial.textContent).toBe('0/3Đã chạy');
  const notches = [...page.querySelectorAll('.poc-notch')];
  expect(notches).toHaveLength(3);
  expect(notches.map((notch) => notch.classList.contains('is-busy'))).toEqual([false, true, false]);
});

test('each notch has the colour of its verdict, and an error counts as failed', async () => {
  const page = await mount({
    'TC-001': { on: result('TC-001', 'pass') },
    'TC-003': { on: result('TC-003', 'error') },
  });
  const tones = [...page.querySelectorAll('.poc-notch')].map(
    (notch) => /is-(\w+)/.exec(notch.getAttribute('class'))[1]
  );
  expect(tones).toEqual(['pass', 'idle', 'fail']);
  expect(page.querySelector('.poc-dial').textContent).toContain('Tỷ lệ đạt');
  const row = page.querySelector('.poc-outcome-row.is-fail');
  expect(Number(row.style.getPropertyValue('--share'))).toBeCloseTo(1 / 3);
});
