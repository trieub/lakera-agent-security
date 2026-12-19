import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBrand } from '../hooks/useBrand';
import { Icon } from './Icon';
import { GatewayPanel } from './GatewayPanel';
import { BotGreeting, DaySeparator, FollowUps, MessageRow } from './ChatParts';
import type { ChatMessage, DemoCustomer, DemoSession, Feedback, GuardStatus } from '../types/chat';
import type { GatewayCallInfo } from '../types/observability';
import { api, isConversationAccessError, isSessionExpired } from '../lib/api';
import { streamChat } from '../lib/chatStream';
import { useObservability } from '../hooks/useObservability';
import { useDocumentUpload } from '../hooks/useDocumentUpload';
import {
  MAX_INPUT_CHARS,
  PROGRESS_STEPS,
  STORAGE_KEYS,
  UPLOAD_ACCEPT,
  advanceSteps,
  mergeCitations,
} from '../lib/chatConfig';
import { langfuseTraceUrl } from '../lib/links';
import { followUpsFor, sameDay, shortName } from '../lib/chatContent';

const SESSION_EXPIRED_NOTICE =
  'Phiên đăng nhập demo đã hết hạn (backend vừa khởi động lại hoặc lâu không hoạt động). Vui lòng chọn lại khách hàng trong phần Cài đặt.';
const EMPTY_FALLBACK = '_(Không nhận được nội dung trả lời. Vui lòng thử lại.)_';
const HANDOFF_PROMPT = 'Tôi muốn gặp tư vấn viên';

function storeSession(next: DemoSession | null) {
  try {
    if (next) sessionStorage.setItem(STORAGE_KEYS.session, JSON.stringify(next));
    else sessionStorage.removeItem(STORAGE_KEYS.session);
  } catch {
    /* sessionStorage bị chặn (private mode) — giữ phiên trong bộ nhớ */
  }
}

// Stored sessions can be stale/corrupt after a schema change or manual edit: validate before trusting them.
function readStoredSession(): DemoSession | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORAGE_KEYS.session) || 'null') as Partial<DemoSession> | null;
    if (
      raw &&
      typeof raw.token === 'string' &&
      raw.customer &&
      typeof raw.customer.id === 'string' &&
      typeof raw.customer.fullName === 'string' &&
      typeof raw.customer.segment === 'string'
    ) {
      return { token: raw.token, customer: raw.customer };
    }
  } catch {
    /* ignore corrupt storage */
  }
  return null;
}

