import { Icon } from './Icon';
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

function fmtTime(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleTimeString('vi-VN');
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
  mcp_gateway_error: 'Lỗi LiteLLM MCP Gateway',
};

const siemActionLabel = (action: string) => SIEM_ACTION_LABELS[action] || action;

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
  const online = Boolean(status?.online);
  const guard = status?.guardrail;
  const activeGuardMode = guardMode || guard?.mode;
  const s = stats || status?.stats;
  const lfOnline = Boolean(langfuse?.online);
  const siemOnline = Boolean(siem?.online);
  const ragOnline = Boolean(rag?.online);
  const se = siemStats || siem?.stats;

  return (
    <div className="gw-panel" aria-label="AI Gateway & Observability">
      <div className="gw-top">
        <div className="gw-title">
          <span className={`gw-dot ${online ? 'on' : status ? 'off' : ''}`} />
          <div>
            <b>Trạng thái hệ thống</b>
            <small>
              {status
                ? online
                  ? `AI Gateway trực tuyến, ${fmtLatency(status.latencyMs)}`
                  : status.configured === false
                    ? 'Chưa cấu hình master key'
                    : 'Ngoại tuyến'
                : 'Đang kiểm tra…'}
            </small>
          </div>
        </div>
        <div className="gw-actions">
          <button type="button" onClick={onRefresh} title="Làm mới" aria-label="Làm mới" disabled={loading}>
            <Icon name="refresh" size={15} />
          </button>
          <button type="button" onClick={onClose} title="Quay lại trò chuyện" aria-label="Quay lại trò chuyện">
            <Icon name="close" size={16} />
          </button>
        </div>
      </div>

      {status?.error && <div className="chat-warn">{status.error}</div>}

      <div className="gw-body" tabIndex={0} role="region" aria-label="Trạng thái hệ thống">
        <section className="gw-section">
          <h4>Luồng tích hợp</h4>
          <div className="gw-flow">
            <div className="gw-node">
              <Icon name="chat" size={14} />
              <span>Trình duyệt</span>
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
              <span>
                Lakera Guard:{' '}
                {guard?.active
                  ? `bật, ${activeGuardMode === 'monitor' ? 'Monitor (chỉ cảnh báo)' : 'Enforce (chặn)'}`
                  : 'tắt'}
              </span>
            </div>
            <div className={`gw-branch ${status?.mcp?.online ? 'on' : 'off'}`}>
              <Icon name="server" size={13} />
              <span>
                LiteLLM MCP Gateway:{' '}
                {status?.mcp?.online
                  ? `${status.mcp.count} server (${status.mcp.servers.map((s) => s.name).join(', ') || '—'})`
                  : 'chưa kết nối'}
              </span>
            </div>
            <div className={`gw-branch ${status?.agents?.online ? 'on' : 'off'}`}>
              <Icon name="bot" size={13} />
              <span>
                LiteLLM Agent Gateway (A2A):{' '}
                {status?.agents?.online
                  ? `${status.agents.count} agent${status.agents.count ? ` (${status.agents.agents.map((a) => a.name || a.id).join(', ')})` : ''}`
                  : 'chưa kết nối'}
              </span>
            </div>
            <div className={`gw-branch ${lfOnline ? 'on' : 'off'}`}>
              <Icon name="activity" size={13} />
              <span>LiteLLM → Langfuse: {lfOnline ? 'đang ghi trace' : 'chưa kết nối'}</span>
            </div>
            <div className={`gw-branch ${ragOnline ? 'on' : 'off'}`}>
              <Icon name="search" size={13} />
              <span>
                RAG service:{' '}
                {ragOnline
                  ? `${rag?.documents ?? 0} tài liệu / ${rag?.chunks ?? 0} đoạn · ${rag?.embeddingModel || 'embedding'}`
                  : 'chưa kết nối'}
              </span>
            </div>
            <div className={`gw-branch ${siemOnline ? 'on' : 'off'}`}>
              <Icon name="database" size={13} />
              <span>Backend/Console → Elastic SIEM: {siemOnline ? 'đang gửi log' : 'chưa kết nối'}</span>
            </div>
          </div>
        </section>

        <section className="gw-section">
          <div className="gw-stats">
            <div>
              <span>Trạng thái</span>
              <b className={online ? 'on' : status ? 'off' : ''}>
                {online ? 'Trực tuyến' : status ? 'Ngoại tuyến' : '…'}
              </b>
            </div>
            <div>
              <span>Độ trễ</span>
              <b>{fmtLatency(status?.latencyMs)}</b>
            </div>
            <div>
              <span>Lượt gọi</span>
              <b>{s?.requests ?? 0}</b>
            </div>
            <div>
              <span>Lỗi</span>
              <b className={s?.errors ? 'off' : ''}>{s?.errors ?? 0}</b>
            </div>
          </div>
          <div className="gw-models">
            <span className="gw-label">Model định tuyến qua gateway</span>
            <div className="gw-chips">
              {status?.models?.length ? (
                status.models.map((m) => (
                  <span
                    key={m}
                    className={`gw-chip ${m === status.default ? 'default' : ''}`}
                    title={m === status.default ? 'Model mặc định' : m}
                  >
                    {m}
                  </span>
                ))
              ) : (
                <em>Chưa có model chat nào.</em>
              )}
            </div>
          </div>
          <div className="gw-url">
            <code>{status?.url || 'http://ai-gateway:4000'}</code> · backend xác thực bằng Bearer key phía server
          </div>
        </section>

        <section className="gw-section">
          <div className="gw-obs-grid">
            <div className={`gw-obs-card ${lfOnline ? 'on' : 'off'}`}>
              <div className="gw-obs-head">
                <Icon name="activity" size={15} />
                <b>Langfuse</b>
                <span className={`gw-obs-state ${lfOnline ? 'on' : 'off'}`}>
                  {lfOnline ? 'Trực tuyến' : 'Ngoại tuyến'}
                </span>
              </div>
              <small>
                LLM tracing · {fmtLatency(langfuse?.latencyMs)}
                {langfuse?.version ? ` · v${langfuse.version}` : ''}
              </small>
              {langfuse?.error && <p className="gw-obs-err">{langfuse.error}</p>}
              {langfuse?.url && (
                <a href={langfuse.url} target="_blank" rel="noreferrer">
                  Mở Langfuse ↗
                </a>
              )}
            </div>
            <div className={`gw-obs-card ${siemOnline ? 'on' : 'off'}`}>
              <div className="gw-obs-head">
                <Icon name="database" size={15} />
                <b>Elastic SIEM</b>
                <span className={`gw-obs-state ${siemOnline ? 'on' : 'off'}`}>
                  {siemOnline ? 'Trực tuyến' : 'Ngoại tuyến'}
                </span>
              </div>
              <small>
                Cluster {siem?.clusterStatus || '—'} · {se?.sent ?? 0} log{se?.failed ? ` · ${se.failed} lỗi` : ''}
              </small>
              {siem?.error && <p className="gw-obs-err">{siem.error}</p>}
              {siem?.kibanaUrl && (
                <a href={siem.kibanaUrl} target="_blank" rel="noreferrer">
                  Mở Kibana SIEM ↗
                </a>
              )}
            </div>
            <div className={`gw-obs-card ${ragOnline ? 'on' : 'off'}`}>
              <div className="gw-obs-head">
                <Icon name="search" size={15} />
                <b>RAG service</b>
                <span className={`gw-obs-state ${ragOnline ? 'on' : 'off'}`}>
                  {ragOnline ? 'Trực tuyến' : 'Ngoại tuyến'}
                </span>
              </div>
              <small>
                Vector store · {rag?.documents ?? 0} tài liệu · {rag?.chunks ?? 0} đoạn
                {rag?.knowledgeBase?.ready ? ' · KB sẵn sàng' : ''}
              </small>
              {rag?.error && <p className="gw-obs-err">{rag.error}</p>}
            </div>
          </div>
        </section>

        <section className="gw-section">
          <div className="gw-section-head">
            <h4>Lượt gọi AI Gateway gần đây</h4>
            <small>Metadata, không lưu nội dung hay key</small>
          </div>
          {events.length === 0 ? (
            <div className="gw-empty">
              Chưa có lượt gọi nào. Hãy gửi một tin nhắn cho Trợ lý ảo để xem luồng qua LiteLLM.
            </div>
          ) : (
            <div className="gw-events">
              {events.map((e, i) => (
                <div key={`${e.ts}-${e.requestId || i}`} className={`gw-event ${e.status === 'error' ? 'error' : ''}`}>
                  <div className="gw-event-head">
                    <span className={`gw-badge ${e.status === 'error' ? 'error' : 'ok'}`}>
                      {e.status === 'error' ? 'Lỗi' : 'OK'}
                    </span>
                    <b title={e.model || ''}>{e.model || '—'}</b>
                    {e.round ? <small>vòng {e.round}</small> : null}
                    <span className="gw-event-time">{fmtTime(e.ts)}</span>
                  </div>
                  <div className="gw-event-meta">
                    <span>{fmtLatency(e.latencyMs)}</span>
                    {e.totalTokens != null && <span>{e.totalTokens} tokens</span>}
                    {e.toolCalls ? <span>{e.toolCalls} tool call</span> : null}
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
            <h4>SIEM · sự kiện an toàn gần đây</h4>
            <small>{siem?.indexPrefix || 'bank-security'}-YYYY.MM.DD</small>
          </div>
          {siemEvents.length === 0 ? (
            <div className="gw-empty">Chưa có sự kiện SIEM nào.</div>
          ) : (
            <div className="gw-events">
              {siemEvents.slice(0, 8).map((e, i) => (
                <div key={`${e.ts}-${e.action}-${i}`} className={`gw-siem-event sev-${e.level}`}>
                  <div className="gw-event-head">
                    <span className={`gw-sev ${e.level}`}>{e.severity}</span>
                    <b title={e.action}>{siemActionLabel(e.action)}</b>
                    <span className="gw-event-time">{fmtTime(e.ts)}</span>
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
