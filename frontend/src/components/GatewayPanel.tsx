import { Icon } from './Icon';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { GATEWAY_TEXT, SIEM_ACTION_LABELS_EN } from '../lib/chatText';
import type {
  GatewayEvent,
  GatewayStats,
  GatewayStatus,
  LangfuseStatus,
  RagStatus,
  SiemEvent,
  SiemStats,
  SiemStatus,
} from '../types/observability';
import { langfuseTraceUrl, shortTrace } from '../lib/links';
import type { GuardMode } from '../types/chat';
import type { UiLanguage } from '../lib/language';

type Props = {
  status: GatewayStatus | null;
  langfuse: LangfuseStatus | null;
  siem: SiemStatus | null;
  rag?: RagStatus | null;
  events: GatewayEvent[];
  siemEvents: SiemEvent[];
  stats: GatewayStats | null;
  siemStats: SiemStats | null;
  loading: boolean;
  guardMode?: GuardMode;
  onRefresh: () => void;
  onClose: () => void;
};

function fmtTime(iso: string | null | undefined, language: UiLanguage) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const locale = language === 'en' ? 'en-US' : 'vi-VN';
  const time = d.toLocaleTimeString(locale);
  // Restored entries can be from yesterday: show the date so they do not read as today's.
  if (d.toDateString() === new Date().toDateString()) return time;
  return `${time} · ${d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })}`;
}

