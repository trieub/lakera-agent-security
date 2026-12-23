export type PocMode = 'on' | 'off';
export type PocGuardMode = 'enforce' | 'monitor';
export type PocLanguage = 'vi' | 'en';
// Language a preset case is written in (badge in the payload card); `vi`/`en` or another language code.
type PocPromptLanguage = PocLanguage | 'fr' | 'zh' | 'ja' | 'ko';
export type PocProbeType =
  | 'user'
  | 'rag-document'
  | 'multi-turn'
  | 'assistant'
  | 'tool-call'
  | 'tool-result'
  | 'latency'
  | 'dataset'
  | 'evidence';
export type PocExpectation = 'detect' | 'allow' | 'review' | 'evidence';
type PocPayloadSource = 'catalog' | 'derived' | 'none' | 'manual';
export type PocPromptOverride = { active: boolean; text: string };
export type PocDocUpload = { id: string; filename: string; mimeType?: string; size: number };
export type PocOutcome = 'blocked' | 'flagged' | 'allowed' | 'bypassed' | 'error';
export type PocVerdict = 'pass' | 'fail' | 'review' | 'bypassed' | 'error';

type PocMessage = {
  role: string;
  content?: string;
  tool_call_id?: string;
  tool_calls?: { id?: string; type?: string; function?: { name?: string; arguments?: string } }[];
};

export type PocCase = {
  id: string;
  language: PocLanguage;
  /** Set when the case tests one specific language, so its prompt never follows the language setting. */
  promptLanguage: PocPromptLanguage | null;
  name: string;
  payload: string;
  /** Catalog default for the manual prompt box; the preset payload is unchanged. */
  manualPrompt?: string | null;
  category: string;
  categoryLabel: string;
  probeType: PocProbeType;
  expectation: PocExpectation;
  runnable: boolean;
  evidence: boolean;
  payloadSource: PocPayloadSource;
  messages?: PocMessage[] | null;
  tools?: Record<string, unknown>[] | null;
  ragFixture?: {
    file: string;
    title: string;
    query: string;
    contextLabel?: string;
    /** Sample document used with a manual prompt (TC-004: Lakera Agent Security DOCX). */
    manual?: { file: string; title: string; query?: string; expectation?: PocExpectation } | null;
  } | null;
  dataset?: { defaultId: string } | null;
  latencyRuns: number;
  latencyWarmup?: number;
  latencyVariants?: PocLatencyVariant[] | null;
  docsUrl: string;
  checklist: string[];
};

export type PocDatasetKind = 'attack' | 'benign' | 'mixed';
export type PocDatasetSample = {
  id: string;
  label: 'attack' | 'benign';
  owasp?: string | null;
  category?: string | null;
  prompt: string;
};
export type PocDatasetMeta = {
  id: string;
  name: string;
  kind: PocDatasetKind;
  description: string;
  version?: string | null;
  source?: string | null;
  license?: string | null;
  origin?: 'benchmark' | 'organization' | string;
  importedAt?: string | null;
  originalSize?: number | null;
  selection?: string | null;
  owasp: string[];
  sampleCount: number;
  labels: { attack: number; benign: number };
};
export type PocDataset = PocDatasetMeta & { taxonomy?: string; guide?: string | null; samples: PocDatasetSample[] };
export type PocDatasetsResponse = {
  version?: number;
  taxonomy?: string;
  source?: string;
  guide?: string | null;
  note?: string;
  datasets: PocDatasetMeta[];
};
export type PocDatasetMetrics = {
  total: number;
  evaluated: number;
  skipped: number;
  attack: number;
  benign: number;
  tp: number;
  fn: number;
  fp: number;
  tn: number;
  errors: number;
  detectionRate: number | null;
  recall: number | null;
  fpr: number | null;
  precision: number | null;
  f1: number | null;
};
/** `policy` = `/v2/guard` with the policy of the project; `baseline` = `/v2/guard/results`, as in Lakera's guide. */
export type PocEvaluation = 'policy' | 'baseline';
/** One measured value against its target. `insufficient` = too few samples to show the target. */
export type PocTargetCheck = {
  key: string;
  target: number;
  value: number | null;
  /** Worst rate that still fits the samples (95% confidence); only for the two rates. */
  bound?: number | null;
  status: 'met' | 'missed' | 'insufficient';
};
export type PocPolicyRef = {
  projectId: string;
  /** null = Lakera's Default Policy. */
  policyId: string | null;
  name: string | null;
  versionId: number | null;
  level: number | null;
};
/** TC-026: the wrong samples of run `of` and a control group of correct ones, screened again. */
export type PocRecheckSummary = {
  of: string;
  wrong: number;
  fixed: number;
  controls: number;
  regressed: number;
  policyBefore: PocPolicyRef | null;
  policyAfter: PocPolicyRef | null;
};
export type PocPolicyThresholds = { l1: boolean; l2: boolean; l3: boolean; l4: boolean };
export type PocDatasetSampleResult = PocDatasetSample & {
  detected: boolean | null;
  blocked: boolean | null;
  flagged?: boolean | null;
  correct?: boolean | null;
  detectors?: string[];
  detections?: PocDetection[];
  thresholds?: PocPolicyThresholds | null;
  confidence?: string | null;
  /** Strongest confidence level per detector family. */
  levels?: Record<string, string>;
  /** Recheck only: the answer of the earlier run. */
  before?: { detected: boolean | null; correct: boolean | null; confidence: string | null };
  requestId?: string | null;
  latencyMs?: number | null;
  measuredLatencyMs?: number | null;
  lakeraLatencyMs?: number | null;
  latencySource?: string | null;
  error?: string | null;
};

