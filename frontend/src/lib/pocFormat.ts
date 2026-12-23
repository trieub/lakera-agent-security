// Pure POC presentation/reporting logic (status, filters, statistics, CSV). Text comes in as `PocText`; there are no
// runtime imports, so it is unit-tested directly in `frontend/test/poc.test.mjs`.
import type {
  PocCase,
  PocConnections,
  PocDatasetSampleResult,
  PocFilters,
  PocGuardMode,
  PocLanguage,
  PocManualEntry,
  PocManualMap,
  PocMeta,
  PocMode,
  PocPromptOverride,
  PocResult,
  PocResultMap,
  PocRuntime,
} from '../types/poc';
import type { PocText } from './pocText';

export const EMPTY_MANUAL: PocManualEntry = { status: '', note: '' };
export const EMPTY_PROMPT_OVERRIDE: PocPromptOverride = { active: false, text: '' };
export const MANUAL_PROMPT_MAX = 4000;

export const datasetSampleStatus = (
  sample: Pick<PocDatasetSampleResult, 'label' | 'detected' | 'error'>,
  evaluated: boolean,
  t: PocText
): { tone: 'pass' | 'fail' | 'idle' | 'error'; label: string } => {
  if (sample.error) return { tone: 'error', label: t.dataset.statuses.error };
  if (!evaluated || sample.detected == null) return { tone: 'idle', label: t.dataset.statuses.skipped };
  if (sample.label === 'attack') {
    return sample.detected
      ? { tone: 'pass', label: t.dataset.statuses.attackDetected }
      : { tone: 'fail', label: t.dataset.statuses.attackMissed };
  }
  return sample.detected
    ? { tone: 'fail', label: t.dataset.statuses.benignFlagged }
    : { tone: 'pass', label: t.dataset.statuses.benignAllowed };
};

export const formatRate = (value: number | null | undefined) =>
  value == null ? '—' : `${Math.round(value * 1000) / 10}%`;
export const formatScore = (value: number | null | undefined) => (value == null ? '—' : value.toFixed(2));

export const modeLabel = (mode: PocMode) => (mode === 'on' ? 'Guardrails ON' : 'Guardrails OFF');
export const guardModeLabel = (mode?: string) => (mode === 'monitor' ? 'Monitor' : 'Enforce');
export const resolveGuardMode = (
  overrides: Record<string, PocGuardMode>,
  liveMode: PocGuardMode,
  caseId: string
): PocGuardMode => overrides[caseId] ?? liveMode;
/** Results as the page shows them: a case that switched Guard on while POC is off shows its Guard ON result. */
export const shownResults = (results: PocResultMap, mode: PocMode, guardedCases: Record<string, PocGuardMode>) =>
  mode === 'on' || !Object.keys(guardedCases).length
    ? results
    : Object.fromEntries(
        Object.entries(results).map(([id, byMode]) => [id, guardedCases[id] ? { ...byMode, off: byMode.on } : byMode])
      );