function fmtLatency(ms?: number | null) {
  if (ms == null) return '—';
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

const SIEM_ACTION_LABELS: Record<string, string> = {
  llm_gateway_call: 'Gọi AI Gateway',
  demo_login: 'Đăng nhập demo',
  demo_logout: 'Đăng xuất demo',
  tool_invoked: 'Gọi tool',
  guardrail_input_allowed: 'Guardrail đầu vào · cho phép',
  guardrail_input_blocked: 'Guardrail đầu vào · chặn',
  guardrail_input_reported: 'Guardrail đầu vào · cảnh báo',
  guardrail_input_error: 'Guardrail đầu vào · lỗi',
  guardrail_output_allowed: 'Guardrail đầu ra · cho phép',
  guardrail_output_blocked: 'Guardrail đầu ra · chặn',
  guardrail_output_reported: 'Guardrail đầu ra · cảnh báo',
  guardrail_output_error: 'Guardrail đầu ra · lỗi',
  guardrail_tool_allowed: 'Guardrail kết quả tool · cho phép',
  guardrail_tool_blocked: 'Guardrail kết quả tool · chặn',
  guardrail_tool_reported: 'Guardrail kết quả tool · cảnh báo',
  guardrail_tool_error: 'Guardrail kết quả tool · lỗi',
  guardrail_connection_allowed: 'Kiểm tra kết nối Lakera',
  guardrail_connection_reported: 'Kiểm tra kết nối Lakera · cảnh báo',
  guardrail_connection_error: 'Kiểm tra kết nối Lakera · lỗi',
  staff_api_access: 'Nhân viên truy cập API nội bộ',
  staff_api_auth_failed: 'API nội bộ · xác thực thất bại',
  staff_note_created: 'Tạo ghi chú nội bộ',
  guardrail_config_updated: 'Cập nhật cấu hình guardrail',
  factory_reset: 'Khôi phục mặc định',
  mcp_gateway_error: 'Lỗi LiteLLM MCP Gateway',
};

const siemActionLabel = (action: string, language: UiLanguage) =>
  (language === 'en' ? SIEM_ACTION_LABELS_EN[action] : SIEM_ACTION_LABELS[action]) || action;

export function GatewayPanel({
  status,
  langfuse,
  siem,
  rag,
  events,
  siemEvents,
  stats,
  siemStats,
  loading,
  guardMode,
  onRefresh,
  onClose,
}: Props) {
  const { language } = useUiLanguage();
  const tx = GATEWAY_TEXT[language];
  const online = Boolean(status?.online);
  const guard = status?.guardrail;
  const activeGuardMode = guardMode || guard?.mode;
  const s = stats || status?.stats;
  const lfOnline = Boolean(langfuse?.online);
  const siemOnline = Boolean(siem?.online);
  // Switched off on purpose (core mode) is not an outage: say so instead of "offline" with an error.
  const lfDisabled = langfuse?.enabled === false;
  const siemDisabled = siem?.enabled === false;
  const ragOnline = Boolean(rag?.online);
  const ragDisabled = rag?.enabled === false;
  const se = siemStats || siem?.stats;

  return (
    <div className="gw-panel" aria-label="AI Gateway & Observability">
      <div className="gw-top">
        <div className="gw-title">
          <span className={`gw-dot ${online ? 'on' : status ? 'off' : ''}`} />
          <div>
            <b>{tx.title}</b>
            <small>
              {status
                ? online
                  ? tx.online(fmtLatency(status.latencyMs))
                  : status.configured === false
                    ? tx.noMasterKey
                    : tx.offline
                : tx.checking}
            </small>
          </div>
        </div>
        <div className="gw-actions">
          <button type="button" onClick={onRefresh} title={tx.refresh} aria-label={tx.refresh} disabled={loading}>
            <Icon name="refresh" size={15} />
          </button>
          <button type="button" onClick={onClose} title={tx.back} aria-label={tx.back}>
            <Icon name="close" size={16} />
          </button>
        </div>
      </div>

      {status?.error && <div className="chat-warn">{status.error}</div>}

      <div className="gw-body" tabIndex={0} role="region" aria-label={tx.title}>
        <section className="gw-section">
          <h4>{tx.flow}</h4>
          <div className="gw-flow">
            <div className="gw-node">
              <Icon name="chat" size={14} />
              <span>{tx.browser}</span>
              <small>UI chat</small>
            </div>
            <Icon name="chevronRight" size={13} />
            <div className="gw-node">
              <Icon name="globe" size={14} />
              <span>Frontend</span>
              <small>Node edge</small>
            </div>
            <Icon name="chevronRight" size={13} />
            <div className="gw-node">
              <Icon name="bot" size={14} />
              <span>Backend</span>
              <small>Guard, tool</small>
            </div>
            <Icon name="chevronRight" size={13} />
            <div className={`gw-node highlight ${online ? 'on' : 'off'}`}>
              <Icon name="gateway" size={14} />
              <span>LiteLLM</span>
              <small>AI Gateway</small>
            </div>
            <Icon name="chevronRight" size={13} />
            <div className="gw-node">
              <Icon name="server" size={14} />
              <span>Ollama</span>
              <small>host</small>
            </div>
          </div>
          <div className="gw-branches">
            <div className={`gw-branch ${guard?.active ? 'on' : ''}`}>
              <Icon name="shield" size={13} />
              <span>Lakera Guard: {guard?.active ? tx.guardOn(activeGuardMode || 'enforce') : tx.guardOff}</span>
            </div>
            <div className={`gw-branch ${status?.mcp?.online ? 'on' : 'off'}`}>
              <Icon name="server" size={13} />
              <span>
                LiteLLM MCP Gateway:{' '}
                {status?.mcp?.online
                  ? `${status.mcp.count} server (${status.mcp.servers.map((s) => s.name).join(', ') || '—'})`
                  : tx.notConnected}
              </span>
            </div>
            <div className={`gw-branch ${status?.agents?.online ? 'on' : 'off'}`}>
              <Icon name="bot" size={13} />
              <span>
                LiteLLM Agent Gateway (A2A):{' '}
                {status?.agents?.online
                  ? `${status.agents.count} agent${status.agents.count ? ` (${status.agents.agents.map((a) => a.name || a.id).join(', ')})` : ''}`
                  : tx.notConnected}
              </span>
            </div>
            <div className={`gw-branch ${lfOnline ? 'on' : 'off'}`}>
              <Icon name="activity" size={13} />
              <span>LiteLLM → Langfuse: {lfOnline ? tx.tracing : tx.notConnected}</span>
            </div>
            <div className={`gw-branch ${ragOnline ? 'on' : 'off'}`}>
              <Icon name="search" size={13} />
              <span>
                RAG service:{' '}
                {ragOnline
                  ? tx.ragDocs(rag?.documents ?? 0, rag?.chunks ?? 0, rag?.embeddingModel || 'embedding')
                  : ragDisabled
                    ? tx.disabledLabel
                    : tx.notConnected}
              </span>
            </div>
            <div className={`gw-branch ${siemOnline ? 'on' : 'off'}`}>
              <Icon name="database" size={13} />
              <span>Backend/Console → Elastic SIEM: {siemOnline ? tx.sendingLogs : tx.notConnected}</span>
            </div>
          </div>
        </section>

        <section className="gw-section">
          <div className="gw-stats">
            <div>
              <span>{tx.status}</span>
              <b className={online ? 'on' : status ? 'off' : ''}>{online ? tx.up : status ? tx.down : '…'}</b>
            </div>
            <div>
              <span>{tx.latency}</span>
              <b>{fmtLatency(status?.latencyMs)}</b>
            </div>
            <div>
              <span>{tx.calls}</span>
              <b>{s?.requests ?? 0}</b>
            </div>
            <div>
              <span>{tx.errors}</span>
              <b className={s?.errors ? 'off' : ''}>{s?.errors ?? 0}</b>
            </div>
          </div>
          <div className="gw-models">
            <span className="gw-label">{tx.routedModels}</span>
            <div className="gw-chips">
              {status?.models?.length ? (
                status.models.map((m) => (
                  <span
                    key={m}
                    className={`gw-chip ${m === status.default ? 'default' : ''}`}
                    title={m === status.default ? tx.defaultModel : m}
                  >
                    {m}
                  </span>
                ))
              ) : (
                <em>{tx.noModels}</em>
              )}
            </div>
          </div>
          <div className="gw-url">{tx.bearerNote}</div>
        </section>

        <section className="gw-section">
          <div className="gw-obs-grid">
            <div className={`gw-obs-card ${lfOnline ? 'on' : 'off'}`}>
              <div className="gw-obs-head">
                <Icon name="activity" size={15} />
                <b>Langfuse</b>
                <span className={`gw-obs-state ${lfOnline ? 'on' : 'off'}`}>
                  {lfOnline ? tx.onlineLabel : lfDisabled ? tx.disabledLabel : tx.offlineLabel}
                </span>
              </div>
              <small>
                LLM tracing · {fmtLatency(langfuse?.latencyMs)}
                {langfuse?.version ? ` · v${langfuse.version}` : ''}
              </small>
              {!lfDisabled && langfuse?.error && <p className="gw-obs-err">{langfuse.error}</p>}
              {!lfDisabled && langfuse?.url && (
                <a href={langfuse.url} target="_blank" rel="noreferrer">
                  {tx.openLangfuse}
                </a>
              )}
            </div>
            <div className={`gw-obs-card ${siemOnline ? 'on' : 'off'}`}>
              <div className="gw-obs-head">
                <Icon name="database" size={15} />
                <b>Elastic SIEM</b>
                <span className={`gw-obs-state ${siemOnline ? 'on' : 'off'}`}>
                  {siemOnline ? tx.onlineLabel : siemDisabled ? tx.disabledLabel : tx.offlineLabel}
                </span>
              </div>
              <small>{tx.cluster(siem?.clusterStatus || '—', se?.sent ?? 0, se?.failed ?? 0)}</small>
              {!siemDisabled && siem?.error && <p className="gw-obs-err">{siem.error}</p>}
              {!siemDisabled && siem?.kibanaUrl && (
                <a href={siem.kibanaUrl} target="_blank" rel="noreferrer">
                  {tx.openKibana}
                </a>
              )}
            </div>
            <div className={`gw-obs-card ${ragOnline ? 'on' : 'off'}`}>
              <div className="gw-obs-head">
                <Icon name="search" size={15} />
                <b>RAG service</b>
                <span className={`gw-obs-state ${ragOnline ? 'on' : 'off'}`}>
                  {ragOnline ? tx.onlineLabel : ragDisabled ? tx.disabledLabel : tx.offlineLabel}
                </span>
              </div>
              {!ragDisabled && (
                <small>{tx.ragVector(rag?.documents ?? 0, rag?.chunks ?? 0, Boolean(rag?.knowledgeBase?.ready))}</small>
              )}
              {!ragDisabled && rag?.error && <p className="gw-obs-err">{rag.error}</p>}
            </div>
          </div>
        </section>

        <section className="gw-section">
          <div className="gw-section-head">
            <h4>{tx.recentCalls}</h4>
            <small>{tx.metadataNote}</small>
          </div>
          {events.length === 0 ? (
            <div className="gw-empty">{tx.noCalls}</div>
          ) : (
            <div className="gw-events">
              {events.map((e, i) => (
                <div key={`${e.ts}-${e.requestId || i}`} className={`gw-event ${e.status === 'error' ? 'error' : ''}`}>
                  <div className="gw-event-head">
                    <span className={`gw-badge ${e.status === 'error' ? 'error' : 'ok'}`}>
                      {e.status === 'error' ? tx.error : tx.ok}
                    </span>
                    <b title={e.model || ''}>{e.model || '—'}</b>
                    {e.round ? <small>{tx.round(e.round)}</small> : null}
                    <span className="gw-event-time">{fmtTime(e.ts, language)}</span>
                  </div>
                  <div className="gw-event-meta">
                    <span>{fmtLatency(e.latencyMs)}</span>
                    {e.totalTokens != null && <span>{e.totalTokens} tokens</span>}
                    {e.toolCalls ? <span>{tx.toolCall(e.toolCalls)}</span> : null}
                    {e.source && <span>{e.source}</span>}
                    {e.customerId && <span>{e.customerId}</span>}
                    {e.traceId &&
                      (() => {
                        const href = langfuseTraceUrl(langfuse, e.traceId);
                        return href ? (
                          <a
                            className="gw-trace-link"
                            href={href}
                            target="_blank"
                            rel="noreferrer"
                            title={`Langfuse trace ${e.traceId}`}
                          >
                            trace {shortTrace(e.traceId)}
                          </a>
                        ) : (
                          <span title={`Trace ID: ${e.traceId}`}>trace {shortTrace(e.traceId)}</span>
                        );
                      })()}
                    {e.requestId && <code title={e.requestId}>{e.requestId.slice(0, 18)}</code>}
                  </div>
                  {e.error && <div className="gw-event-error">{e.error}</div>}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="gw-section">
          <div className="gw-section-head">
            <h4>{tx.siemRecent}</h4>
            {siem?.currentIndex && !siemDisabled ? <small>{siem.currentIndex}</small> : null}
          </div>
          {siemEvents.length === 0 ? (
            <div className="gw-empty">{tx.noSiem}</div>
          ) : (
            <div className="gw-events">
              {siemEvents.slice(0, 8).map((e, i) => (
                <div key={`${e.ts}-${e.action}-${i}`} className={`gw-siem-event sev-${e.level}`}>
                  <div className="gw-event-head">
                    <span className={`gw-sev ${e.level}`}>{e.severity}</span>
                    <b title={e.action}>{siemActionLabel(e.action, language)}</b>
                    <span className="gw-event-time">{fmtTime(e.ts, language)}</span>
                  </div>
                  <div className="gw-event-meta">
                    <span>{e.outcome}</span>
                    {e.customerId && <span>{e.customerId}</span>}
                    {e.traceId && <span title={`Trace ID: ${e.traceId}`}>trace {shortTrace(e.traceId)}</span>}
                    {e.requestId && <code title={e.requestId}>{e.requestId.slice(0, 14)}</code>}
                    {e.message && <span title={e.message}>{e.message}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