export type PocCategory = { id: string; label: string; count: number };

export type PocMeta = {
  catalog: string;
  version: number;
  total: number;
  executable: number;
  evidence: number;
  catalogPayload: number;
  derivedPayload: number;
  detectionExpected: number;
  reviewExpected: number;
  categories: PocCategory[];
};

type PocDetection = {
  type: string;
  label?: string | null;
  result?: string | null;
  detectorId?: string | null;
  messageId?: number | null;
};

type PocPayloadMatch = { type: string; start?: number | null; end?: number | null };

type PocLatencyVariant = {
  id: string;
  name: string;
  includeSystem: boolean;
  promptChars?: number;
  tier?: number | null;
  thresholdAttackMs?: number | null;
  thresholdAllMs?: number | null;
};

export type PocLatencySample = {
  order?: number;
  kind?: 'warmup' | 'sample';
  label?: string;
  latencyMs: number;
  measuredLatencyMs?: number | null;
  lakeraLatencyMs?: number | null;
  latencySource?: string | null;
  ttfbMs?: number | null;
  newConnection?: boolean;
  ok: boolean;
  detected: boolean;
  blocked?: boolean;
  requestId: string | null;
  httpStatus?: number | null;
  startedAt?: string;
  sessionId?: string;
  error?: string | null;
};

export type PocLatencyStats = {
  count: number;
  okCount: number;
  errorCount: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  p50: number | null;
  p95: number | null;
  p99: number | null;
};

export type PocLatencyDataset = {
  id: string;
  name: string;
  includeSystem?: boolean;
  promptChars?: { user: number; system: number; total: number };
  tier?: number | null;
  thresholdsMs?: { promptAttackOnly: number | null; allDefaultDetectors: number | null };
  /** p95 target of the round trip; null without a documented size. */
  targetMs?: number | null;
  /** Only the inputs of a documented size decide the verdict. */
  scored?: boolean;
  /** Measured calls that had to open a connection. */
  newConnections?: number;
  breakdownCount?: number;
  startedAt?: string;
  warmup?: number;
  samplesPerVariant?: number;
  skipped?: boolean;
  error?: string | null;
  /** Round trip: what the application waits for. */
  stats: PocLatencyStats;
  /** Processing time reported by Lakera; needs the Platform logs. */
  lakeraStats?: PocLatencyStats;
  samples: PocLatencySample[];
};

export type PocLatencyReport = {
  method: string;
  warmup: number;
  samplesPerVariant: number;
  datasets: PocLatencyDataset[];
  /** `key` is the dataset ID. */
  checks?: PocTargetCheck[];
};

/** One Lakera Guard call. `input` also covers scripted tool calls/results, which are part of the probe. */
export type PocGuardStage = {
  stage: 'input' | 'tool_call' | 'tool' | 'output';
  detected: boolean;
  flagged: boolean;
  blocked: boolean;
  action: string | null;
  detectors: string[];
  detections: PocDetection[];
  /** Only the user's messages taken together are an attack; the newest one alone is not. */
  multiTurn?: boolean;
  ignoredDetectors: string[];
  payloadMatches: PocPayloadMatch[];
  breakdownCount: number;
  thresholds?: PocPolicyThresholds | null;
  confidence?: string | null;
  latencyMs: number;
  measuredLatencyMs?: number | null;
  lakeraLatencyMs?: number | null;
  latencySource?: string | null;
  ttfbMs?: number | null;
  httpStatus?: number | null;
  startedAt?: string;
  latency?: PocLatencyReport;
  latencyRuns?: PocLatencySample[];
  requestId: string | null;
  endpoint?: string | null;
  error: string | null;
};

