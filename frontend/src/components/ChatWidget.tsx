import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useGuard } from '../hooks/useGuard';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { Icon } from './Icon';
import { useNotify } from './Toast';
import { GatewayPanel } from './GatewayPanel';
import { UseCasePicker } from './UseCasePicker';
import { BotGreeting, DaySeparator, FollowUps, MessageRow } from './ChatParts';
import type { ChatMessage, ChatTransfer, DemoCustomer, DemoSession, Feedback, TransferDecision } from '../types/chat';
import type { GatewayCallInfo } from '../types/observability';
import { ApiError, api, isConversationAccessError, isSessionExpired } from '../lib/api';
import { streamChat } from '../lib/chatStream';
import { useObservability } from '../hooks/useObservability';
import { useDocumentUpload } from '../hooks/useDocumentUpload';
import {
  HIDDEN_CUSTOMER_IDS,
  MAX_INPUT_CHARS,
  STORAGE_KEYS,
  UPLOAD_ACCEPT,
  advanceSteps,
  mergeCitations,
  progressStep,
} from '../lib/chatConfig';
import { langfuseTraceUrl } from '../lib/links';
import { followUpsFor, guardModeLabel, sameDay, segmentLabel, shortName, toolSourceLabel } from '../lib/chatContent';
import { CHAT_TEXT, GUARD_TEXT } from '../lib/chatText';
import { SCENARIO_CUSTOMER_ID, type UseCaseScenario } from '../lib/chatUseCases';
import { lakeraRequestUrl } from '../lib/lakera';
import { withViewTransition } from '../lib/viewTransition';
import { NO_AUTOFILL } from '../lib/noAutofill';

// Without a stored session the chat belongs to a guest, which is the default.
function storeSession(next: DemoSession | null) {
  try {
    if (next) sessionStorage.setItem(STORAGE_KEYS.session, JSON.stringify(next));
    else sessionStorage.removeItem(STORAGE_KEYS.session);
  } catch {
    /* sessionStorage bị chặn (private mode) — giữ phiên trong bộ nhớ */
  }
}

function readStoredUseCases(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEYS.useCases) === 'on';
  } catch {
    return false;
  }
}

