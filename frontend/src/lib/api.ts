// Lớp gọi REST API của backend (tách khỏi component UI).
import type {
  GatewayEvent,
  GatewayStats,
  GatewayStatus,
  ObservabilityStatusResponse,
  SiemEvent,
  SiemStats,
} from '../types/observability';
import type {
  ChatCitation,
  ChatDocument,
  DemoCustomer,
  DemoSession,
  Feedback,
  GuardMode,
  GuardStatus,
} from '../types/chat';
import { STORAGE_KEYS } from './chatConfig';

type ModelsResponse = {
  online: boolean;
  default: string;
  models: string[];
  error?: string;
  guardrail?: GuardStatus;
  gateway?: GatewayStatus;
};

type ConversationHistoryResponse = {
  conversationId: string;
  customerId?: string | null;
  messages: {
    role: 'user' | 'assistant';
    content: string;
    ts?: string | null;
    traceId?: string | null;
    feedback?: Feedback;
    tools?: string[];
    citations?: ChatCitation[];
  }[];
  documents?: ChatDocument[];
};

export type UploadProgress = { stage: string; done?: number; total?: number };

type UploadResult = {
  document: ChatDocument;
  duplicate: boolean;
  documents: ChatDocument[];
  traceId?: string;
};

// Lỗi HTTP có mã trạng thái + mã nghiệp vụ (vd 401 `session_expired`) để UI xử lý đúng ngữ cảnh.
export class ApiError extends Error {
  status: number;
  code?: string;
  /** Lakera request id when Lakera flagged the content (link to the Lakera dashboard). */
  requestId?: string;
  constructor(message: string, status: number, code?: string, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

export const isSessionExpired = (err: unknown) =>
  err instanceof ApiError && err.status === 401 && err.code === 'session_expired';
export const isConversationAccessError = (err: unknown) => err instanceof ApiError && err.status === 403;

export async function toApiError(res: Response): Promise<ApiError> {
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  return new ApiError(data?.error || `Lỗi ${res.status}`, res.status, data?.code);
}

const authHeader = (token?: string | null): HeadersInit | undefined =>
  token ? { Authorization: `Bearer ${token}` } : undefined;

// Capability ngẫu nhiên cho khách vãng lai: backend dùng để cách ly hội thoại/tài liệu giữa các guest.
const GUEST_KEY = STORAGE_KEYS.guest;
let memoryGuestId = '';
export function getGuestId(): string {
  try {
    const stored = sessionStorage.getItem(GUEST_KEY);
    if (stored && /^[A-Za-z0-9_-]{16,64}$/.test(stored)) return stored;
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `guest-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    sessionStorage.setItem(GUEST_KEY, id);
    return id;
  } catch {
    if (!memoryGuestId) memoryGuestId = `guest-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    return memoryGuestId;
  }
}
const withGuestHeader = (headers?: HeadersInit): Headers => {
  const h = new Headers(headers);
  if (!h.has('X-Guest-Id')) h.set('X-Guest-Id', getGuestId());
  return h;
};

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: withGuestHeader(init?.headers) });
  if (!res.ok) throw await toApiError(res);
  return (await res.json().catch(() => ({}))) as T;
}