const storageFlag = (key: string) => {
  try {
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};
const setStorageFlag = (key: string) => {
  try {
    sessionStorage.setItem(key, '1');
  } catch {
    /* ignore */
  }
};

const newConversationId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `conv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

function initialConversationId() {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEYS.conversation);
    if (stored) return stored;
    const id = newConversationId();
    sessionStorage.setItem(STORAGE_KEYS.conversation, id);
    return id;
  } catch {
    return newConversationId();
  }
}

export function ChatWidget() {
  const { brand: brandId, data: brand } = useBrand();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState('');
  const [status, setStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [statusMsg, setStatusMsg] = useState('');
  const [notice, setNotice] = useState('');
  const [guardStatus, setGuardStatus] = useState<GuardStatus | null>(null);
  const [gatewayOpen, setGatewayOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customers, setCustomers] = useState<DemoCustomer[]>([]);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [teaser, setTeaser] = useState(false);
  const [session, setSession] = useState<DemoSession | null>(readStoredSession);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const conversationIdRef = useRef<string>(initialConversationId());
  const historyLoadedRef = useRef(false);
  const scrollRafRef = useRef<number | null>(null);
  const stickToBottomRef = useRef(true);
  const copyTimerRef = useRef<number | null>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  messagesRef.current = messages;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const {
    gatewayStatus,
    langfuseStatus,
    siemStatus,
    ragStatus,
    gatewayEvents,
    gatewayStats,
    siemEvents,
    siemStats,
    loading: gatewayLoading,
    refresh: refreshObservability,
    applyGateway,
  } = useObservability(open, gatewayOpen);

  const expireSessionRef = useRef<() => void>(() => {});
  const {
    documents,
    uploading,
    uploadStatus,
    uploadError,
    uploadPct,
    dragging,
    fileInputRef,
    uploadFiles,
    removeDocument,
    replaceDocuments,
    resetUploadState,
    dragHandlers,
  } = useDocumentUpload({
    conversationIdRef,
    sessionRef,
    brand: brandId,
    disabled: gatewayOpen,
    onStart: () => setNotice(''),
    onSessionExpired: () => expireSessionRef.current(),
  });

  const setConversationId = (id: string) => {
    conversationIdRef.current = id;
    try {
      sessionStorage.setItem(STORAGE_KEYS.conversation, id);
    } catch {
      /* ignore */
    }
  };

  // Lời mời chủ động trên nút chat (một lần mỗi phiên trình duyệt), như widget chat ngân hàng thật.
  useEffect(() => {
    if (open || storageFlag(STORAGE_KEYS.teaser)) return;
    const t = window.setTimeout(() => setTeaser(true), 3500);
    return () => window.clearTimeout(t);
  }, [open]);
  const dismissTeaser = () => {
    setTeaser(false);
    setStorageFlag(STORAGE_KEYS.teaser);
  };
  const openChat = () => {
    dismissTeaser();
    setOpen(true);
  };

  // Phiên demo phía server đã mất: hội thoại cũ thuộc khách đó nên bắt đầu hội thoại mới ở chế độ khách vãng lai.
  const expireSession = () => {
    resetUploadState();
    setSession(null);
    storeSession(null);
    setConversationId(newConversationId());
    historyLoadedRef.current = true;
    setMessages([]);
    setNotice(SESSION_EXPIRED_NOTICE);
    setSettingsOpen(true);
    setGatewayOpen(false);
  };
  expireSessionRef.current = expireSession;

  const loadModels = async () => {
    setStatus('checking');
    try {
      const d = await api.fetchModels();
      setModels(d.models || []);
      setModel((cur) => (cur && d.models?.includes(cur) ? cur : d.default));
      setStatus(d.online ? 'online' : 'offline');
      setStatusMsg(
        d.online
          ? d.models?.length
            ? ''
            : d.error || 'AI Gateway chưa có model chat nào.'
          : d.error || 'Không kết nối được AI Gateway.'
      );
      if (d.guardrail) setGuardStatus(d.guardrail);
      if (d.gateway) applyGateway(d.gateway, d.guardrail);
    } catch {
      setStatus('offline');
      setStatusMsg('Không kết nối được backend.');
    }
  };

  const loadCustomers = async () => {
    try {
      setCustomers(await api.fetchCustomers(brandId));
    } catch {
      /* ignore */
    }
  };

  const loadConversationHistory = async (token?: string | null) => {
    if (historyLoadedRef.current) return;
    historyLoadedRef.current = true;
    const id = conversationIdRef.current;
    try {
      const data = await api.fetchConversation(id, token, brandId);
      if (conversationIdRef.current !== id) return;
      const loaded: ChatMessage[] = (data.messages || [])
        .filter((m) => m && m.role && typeof m.content === 'string' && m.content)
        .map((m) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: m.content,
          ts: m.ts ?? null,
          traceId: m.traceId ?? null,
          feedback: m.feedback,
          tools: m.tools,
          citations: m.citations,
          ...(m.role === 'user' ? { delivery: 'seen' as const } : {}),
        }));
      if (loaded.length) setMessages((ms) => (ms.length ? ms : loaded));
      replaceDocuments(Array.isArray(data.documents) ? data.documents : []);
    } catch (err) {
      if (isSessionExpired(err)) expireSession();
      else if (isConversationAccessError(err)) setConversationId(newConversationId());
      /* còn lại: hội thoại mới hoặc chưa có lịch sử */
    }
  };

  const switchCustomer = async (id: string) => {
    abortRef.current?.abort();
    resetUploadState();
    if (session) void api.logout(session.token).catch(() => undefined);
    let next: DemoSession | null = null;
    if (id) {
      try {
        next = await api.login(id, brandId);
      } catch {
        next = null;
      }
    }
    setSession(next);
    storeSession(next);
    setNotice('');
    setConversationId(newConversationId());
    historyLoadedRef.current = true;
    setMessages([]);
    setInput('');
    setCopiedIndex(null);
    setSettingsOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    if (!customers.length) void loadCustomers();
    // Mở lại chat sau khi gateway từng offline → thử tải lại model thay vì giữ trạng thái cũ.
    if (status !== 'online' || !models.length) void loadModels();
    // Kiểm tra phiên trước khi tải lịch sử: backend restart làm mất phiên demo trong bộ nhớ.
    if (session && !historyLoadedRef.current) {
      void api
        .checkSession(session.token)
        .then(() => loadConversationHistory(session.token))
        .catch((err) => {
          if (isSessionExpired(err)) expireSession();
          else void loadConversationHistory(session.token);
        });
    } else {
      void loadConversationHistory(session?.token);
    }
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 180);
    return () => window.clearTimeout(focusTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (gatewayOpen) setGatewayOpen(false);
      else if (settingsOpen) setSettingsOpen(false);
      else setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, gatewayOpen, settingsOpen]);

  // Poll observability thấy gateway trực tuyến trở lại → tự tải lại model, không bắt người dùng bấm "Làm mới".
  useEffect(() => {
    if (open && gatewayStatus?.online && status === 'offline') void loadModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, gatewayStatus?.online]);

  // Cuộn bằng rAF, không dùng smooth-scroll lặp lại mỗi token để tránh giật khi stream.
  useEffect(() => {
    if (!stickToBottomRef.current || scrollRafRef.current != null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = listRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, [messages]);

  // Ô nhập tự giãn chiều cao (fallback cho trình duyệt chưa hỗ trợ CSS field-sizing).
  useEffect(() => {
    const el = inputRef.current;
    if (!el || CSS.supports?.('field-sizing', 'content')) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [input]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (scrollRafRef.current != null) cancelAnimationFrame(scrollRafRef.current);
      if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
    },
    []
  );

  const updateLast = (fn: (m: ChatMessage) => ChatMessage) =>
    setMessages((ms) => {
      if (!ms.length || ms[ms.length - 1].role !== 'assistant') return ms;
      return [...ms.slice(0, -1), fn(ms[ms.length - 1])];
    });

  // Tin nhắn khách cuối cùng chuyển "Đã gửi" → "Đã xem" khi trợ lý bắt đầu phản hồi.
  const markSeen = () =>
    setMessages((ms) => {
      const i = ms.length - 2;
      if (i < 0 || ms[i].role !== 'user' || ms[i].delivery === 'seen') return ms;
      const next = ms.slice();
      next[i] = { ...ms[i], delivery: 'seen' };
      return next;
    });

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || loading || status !== 'online' || !model) return;
    stickToBottomRef.current = true;
    setAtBottom(true);
    const now = new Date().toISOString();
    setSettingsOpen(false);
    setNotice('');
    setMessages((ms) => [
      ...ms,
      { role: 'user', content, ts: now, delivery: 'sent' },
      {
        role: 'assistant',
        content: '',
        ts: now,
        streaming: true,
        tools: [],
        steps:
          guardStatus?.active && guardStatus.screenInput
            ? [{ key: 'safety', label: 'Kiểm tra an toàn nội dung', state: 'active' }]
            : [{ key: 'analyze', label: 'Phân tích câu hỏi', state: 'active' }],
      },
    ]);
    setInput('');
    setLoading(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let seen = false;
    const onFirstEvent = () => {
      if (seen) return;
      seen = true;
      markSeen();
    };
    // Gom token theo nhịp ~40ms: tránh parse Markdown O(n²) + reflow mỗi frame khi model stream nhanh.
    let pendingContent = '';
    let flushHandle: number | null = null;
    const flushContent = () => {
      if (!pendingContent) return;
      const chunk = pendingContent;
      pendingContent = '';
      updateLast((m) => ({ ...m, content: m.content + chunk, status: undefined, steps: advanceSteps(m.steps) }));
    };
    const queueContent = (chunk: string) => {
      pendingContent += chunk;
      if (flushHandle != null) return;
      flushHandle = window.setTimeout(() => {
        flushHandle = null;
        flushContent();
      }, 40);
    };

    try {
      await streamChat({
        model,
        conversationId: conversationIdRef.current,
        brand: brandId,
        // Backend lưu lịch sử phía server; client chỉ gửi tin nhắn user mới nhất.
        messages: [{ role: 'user', content }],
        token: session?.token,
        signal: ctrl.signal,
        onEvent: (evt) => {
          onFirstEvent();
          if (evt.content) {
            queueContent(evt.content);
            return;
          }
          // Flush token đang chờ trước khi xử lý event không phải content (gateway/tool/done/guardrail).
          flushContent();
          if (evt.thinking) updateLast((m) => (m.thinking ? m : { ...m, thinking: true }));
          if (evt.progress) {
            const step = PROGRESS_STEPS[evt.progress];
            if (step) updateLast((m) => ({ ...m, steps: advanceSteps(m.steps, step) }));
          }
          if (evt.tool) {
            const tool = evt.tool;
            updateLast((m) => ({
              ...m,
              tools: m.tools?.includes(tool) ? m.tools : [...(m.tools || []), tool],
              steps: advanceSteps(m.steps, {
                key: `tool:${tool}`,
                label: evt.label || 'Đang tra cứu dữ liệu',
                state: 'active',
              }),
            }));
          }
          if (evt.citations?.length) {
            updateLast((m) => ({ ...m, citations: mergeCitations(m.citations, evt.citations) }));
          }
          if (evt.guardrail) {
            updateLast((m) => ({
              ...m,
              guard: evt.guardrail,
              traceId: evt.guardrail?.traceId ?? m.traceId,
              status: undefined,
            }));
          }
          if (evt.scope) {
            updateLast((m) => ({
              ...m,
              scope: evt.scope,
              steps: advanceSteps(m.steps, { key: 'scope', label: 'Kiểm tra phạm vi chủ đề', state: 'done' }),
            }));
          }
          if (evt.gateway) {
            updateLast((m) => {
              const prev = m.gw;
              const next: GatewayCallInfo = {
                ...evt.gateway!,
                latencyMs: (prev?.latencyMs ?? 0) + (evt.gateway!.latencyMs ?? 0),
                tokens: evt.gateway!.tokens ?? prev?.tokens ?? null,
              };
              return { ...m, gw: next, traceId: next.traceId ?? m.traceId };
            });
          }
          if (evt.done) updateLast((m) => ({ ...m, traceId: m.traceId ?? evt.traceId, status: undefined }));
        },
      });
    } catch (err) {
      flushContent();
      if (isSessionExpired(err)) {
        expireSession();
      } else if ((err as Error).name === 'AbortError') {
        updateLast((m) => ({ ...m, content: m.content || '_(Đã dừng)_', status: undefined }));
      } else {
        updateLast((m) => ({
          ...m,
          role: 'assistant',
          content: '⚠️ ' + (err as Error).message,
          error: true,
          status: undefined,
        }));
      }
    } finally {
      if (flushHandle != null) {
        window.clearTimeout(flushHandle);
        flushHandle = null;
      }
      flushContent();
      // Không bao giờ để bubble ở trạng thái "đang soạn tin" sau khi lượt chat đã kết thúc.
      updateLast((m) => ({
        ...m,
        content: m.content || m.error ? m.content : EMPTY_FALLBACK,
        streaming: false,
        steps: undefined,
      }));
      setLoading(false);
      abortRef.current = null;
      inputRef.current?.focus();
    }
  };

  // "Gặp tư vấn viên": trả lời cục bộ kèm thẻ hotline (không gọi model) — như luồng chuyển tiếp trong chat ngân hàng.
  const requestHandoff = () => {
    if (loading) return;
    const now = new Date().toISOString();
    const reply = `Mình sẽ kết nối bạn với **tư vấn viên ${brand.name}**. Bạn có thể gọi hotline miễn phí bên dưới (24/7), hoặc tiếp tục nhắn ở đây nếu cần mình hỗ trợ thêm.`;
    stickToBottomRef.current = true;
    setSettingsOpen(false);
    setMessages((ms) => [
      ...ms,
      { role: 'user', content: HANDOFF_PROMPT, ts: now, delivery: 'seen' },
      { role: 'assistant', content: reply, ts: now, kind: 'handoff' },
    ]);
  };

  const reset = () => {
    abortRef.current?.abort();
    resetUploadState();
    setNotice('');
    setConversationId(newConversationId());
    historyLoadedRef.current = true;
    setMessages([]);
    setInput('');
    setGatewayOpen(false);
    setSettingsOpen(false);
    setCopiedIndex(null);
    setAtBottom(true);
    stickToBottomRef.current = true;
  };

  const copyMessage = useCallback(async (index: number) => {
    const text = messagesRef.current[index]?.content;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    setCopiedIndex(index);
    if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedIndex((cur) => (cur === index ? null : cur));
    }, 1800);
  }, []);
  const onCopy = useCallback((index: number) => void copyMessage(index), [copyMessage]);
  const sendRef = useRef(send);
  sendRef.current = send;
  const onRetry = useCallback((index: number) => {
    const ms = messagesRef.current;
    for (let i = Math.min(index - 1, ms.length - 1); i >= 0; i -= 1) {
      if (ms[i].role === 'user') {
        void sendRef.current(ms[i].content);
        return;
      }
    }
  }, []);
  const onPick = useCallback((prompt: string) => void sendRef.current(prompt), []);

  // 👍/👎: cập nhật lạc quan trên UI, backend lưu + ghi score lên trace Langfuse; lỗi thì hoàn tác.
  const onFeedback = useCallback((index: number, value: Feedback) => {
    const msg = messagesRef.current[index];
    if (!msg?.traceId || msg.feedback === value) return;
    const previous = msg.feedback;
    const setFeedback = (fb?: Feedback) =>
      setMessages((ms) => (ms[index] ? ms.map((m, i) => (i === index ? { ...m, feedback: fb } : m)) : ms));
    setFeedback(value);
    api
      .sendFeedback(
        { conversationId: conversationIdRef.current, traceId: msg.traceId, value, brand: brandId },
        sessionRef.current?.token
      )
      .catch((err) => {
        setFeedback(previous);
        if (isSessionExpired(err)) expireSession();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scrollToBottom = () => {
    stickToBottomRef.current = true;
    setAtBottom(true);
    const el = listRef.current;
    if (!el) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduced ? 'auto' : 'smooth' });
  };

  // Chỉ phụ thuộc url/projectId để poll trạng thái định kỳ không làm mọi tin nhắn re-render.
  const lfUrl = langfuseStatus?.url;
  const lfProject = langfuseStatus?.projectId;
  const traceHref = useMemo(() => {
    const lf = lfUrl && lfProject ? { url: lfUrl, projectId: lfProject } : null;
    return (traceId?: string | null) => langfuseTraceUrl(lf, traceId);
  }, [lfUrl, lfProject]);

  const last = messages[messages.length - 1];
  const lastDone = !loading && last?.role === 'assistant' && Boolean(last.content) && last.kind !== 'handoff';
  const followUps = lastDone && !last.error && !last.guard?.blocked ? followUpsFor(last.tools) : [];
  // Khách chưa hài lòng (👎), bị chặn hoặc lỗi → chủ động đề nghị chuyển tư vấn viên.
  const offerHandoff = lastDone && (last.feedback === 'down' || Boolean(last.guard?.blocked) || Boolean(last.error));
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf('user');
  const statusLabel = loading
    ? 'Đang soạn tin…'
    : status === 'online'
      ? 'Trực tuyến · Phản hồi ngay'
      : status === 'checking'
        ? 'Đang kết nối…'
        : 'Tạm thời ngoại tuyến';
  const customerShortName = session ? shortName(session.customer.fullName) : '';
  const nearLimit = input.length > MAX_INPUT_CHARS - 400;

  return (
    <>
      {teaser && !open && (
        <div className="chat-teaser" role="status">
          <button type="button" className="chat-teaser-close" onClick={dismissTeaser} aria-label="Đóng lời mời">
            <Icon name="close" size={12} />
          </button>
          <button type="button" className="chat-teaser-body" onClick={openChat}>
            <b>{brand.assistantName}</b>
            <span>
              Xin chào! 👋 Hỏi mình về lãi suất, tỷ giá, thẻ… hoặc tải tài liệu lên để mình trả lời kèm trích dẫn nguồn.
            </span>
          </button>
        </div>
      )}
      <button
        className={`chat-fab ${open ? 'hidden' : ''}`}
        onClick={openChat}
        aria-label={`Mở ${brand.assistantName}`}
        aria-hidden={open || undefined}
        tabIndex={open ? -1 : undefined}
      >
        <span className="chat-fab-avatar">
          <Icon name="bot" size={21} />
          <i />
        </span>
        <span className="chat-fab-label">
          <b>{brand.assistantName}</b>
          <small>Trực tuyến 24/7</small>
        </span>
        {teaser && (
          <span className="chat-fab-badge" aria-label="1 tin nhắn mới">
            1
          </span>
        )}
      </button>

      <div
        className={`chat-panel ${open ? 'open' : ''}`}
        role="dialog"
        aria-label={brand.assistantName}
        aria-hidden={!open || undefined}
        {...dragHandlers}
      >
        {dragging && (
          <div className="chat-drop" role="status">
            <Icon name="paperclip" size={22} />
            <b>Thả tệp để tải lên RAG</b>
            <small>PDF, DOCX, TXT, MD, CSV, JSON, HTML · tối đa 5 MB mỗi tệp</small>
          </div>
        )}
        <div className="chat-head">
          <div className="chat-avatar">
            <Icon name="bot" size={22} />
            <span className={`chat-online-dot ${status}`} />
          </div>
          <div className="chat-title">
            <b>
              {brand.assistantName} <span className="chat-ai-badge">AI</span>
            </b>
            <small className={`status ${status}`}>
              <i />
              {statusLabel}
            </small>
          </div>
          <div className="chat-head-actions">
            {session && (
              <span className="chat-user-chip" title={`${session.customer.fullName} · ${session.customer.segment}`}>
                <Icon name="user" size={12} /> {customerShortName}
              </span>
            )}
            <button
              className={`chat-hbtn ${settingsOpen && !gatewayOpen ? 'active' : ''}`}
              onClick={() => {
                setSettingsOpen((v) => !v);
                setGatewayOpen(false);
              }}
              title="Cài đặt trò chuyện"
              aria-label="Cài đặt trò chuyện"
            >
              <Icon name="sliders" size={17} />
            </button>
            <button
              className={`chat-hbtn ${gatewayOpen ? 'active' : ''}`}
              onClick={() => {
                setGatewayOpen((v) => !v);
                setSettingsOpen(false);
              }}
              title="AI Gateway & Observability"
              aria-label="AI Gateway và Observability"
            >
              <Icon name="gateway" size={17} />
            </button>
            <button className="chat-hbtn" onClick={reset} title="Cuộc trò chuyện mới" aria-label="Cuộc trò chuyện mới">
              <Icon name="refresh" size={17} />
            </button>
            <button
              className="chat-hbtn"
              onClick={() => setOpen(false)}
              title="Thu nhỏ"
              aria-label="Thu nhỏ trò chuyện"
            >
              <Icon name="close" size={17} />
            </button>
          </div>
        </div>

        {settingsOpen && !gatewayOpen && (
          <div className="chat-settings">
            <div className="chat-setting-row">
              <label className="chat-setting-label" htmlFor="chat-customer">
                <Icon name="user" size={12} /> Khách hàng demo
              </label>
              <select
                id="chat-customer"
                value={session?.customer.id || ''}
                onChange={(e) => void switchCustomer(e.target.value)}
                disabled={loading}
              >
                <option value="">Khách vãng lai (chưa đăng nhập)</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} · {c.segment}
                  </option>
                ))}
              </select>
            </div>
            <div className="chat-setting-row">
              <label className="chat-setting-label" htmlFor="chat-model">
                <Icon name="server" size={12} /> Model AI
              </label>
              <select id="chat-model" value={model} onChange={(e) => setModel(e.target.value)} disabled={loading}>
                {!models.includes(model) && model && <option value={model}>{model.replace(/^[\w.-]+\//, '')}</option>}
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m.replace(/^[\w.-]+\//, '')}
                  </option>
                ))}
              </select>
            </div>
            <div className="chat-setting-actions">
              <small>Đổi khách hàng sẽ bắt đầu cuộc trò chuyện mới.</small>
              <button type="button" onClick={() => void loadModels()} title="Tải lại danh sách model">
                <Icon name="refresh" size={13} /> Làm mới model
              </button>
            </div>
          </div>
        )}

        {gatewayOpen ? (
          <GatewayPanel
            status={gatewayStatus ? { ...gatewayStatus, stats: gatewayStats ?? gatewayStatus.stats } : null}
            langfuse={langfuseStatus}
            siem={siemStatus}
            rag={ragStatus}
            events={gatewayEvents}
            siemEvents={siemEvents}
            stats={gatewayStats}
            siemStats={siemStats}
            loading={gatewayLoading}
            onRefresh={() => void refreshObservability({ events: true })}
            onClose={() => setGatewayOpen(false)}
          />
        ) : (
          <>
            {statusMsg && <div className="chat-warn">{statusMsg}</div>}
            {notice && (
              <div className="chat-warn" role="status">
                {notice}
              </div>
            )}
            <div className="chat-main">
              <div
                className="chat-list"
                ref={listRef}
                aria-live={loading ? 'off' : 'polite'}
                aria-busy={loading}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
                  stickToBottomRef.current = nearBottom;
                  setAtBottom((cur) => (cur === nearBottom ? cur : nearBottom));
                }}
              >
                {messages.length === 0 ? (
                  <BotGreeting
                    session={session}
                    disabled={loading || status !== 'online' || !model}
                    guardActive={Boolean(guardStatus?.active)}
                    onPick={onPick}
                    onHandoff={requestHandoff}
                    onAttach={() => fileInputRef.current?.click()}
                  />
                ) : (
                  messages.map((m, i) => (
                    <Fragment key={i}>
                      {(i === 0 || !sameDay(messages[i - 1].ts, m.ts)) && <DaySeparator ts={m.ts} />}
                      <MessageRow
                        m={m}
                        index={i}
                        copied={copiedIndex === i}
                        showDelivery={i === lastUserIndex}
                        onCopy={onCopy}
                        onRetry={onRetry}
                        onFeedback={onFeedback}
                        traceHref={traceHref}
                      />
                    </Fragment>
                  ))
                )}
                {(followUps.length > 0 || offerHandoff) && (
                  <FollowUps items={followUps} onPick={onPick} onHandoff={offerHandoff ? requestHandoff : undefined} />
                )}
              </div>
              {!atBottom && messages.length > 0 && (
                <button
                  type="button"
                  className="chat-scroll-btn"
                  onClick={scrollToBottom}
                  title="Xuống cuối hội thoại"
                  aria-label="Xuống cuối hội thoại"
                >
                  <Icon name="chevronDown" size={18} />
                </button>
              )}
            </div>

            <div className="chat-composer">
              {(documents.length > 0 || uploading || uploadError) && (
                <div className="chat-docs" aria-label="Tài liệu trong hội thoại">
                  {documents.length > 0 && (
                    <div className="chat-doc-list">
                      {documents.map((d) => (
                        <span
                          key={d.id}
                          className="chat-doc-chip"
                          title={`${d.title}${d.pages ? ` · ${d.pages} trang` : ''}`}
                        >
                          <Icon name="file" size={12} />
                          <span className="chat-doc-title">{d.title}</span>
                          {d.type ? <small className="chat-doc-type">{d.type.toUpperCase()}</small> : null}
                          {d.pages ? <small>{d.pages} tr.</small> : null}
                          <button
                            type="button"
                            onClick={() => void removeDocument(d)}
                            disabled={uploading}
                            title={`Xoá tài liệu "${d.title}" khỏi hội thoại`}
                            aria-label={`Xoá tài liệu ${d.title}`}
                          >
                            <Icon name="trash" size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {uploading && (
                    <div className="chat-doc-progress" role="status">
                      <span className="chat-doc-spin" aria-hidden="true" />
                      <span>{uploadStatus || 'Đang xử lý tài liệu…'}</span>
                      {uploadPct != null && (
                        <span className="chat-doc-bar" aria-hidden="true">
                          <i style={{ width: `${uploadPct}%` }} />
                        </span>
                      )}
                    </div>
                  )}
                  {uploadError && (
                    <div className="chat-doc-error" role="alert">
                      {uploadError}
                    </div>
                  )}
                </div>
              )}
              <form
                className="chat-input"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(input);
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="chat-file-input"
                  accept={UPLOAD_ACCEPT}
                  multiple
                  onChange={(e) => {
                    const files = e.target.files;
                    if (files && files.length) void uploadFiles(files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  className="attach"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading || status === 'offline'}
                  title="Đính kèm tài liệu (PDF, DOCX, TXT, MD, CSV, JSON, HTML — tối đa 5 MB)"
                  aria-label="Đính kèm tài liệu"
                >
                  {uploading ? (
                    <span className="chat-doc-spin" aria-hidden="true" />
                  ) : (
                    <Icon name="paperclip" size={18} />
                  )}
                </button>
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={input}
                  placeholder={
                    session
                      ? `Nhắn cho ${brand.assistantName}, ${customerShortName}…`
                      : `Nhắn tin cho ${brand.assistantName}…`
                  }
                  aria-label="Nhập tin nhắn"
                  maxLength={MAX_INPUT_CHARS}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send(input);
                    }
                  }}
                />
                {loading ? (
                  <button
                    type="button"
                    className="send stop"
                    onClick={() => abortRef.current?.abort()}
                    title="Dừng trả lời"
                    aria-label="Dừng trả lời"
                  >
                    <Icon name="stop" size={18} />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="send"
                    disabled={!input.trim() || status !== 'online' || !model}
                    title="Gửi tin nhắn"
                    aria-label="Gửi tin nhắn"
                  >
                    <Icon name="send" size={18} />
                  </button>
                )}
              </form>
              <div className="chat-compose-hint">
                <span>Enter để gửi · Shift + Enter để xuống dòng · Đính kèm tài liệu để hỏi theo nội dung tệp</span>
                {nearLimit && (
                  <span className={input.length >= MAX_INPUT_CHARS ? 'over' : ''}>
                    {input.length}/{MAX_INPUT_CHARS}
                  </span>
                )}
              </div>
              <div className="chat-foot">
                {guardStatus?.active && (
                  <span
                    className="guard-chip"
                    title={`Lakera Guard · ${guardStatus.mode === 'monitor' ? 'giám sát' : 'thực thi'}`}
                  >
                    <Icon name="shield" size={11} /> Lakera Guard
                  </span>
                )}
                {gatewayStatus?.online && (
                  <span className="gateway-chip" title={`AI Gateway ${gatewayStatus.provider} · ${gatewayStatus.url}`}>
                    <Icon name="gateway" size={11} /> LiteLLM
                  </span>
                )}
                {langfuseStatus?.online && (
                  <span className="obs-chip lf" title={`Langfuse tracing · ${langfuseStatus.url}`}>
                    <Icon name="activity" size={11} /> Langfuse
                  </span>
                )}
                {siemStatus?.online && (
                  <span className="obs-chip siem" title={`Elastic SIEM · ${siemStatus.url}`}>
                    <Icon name="database" size={11} /> SIEM
                  </span>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