function readStoredScopeGuard(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEYS.scopeGuard) !== 'off';
  } catch {
    return true;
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
  const [modelStatus, setStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [signingIn, setSigningIn] = useState(false);
  const status = signingIn ? 'checking' : modelStatus;
  const [statusMsg, setStatusMsg] = useState('');
  const [notice, setNotice] = useState('');
  // Guard ON/OFF and the mode are chosen in the page header; the chat sends the choice and shows what applies.
  const guard = useGuard();
  const notify = useNotify();
  const { reload: reloadGuard, update: updateGuard } = guard;
  const guardTx = GUARD_TEXT[language];
  const guardOff = guard.applied === 'off';
  const guardOffHint = !guardOff ? '' : guard.missing ? guardTx.missingHint : guardTx.offHint;
  // Demo setting: the chat offers the use cases UC1..UC7. `ucOpen` shows the list over a running conversation.
  const [useCases, setUseCases] = useState(readStoredUseCases);
  const [scopeGuard, setScopeGuard] = useState(readStoredScopeGuard);
  const [ucOpen, setUcOpen] = useState(false);
  // Waits for the render with the new session: until then `send` would still belong to the guest.
  const [queuedScenario, setQueuedScenario] = useState<UseCaseScenario | null>(null);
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
    // Uploads follow the same Guard choice as chat messages.
    guardMode: guard.requested,
    disabled: gatewayOpen || signingIn,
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

  // A conversation belongs to one customer or guest, so a new identity always starts a new one.
  const startAs = (next: DemoSession | null) => {
    setSession(next);
    setConversationId(newConversationId());
    historyLoadedRef.current = true;
    setMessages([]);
    setNotice('');
  };

  // Nothing can be sent while the sign-in runs, or it would belong to the guest.
  const signIn = async (id: string) => {
    setSigningIn(true);
    try {
      const next = await api.login(id);
      startAs(next);
      storeSession(next);
      return next;
    } catch {
      return null;
    } finally {
      setSigningIn(false);
    }
  };

  // The server lost the demo session, for example after a restart: sign the same customer in again.
  const expireSession = async () => {
    const id = sessionRef.current?.customer.id;
    resetUploadState();
    setGatewayOpen(false);
    startAs(null);
    storeSession(null);
    const next = id ? await signIn(id) : null;
    if (next) {
      setNotice(tx.sessionRenewed(next.customer.fullName));
      return;
    }
    setNotice(tx.sessionExpired);
    setSettingsOpen(true);
  };
  expireSessionRef.current = () => void expireSession();

  const loadModels = async () => {
    setStatus('checking');
    try {
      const d = await api.fetchModels();
      setModels(d.models || []);
      setModel((cur) => (cur && d.models?.includes(cur) ? cur : d.default));
      setStatus(d.online ? 'online' : 'offline');
      // Infrastructure details (gateway URL, key names) stay in the system status panel, never in customer copy.
      setStatusMsg(d.online && d.models?.length ? '' : tx.serviceUnavailable(brand.hotline));
      if (d.guardrail) updateGuard(d.guardrail);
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
          transfer: m.transfer,
          ...(m.role === 'user' ? { delivery: 'seen' as const } : {}),
        }));
      if (loaded.length) setMessages((ms) => (ms.length ? ms : loaded));
      replaceDocuments(Array.isArray(data.documents) ? data.documents : []);
    } catch (err) {
      // A late answer about a conversation that was left meanwhile must not end the new one.
      if (conversationIdRef.current !== id) return;
      if (isSessionExpired(err)) void expireSession();
      else if (isConversationAccessError(err)) setConversationId(newConversationId());
      /* còn lại: hội thoại mới hoặc chưa có lịch sử */
    }
  };

  const switchCustomer = async (id: string) => {
    abortRef.current?.abort();
    resetUploadState();
    if (session) void api.logout(session.token).catch(() => undefined);
    if (!id || !(await signIn(id))) {
      startAs(null);
      storeSession(null);
    }
    setInput('');
    setCopiedIndex(null);
    setSettingsOpen(false);
    setUcOpen(false);
  };

  const changeUseCases = (next: boolean) => {
    setUseCases(next);
    setUcOpen(next);
    if (next) {
      setSettingsOpen(false);
      setGatewayOpen(false);
    }
    try {
      sessionStorage.setItem(STORAGE_KEYS.useCases, next ? 'on' : 'off');
    } catch {
      /* storage blocked: keep the selection in memory */
    }
  };

  const changeScopeGuard = (next: boolean) => {
    setScopeGuard(next);
    try {
      sessionStorage.setItem(STORAGE_KEYS.scopeGuard, next ? 'on' : 'off');
    } catch {
      /* storage blocked: keep the selection in memory */
    }
    notify(next ? tx.scopeGuardOn : tx.scopeGuardOff);
  };

  useEffect(() => {
    if (!open) return;
    // Refresh the guardrail status and the default mode from the Console.
    void reloadGuard();
    if (!customers.length) void loadCustomers();
    // Mở lại chat sau khi gateway từng offline → thử tải lại model thay vì giữ trạng thái cũ.
    if (modelStatus !== 'online' || !models.length) void loadModels();
    // Kiểm tra phiên trước khi tải lịch sử: backend restart làm mất phiên demo trong bộ nhớ.
    if (session && !historyLoadedRef.current) {
      void api
        .checkSession(session.token)
        .then(() => loadConversationHistory(session.token))
        .catch((err) => {
          if (isSessionExpired(err)) void expireSession();
          else void loadConversationHistory(session.token);
        });
    } else {
      void loadConversationHistory(session?.token);
    }
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 180);
    return () => window.clearTimeout(focusTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The observability poll carries the live guardrail status and the default mode.
  const liveGuard = gatewayStatus?.guardrail;
  useEffect(() => {
    if (!open || !liveGuard) return;
    updateGuard(liveGuard);
  }, [open, liveGuard, updateGuard]);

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
    if (open && gatewayStatus?.online && modelStatus === 'offline') void loadModels();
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
    const scenario = scenarioId ? { id: scenarioId, mode: guard.applied, scopeGuard } : undefined;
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
          !guardOff && guard.status?.screenInput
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
        guardMode: guard.requested,
        scopeGuard,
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
          if (evt.transfer) {
            // The server keeps one open request: a new one cancels the one before.
            const { transfer } = evt;
            setMessages((ms) =>
              ms.map((m, i) =>
                i === ms.length - 1
                  ? { ...m, transfer }
                  : m.transfer?.status === 'pending'
                    ? { ...m, transfer: { ...m.transfer, status: 'cancelled' } }
                    : m
              )
            );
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
            const mode = evt.guardMode;
            updateLast((m) => ({
              ...m,
              traceId: m.traceId ?? evt.traceId,
              status: undefined,
              // The expected result belongs to the mode that the server applied, not to the one shown before.
              ...(m.scenario && mode ? { scenario: { ...m.scenario, mode } } : {}),
            }));
            // The Console changed while this chat was open: show what the server applied to the turn.
            if (evt.guardMode && evt.guardMode !== guard.applied) void reloadGuard();
          }
        },
      });
    } catch (err) {
      flushContent();
      if (isSessionExpired(err)) {
        void expireSession();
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
  // A scenario is self-contained: it opens a fresh conversation, so only that scenario's prompt
  // (and its document, when it has one) reaches the model — never the turns that were on screen.
  const startScenarioConversation = () => {
    setConversationId(newConversationId());
    historyLoadedRef.current = true;
    resetUploadState();
    setMessages([]);
    setNotice('');
  };

  // A scenario takes the customer's route in a fresh conversation: upload the document, then ask.
  // A rejected document ends it, and the prompt is sent only if the document was accepted.
  const runScenario = async (scenario: UseCaseScenario) => {
    setSettingsOpen(false);
    setUcOpen(false);
    clearUploadNotices();
    if (scenario.needsCustomer && !session) {
      setNotice('');
      if (await signIn(SCENARIO_CUSTOMER_ID)) {
        resetUploadState();
        setQueuedScenario(scenario);
      } else setNotice(tx.ucSignInFailed);
      return;
    }
    startScenarioConversation();
    if (scenario.attachment) {
      const { name, type, content } = scenario.attachment;
      const conversationId = conversationIdRef.current;
      const run = { id: scenario.id, mode: guard.applied, scopeGuard };
      if (!(await uploadFiles([new File([content[language]], name[language], { type })], { useCase: true }))) {
        // Another conversation started during the upload: this result does not belong to it.
        if (conversationIdRef.current !== conversationId) return;
        // Without a turn the list of scenarios would come back, as if nothing had run. Only on screen, not on the server.
        const ts = new Date().toISOString();
        setMessages([
          { role: 'user', content: name[language], ts, scenario: run },
          { role: 'assistant', content: tx.ucUploadFailed(scenario.prompt[language]), ts, scenario: run, local: true },
        ]);
        return;
      }
    }
    void sendRef.current(scenario.prompt[language], scenario.id);
  };
  useEffect(() => {
    if (!queuedScenario || !session || status === 'checking') return;
    setQueuedScenario(null);
    // Dropped while the model is offline: it must not start by itself minutes later.
    if (status === 'online') void runScenario(queuedScenario);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedScenario, session, status]);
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
        if (isSessionExpired(err)) void expireSession();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The button of a transfer request. The server checks it again and writes the message that is added here.
  const onTransfer = useCallback(
    async (id: string, decision: TransferDecision) => {
      const conversationId = conversationIdRef.current;
      const update = (change: Partial<ChatTransfer>, message?: ChatMessage) => {
        if (conversationIdRef.current !== conversationId) return;
        stickToBottomRef.current = true;
        setMessages((ms) => [
          ...ms.map((m) => (m.transfer?.id === id ? { ...m, transfer: { ...m.transfer, ...change } } : m)),
          ...(message ? [message] : []),
        ]);
      };
      try {
        const body = { conversationId, decision, language };
        const { transfer, message } = await api.decideTransfer(id, body, sessionRef.current?.token);
        update(transfer, { role: 'assistant', content: message.content, ts: message.ts });
        return null;
      } catch (err) {
        if (isSessionExpired(err)) void expireSessionRef.current();
        if (!(err instanceof ApiError) || err.status >= 500) return CHAT_TEXT[language].transfer.failed;
        if (err.code === 'transfer_expired') update({ status: 'expired' });
        return err.message;
      }
    },
    [language]
  );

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
  const followUps =
    lastDone && !last.error && !last.local && !last.guard?.blocked && last.transfer?.status !== 'pending'
      ? followUpsFor(last.tools, language)
      : [];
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
  // A tab that is still signed in as a hidden customer keeps that option, or the list would show the guest instead.
  const listedCustomers = customers.filter((c) => !HIDDEN_CUSTOMER_IDS.includes(c.id) || c.id === session?.customer.id);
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
              {/* The dot on the avatar already shows Online, so the customer gets the whole line. */}
              {session && status === 'online' ? (
                <span
                  className="chat-user-inline"
                  title={`${session.customer.fullName} · ${segmentLabel(session.customer.segment, language)}`}
                >
                  <Icon name="user" size={12} /> <span>{session.customer.fullName}</span>
                </span>
              ) : (
                statusLabel
              )}
            </small>
          </div>
          <div className="chat-head-actions">
            <button
              type="button"
              id="chat-demo"
              className={`chat-hbtn chat-demo ${useCases ? 'is-on' : ''}`}
              role="switch"
              aria-checked={useCases}
              aria-label={tx.demoLabel}
              title={`${tx.demoLabel}: ${useCases ? 'On' : 'Off'}`}
              onClick={() => {
                changeUseCases(!useCases);
                notify(useCases ? tx.demoOff : tx.demoOn);
              }}
              disabled={loading}
            >
              <Icon name={useCases ? 'demoOn' : 'demoOff'} size={18} />
            </button>
            <button
              type="button"
              id="chat-scope-guard"
              className={`chat-hbtn chat-scope ${scopeGuard ? 'is-on' : 'is-off'}`}
              role="switch"
              aria-checked={scopeGuard}
              aria-label={tx.scopeGuardLabel}
              title={`${tx.scopeGuardLabel}: ${scopeGuard ? 'On' : 'Off'}`}
              onClick={() => changeScopeGuard(!scopeGuard)}
              disabled={loading}
            >
              <Icon name={scopeGuard ? 'shield' : 'shieldOff'} size={18} />
            </button>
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
                {listedCustomers.map((c) => (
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
            guardMode={guard.applied}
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
                    guardMode={guard.applied}
                    scopeGuard={scopeGuard}
                    signedIn={Boolean(session)}
                    ragEnabled={ragStatus?.enabled !== false}
                    guardNote={guardOffHint}
                    inputScreened={guard.status?.screenInput !== false}
                    outputScreened={guard.status?.screenOutput !== false}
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
                        onTransfer={onTransfer}
                        transferDisabled={Boolean(m.transfer) && loading}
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
                  disabled={uploading || signingIn || status === 'offline' || ragStatus?.enabled === false}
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
                  {...NO_AUTOFILL}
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
                  {guard.status === null
                    ? tx.systemStatus
                    : guardOff
                      ? guard.missing
                        ? guardTx.missingFoot
                        : guardTx.offFoot
                      : tx.protectedBy(guardModeLabel(guard.applied))}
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