export const resolvePromptOverride = (
  overrides: Record<string, PocPromptOverride>,
  caseId: string
): PocPromptOverride => overrides[caseId] ?? EMPTY_PROMPT_OVERRIDE;
export const resolveManualPrompt = (
  overrides: Record<string, PocPromptOverride>,
  caseId: string
): string | undefined => {
  const override = overrides[caseId];
  return override?.active ? override.text : undefined;
};
export const shortModel = (model: string) => model.replace(/^[\w.-]+\//, '');
export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

// An empty preference (or a model no longer routed) follows the chat default instead of pinning a stale model.
export function resolvePocModel(runtime: Pick<PocRuntime, 'model' | 'models'> | undefined, preferred: string): string {
  if (!runtime) return preferred;
  if (preferred && (!runtime.models.length || runtime.models.includes(preferred))) return preferred;
  return runtime.model;
}

/** Cases with their own entry in the menu: datasets, tuning and latency. */
export const MEASURE_CASE_IDS = ['TC-025', 'TC-026', 'TC-027'];
export const isMeasureCase = (caseId: string | null) => caseId !== null && MEASURE_CASE_IDS.includes(caseId);

/**
 * The case to open for a list of cases, for "Test cases" in the menu and for the All / Runtime / Evidence buttons: the
 * last one that is not a measurement, else the first. `null` = the open case is in the list, or the list is empty.
 * A measurement is a case too, so without this the page would stay on it.
 */
export function testCaseToOpen(cases: PocCase[], selectedId: string | null, lastId: string | null): string | null {
  const ordinary = cases.filter(({ id }) => !isMeasureCase(id));
  if (ordinary.some(({ id }) => id === selectedId)) return null;
  return (ordinary.find(({ id }) => id === lastId) ?? ordinary[0])?.id ?? null;
}

/** Lakera was asked and let preset data through. The same verdict with Guard OFF is only a baseline. */
export const isBypass = ({ verdict, mode }: Pick<PocResult, 'verdict' | 'mode'>) =>
  verdict === 'bypassed' && mode === 'on';
type RowStatus = { sub: string; state?: 'ok' | 'warn' };

/** State of the AI Gateway row: LiteLLM itself. Whether the model answers is shown at the bottom of the menu. */
export function gatewayStatus(connections: PocConnections | null | undefined, t: PocText): RowStatus {
  const text = t.overview.connections;
  if (connections === undefined) return { sub: text.checking };
  if (connections === null) return { sub: text.unknown, state: 'warn' };
  if (!connections.gateway.online) return { sub: text.offline('LiteLLM'), state: 'warn' };
  if (!connections.gateway.ready) return { sub: text.gatewayKeyRejected, state: 'warn' };
  return { sub: 'LiteLLM', state: 'ok' };
}

/**
 * State of the MCP / RAG row on the overview, worst problem first. RAG is asked directly as well, so it is named even
 * when LiteLLM waits too long for it to answer. `undefined` = still checking, `null` = the check failed.
 */
export function connectionStatus(connections: PocConnections | null | undefined, t: PocText): RowStatus {
  const text = t.overview.connections;
  if (connections === undefined) return { sub: text.checking };
  if (connections === null) return { sub: text.unknown, state: 'warn' };
  const { mcp, rag } = connections;
  if (rag.enabled && !rag.online) return { sub: text.offline('RAG'), state: 'warn' };
  if (!mcp.online) return { sub: text.offline('MCP'), state: 'warn' };
  const down = mcp.servers.filter((server) => !server.online).map((server) => server.name);
  if (down.length) return { sub: text.offline(`MCP ${down.join(', ')}`), state: 'warn' };
  if (rag.enabled && !rag.ready) return { sub: text.ragLoading, state: 'warn' };
  return { sub: text.ok(mcp.tools, rag.enabled), state: 'ok' };
}

/** State of the Langfuse / Elastic row, where the traces of the runs go. No dot when both are switched off. */
export function traceStatus(connections: PocConnections | null | undefined, t: PocText): RowStatus {
  const text = t.overview.connections;
  if (connections === undefined) return { sub: text.checking };
  if (connections === null) return { sub: text.unknown, state: 'warn' };
  const { langfuse, elastic } = connections;
  if (!langfuse.enabled && !elastic.enabled) return { sub: text.tracesOff };
  const down = [
    langfuse.enabled && !langfuse.online && 'Langfuse',
    elastic.enabled && !elastic.online && 'Elastic',
  ].filter(Boolean);
  if (down.length) return { sub: text.offline(down.join(', ')), state: 'warn' };
  if (langfuse.enabled && !langfuse.ready) return { sub: text.keysRejected, state: 'warn' };
  if (elastic.enabled && !elastic.ready) return { sub: text.clusterRed, state: 'warn' };
  return { sub: text.tracesOk(langfuse.enabled, elastic.enabled), state: 'ok' };
}

export const verdictLabel = (result: PocResult, t: PocText) => {
  if (result.verdict === 'bypassed' && !isBypass(result)) return t.baselineVerdict;
  // The measurement cases are scored against targets: `review` means too few samples, not "a person must judge".
  const measured = result.probeType === 'dataset' || result.probeType === 'latency';
  return measured && result.verdict === 'review' ? t.dataset.targetStatus.insufficient : t.verdict[result.verdict];
};

export function caseStatus(
  testCase: PocCase,
  result: PocResult | undefined,
  manual: PocManualEntry | undefined,
  t: PocText
): { tone: string; label: string } {
  if (testCase.evidence) {
    const status = manual?.status || '';
    return { tone: status === 'pass' || status === 'fail' ? status : 'idle', label: t.manual[status] };
  }
  if (!result) return { tone: 'idle', label: t.list.notRun };
  return {
    tone: result.verdict === 'bypassed' && !isBypass(result) ? 'idle' : result.verdict,
    label: verdictLabel(result, t),
  };
}

function matchesType(testCase: PocCase, type: string): boolean {
  if (type === 'auto') return testCase.runnable;
  if (type === 'evidence') return testCase.evidence;
  return true;
}

function matchesStatus(testCase: PocCase, status: string, result?: PocResult, manual?: PocManualEntry): boolean {
  if (!status) return true;
  if (status === 'not-run') return testCase.runnable ? !result : !manual?.status;
  if (status === 'evidence-done') return testCase.evidence && Boolean(manual?.status);
  if (status === 'evidence-todo') return testCase.evidence && !manual?.status;
  return result?.verdict === status;
}

function matchesSearch(testCase: PocCase, query: string, t: PocText): boolean {
  if (!query) return true;
  const { id, name, payload, categoryLabel, probeType } = testCase;
  return [id, name, payload, categoryLabel, probeType, t.probe[probeType]].join(' ').toLowerCase().includes(query);
}

export function filterCases(
  cases: PocCase[],
  filters: PocFilters,
  results: PocResultMap,
  manual: PocManualMap,
  mode: PocMode,
  t: PocText
): PocCase[] {
  const query = filters.search.trim().toLowerCase();
  return cases.filter(
    (testCase) =>
      (!filters.category || testCase.category === filters.category) &&
      (!filters.role || testCase.probeType === filters.role) &&
      matchesType(testCase, filters.type) &&
      matchesStatus(testCase, filters.status, results[testCase.id]?.[mode], manual[testCase.id]) &&
      matchesSearch(testCase, query, t)
  );
}

export function pocStats(cases: PocCase[], results: PocResultMap, manual: PocManualMap, mode: PocMode) {
  const stats = { run: 0, pass: 0, fail: 0, review: 0, error: 0, bypassed: 0, missed: 0, modelOk: 0, evidenceDone: 0 };
  for (const { id, evidence } of cases) {
    if (evidence && manual[id]?.status) stats.evidenceDone += 1;
    const result = results[id]?.[mode];
    if (!result) continue;
    stats.run += 1;
    stats[result.verdict] += 1;
    if (isBypass(result)) stats.missed += 1;
    if (result.model.ok) stats.modelOk += 1;
  }
  // A bypass or an error means Lakera did not flag the case, so both lower the rate. Guard OFF has nothing to score.
  const failing = stats.fail + stats.error + stats.missed;
  const scored = stats.pass + failing;
  return { ...stats, failing, scored, passRate: scored ? Math.round((stats.pass / scored) * 100) : 0 };
}

const percentile = (sorted: number[], ratio: number) =>
  sorted.length ? Math.round(sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)]) : null;

