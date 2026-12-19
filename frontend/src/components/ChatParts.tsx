// Các khối hiển thị của widget chat (trình bày thuần, không giữ state hội thoại).
import { memo } from 'react';
import { useBrand } from '../hooks/useBrand';
import { Icon } from './Icon';
import { Markdown } from './Markdown';
import { shortTrace } from '../lib/links';
import { TOOL_SOURCES, dayLabel, formatTime, guardText, shortName } from '../lib/chatContent';
import type { ChatMessage, ChatStep, DemoSession, Feedback } from '../types/chat';

export function DaySeparator({ ts }: { ts?: string | null }) {
  return (
    <div className="chat-day" role="separator">
      <span>{dayLabel(ts)}</span>
    </div>
  );
}

function BotAvatar() {
  return (
    <div className="msg-avatar" aria-hidden="true">
      <Icon name="bot" size={16} />
    </div>
  );
}

// Lời chào mở đầu dạng tin nhắn của trợ lý + lựa chọn nhanh (thay cho màn hình thẻ tĩnh).
export function BotGreeting({
  session,
  disabled,
  guardActive,
  onPick,
  onHandoff,
  onAttach,
}: {
  session: DemoSession | null;
  disabled: boolean;
  guardActive: boolean;
  onPick: (prompt: string) => void;
  onHandoff: () => void;
  onAttach?: () => void;
}) {
  const { data: brand } = useBrand();
  const replies = session ? brand.customerQuickReplies : brand.guestQuickReplies;
  const name = session ? shortName(session.customer.fullName) : '';
  return (
    <div className="chat-greeting">
      <DaySeparator />
      <div className="msg assistant intro">
        <BotAvatar />
        <div className="msg-col">
          <div className="bubble">
            Xin chào{name ? ` ${name}` : ''}! 👋 Mình là <b>{brand.assistantName}</b>, trợ lý số của {brand.name}.
          </div>
          <div className="bubble">
            {session
              ? 'Mình có thể giúp bạn xem số dư, giao dịch, thẻ, khoản vay hoặc tư vấn sản phẩm. Bạn cần hỗ trợ gì hôm nay?'
              : 'Mình có thể tư vấn sản phẩm, lãi suất, tỷ giá, biểu phí và chi nhánh. Đăng nhập để xem thông tin tài khoản của bạn nhé.'}
          </div>
          <div className="quick-replies" role="group" aria-label="Lựa chọn nhanh">
            {replies.map((r) => (
              <button
                key={r.label}
                type="button"
                className="quick-reply"
                onClick={() => onPick(r.prompt)}
                disabled={disabled}
              >
                <Icon name={r.icon} size={14} />
                {r.label}
              </button>
            ))}
            <button type="button" className="quick-reply ghost" onClick={onHandoff}>
              <Icon name="headset" size={14} />
              Gặp tư vấn viên
            </button>
            {onAttach && (
              <button type="button" className="quick-reply upload" onClick={onAttach} disabled={disabled}>
                <Icon name="paperclip" size={14} />
                Tải tài liệu lên để hỏi theo nội dung
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="chat-privacy">
        <Icon name="shield" size={12} />
        <span>
          Chỉ hỗ trợ chủ đề ngân hàng – tài chính {brand.name} và tài liệu bạn tải lên · Bảo vệ bởi{' '}
          {guardActive ? 'Lakera Guard' : 'lớp kiểm duyệt an toàn'} · {brand.name} không bao giờ hỏi mật khẩu, OTP hay
          số thẻ đầy đủ.
        </span>
      </div>
    </div>
  );
}

function StepList({ steps }: { steps: ChatStep[] }) {
  return (
    <ol className="msg-steps" aria-label="Tiến trình xử lý">
      {steps.map((s) => (
        <li key={s.key} className={s.state}>
          <span className="msg-step-dot" aria-hidden="true">
            {s.state === 'done' ? <Icon name="check" size={10} /> : null}
          </span>
          {s.label}
        </li>
      ))}
    </ol>
  );
}

export function HandoffCard() {
  const { data: brand } = useBrand();
  return (
    <div className="handoff-card">
      <div className="handoff-icon" aria-hidden="true">
        <Icon name="headset" size={20} />
      </div>
      <div>
        <b>Tư vấn viên {brand.name} · 24/7</b>
        <small>Gọi hotline miễn phí hoặc đến chi nhánh gần nhất để được hỗ trợ trực tiếp.</small>
      </div>
      <a className="handoff-call" href={brand.hotlineTel}>
        <Icon name="phone" size={14} /> {brand.hotline}
      </a>
    </div>
  );
}

export function FollowUps({
  items,
  onPick,
  onHandoff,
}: {
  items: string[];
  onPick: (q: string) => void;
  onHandoff?: () => void;
}) {
  if (!items.length && !onHandoff) return null;
  return (
    <div className="follow-ups" role="group" aria-label="Câu hỏi gợi ý">
      {items.map((q) => (
        <button key={q} type="button" className="quick-reply" onClick={() => onPick(q)}>
          {q}
        </button>
      ))}
      {onHandoff && (
        <button type="button" className="quick-reply ghost" onClick={onHandoff}>
          <Icon name="headset" size={14} />
          Gặp tư vấn viên
        </button>
      )}
    </div>
  );
}

// memo: khi stream chỉ tin nhắn cuối đổi identity → các dòng cũ không re-render/parse Markdown lại.
export const MessageRow = memo(function MessageRow({
  m,
  index,
  copied,
  showDelivery,
  onCopy,
  onRetry,
  onFeedback,
  traceHref,
}: {
  m: ChatMessage;
  index: number;
  copied: boolean;
  showDelivery: boolean;
  onCopy: (index: number) => void;
  onRetry: (index: number) => void;
  onFeedback: (index: number, value: Feedback) => void;
  traceHref: (traceId?: string | null) => string | null;
}) {
  const { data: brand } = useBrand();
  const time = formatTime(m.ts);
  const isBot = m.role === 'assistant';
  const pending = isBot && !m.content && !m.error;
  const blocked = Boolean(m.guard?.blocked);
  const finished = isBot && Boolean(m.content) && !m.streaming && !m.error;
  const canRate = finished && !blocked && Boolean(m.traceId) && m.kind !== 'handoff';
  const sources = (m.tools || []).map((t) => TOOL_SOURCES[t]).filter(Boolean);
  const href = traceHref(m.traceId);
  const gwTitle = [
    m.gw?.requestId ? `LiteLLM request: ${m.gw.requestId}` : null,
    m.traceId ? `Trace ID: ${m.traceId}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className={`msg ${m.role} ${m.error ? 'error' : ''}`}>
      {isBot && <BotAvatar />}
      <div className="msg-col">
        <div className={`bubble ${m.streaming ? 'streaming' : ''} ${pending ? 'pending' : ''}`}>
          {m.guard && (
            <div
              className={`msg-guard ${m.guard.blocked ? 'blocked' : m.guard.degraded ? 'degraded' : 'flagged'}`}
              title={m.guard.detectors?.length ? `Detector: ${m.guard.detectors.join(', ')}` : undefined}
            >
              <Icon name="shield" size={13} />
              <span>{guardText(m.guard)}</span>
            </div>
          )}
          {m.scope?.blocked && (
            <div className="msg-scope" title={m.scope.reason || 'scope'}>
              <Icon name="shield" size={13} />
              <span>
                {m.scope.reason === 'prompt_injection'
                  ? 'Yêu cầu không an toàn bị chặn'
                  : `Ngoài phạm vi hỗ trợ của ${brand.assistantName}`}
              </span>
            </div>
          )}

          {m.content ? (
            <Markdown text={m.content} />
          ) : pending ? (
            <div className="msg-pending">
              <span className="typing-wrap">
                <span className="typing">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="thinking-label">{brand.assistantName} đang soạn tin…</span>
              </span>
              {m.steps?.length ? <StepList steps={m.steps} /> : null}
            </div>
          ) : null}

          {m.kind === 'handoff' && <HandoffCard />}

          {isBot && m.citations && m.citations.length > 0 && (
            <div className="msg-citations" aria-label="Nguồn trích dẫn">
              <div className="msg-citations-head">
                <Icon name="file" size={12} /> Nguồn trích dẫn
              </div>
              <ul>
                {m.citations.map((c, i) => (
                  <li key={`${c.document_id || c.title}-${c.page ?? 'all'}-${i}`} title={c.source || undefined}>
                    <span className="msg-citation-title">{c.title}</span>
                    {c.page != null && <span className="msg-citation-page">, tr. {c.page}</span>}
                    {c.source && <span className="msg-citation-source"> · {c.source}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {finished && sources.length > 0 && (
            <div className="msg-sources">
              <Icon name="database" size={11} />
              <span>Đã tra cứu: {[...new Set(sources)].join(' · ')}</span>
            </div>
          )}

          {finished && (m.gw || m.traceId) && (
            <details className="msg-tech">
              <summary>
                <Icon name="gateway" size={12} /> Thông tin kỹ thuật
              </summary>
              <div className="msg-tech-body">
                {m.gw && (
                  <span className="msg-gateway" title={gwTitle || 'AI Gateway LiteLLM'}>
                    <Icon name="gateway" size={12} />
                    LiteLLM · {(m.gw.responseModel || m.gw.model || 'model').replace(/^[\w.-]+\//, '')}
                    {m.gw.latencyMs != null ? ` · ${(m.gw.latencyMs / 1000).toFixed(1)} s` : ''}
                    {m.gw.tokens?.total != null ? ` · ${m.gw.tokens.total} tokens` : ''}
                    {m.gw.round && m.gw.round > 1 ? ` · ${m.gw.round} lượt gọi model` : ''}
                  </span>
                )}
                {m.traceId &&
                  (href ? (
                    <a className="msg-trace-link" href={href} target="_blank" rel="noreferrer">
                      Xem trace {shortTrace(m.traceId)} trên Langfuse
                    </a>
                  ) : (
                    <span className="msg-trace-id">trace {shortTrace(m.traceId)}</span>
                  ))}
              </div>
            </details>
          )}
        </div>

        {(finished || m.error || (m.role === 'user' && time)) && (
          <div className="msg-actions">
            {isBot && finished && (
              <button
                type="button"
                onClick={() => onCopy(index)}
                title="Sao chép câu trả lời"
                aria-label="Sao chép câu trả lời"
              >
                <Icon name={copied ? 'check' : 'copy'} size={13} />
                <span>{copied ? 'Đã sao chép' : 'Sao chép'}</span>
              </button>
            )}
            {canRate && (
              <span className="msg-rate" role="group" aria-label="Đánh giá câu trả lời">
                <button
                  type="button"
                  className={m.feedback === 'up' ? 'on' : ''}
                  aria-pressed={m.feedback === 'up'}
                  title="Hữu ích"
                  aria-label="Câu trả lời hữu ích"
                  onClick={() => onFeedback(index, 'up')}
                >
                  <Icon name="thumbUp" size={13} />
                </button>
                <button
                  type="button"
                  className={m.feedback === 'down' ? 'on down' : ''}
                  aria-pressed={m.feedback === 'down'}
                  title="Chưa hữu ích"
                  aria-label="Câu trả lời chưa hữu ích"
                  onClick={() => onFeedback(index, 'down')}
                >
                  <Icon name="thumbDown" size={13} />
                </button>
                {m.feedback && <span className="msg-rate-thanks">Cảm ơn bạn đã đánh giá!</span>}
              </span>
            )}
            {m.error && (
              <button type="button" onClick={() => onRetry(index)} title="Thử lại">
                <Icon name="refresh" size={13} />
                <span>Thử lại</span>
              </button>
            )}
            {time && <span className="msg-time">{time}</span>}
            {m.role === 'user' && showDelivery && m.delivery && (
              <span className={`msg-delivery ${m.delivery}`}>
                <Icon name={m.delivery === 'seen' ? 'checks' : 'check'} size={12} />
                {m.delivery === 'seen' ? 'Đã xem' : 'Đã gửi'}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
