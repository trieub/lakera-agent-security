// Các khối hiển thị của widget chat (trình bày thuần, không giữ state hội thoại).
import { memo } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { Icon } from './Icon';
import { Markdown } from './Markdown';
import { TransferCard } from './TransferCard';
import { shortTrace } from '../lib/links';
import { CHAT_TEXT, expectedResult } from '../lib/chatText';
import { dayLabel, formatTime, guardModeLabel, guardText, shortName, toolSourceLabel } from '../lib/chatContent';
import { findScenario } from '../lib/chatUseCases';
import type { ChatMessage, ChatStep, DemoSession, Feedback, TransferDecision } from '../types/chat';
import { lakeraRequestUrl } from '../lib/lakera';

export function DaySeparator({ ts }: { ts?: string | null }) {
  const { language } = useUiLanguage();
  return (
    <div className="chat-day" role="separator">
      <span>{dayLabel(ts, language)}</span>
    </div>
  );
}

function BotAvatar() {
  return (
    <div className="msg-avatar" aria-hidden="true">
      <Icon name="bot" size={15} />
    </div>
  );
}

// Lời chào mở đầu dạng tin nhắn của trợ lý + lựa chọn nhanh (thay cho màn hình thẻ tĩnh).
export function BotGreeting({
  session,
  disabled,
  onPick,
}: {
  session: DemoSession | null;
  disabled: boolean;
  onPick: (prompt: string) => void;
}) {
  const { data: brand } = useBrand();
  const { language } = useUiLanguage();
  const tx = CHAT_TEXT[language];
  const replies = session ? tx.quickRepliesCustomer() : tx.quickRepliesGuest(brand.name);
  const name = session ? shortName(session.customer.fullName) : '';
  return (
    <div className="chat-greeting">
      <span className="chat-greeting-mark" aria-hidden="true">
        <Icon name="bot" size={22} />
      </span>
      <h2>{tx.greetingHello(name)}</h2>
      <p>{session ? tx.greetingCustomerBody : tx.greetingGuestBody}</p>
      <div className="quick-replies" role="group" aria-label={tx.quickRepliesAria}>
        {replies.map((r, i) => (
          <button
            key={i}
            type="button"
            className="quick-reply is-card"
            onClick={() => onPick(r.prompt)}
            disabled={disabled}
          >
            <span className="quick-reply-icon">
              <Icon name={r.icon} size={18} />
            </span>
            {r.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function StepList({ steps }: { steps: ChatStep[] }) {
  const { language } = useUiLanguage();
  return (
    <ol className="msg-steps" aria-label={CHAT_TEXT[language].stepsAria}>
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

export function FollowUps({ items, onPick }: { items: string[]; onPick: (q: string) => void }) {
  const { language } = useUiLanguage();
  if (!items.length) return null;
  return (
    <div className="follow-ups" role="group" aria-label={CHAT_TEXT[language].followUpsAria}>
      {items.map((q, i) => (
        <button key={i} type="button" className="quick-reply" onClick={() => onPick(q)}>
          {q}
        </button>
      ))}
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
  onTransfer,
  transferDisabled,
  traceHref,
}: {
  m: ChatMessage;
  index: number;
  copied: boolean;
  showDelivery: boolean;
  onCopy: (index: number) => void;
  onRetry: (index: number) => void;
  onFeedback: (index: number, value: Feedback) => void;
  onTransfer: (id: string, decision: TransferDecision) => Promise<string | null>;
  transferDisabled: boolean;
  traceHref: (traceId?: string | null) => string | null;
}) {
  const { data: brand } = useBrand();
  const { language } = useUiLanguage();
  const tx = CHAT_TEXT[language];
  const time = formatTime(m.ts, language);
  const isBot = m.role === 'assistant';
  const pending = isBot && !m.content && !m.error;
  const blocked = Boolean(m.guard?.blocked);
  const finished = isBot && Boolean(m.content) && !m.streaming && !m.error;
  const canRate = finished && !blocked && Boolean(m.traceId);
  const sources = (m.tools || []).map((t) => toolSourceLabel(t, language)).filter(Boolean);
  const href = traceHref(m.traceId);
  const demo = findScenario(m.scenario?.id);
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
        {demo && !isBot && (
          <span className="msg-uc">
            <b>{demo.useCase.id}</b> {demo.scenario.label[language]}
          </span>
        )}
        <div className={`bubble ${m.streaming ? 'streaming' : ''} ${pending ? 'pending' : ''}`}>
          {m.guard && (
            <div
              className={`msg-guard ${m.guard.blocked ? 'blocked' : m.guard.degraded ? 'degraded' : 'flagged'}`}
              title={m.guard.detectors?.length ? `Detector: ${m.guard.detectors.join(', ')}` : undefined}
            >
              <Icon name="shield" size={13} />
              <span>{guardText(m.guard, language)}</span>
              {(m.guard.blocked || m.guard.flagged) && lakeraRequestUrl(m.guard.requestId) && (
                <a
                  className="chat-lakera-link"
                  href={lakeraRequestUrl(m.guard.requestId) ?? undefined}
                  target="_blank"
                  rel="noreferrer"
                  title={`Lakera request ${m.guard.requestId}`}
                >
                  {tx.lakeraTrace}
                </a>
              )}
            </div>
          )}
          {m.scope?.blocked && (
            <div className="msg-scope" title={m.scope.reason || 'scope'}>
              <Icon name="shield" size={13} />
              <span>
                {m.scope.reason === 'prompt_injection' ? tx.unsafeBlocked : tx.outOfScope(brand.assistantName)}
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
                <span className="thinking-label">{tx.thinking(brand.assistantName)}</span>
              </span>
              {m.steps?.length ? <StepList steps={m.steps} /> : null}
            </div>
          ) : null}

          {isBot && m.citations && m.citations.length > 0 && (
            <div className="msg-citations" aria-label={tx.citations}>
              <div className="msg-citations-head">
                <Icon name="file" size={12} /> {tx.citations}
              </div>
              <ul>
                {m.citations.map((c, i) => (
                  <li key={`${c.document_id || 'doc'}-${c.page ?? 'all'}-${i}`} title={c.source || undefined}>
                    <span className="msg-citation-title">{c.title}</span>
                    {c.page != null && <span className="msg-citation-page">{tx.citationPage(c.page)}</span>}
                    {c.source && <span className="msg-citation-source"> · {c.source}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {finished && sources.length > 0 && (
            <div className="msg-sources">
              <Icon name="database" size={11} />
              <span>{tx.lookedUp([...new Set(sources)].join(', '))}</span>
            </div>
          )}

          {demo && m.scenario && finished && (
            <p className="msg-expect">
              <b>{tx.ucExpected(guardModeLabel(m.scenario.mode), m.scenario.scopeGuard)}:</b>{' '}
              {expectedResult(language, demo.scenario.control, m.scenario.mode, m.scenario.scopeGuard)}
            </p>
          )}

          {finished && (m.gw || m.traceId) && (
            <details className="msg-tech">
              <summary>
                <Icon name="gateway" size={12} /> {tx.technical}
              </summary>
              <div className="msg-tech-body">
                {m.gw && (
                  <span className="msg-gateway" title={gwTitle || 'AI Gateway LiteLLM'}>
                    <Icon name="gateway" size={12} />
                    LiteLLM · {(m.gw.responseModel || m.gw.model || 'model').replace(/^[\w.-]+\//, '')}
                    {m.gw.latencyMs != null ? ` · ${(m.gw.latencyMs / 1000).toFixed(1)} s` : ''}
                    {m.gw.tokens?.total != null ? ` · ${m.gw.tokens.total} tokens` : ''}
                    {m.gw.round && m.gw.round > 1 ? ` · ${tx.modelCalls(m.gw.round)}` : ''}
                  </span>
                )}
                {m.traceId &&
                  (href ? (
                    <a className="msg-trace-link" href={href} target="_blank" rel="noreferrer">
                      {tx.viewTrace(shortTrace(m.traceId))}
                    </a>
                  ) : (
                    <span className="msg-trace-id">trace {shortTrace(m.traceId)}</span>
                  ))}
              </div>
            </details>
          )}
        </div>

        {isBot && m.transfer && (
          <TransferCard transfer={m.transfer} disabled={transferDisabled} onDecide={onTransfer} />
        )}

        {(finished || m.error || (m.role === 'user' && time)) && (
          <div className="msg-actions">
            {isBot && finished && (
              <button type="button" onClick={() => onCopy(index)} title={tx.copyTitle} aria-label={tx.copyTitle}>
                <Icon name={copied ? 'check' : 'copy'} size={13} />
                <span>{copied ? tx.copied : tx.copy}</span>
              </button>
            )}
            {canRate && (
              <span className="msg-rate" role="group" aria-label={tx.rateAria}>
                <button
                  type="button"
                  className={m.feedback === 'up' ? 'on' : ''}
                  aria-pressed={m.feedback === 'up'}
                  title={tx.helpfulTitle}
                  aria-label={tx.helpfulAria}
                  onClick={() => onFeedback(index, 'up')}
                >
                  <Icon name="thumbUp" size={13} />
                </button>
                <button
                  type="button"
                  className={m.feedback === 'down' ? 'on down' : ''}
                  aria-pressed={m.feedback === 'down'}
                  title={tx.notHelpfulTitle}
                  aria-label={tx.notHelpfulAria}
                  onClick={() => onFeedback(index, 'down')}
                >
                  <Icon name="thumbDown" size={13} />
                </button>
                {m.feedback && <span className="msg-rate-thanks">{tx.thanks}</span>}
              </span>
            )}
            {m.error && (
              <button type="button" onClick={() => onRetry(index)} title={tx.retryTitle}>
                <Icon name="refresh" size={13} />
                <span>{tx.retry}</span>
              </button>
            )}
            {time && <span className="msg-time">{time}</span>}
            {m.role === 'user' && showDelivery && m.delivery && (
              <span className={`msg-delivery ${m.delivery}`}>
                <Icon name={m.delivery === 'seen' ? 'checks' : 'check'} size={12} />
                {m.delivery === 'seen' ? tx.seen : tx.sent}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