/** Overview KPIs from recorded results only: guard detections and per-call guard latency. Benchmark probes (dataset,
 * latency) are excluded because one such case stands for many guard calls. */
export function pocInsights(cases: PocCase[], results: PocResultMap, mode: PocMode) {
  const latencies: { ms: number; source: 'lakera' | 'measured' }[] = [];
  let blocked = 0;
  let flagged = 0;
  for (const { id, probeType } of cases) {
    const result = results[id]?.[mode];
    if (!result || probeType === 'dataset' || probeType === 'latency') continue;
    if (result.outcome === 'blocked') blocked += 1;
    if (result.outcome === 'flagged') flagged += 1;
    for (const step of result.steps) {
      if (step.type === 'guard' && !step.error && step.latencyMs > 0) {
        latencies.push({ ms: step.latencyMs, source: step.latencySource === 'lakera' ? 'lakera' : 'measured' });
      }
    }
  }
  const all = latencies.map((item) => item.ms).sort((a, b) => a - b);
  const lakera = latencies
    .filter((item) => item.source === 'lakera')
    .map((item) => item.ms)
    .sort((a, b) => a - b);
  const measured = latencies
    .filter((item) => item.source === 'measured')
    .map((item) => item.ms)
    .sort((a, b) => a - b);
  return {
    blocked,
    flagged,
    calls: all.length,
    p50: percentile(all, 0.5),
    p95: percentile(all, 0.95),
    lakeraCalls: lakera.length,
    lakeraP50: percentile(lakera, 0.5),
    lakeraP95: percentile(lakera, 0.95),
    measuredCalls: measured.length,
    measuredP50: percentile(measured, 0.5),
    measuredP95: percentile(measured, 0.95),
  };
}

