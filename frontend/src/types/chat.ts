import type { GatewayCallInfo } from './observability';

export type GuardMode = 'enforce' | 'monitor';

export type GuardInfo = {
  stage: 'input' | 'output' | 'tool_call' | 'tool';
  blocked?: boolean;
  flagged?: boolean;
  degraded?: boolean;
  error?: boolean;
  detectors?: string[];
  /** Only the user's messages taken together are an attack; the newest one alone is not. */
  multiTurn?: boolean;
  /** Only personal data was flagged: it was masked before the model, and the answer keeps the codes (ADR 0024). */
  masked?: boolean;
  requestId?: string | null;
  traceId?: string | null;
  tool?: string | null;
  server?: string | null;
  mode?: GuardMode;
};

/** Guard OFF, or Guard ON in one of the modes. As the result of a turn, `off` also means that Lakera has no key. */
export type AppliedGuardMode = GuardMode | 'off';

export type GuardStatus = {
  enabled: boolean;
  configured: boolean;
  active: boolean;
  /** GUARDRAIL_REQUIRE_ACTIVE: the server refuses to answer without Lakera. */
  required?: boolean;
  mode: GuardMode;
  failMode: 'closed' | 'open';
  screenInput: boolean;
  screenOutput: boolean;
};

export type DemoCustomer = { id: string; fullName: string; segment: string };
export type DemoSession = { token: string; customer: DemoCustomer };

export type Feedback = 'up' | 'down';

// Tài liệu khách tải lên trong một hội thoại (RAG scope = conversation).
export type ChatDocument = {
  id: string;
  title: string;
  filename?: string;
  type?: string;
  pages?: number | null;
  chunks?: number | null;
  createdAt?: string;
  /** Screening result at ingestion; `flagged` = Lakera flagged it in Monitor and it was still stored; `withheld` = passages with a command, which no lookup returns. */
  guardrail?: { decision?: string; detectors?: string[]; requestId?: string; withheld?: number } | null;
};

// Trích dẫn nguồn mà tool RAG trả về cho câu trả lời.
export type ChatCitation = {
  document_id?: string;
  title: string;
  page?: number | null;
  source?: string | null;
};

export type TransferDecision = 'confirm' | 'cancel';
/** A transfer request that the server stored for this conversation. */
export type ChatTransfer = {
  id: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired';
  amountText: string;
  fromAccount: string;
  toAccount: string;
  toName: string;
  toBank: string;
  note: string;
  expiresAt: string;
};

// Một bước xử lý hiển thị trong bubble khi trợ lý đang trả lời (phân tích → tra cứu → soạn câu trả lời).
export type ChatStep = { key: string; label: string; state: 'active' | 'done' };

export type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
  ts?: string | null;
  error?: boolean;
  thinking?: boolean;
  status?: string;
  guard?: GuardInfo;
  scope?: { blocked?: boolean; reason?: string; category?: string | null };
  gw?: GatewayCallInfo;
  traceId?: string | null;
  // Tin nhắn trợ lý
  tools?: string[];
  citations?: ChatCitation[];
  transfer?: ChatTransfer;
  steps?: ChatStep[];
  streaming?: boolean;
  feedback?: Feedback;
  /** Demo scenario this turn came from, with the Guardrails mode and Scope Guard it was sent with. Not stored on the server. */
  scenario?: { id: string; mode: AppliedGuardMode; scopeGuard: boolean };
  /** Written by the interface, for a scenario whose document was refused: no model answered. */
  local?: boolean;
  // Tin nhắn khách
  delivery?: 'sent' | 'seen';
};
