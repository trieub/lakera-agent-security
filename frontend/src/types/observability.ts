export type GatewayStatus = {
  provider: string;
  configured: boolean;
  online: boolean;
  latencyMs: number | null;
  models: string[];
  default: string;
  error?: string | null;
  mcp?: {
    online: boolean;
    count: number;
    servers: { name: string; transport?: string | null }[];
  } | null;
  agents?: {
    online: boolean;
    count: number;
    agents: { id?: string | null; name?: string | null }[];
  } | null;
  guardrail?: {
    active: boolean;
    configured?: boolean;
    enabled?: boolean;
    mode: string;
    failMode: string;
    screenInput?: boolean;
    screenOutput?: boolean;
  };
  stats?: GatewayStats;
  config?: { provider: string; configured: boolean; timeoutMs: number };
};

export type LangfuseStatus = {
  provider: string;
  enabled?: boolean;
  configured: boolean;
  online: boolean;
  url?: string;
  projectId?: string;
  latencyMs: number | null;
  version?: string | null;
  health?: string | null;
  error?: string | null;
};

export type SiemStatus = {
  provider: string;
  enabled: boolean;
  online: boolean;
  url?: string;
  kibanaUrl?: string | null;
  indexPrefix?: string;
  currentIndex?: string;
  clusterName?: string | null;
  clusterStatus?: string | null;
  latencyMs: number | null;
  stats?: SiemStats;
  error?: string | null;
};

export type RagStatus = {
  online: boolean;
  /** false when RAG is switched off on purpose (minimal bootstrap). */
  enabled?: boolean;
  latencyMs: number | null;
  documents?: number;
  chunks?: number;
  embeddingModel?: string;
  knowledgeBase?: { ready?: boolean; seeded?: number; skipped?: number; error?: string | null };
  error?: string | null;
};

export type GatewayStats = {
  requests: number;
  errors: number;
  lastLatencyMs: number | null;
  lastModel: string | null;
  lastAt: string | null;
};

export type SiemStats = {
  sent: number;
  failed: number;
  queued: number;
  lastAt: string | null;
  lastLatencyMs: number | null;
  lastError: string | null;
};

export type GatewayEvent = {
  source?: string | null;
  ts: string;
  traceId?: string | null;
  requestId?: string | null;
  conversationId?: string | null;
  customerId?: string | null;
  round?: number | null;
  model?: string | null;
  responseModel?: string | null;
  status: 'ok' | 'error' | string;
  httpStatus?: number | null;
  latencyMs?: number | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  totalTokens?: number | null;
  toolCalls?: number | null;
  finishReason?: string | null;
  error?: string | null;
};

export type SiemEvent = {
  ts: string;
  action: string;
  outcome: string;
  severity: number;
  level: string;
  message: string;
  customerId?: string | null;
  conversationId?: string | null;
  traceId?: string | null;
  requestId?: string | null;
  fields?: Record<string, unknown>;
};

export type GatewayCallInfo = {
  provider: string;
  traceId?: string | null;
  requestId?: string | null;
  model?: string;
  responseModel?: string;
  round?: number;
  latencyMs?: number;
  tokens?: { prompt: number | null; completion: number | null; total: number | null } | null;
  toolCalls?: number;
};

export type ObservabilityStatusResponse = {
  gateway: GatewayStatus;
  guardrail?: {
    active: boolean;
    configured?: boolean;
    enabled?: boolean;
    mode: string;
    failMode: string;
    screenInput?: boolean;
    screenOutput?: boolean;
  };
  langfuse?: LangfuseStatus;
  siem?: SiemStatus;
  rag?: RagStatus;
  stats?: GatewayStats;
  siemStats?: SiemStats;
  gatewayEvents?: GatewayEvent[];
  siemEvents?: SiemEvent[];
};