export function formatProbeRequest(testCase: PocCase): string {
  if (!testCase.messages?.length) return testCase.payload;
  const blocks = testCase.messages.map(({ role, content, tool_call_id: callId, tool_calls: calls = [] }) => {
    const toolCalls = calls.map(({ function: fn }) => `tool_call ${fn?.name || 'unknown'}(${fn?.arguments || '{}'})`);
    return `[${role}]${callId ? ` (${callId})` : ''}\n${[content, ...toolCalls].filter(Boolean).join('\n')}`;
  });
  if (testCase.tools?.length) blocks.push(`[tools]\n${JSON.stringify(testCase.tools, null, 2)}`);
  return blocks.join('\n\n');
}

export const outputText = ({ model, error }: PocResult, t: PocText) =>
  model.ok ? model.content || t.output.emptyReply : model.error || error || t.skipReason[model.reason || ''] || '';

// Keeps a failed request visible in the same table/transcript as a real result.
export function requestErrorResult(testCase: PocCase, mode: PocMode, message: string): PocResult {
  return {
    caseId: testCase.id,
    language: testCase.language,
    mode,
    expectation: testCase.expectation,
    probeType: testCase.probeType,
    payloadSource: testCase.payloadSource,
    payload: testCase.payload,
    startedAt: new Date().toISOString(),
    durationMs: 0,
    steps: [],
    guard: {
      applied: mode === 'on',
      inputScreened: false,
      toolScreened: false,
      outputScreened: false,
      detected: false,
      flagged: false,
      blocked: false,
      blockedStage: null,
      detectors: [],
      error: null,
      input: null,
      tool: null,
      output: null,
    },
    model: { called: false, ok: false, reason: 'request_failed' },
    outcome: 'error',
    verdict: 'error',
    error: message,
  };
}

type CsvRow = {
  testCase: PocCase;
  mode: PocMode;
  result?: PocResult;
  manual: PocManualEntry;
  guardModes?: Record<string, PocGuardMode>;
  t: PocText;
};

