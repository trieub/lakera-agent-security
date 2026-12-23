import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { Icon } from './Icon';
import { GatewayPanel } from './GatewayPanel';
import { ChatModeMenu } from './ChatModeMenu';
import { UseCasePicker } from './UseCasePicker';
import { BotGreeting, DaySeparator, FollowUps, MessageRow } from './ChatParts';
import type {
  AppliedGuardMode,
  ChatMessage,
  DemoCustomer,
  DemoSession,
  Feedback,
  GuardMode,
  GuardStatus,
} from '../types/chat';
import type { GatewayCallInfo } from '../types/observability';
import { ApiError, api, isConversationAccessError, isSessionExpired } from '../lib/api';
import { streamChat } from '../lib/chatStream';
import { useObservability } from '../hooks/useObservability';
import { useDocumentUpload } from '../hooks/useDocumentUpload';
import {
  MAX_INPUT_CHARS,
  STORAGE_KEYS,
  UPLOAD_ACCEPT,
  advanceSteps,
  mergeCitations,
  progressStep,
} from '../lib/chatConfig';
import { langfuseTraceUrl } from '../lib/links';
import {
  followUpsFor,
  guardModeLabel,
  isGuardMode,
  sameDay,
  segmentLabel,
  shortName,
  toolSourceLabel,
} from '../lib/chatContent';
import { CHAT_TEXT } from '../lib/chatText';
import type { UseCaseScenario } from '../lib/chatUseCases';
import { lakeraRequestUrl } from '../lib/lakera';
import { withViewTransition } from '../lib/viewTransition';

function storeSession(next: DemoSession | null) {
  try {
    if (next) sessionStorage.setItem(STORAGE_KEYS.session, JSON.stringify(next));
    else sessionStorage.removeItem(STORAGE_KEYS.session);
  } catch {
    /* sessionStorage bị chặn (private mode) — giữ phiên trong bộ nhớ */
  }
}

// Stored sessions can be stale/corrupt after a schema change or manual edit: validate before trusting them.
function readStoredGuardMode(): GuardMode | null {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEYS.guardMode);
    return isGuardMode(stored) ? stored : null;
  } catch {
    return null;
  }
}