// Upload tài liệu lên RAG qua backend: body là nội dung tệp, backend trả NDJSON tiến trình
// (extract → screen → embed → store) rồi dòng cuối chứa document/documents.
export async function uploadDocument({
  conversationId,
  file,
  token,
  guardMode,
  signal,
  onProgress,
}: {
  conversationId: string;
  file: File;
  token?: string | null;
  /** Chat Enforce/Monitor switch; the document is screened in this mode (omitted → Console policy). */
  guardMode?: GuardMode;
  signal?: AbortSignal;
  onProgress?: (p: UploadProgress) => void;
}): Promise<UploadResult> {
  const res = await fetch(`/api/uploads?conversationId=${encodeURIComponent(conversationId)}`, {
    method: 'POST',
    headers: withGuestHeader({
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
      ...(guardMode ? { 'X-Guard-Mode': guardMode } : {}),
    }),
    body: file,
    signal,
  });
  if (!res.ok || !res.body) throw await toApiError(res);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const state: {
    final: { document?: ChatDocument; duplicate?: boolean; documents?: ChatDocument[]; traceId?: string } | null;
    error: { message: string; status: number; code?: string; requestId?: string } | null;
  } = { final: null, error: null };
  const handle = (line: string) => {
    if (!line.trim()) return;
    let evt: {
      progress?: UploadProgress;
      document?: ChatDocument;
      duplicate?: boolean;
      documents?: ChatDocument[];
      traceId?: string;
      error?: string;
      status?: number;
      code?: string;
      requestId?: string;
    };
    try {
      evt = JSON.parse(line);
    } catch {
      return;
    }
    if (evt.error) {
      state.error = { message: evt.error, status: evt.status || 400, code: evt.code, requestId: evt.requestId };
      return;
    }
    if (evt.progress) onProgress?.(evt.progress);
    if (evt.document) state.final = evt;
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) handle(line);
    }
    handle(buf + decoder.decode());
  } finally {
    reader.releaseLock();
  }
  if (state.error) throw new ApiError(state.error.message, state.error.status, state.error.code, state.error.requestId);
  const final = state.final;
  if (!final?.document) throw new ApiError('Không nhận được kết quả tải tài liệu.', 502);
  return {
    document: final.document,
    duplicate: Boolean(final.duplicate),
    documents: Array.isArray(final.documents) ? final.documents : [final.document],
    traceId: final.traceId,
  };
}

export const api = {
  fetchModels: () => fetchJson<ModelsResponse>('/api/models'),
  fetchGuardrailStatus: () => fetchJson<GuardStatus>('/api/guardrail/status'),
  fetchCustomers: () => fetchJson<DemoCustomer[]>(`/api/demo/customers`),
  login: (customerId: string) =>
    fetchJson<DemoSession>('/api/demo/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerId }),
    }),
  logout: (token: string) =>
    fetchJson<{ ok: boolean }>('/api/demo/logout', {
      method: 'POST',
      headers: authHeader(token),
    }),
  checkSession: (token: string) =>
    fetchJson<{ authenticated: boolean; customer: DemoCustomer | null }>('/api/demo/session', {
      headers: authHeader(token),
    }),
  fetchObservabilityStatus: (
    opts: { includeEvents?: boolean; refresh?: boolean; gatewayLimit?: number; siemLimit?: number } = {}
  ) => {
    const params = new URLSearchParams();
    if (opts.includeEvents) params.set('events', '1');
    if (opts.refresh) params.set('refresh', '1');
    if (opts.gatewayLimit) params.set('gatewayLimit', String(opts.gatewayLimit));
    if (opts.siemLimit) params.set('siemLimit', String(opts.siemLimit));
    const qs = params.toString();
    return fetchJson<ObservabilityStatusResponse>(`/api/observability/status${qs ? `?${qs}` : ''}`);
  },
  fetchGatewayEvents: (limit = 20) =>
    fetchJson<{ events?: GatewayEvent[]; stats?: GatewayStats }>(`/api/gateway/events?limit=${limit}`),
  fetchSiemEvents: (limit = 12) =>
    fetchJson<{ events?: SiemEvent[]; stats?: SiemStats }>(`/api/siem/events?limit=${limit}`),
  // 👍/👎 cho một câu trả lời → backend lưu + ghi score `user_feedback` lên trace Langfuse.
  sendFeedback: (
    body: { conversationId: string; traceId: string; value: Feedback; comment?: string },
    token?: string | null
  ) =>
    fetchJson<{ ok: boolean; feedback: Feedback }>('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
  fetchConversation: (conversationId: string, token: string | null | undefined) =>
    fetchJson<ConversationHistoryResponse>(`/api/conversations/${encodeURIComponent(conversationId)}`, {
      headers: authHeader(token),
    }),
  deleteUpload: (documentId: string, conversationId: string, token: string | null | undefined) =>
    fetchJson<{ ok: boolean; documents: ChatDocument[] }>(
      `/api/uploads/${encodeURIComponent(documentId)}?conversationId=${encodeURIComponent(conversationId)}`,
      { method: 'DELETE', headers: authHeader(token) }
    ),
};