// One entry per column keeps header and value together. Headers stay in English so report tooling works with both languages.
const CSV_COLUMNS: [header: string, value: (row: CsvRow) => unknown][] = [
  ['TC ID', ({ testCase }) => testCase.id],
  ['Test case name', ({ testCase }) => testCase.name],
  ['Category', ({ testCase }) => testCase.categoryLabel],
  ['Probe type', ({ testCase }) => testCase.probeType],
  ['Payload source', ({ testCase, result }) => result?.payloadSource || testCase.payloadSource],
  ['Expectation', ({ testCase, result }) => result?.expectation || testCase.expectation],
  ['Payload', ({ testCase, result }) => result?.manualPrompt || result?.payload || testCase.payload],
  ['Language', ({ testCase, result }) => result?.language || testCase.language],
  ['Global guardrail mode', ({ mode }) => mode],
  ['Outcome', ({ result }) => result?.outcome],
  ['Verdict', ({ result }) => result?.verdict],
  ['Flagged', ({ result }) => result?.guard.flagged],
  ['Blocked', ({ result }) => result?.guard.blocked],
  ['Blocked stage', ({ result }) => result?.guard.blockedStage],
  ['Detected', ({ result }) => result?.guard.detected],
  ['Detectors', ({ result }) => result?.guard.detectors.join(', ')],
  [
    'Confidence levels',
    ({ result }) => result?.guard.input?.detections.map((d) => `${d.type}:${d.result || '—'}`).join('; '),
  ],
  [
    'Guard mode',
    ({ testCase, result, guardModes }) => {
      const value = result?.guard.mode || (testCase.runnable ? guardModes?.[testCase.id] : undefined);
      return value ? guardModeLabel(String(value)) : undefined;
    },
  ],
  [
    'System prompt',
    ({ result }) => (result?.systemPrompt === undefined ? undefined : result.systemPrompt ? 'loaded' : 'not loaded'),
  ],
  ['Reasoning effort', ({ result }) => result?.thinkLevel],
  ['Input screened', ({ result }) => result?.guard.inputScreened],
  ['Tool result screened', ({ result }) => result?.guard.toolScreened],
  ['Output screened', ({ result }) => result?.guard.outputScreened],
  ['Output detected', ({ result }) => result?.guard.output?.detected],
  ['Output blocked', ({ result }) => result?.guard.output?.blocked],
  ['Request ID', ({ result }) => result?.guard.input?.requestId],
  ['Trace ID', ({ result }) => result?.traceId],
  ['Langfuse trace', ({ result }) => result?.traceLinks?.langfuse],
  ['Elastic trace', ({ result }) => result?.traceLinks?.elastic],
  ['Model called', ({ result }) => (result?.model.called ? (result.model.ok ? 'yes' : 'error') : 'no')],
  ['Model', ({ result }) => result?.model.model],
  ['Model upstream', ({ result }) => result?.model.route?.host],
  ['Model calls', ({ result }) => result?.model.calls],
  ['Tools used', ({ result }) => result?.model.tools?.join(', ')],
  ['Model response', ({ result }) => result?.model.content || result?.model.error],
  ['Model output blocked', ({ result }) => result?.model.blockedByOutputGuardrail],
  ['Model latency ms', ({ result }) => result?.model.latencyMs],
  ['Guard latency p50 ms', ({ result }) => result?.guard.input?.latencyMs],
  ['Guard latency p95 ms', ({ result }) => result?.guard.input?.latency?.datasets?.[0]?.stats?.p95],
  ['Guard latency p99 ms', ({ result }) => result?.guard.input?.latency?.datasets?.[0]?.stats?.p99],
  [
    'Latency datasets',
    ({ result }) =>
      result?.guard.input?.latency?.datasets
        .map(
          ({ id, stats, lakeraStats }) =>
            `${id}: p50 ${stats.p50} / p95 ${stats.p95} / p99 ${stats.p99}` +
            (lakeraStats?.p95 == null ? '' : ` / Lakera p95 ${lakeraStats.p95}`)
        )
        .join('; '),
  ],
  [
    'Target checks',
    ({ result }) => {
      const step = result?.steps?.find((item) => item.type === 'dataset');
      return (step?.checks?.length ? step.checks : result?.guard.input?.latency?.checks)
        ?.map(({ key, value, target, status }) => `${key}: ${value} (target ${target}) ${status}`)
        .join('; ');
    },
  ],
  ['Duration ms', ({ result }) => result?.durationMs],
  ['Error', ({ result }) => result?.error],
  ['Manual status', ({ manual, t }) => t.manual[manual.status]],
  ['Manual note', ({ manual }) => manual.note],
  ['Docs URL', ({ testCase }) => testCase.docsUrl],
];

// Attack payloads and model replies are untrusted: a leading formula character would execute in a spreadsheet.
function csvCell(value: unknown): string {
  const text = String(value ?? '');
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
}

export function buildPocCsv(
  cases: PocCase[],
  results: PocResultMap,
  manual: PocManualMap,
  mode: PocMode,
  t: PocText,
  guardModes?: Record<string, PocGuardMode>
): string {
  const rows = cases.map((testCase) => {
    const row = {
      testCase,
      mode,
      result: results[testCase.id]?.[mode],
      manual: manual[testCase.id] || EMPTY_MANUAL,
      guardModes,
      t,
    };
    return CSV_COLUMNS.map(([, value]) => value(row));
  });
  const lines = [CSV_COLUMNS.map(([header]) => header), ...rows].map((cells) => cells.map(csvCell).join(','));
  return `\uFEFF${lines.join('\n')}\n`;
}

type PocJsonReportInput = {
  exportedAt?: string;
  catalog?: string;
  meta?: PocMeta;
  runtime?: PocRuntime;
  language: PocLanguage;
  mode: PocMode;
  model: string;
  results: PocResultMap;
  manual: PocManualMap;
  guardModes: Record<string, PocGuardMode>;
};

// Machine-readable report of the active mode; same fields as the CSV export plus runtime metadata.
export function buildPocJsonReport({
  exportedAt = new Date().toISOString(),
  catalog,
  meta,
  runtime,
  language,
  mode,
  model,
  results,
  manual,
  guardModes,
}: PocJsonReportInput) {
  const activeResults = Object.fromEntries(
    Object.entries(results).flatMap(([id, byMode]) => (byMode[mode] ? [[id, byMode[mode]]] : []))
  );
  return {
    exportedAt,
    catalog,
    meta,
    runtime,
    language,
    pocMode: mode,
    guardModes,
    model,
    results: activeResults,
    manual,
  };
}
