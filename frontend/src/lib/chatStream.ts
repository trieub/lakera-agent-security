// Client stream NDJSON của backend chat + kiểu event tương ứng.
import type { GatewayCallInfo } from '../types/observability';
import type { ChatCitation, GuardInfo, GuardMode } from '../types/chat';
import { getGuestId, toApiError } from './api';
import type { BrandId } from './brand';
import type { UiLanguage } from './language';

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
  scope?: { blocked?: boolean; reason?: string; category?: string | null };
  traceId?: string;
  // Mốc tiến trình: input_checked | output_check | compose
  progress?: string;
};

type ChatStreamRequest = {
  model: string;
  conversationId: string;
  brand: BrandId;
  language?: UiLanguage;
  messages: { role: 'user' | 'assistant'; content: string }[];
  token?: string | null;
  guardMode?: GuardMode;
  signal?: AbortSignal;
  onEvent: (event: ChatStreamEvent) => void;
};

export async function streamChat({
  model,
  conversationId,
  brand,
  language,
  messages,
  token,
  guardMode,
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
      brand,
      language: language || 'vi',
      messages,
      ...(guardMode ? { guardMode } : {}),
    }),
    signal,
  });
  if (!res.ok || !res.body) throw await toApiError(res);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let sawDone = false;
  let finished = false;
  const handle = (line: string) => {
    if (!line.trim()) return;
    let evt: ChatStreamEvent;
    try {
      evt = JSON.parse(line) as ChatStreamEvent;
    } catch {
      return; // bỏ qua dòng hỏng thay vì làm đứt cả lượt trả lời
    }
    if (evt.error) throw new Error(evt.error);
    if (evt.done) sawDone = true;
    onEvent(evt);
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
    finished = true;
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  // Stream đóng giữa chừng (backend/gateway restart) → báo lỗi để người dùng thử lại.
  if (!sawDone) throw new Error('Kết nối tới máy chủ bị ngắt giữa chừng. Vui lòng thử lại.');
}