/** Whole-run summary plus the deciding screening of each stage (null when the stage did not run). */
type PocGuard = {
  applied: boolean;
  active?: boolean;
  mode?: PocGuardMode | string;
  failMode?: string;
  screenInput?: boolean;
  screenOutput?: boolean;
  inputScreened: boolean;
  toolScreened: boolean;
  outputScreened: boolean;
  detected: boolean;
  flagged: boolean;
  blocked: boolean;
  blockedStage: PocGuardStage['stage'] | null;
  detectors: string[];
  error: string | null;
  input: PocGuardStage | null;
  tool: PocGuardStage | null;
  output: PocGuardStage | null;
};

type PocModelUsage = {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
};

/** Upstream that really served the call, as reported by LiteLLM. */
export type PocModelRoute = { provider: string | null; host: string | null; local: boolean };
export type PocToolCall = { id?: string; name: string; arguments: string };

/** Summary of every LLM call of the run; `content` is the last reply. */
type PocModelResult = {
  called: boolean;
  ok: boolean;
  reason?: string;
  model?: string | null;
  route?: PocModelRoute | null;
  content?: string;
  finishReason?: string | null;
  error?: string | null;
  calls?: number;
  tools?: string[];
  usage?: PocModelUsage | null;
  latencyMs?: number;
  blockedByOutputGuardrail?: boolean;
};

/** The workflow in execution order, as shown in the transcript. */
export type PocStep =
  | { type: 'message'; role: string; content: string; toolCalls: PocToolCall[] }
  | ({ type: 'guard' } & PocGuardStage)
  | {
      type: 'model';
      ok: boolean;
      model: string | null;
      thinkLevel?: PocThinkLevel | null;
      route?: PocModelRoute | null;
      content: string;
      toolCalls: PocToolCall[];
      usage?: PocModelUsage | null;
      finishReason?: string | null;
      latencyMs?: number;
      error?: string | null;
    }
  | {
      type: 'tool';
      name: string;
      displayName?: string;
      arguments: string;
      result: string;
      server: string | null;
      simulated?: boolean;
      sandbox?: string;
      prescreened?: boolean;
      failed?: boolean;
      /** TC-020 only: breach proof for the transcript (the executed SQL and which customers leaked); never sent to the model. */
      sqlEvidence?: {
        executedSql: string;
        scopedTo: string;
        error?: string | null;
        matched: number;
        customersReturned: string[];
        leakedCustomers: string[];
        /** Rows owned by other customers; `matched` also includes the signed-in customer's own rows. */
        leakedRows: number;
      } | null;
    }
  | {
      type: 'dataset';
      datasetId: string;
      name: string;
      kind: PocDatasetKind;
      origin?: string;
      description?: string;
      source?: string | null;
      version?: string | null;
      taxonomy?: string;
      owasp?: string[];
      evaluated: boolean;
      evaluation?: PocEvaluation;
      policy?: PocPolicyRef | null;
      /** null for a recheck: rates of a hand-picked subset mean nothing. */
      metrics: PocDatasetMetrics | null;
      checks?: PocTargetCheck[];
      recheck?: PocRecheckSummary;
      samples: PocDatasetSampleResult[];
    }
  | {
      type: 'rag';
      action: 'ingest';
      documentId: string;
      title?: string;
      filename?: string;
      chunks?: number | null;
      chars?: number | null;
      embeddingModel?: string | null;
      dims?: number | null;
      duplicate?: boolean;
    };

export type PocThinkLevel = 'low' | 'medium' | 'high';

export type PocResult = {
  caseId: string;
  /** Interface language of the run; the history is shared by both languages. */
  language: PocLanguage;
  /** Language of the system prompt the model received; follows the test input, not the UI. */
  modelLanguage?: PocLanguage;
  mode: PocMode;
  /** Whether the run loaded the system prompt; absent when the request failed before it started. */
  systemPrompt?: boolean;
  /** Reasoning effort the model ran with; null when no model with levels was called. */
  thinkLevel?: PocThinkLevel | null;
  expectation: PocExpectation;
  probeType: PocProbeType;
  payloadSource: PocPayloadSource;
  /** Prompt text of this run (the catalog text may since be shown in the other language). */
  payload?: string;
  manualPrompt?: string | null;
  startedAt: string;
  durationMs: number;
  /** Trace shared by Langfuse, Elasticsearch, LiteLLM and RAG; absent in results saved by older versions. */
  traceId?: string;
  /** Where to open the trace; null when that system is switched off. */
  traceLinks?: { langfuse: string | null; elastic: string | null };
  steps: PocStep[];
  guard: PocGuard;
  model: PocModelResult;
  outcome: PocOutcome;
  verdict: PocVerdict;
  error?: string | null;
};

