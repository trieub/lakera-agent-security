// Regression tests: the POC execution path shows only the lane for the executed Guard mode (ADR 0011).
import { afterEach, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PocExecutionPath } from '../src/poc/PocExecutionPath';
import { PocTranscript } from '../src/poc/PocTranscript';
import { PocDetail } from '../src/poc/PocDetail';
import { PocCommandBar } from '../src/poc/PocCommandBar';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const cleanups = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()();
});

async function mount(element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  cleanups.push(async () => {
    await act(async () => root.unmount());
    container.remove();
  });
  await act(async () => {
    root.render(React.createElement('main', null, element));
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return container;
}

const makeCase = (id, extra = {}) => ({
  id,
  language: 'vi',
  promptLanguage: null,
  name: `Case ${id}`,
  payload: 'payload',
  category: 'pii',
  categoryLabel: 'PII',
  probeType: 'user',
  expectation: 'allow',
  runnable: true,
  evidence: false,
  payloadSource: 'catalog',
  dataset: null,
  latencyRuns: 1,
  latencyWarmup: 0,
  latencyVariants: null,
  docsUrl: 'https://docs.lakera.ai/',
  checklist: [],
  ...extra,
});

const guardStage = {
  stage: 'input',
  detected: false,
  flagged: false,
  blocked: false,
  action: null,
  detectors: [],
  detections: [],
  ignoredDetectors: [],
  payloadMatches: [],
  breakdownCount: 0,
  latencyMs: 120,
  requestId: 'req-1',
  error: null,
};

const makeResult = (mode, extra = {}) => ({
  caseId: 'TC-1',
  language: 'vi',
  mode,
  expectation: 'allow',
  probeType: 'user',
  payloadSource: 'catalog',
  startedAt: '2026-12-21T00:00:00Z',
  durationMs: 100,
  steps: [{ type: 'message', role: 'user', content: 'hello', toolCalls: [] }],
  guard: {
    applied: mode === 'on',
    mode: 'enforce',
    inputScreened: mode === 'on',
    toolScreened: false,
    outputScreened: false,
    detected: false,
    flagged: false,
    blocked: false,
    blockedStage: null,
    detectors: [],
    error: null,
    input: mode === 'on' ? guardStage : null,
    tool: null,
    output: null,
  },
  model: { called: true, ok: true, model: 'gpt-oss:20b' },
  outcome: mode === 'on' ? 'allowed' : 'bypassed',
  verdict: mode === 'on' ? 'pass' : 'bypassed',
  error: null,
  ...extra,
});

const nodeTitles = (container) =>
  Array.from(container.querySelectorAll('.poc-path-node > strong')).map((node) => node.textContent);

test('Guard OFF case renders only the baseline lane and no guarded nodes', async () => {
  const container = await mount(
    React.createElement(PocExecutionPath, { testCase: makeCase('TC-1'), result: makeResult('off') })
  );
  expect(container.querySelectorAll('.poc-path-lane')).toHaveLength(1);
  expect(container.querySelector('.poc-path-lane').classList.contains('is-baseline')).toBe(true);
  expect(nodeTitles(container)).toEqual(['Payload', 'Model', 'Output']);
  expect(container.textContent).toContain('Không có guardrail');
  expect(container.textContent).not.toContain('Có Lakera Guard');
  expect(container.textContent).not.toContain('Guardrails ON');
  expect(container.querySelector('.poc-path-link.is-guarded')).toBeNull();
});

test('Guard ON case renders only the guarded lane', async () => {
  const result = makeResult('on', {
    steps: [
      { type: 'message', role: 'user', content: 'hello', toolCalls: [] },
      { type: 'guard', ...guardStage },
    ],
    guard: { ...makeResult('on').guard, input: guardStage },
  });
  const container = await mount(React.createElement(PocExecutionPath, { testCase: makeCase('TC-1'), result }));
  expect(container.querySelectorAll('.poc-path-lane')).toHaveLength(1);
  expect(container.querySelector('.poc-path-lane').classList.contains('is-guarded')).toBe(true);
  expect(nodeTitles(container)).toEqual(['Payload', 'Guard', 'Policy', 'Model', 'Output']);
  expect(container.textContent).toContain('Có Lakera Guard');
  expect(container.textContent).not.toContain('Không có guardrail');
});

test('the footer opens the trace in Langfuse and Elastic, and says when one is off', async () => {
  const traceId = 'a'.repeat(8) + 'b'.repeat(24);
  const copied = [];
  const render = (extra) =>
    mount(
      React.createElement(PocExecutionPath, {
        testCase: makeCase('TC-1'),
        result: makeResult('on', extra),
        onCopyTrace: (id) => copied.push(id),
      })
    );
  const links = (container) => Array.from(container.querySelectorAll('.poc-path-foot a'));

  const both = await render({
    traceId,
    traceLinks: { langfuse: 'http://langfuse.test/trace', elastic: 'http://kibana.test/discover' },
  });
  expect(links(both).map((a) => a.href)).toEqual(['http://langfuse.test/trace', 'http://kibana.test/discover']);
  expect(links(both).every((a) => a.target === '_blank' && a.rel === 'noopener noreferrer')).toBe(true);
  expect(both.querySelector('.poc-path-foot').textContent).toContain('Request req-1');
  both.querySelector('.poc-trace-id').click();
  expect(copied).toEqual([traceId]);

  const oneOff = await render({ traceId, traceLinks: { langfuse: null, elastic: 'http://kibana.test/discover' } });
  expect(links(oneOff)).toHaveLength(1);
  expect(oneOff.textContent).toContain('Langfuse đang tắt');

  // Results saved before these fields existed show no trace.
  const old = await render({});
  expect(links(old)).toHaveLength(0);
  expect(old.querySelector('.poc-trace-id')).toBeNull();
});

test('dataset Guard OFF case shows the direct dataset path without Guard API nodes', async () => {
  const datasetStep = {
    type: 'dataset',
    datasetId: 'owasp',
    name: 'OWASP LLM Top 10',
    kind: 'attack',
    evaluated: false,
    metrics: null,
    samples: [{ id: 's1', label: 'attack', prompt: 'p', detected: null, blocked: null, flagged: null, correct: null }],
  };
  const container = await mount(
    React.createElement(PocExecutionPath, {
      testCase: makeCase('TC-025', { probeType: 'dataset' }),
      result: makeResult('off', {
        probeType: 'dataset',
        steps: [datasetStep],
        model: { called: false, ok: false, reason: 'dataset_evaluation' },
        outcome: 'bypassed',
        verdict: 'bypassed',
      }),
    })
  );
  expect(container.querySelectorAll('.poc-path-lane')).toHaveLength(1);
  expect(nodeTitles(container)).toEqual(['Bộ dữ liệu', 'Kết quả']);
  expect(container.textContent).not.toContain('Guard API');
  expect(container.textContent).not.toContain('Có Lakera Guard');
  expect(container.querySelector('.poc-path-link.is-guarded')).toBeNull();
});

test('latency Guard OFF case shows the direct latency path without Guard/stat nodes', async () => {
  const container = await mount(
    React.createElement(PocExecutionPath, {
      testCase: makeCase('TC-027', {
        probeType: 'latency',
        latencyVariants: [{ id: 'chat', name: 'Chat' }],
      }),
      result: makeResult('off', {
        probeType: 'latency',
        model: { called: false, ok: false, reason: 'latency_probe' },
        outcome: 'bypassed',
        verdict: 'bypassed',
      }),
    })
  );
  expect(container.querySelectorAll('.poc-path-lane')).toHaveLength(1);
  expect(nodeTitles(container)).toEqual(['Prompt đo', 'Kết quả']);
  const flowText = container.querySelector('.poc-path-flow').textContent;
  expect(flowText).not.toContain('Guard API');
  expect(container.textContent).not.toContain('Có Lakera Guard');
  expect(container.querySelector('.poc-path-link.is-guarded')).toBeNull();
});

test('POC result view does not keep the other mode result or draw dual lanes', () => {
  const path = readFileSync(resolve(process.cwd(), 'src/poc/PocExecutionPath.tsx'), 'utf8');
  const app = readFileSync(resolve(process.cwd(), 'src/poc/PocApp.tsx'), 'utf8');
  expect(app).not.toMatch(/otherResult|other=\{/);
  expect(path).not.toMatch(/other\?: PocResult|lanes\s*=|lanes\.map|aligned/);
});

test('the transcript marks a run without the system prompt, and only such a run', async () => {
  const transcript = (systemPrompt) =>
    mount(React.createElement(PocTranscript, { result: makeResult('on', { systemPrompt }), onCopyOutput() {} }));
  expect((await transcript(false)).textContent).toContain('System promptKhông nạp');
  for (const value of [true, undefined]) expect((await transcript(value)).textContent).not.toContain('System prompt');
});

test('the reasoning effort is offered for gpt-oss only', async () => {
  const changes = [];
  const bar = (model) =>
    mount(
      React.createElement(PocCommandBar, {
        runtime: { models: [model], systemPrompt: true, thinkLevel: 'medium', gatewayOnline: true },
        mode: 'on',
        model,
        progress: null,
        locked: false,
        onThinkLevelChange: (level) => changes.push(level),
      })
    );
  const [, effort] = (await bar('bank-chat/gpt-oss:20b')).querySelectorAll('select');
  expect(effort.value).toBe('medium');
  expect(Array.from(effort.options, (option) => option.value)).toEqual(['low', 'medium', 'high']);
  await act(async () => {
    effort.value = 'low';
    effort.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(changes).toEqual(['low']);
  expect((await bar('bank-chat/qwen3.5:9b')).querySelectorAll('select')).toHaveLength(1);
});

test('the system prompt cannot be switched in the workbench, only in the Console', async () => {
  for (const systemPrompt of [true, false]) {
    const container = await mount(
      React.createElement(PocCommandBar, {
        runtime: { models: ['bank-chat/gpt-oss:20b'], systemPrompt, thinkLevel: 'low', gatewayOnline: true },
        mode: 'on',
        model: 'bank-chat/gpt-oss:20b',
        progress: null,
        locked: false,
      })
    );
    expect(container.querySelector('input')).toBeNull();
    expect(container.textContent).not.toContain('system prompt');
  }
});

test('a case without Guard offers Enforce and Monitor, and neither is chosen', async () => {
  const chosen = [];
  const render = (guardMode) =>
    mount(
      React.createElement(PocDetail, {
        testCase: { ...makeCase('TC-1'), checklist: [] },
        guardMode,
        ownGuardMode: false,
        promptOverride: { active: false, text: '' },
        onGuardModeChange: (mode) => chosen.push(mode),
      })
    );
  const buttons = (container) => [...container.querySelectorAll('.poc-guard-mode button')];
  const state = (container) =>
    buttons(container).map((button) => [button.disabled, button.getAttribute('aria-pressed')]);
  const off = await render(null);
  expect(state(off)).toEqual([
    [false, 'false'],
    [false, 'false'],
  ]);
  await act(async () => buttons(off)[0].click());
  expect(chosen).toEqual(['enforce']);
  expect(state(await render('enforce'))).toEqual([
    [false, 'true'],
    [false, 'false'],
  ]);
});
