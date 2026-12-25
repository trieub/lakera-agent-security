// Client stream NDJSON của backend chat + kiểu event tương ứng.
import type { GatewayCallInfo } from '../types/observability';
import type { AppliedGuardMode, ChatCitation, ChatTransfer, GuardInfo } from '../types/chat';
import { getGuestId, toApiError } from './api';
import type { UiLanguage } from './language';
import { readNdjson } from './ndjson';

type ChatStreamEvent = {
  content?: string;
  error?: string;
  done?: boolean;
  thinking?: boolean;
  tool?: string;
  label?: string;
  guardrail?: GuardInfo;
  gateway?: GatewayCallInfo;
  citations?: ChatCitation[];
  /** The customer has to confirm this on screen. */
  transfer?: ChatTransfer;
  scope?: { blocked?: boolean; reason?: string; category?: string | null };
  traceId?: string;
  /** With `done`: the mode that applied to this turn. */
  guardMode?: AppliedGuardMode;
  // Mốc tiến trình: input_checked | output_check | compose
  progress?: string;
};

type ChatStreamRequest = {
  model: string;
  conversationId: string;
  language?: UiLanguage;
  messages: { role: 'user' | 'assistant'; content: string }[];
  token?: string | null;
  guardMode?: AppliedGuardMode;
  scopeGuard?: boolean;
  signal?: AbortSignal;
  onEvent: (event: ChatStreamEvent) => void;
};

export async function streamChat({
  model,
  conversationId,
  language,
  messages,
  token,
  guardMode,
  scopeGuard = true,
  signal,
  onEvent,
}: ChatStreamRequest) {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Guest-Id': getGuestId(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      model,
      conversationId,
      language: language || 'vi',
      messages,
      ...(guardMode ? { guardMode } : {}),
      scopeGuard,
    }),
    signal,
  });
  if (!res.ok || !res.body) throw await toApiError(res);
  let sawDone = false;
  await readNdjson<ChatStreamEvent>(res.body, (evt) => {
    if (evt.error) throw new Error(evt.error);
    if (evt.done) sawDone = true;
    onEvent(evt);
  });
  // Stream đóng giữa chừng (backend/gateway restart) → báo lỗi để người dùng thử lại.
  if (!sawDone) throw new Error('Kết nối tới máy chủ bị ngắt giữa chừng. Vui lòng thử lại.');
}