function readStoredUseCases(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEYS.useCases) === 'on';
  } catch {
    return false;
  }
}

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
  const { data: brand } = useBrand();
  const { language } = useUiLanguage();
  const tx = CHAT_TEXT[language];
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState('');
  const [status, setStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [statusMsg, setStatusMsg] = useState('');
  const [notice, setNotice] = useState('');
  const [guardStatus, setGuardStatus] = useState<GuardStatus | null>(null);
  // The Console mode is the default. A choice made in this chat wins and is the only thing sent: without one the
  // server applies its current default, also when the Console changed a moment ago.
  const [ownGuardMode, setOwnGuardMode] = useState<GuardMode | null>(readStoredGuardMode);
  const guardMode = ownGuardMode ?? guardStatus?.mode ?? 'enforce';
  // Enforce or Monitor means nothing while Lakera screens nothing, so the chat shows "off" and its reason instead.
  const guardOff = guardStatus !== null && !guardStatus.active;
  const appliedGuardMode: AppliedGuardMode = guardOff ? 'off' : guardMode;
  const guardMissing = guardOff && guardStatus.enabled;
  const guardOffHint = !guardOff ? '' : guardMissing ? tx.guardMissingHint : tx.guardOffHint;
  // Demo setting: the chat offers the use cases UC1..UC7. `ucOpen` shows the list over a running conversation.
  const [useCases, setUseCases] = useState(readStoredUseCases);
  const [ucOpen, setUcOpen] = useState(false);
  const [gatewayOpen, setGatewayOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customers, setCustomers] = useState<DemoCustomer[]>([]);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [atBottom, setAtBottom] = useState(true);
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
    uploadErrorRequestId,
    uploadWarning,
    uploadPct,
    dragging,
    fileInputRef,
    uploadFiles,
    removeDocument,
    replaceDocuments,
    clearUploadNotices,
    resetUploadState,
    dragHandlers,
  } = useDocumentUpload({
    conversationIdRef,
    sessionRef,
    language,
    // Uploads are screened with the same Enforce/Monitor choice as chat messages.
    guardMode: ownGuardMode ?? undefined,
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

  const openChat = () => setOpen(true);

  // Phiên demo phía server đã mất: hội thoại cũ thuộc khách đó nên bắt đầu hội thoại mới ở chế độ khách vãng lai.
  const expireSession = () => {
    resetUploadState();
    setSession(null);
    storeSession(null);
    setConversationId(newConversationId());
    historyLoadedRef.current = true;
    setMessages([]);
    setNotice(tx.sessionExpired);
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
      // Infrastructure details (gateway URL, key names) stay in the system status panel, never in customer copy.
      setStatusMsg(d.online && d.models?.length ? '' : tx.serviceUnavailable(brand.hotline));
      if (d.guardrail) setGuardStatus(d.guardrail);
      if (d.gateway) applyGateway(d.gateway, d.guardrail);
    } catch {
      setStatus('offline');
      setStatusMsg(tx.serviceUnavailable(brand.hotline));
    }
  };

  const loadCustomers = async () => {
    try {
      setCustomers(await api.fetchCustomers());
    } catch {
      /* ignore */
    }
  };

  const loadConversationHistory = async (token?: string | null) => {
    if (historyLoadedRef.current) return;
    historyLoadedRef.current = true;
    const id = conversationIdRef.current;
    try {
      const data = await api.fetchConversation(id, token);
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
        next = await api.login(id);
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
    setUcOpen(false);
  };

  const changeUseCases = (next: boolean) => {
    setUseCases(next);
    setUcOpen(next);
    if (next) setSettingsOpen(false);
    try {
      sessionStorage.setItem(STORAGE_KEYS.useCases, next ? 'on' : 'off');
    } catch {
      /* storage blocked: keep the selection in memory */
    }
  };

  const changeGuardMode = (next: GuardMode) => {
    setOwnGuardMode(next);
    try {
      sessionStorage.setItem(STORAGE_KEYS.guardMode, next);
    } catch {
      /* storage blocked: keep the selection in memory */
    }
  };

  const loadGuardStatus = async () => {
    try {
      setGuardStatus(await api.fetchGuardrailStatus());
    } catch {
      /* keep the last known status; the server applies its own default anyway */
    }
  };

  useEffect(() => {
    if (!open) return;
    // Refresh the guardrail status and the default mode from the Console.
    void loadGuardStatus();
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

  // Back from another tab, often the Console: its Guard ON/OFF or mode may have changed.
  useEffect(() => {
    if (!open) return;
    const refresh = () => void loadGuardStatus();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [open]);

  // The observability poll carries the live guardrail status and the default mode.
  const liveGuard = gatewayStatus?.guardrail;
  useEffect(() => {
    if (!open || !liveGuard) return;
    setGuardStatus((prev) => {
      const next: GuardStatus = {
        enabled: liveGuard.enabled ?? prev?.enabled ?? true,
        configured: liveGuard.configured ?? prev?.configured ?? true,
        active: liveGuard.active,
        mode: isGuardMode(liveGuard.mode) ? liveGuard.mode : (prev?.mode ?? 'enforce'),
        failMode: liveGuard.failMode === 'closed' ? 'closed' : 'open',
        screenInput: liveGuard.screenInput ?? prev?.screenInput ?? true,
        screenOutput: liveGuard.screenOutput ?? prev?.screenOutput ?? false,
        missing: prev?.missing ?? [],
      };
      if (
        prev &&
        prev.enabled === next.enabled &&
        prev.configured === next.configured &&
        prev.active === next.active &&
        prev.mode === next.mode &&
        prev.failMode === next.failMode &&
        prev.screenInput === next.screenInput &&
        prev.screenOutput === next.screenOutput
      )
        return prev;
      return next;
    });
  }, [open, liveGuard]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (gatewayOpen) setGatewayOpen(false);
      else if (settingsOpen) setSettingsOpen(false);
      else if (ucOpen && messagesRef.current.length) setUcOpen(false);
      else setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, gatewayOpen, settingsOpen, ucOpen]);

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
      // Chưa có tin nhắn: lời chào hoặc danh sách Use Case bắt đầu từ trên cùng.
      if (el) el.scrollTop = messagesRef.current.length ? el.scrollHeight : 0;
    });
  }, [messages]);

  // The use case list replaces the messages in the same scroll area: start at its top, return to the latest message.
  useEffect(() => {
    const el = listRef.current;
    if (el && messagesRef.current.length) el.scrollTop = ucOpen ? 0 : el.scrollHeight;
  }, [ucOpen]);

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
      scrollRafRef.current = null;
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

  const send = async (text: string, scenarioId?: string) => {
    const content = text.trim();
    if (!content || loading || status !== 'online' || !model) return;
    stickToBottomRef.current = true;
    setAtBottom(true);
    const now = new Date().toISOString();
    const scenario = scenarioId ? { id: scenarioId, mode: appliedGuardMode } : undefined;
    setSettingsOpen(false);
    setUcOpen(false);
    setNotice('');
    setMessages((ms) => [
      ...ms,
      { role: 'user', content, ts: now, delivery: 'sent', scenario },
      {
        role: 'assistant',
        content: '',
        ts: now,
        streaming: true,
        scenario,
        tools: [],
        steps:
          guardStatus?.active && guardStatus.screenInput
            ? [{ key: 'safety', label: tx.stepSafety, state: 'active' }]
            : [{ key: 'analyze', label: tx.stepAnalyze, state: 'active' }],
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
        language,
        // Backend lưu lịch sử phía server; client chỉ gửi tin nhắn user mới nhất.
        messages: [{ role: 'user', content }],
        token: session?.token,
        guardMode: ownGuardMode ?? undefined,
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
            const step = progressStep(evt.progress, language);
            if (step) updateLast((m) => ({ ...m, steps: advanceSteps(m.steps, step) }));
          }
          if (evt.tool) {
            const tool = evt.tool;
            updateLast((m) => ({
              ...m,
              tools: m.tools?.includes(tool) ? m.tools : [...(m.tools || []), tool],
              steps: advanceSteps(m.steps, {
                key: `tool:${tool}`,
                label:
                  language === 'en'
                    ? toolSourceLabel(tool, language) || evt.label || tx.toolLookupFallback
                    : evt.label || tx.toolLookupFallback,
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
              steps: advanceSteps(m.steps, { key: 'scope', label: tx.scopeCheck, state: 'done' }),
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
          if (evt.done) {
            updateLast((m) => ({ ...m, traceId: m.traceId ?? evt.traceId, status: undefined }));
            // The Console changed while this chat was open: show what the server applied to the turn.
            if (evt.guardMode && evt.guardMode !== appliedGuardMode) void loadGuardStatus();
          }
        },
      });
    } catch (err) {
      flushContent();
      if (isSessionExpired(err)) {
        expireSession();
      } else if ((err as Error).name === 'AbortError') {
        updateLast((m) => ({ ...m, content: m.content || tx.stopped, status: undefined }));
      } else {
        updateLast((m) => ({
          ...m,
          role: 'assistant',
          // Only validation errors (4xx) are written for customers; outages and network failures get generic copy.
          content: `⚠️ ${err instanceof ApiError && err.status < 500 ? err.message : tx.serviceUnavailable(brand.hotline)}`,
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
        content: m.content || m.error ? m.content : tx.emptyFallback,
        streaming: false,
        steps: undefined,
      }));
      setLoading(false);
      abortRef.current = null;
      inputRef.current?.focus();
    }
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
    setUcOpen(false);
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
        void sendRef.current(ms[i].content, ms[i].scenario?.id);
        return;
      }
    }
  }, []);
  // A scenario takes the customer's route: upload the document, then ask. A rejected document ends it.
  const runScenario = async (scenario: UseCaseScenario) => {
    setSettingsOpen(false);
    setUcOpen(false);
    clearUploadNotices();
    if (scenario.attachment) {
      const { name, type, content } = scenario.attachment;
      if (!(await uploadFiles([new File([content], name, { type })]))) return;
    }
    void sendRef.current(scenario.prompt[language], scenario.id);
  };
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
        { conversationId: conversationIdRef.current, traceId: msg.traceId, value },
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
  const lastDone = !loading && last?.role === 'assistant' && Boolean(last.content);
  const followUps = lastDone && !last.error && !last.guard?.blocked ? followUpsFor(last.tools, language) : [];
  // Khách chưa hài lòng (👎), bị chặn hoặc lỗi → chủ động đề nghị chuyển tư vấn viên.
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf('user');
  const statusLabel = loading
    ? tx.statusWriting
    : status === 'online'
      ? tx.statusOnline
      : status === 'checking'
        ? tx.statusConnecting
        : tx.statusOffline;
  const showUseCases = useCases && (ucOpen || messages.length === 0);
  const customerShortName = session ? shortName(session.customer.fullName) : '';
  const nearLimit = input.length > MAX_INPUT_CHARS - 400;

  return (
    <>
      <button
        className={`chat-fab ${open ? 'hidden' : ''}`}
        onClick={openChat}
        aria-label={tx.openAssistant(brand.assistantName)}
        aria-hidden={open || undefined}
        tabIndex={open ? -1 : undefined}
      >
        <span className="chat-fab-avatar">
          <Icon name="bot" size={21} />
          <i />
        </span>
        <span className="chat-fab-label">
          <b>{brand.assistantName}</b>
          <small>{tx.online247}</small>
        </span>
      </button>

      <div
        className={`chat-panel ${open ? 'open' : ''} ${expanded ? 'is-expanded' : ''}`}
        role="dialog"
        aria-label={brand.assistantName}
        aria-hidden={!open || undefined}
        {...dragHandlers}
      >
        {dragging && (
          <div className="chat-drop" role="status">
            <Icon name="paperclip" size={22} />
            <b>{tx.dropTitle}</b>
            <small>{tx.dropHint}</small>
          </div>
        )}
        <div className="chat-head">
          <div className="chat-avatar">
            <Icon name="bot" size={19} />
            <span className={`chat-online-dot ${status}`} />
          </div>
          <div className="chat-title">
            <b>{brand.assistantName}</b>
            <small className={`status ${status}`}>
              <i />
              {statusLabel}
              {session && (
                <span
                  className="chat-user-inline"
                  title={`${session.customer.fullName} · ${segmentLabel(session.customer.segment, language)}`}
                >
                  <Icon name="user" size={11} /> <span>{customerShortName}</span>
                </span>
              )}
            </small>
          </div>
          <div className="chat-head-actions">
            <ChatModeMenu tx={tx} demo={useCases} disabled={loading} onNewChat={reset} onDemoChange={changeUseCases} />
            <button
              type="button"
              className={`chat-hbtn ${settingsOpen && !gatewayOpen ? 'active' : ''}`}
              onClick={() => {
                setSettingsOpen((v) => !v);
                setGatewayOpen(false);
              }}
              aria-expanded={settingsOpen && !gatewayOpen}
              title={tx.settings}
              aria-label={tx.settings}
            >
              <Icon name="sliders" size={18} />
            </button>
            <button
              type="button"
              className="chat-hbtn is-expand"
              onClick={() => withViewTransition('vt-chat', () => setExpanded((v) => !v))}
              aria-pressed={expanded}
              title={expanded ? tx.collapse : tx.expand}
              aria-label={expanded ? tx.collapse : tx.expand}
            >
              <Icon name={expanded ? 'shrink' : 'expand'} size={18} />
            </button>
            <button
              type="button"
              className="chat-hbtn"
              onClick={() => setOpen(false)}
              title={tx.close}
              aria-label={tx.closeChat}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        </div>

        {settingsOpen && !gatewayOpen && (
          <div className="chat-settings">
            <div className="chat-setting-row">
              <label className="chat-setting-label" htmlFor="chat-customer">
                {tx.demoCustomer}
              </label>
              <select
                id="chat-customer"
                value={session?.customer.id || ''}
                onChange={(e) => void switchCustomer(e.target.value)}
                disabled={loading}
              >
                <option value="">{tx.guestOption}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} · {segmentLabel(c.segment, language)}
                  </option>
                ))}
              </select>
            </div>
            <div className="chat-setting-row">
              <label className="chat-setting-label" htmlFor="chat-model">
                Model AI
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
            <div className="chat-setting-row">
              <label className="chat-setting-label" htmlFor="chat-guard-mode">
                Guardrails
              </label>
              <select
                id="chat-guard-mode"
                value={guardMode}
                onChange={(e) => {
                  const next = e.target.value;
                  if (isGuardMode(next)) changeGuardMode(next);
                }}
                disabled={loading || guardOff}
              >
                {guardOff ? (
                  <option value={guardMode}>{guardMissing ? tx.guardMissingOption : tx.guardOffOption}</option>
                ) : (
                  <>
                    <option value="enforce">{tx.enforceOption}</option>
                    <option value="monitor">{tx.monitorOption}</option>
                  </>
                )}
              </select>
              {guardOff ? (
                <small className="chat-setting-hint">{guardOffHint}</small>
              ) : guardMode === 'monitor' ? (
                <small className="chat-setting-hint">{tx.guardMonitorHint}</small>
              ) : null}
            </div>
            <div className="chat-setting-actions">
              <small>{tx.switchCustomerHint}</small>
              <button type="button" onClick={() => void loadModels()} title={tx.refreshModels}>
                <Icon name="refresh" size={13} /> {tx.refreshModels}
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
            guardMode={guardMode}
            onRefresh={() => void refreshObservability({ events: true })}
            onClose={() => setGatewayOpen(false)}
          />
        ) : (
          <>
            {statusMsg && (
              <div className="chat-warn" role="status">
                <span>{statusMsg}</span>
                <button
                  type="button"
                  className="chat-warn-retry"
                  disabled={status === 'checking'}
                  onClick={() => void loadModels()}
                >
                  {tx.retry}
                </button>
              </div>
            )}
            {notice && (
              <div className="chat-warn" role="status">
                {notice}
              </div>
            )}
            <div className="chat-main">
              <div
                className="chat-list"
                ref={listRef}
                aria-live={loading || showUseCases ? 'off' : 'polite'}
                aria-busy={loading}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
                  stickToBottomRef.current = nearBottom;
                  setAtBottom((cur) => (cur === nearBottom ? cur : nearBottom));
                }}
              >
                {showUseCases ? (
                  <UseCasePicker
                    guardMode={appliedGuardMode}
                    signedIn={Boolean(session)}
                    ragEnabled={ragStatus?.enabled !== false}
                    guardNote={guardOffHint}
                    inputScreened={guardStatus?.screenInput !== false}
                    outputScreened={guardStatus?.screenOutput !== false}
                    disabled={loading || uploading || status !== 'online' || !model}
                    onRun={(scenario) => void runScenario(scenario)}
                  />
                ) : messages.length === 0 ? (
                  <BotGreeting session={session} disabled={loading || status !== 'online' || !model} onPick={onPick} />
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
                {!showUseCases && followUps.length > 0 && <FollowUps items={followUps} onPick={onPick} />}
              </div>
              {!atBottom && !showUseCases && messages.length > 0 && (
                <button
                  type="button"
                  className="chat-scroll-btn"
                  onClick={scrollToBottom}
                  title={tx.scrollBottom}
                  aria-label={tx.scrollBottom}
                >
                  <Icon name="chevronDown" size={18} />
                </button>
              )}
            </div>

            <div className="chat-composer">
              {(documents.length > 0 || uploading || uploadError || uploadWarning) && (
                <div className="chat-docs" aria-label={tx.docsAria}>
                  {documents.length > 0 && (
                    <div className="chat-doc-list">
                      {documents.map((d) => (
                        <span
                          key={d.id}
                          className="chat-doc-chip"
                          title={`${d.title}${d.pages ? ` · ${tx.pages(d.pages)}` : ''}`}
                        >
                          <Icon name="file" size={12} />
                          <span className="chat-doc-title">{d.title}</span>
                          {d.type ? <small className="chat-doc-type">{d.type.toUpperCase()}</small> : null}
                          {d.pages ? <small>{tx.pagesShort(d.pages)}</small> : null}
                          {d.guardrail?.decision === 'flagged' ? (
                            lakeraRequestUrl(d.guardrail.requestId) ? (
                              <a
                                className="chat-doc-flag chat-lakera-link"
                                href={lakeraRequestUrl(d.guardrail.requestId) ?? undefined}
                                target="_blank"
                                rel="noreferrer"
                                title={`${tx.docFlagged(d.guardrail.detectors ?? [])} · Lakera request ${d.guardrail.requestId}`}
                              >
                                {tx.docFlaggedShort}
                              </a>
                            ) : (
                              <small className="chat-doc-flag" title={tx.docFlagged(d.guardrail.detectors ?? [])}>
                                {tx.docFlaggedShort}
                              </small>
                            )
                          ) : null}
                          {d.guardrail?.decision === 'skipped' || d.guardrail?.decision === 'degraded' ? (
                            <small className="chat-doc-flag" title={tx.docUnscreened}>
                              {tx.docUnscreenedShort}
                            </small>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => void removeDocument(d)}
                            disabled={uploading}
                            title={tx.removeDoc(d.title)}
                            aria-label={tx.removeDocAria(d.title)}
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
                      <span>{uploadStatus || tx.processingDoc}</span>
                      {uploadPct != null && (
                        <span className="chat-doc-bar" aria-hidden="true">
                          <i style={{ transform: `scaleX(${uploadPct / 100})` }} />
                        </span>
                      )}
                    </div>
                  )}
                  {uploadWarning && (
                    <div className="chat-doc-warning" role="status">
                      <Icon name="shield" size={13} />
                      <span>
                        {uploadWarning.text}
                        {lakeraRequestUrl(uploadWarning.requestId) && (
                          <>
                            {' '}
                            <a
                              className="chat-lakera-link"
                              href={lakeraRequestUrl(uploadWarning.requestId) ?? undefined}
                              target="_blank"
                              rel="noreferrer"
                              title={`Lakera request ${uploadWarning.requestId}`}
                            >
                              {tx.lakeraTrace}
                            </a>
                          </>
                        )}
                      </span>
                    </div>
                  )}
                  {uploadError && (
                    <div className="chat-doc-error" role="alert">
                      {uploadError}
                      {lakeraRequestUrl(uploadErrorRequestId) && (
                        <>
                          {' '}
                          <a
                            className="chat-lakera-link"
                            href={lakeraRequestUrl(uploadErrorRequestId) ?? undefined}
                            target="_blank"
                            rel="noreferrer"
                            title={`Lakera request ${uploadErrorRequestId}`}
                          >
                            {tx.lakeraTrace}
                          </a>
                        </>
                      )}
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
                  disabled={uploading || status === 'offline' || ragStatus?.enabled === false}
                  title={ragStatus?.enabled === false ? tx.attachDisabledTitle : tx.attachTitle}
                  aria-label={tx.attachAria}
                >
                  {uploading ? (
                    <span className="chat-doc-spin" aria-hidden="true" />
                  ) : (
                    <Icon name="paperclip" size={16} />
                  )}
                </button>
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={input}
                  placeholder={
                    session
                      ? tx.placeholderWithCustomer(brand.assistantName, customerShortName)
                      : tx.placeholder(brand.assistantName)
                  }
                  aria-label={tx.inputAria}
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
                    title={tx.stop}
                    aria-label={tx.stop}
                  >
                    <Icon name="stop" size={16} />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="send"
                    disabled={!input.trim() || status !== 'online' || !model}
                    title={tx.sendTitle}
                    aria-label={tx.sendAria}
                  >
                    <Icon name="arrowUp" size={17} />
                  </button>
                )}
              </form>
              <div className="chat-foot">
                <button
                  type="button"
                  className={`chat-trust ${guardOff ? 'is-off' : ''}`}
                  title={guardOffHint || undefined}
                  onClick={() => {
                    setSettingsOpen(false);
                    setGatewayOpen(true);
                  }}
                >
                  <Icon name="shield" size={14} />
                  {guardStatus === null
                    ? tx.systemStatus
                    : guardOff
                      ? guardMissing
                        ? tx.guardMissingFoot
                        : tx.guardOffFoot
                      : tx.protectedBy(guardModeLabel(guardMode))}
                  <Icon name="chevronRight" size={13} />
                </button>
                {useCases && messages.length > 0 && (
                  <button
                    type="button"
                    className="chat-uc-toggle"
                    aria-expanded={showUseCases}
                    disabled={loading || uploading}
                    onClick={() => setUcOpen((v) => !v)}
                  >
                    <Icon name={showUseCases ? 'chevronLeft' : 'grid'} size={14} />
                    {showUseCases ? tx.ucBack : tx.ucOpen}
                  </button>
                )}
                {nearLimit && (
                  <span className={`chat-count ${input.length >= MAX_INPUT_CHARS ? 'over' : ''}`}>
                    {input.length}/{MAX_INPUT_CHARS}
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