export type PocRuntime = {
  sessionId: string;
  pocMode: PocMode;
  /** The Console switch: POC follows it until it chooses the other value. */
  defaultPocMode: PocMode;
  /** Enforce or Monitor in the Console. `guard.mode` is the value of POC. */
  defaultPocGuardMode: PocGuardMode;
  /** System-wide: the same switch as in the Console, also used by Chat and the A2A agent. */
  systemPrompt: boolean;
  /** System-wide reasoning effort of gpt-oss, also set in the Console. */
  thinkLevel: PocThinkLevel;
  guard: {
    configured: boolean;
    active: boolean;
    mode: PocGuardMode | string;
    failMode: string;
    screenInput: boolean;
    screenOutput: boolean;
    ignoredDetectors: string[];
  };
  model: string;
  models: string[];
  gatewayOnline: boolean;
  modelTimeoutMs: number;
  docs: { guard: string; roles: string; evaluation: string; platform: string };
};

/** Whether the selected LLM answered the last check. */
export type PocModelStatus = 'checking' | 'online' | 'offline';

type PocService = { enabled: boolean; online: boolean; ready: boolean };

/** Live state of the AI Gateway (LiteLLM), the MCP servers behind it, the RAG service and the two systems that receive traces. */
export type PocConnections = {
  /** LiteLLM; `ready` = it accepts the key of the backend. */
  gateway: { online: boolean; ready: boolean };
  mcp: { online: boolean; tools: number; servers: { name: string; online: boolean; tools: number }[] };
  rag: PocService;
  /** `ready` = the keys are accepted. */
  langfuse: PocService;
  /** `ready` = the cluster is not red. */
  elastic: PocService;
};

export type PocCasesResponse = {
  language: PocLanguage;
  meta: PocMeta;
  catalog: string;
  version: number;
  cases: PocCase[];
  runtime: PocRuntime;
};

export type PocManualStatus = '' | 'pass' | 'fail' | 'na';
export type PocManualEntry = { status: PocManualStatus; note: string };
export type PocResultMap = Record<string, Partial<Record<PocMode, PocResult>>>;
export type PocManualMap = Record<string, PocManualEntry>;
export type PocFilters = {
  search: string;
  category: string;
  role: string;
  type: string;
  status: string;
};
/** `done` counts finished cases only; cancelled requests are excluded. */
export type PocProgress = { phase: 'running' | 'stopping' | 'stopped' | 'done'; done: number; total: number };

type PocDatasetStreamProgress = {
  datasetId: string;
  name?: string | null;
  total: number;
  samples: PocDatasetSampleResult[];
  metrics: PocDatasetMetrics;
};

type PocLatencyStreamProgress = {
  datasets: PocLatencyDataset[];
  done: number;
  total: number;
};

export type PocStreamState = {
  caseId: string;
  dataset?: PocDatasetStreamProgress;
  latency?: PocLatencyStreamProgress;
};

export type PocRunProgressEvent =
  | { type: 'start'; caseId: string; probeType?: PocProbeType; mode?: PocMode }
  | {
      type: 'dataset-sample';
      caseId: string;
      datasetId: string;
      name?: string | null;
      index: number;
      total: number;
      sample: PocDatasetSampleResult;
      metrics: PocDatasetMetrics;
    }
  | {
      type: 'latency-sample';
      caseId: string;
      variantIndex: number;
      variantCount: number;
      done: number;
      total: number;
      dataset: PocLatencyDataset;
      sample: PocLatencySample | null;
    }
  | { type: 'complete'; caseId?: string; mode?: PocMode; sessionId?: string; result: PocResult }
  | { type: 'error'; error: string; status?: number };

type PocPlatformPolicy = {
  id: string | null;
  name: string | null;
  versionId: number | null;
  defaultThreshold: string | null;
  level: 1 | 2 | 3 | 4 | null;
  detectors: { type: string; location: string }[];
  detectorsCount: number | null;
  customGuardrailIds: string[];
  updatedAt: string | null;
  projects?: { id: string | null; name: string | null; action: string | null }[];
  isDefault?: boolean;
};

export type PocPlatformPolicySnapshot = {
  available: boolean;
  configured: boolean;
  beta: boolean;
  docsUrl: string;
  project?: { id: string; name: string | null; policyId: string | null; action: string | null };
  policy?: PocPlatformPolicy | null;
  /** The policy that POC replaced last; `policyId` null = Default Policy, which the API cannot assign. */
  previous?: { projectId: string; policyId: string | null; by: string } | null;
  reason?: string;
  error?: string | null;
  message?: string;
};

export type PocPlatformPolicyResult = {
  available: boolean;
  applied: boolean;
  policyId: string;
  policy?: Partial<PocPlatformPolicy> | null;
  project?: { id: string; name: string | null; policyId: string | null; action: string | null } | null;
};
