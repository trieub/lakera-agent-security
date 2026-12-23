// A transfer request in the chat. Money moves only through the button here: the assistant can prepare a request, and an
// answer such as "yes" in the chat changes nothing. The server decides what the card shows.
import { useEffect, useId, useState } from 'react';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { Icon } from './Icon';
import { CHAT_TEXT } from '../lib/chatText';
import { formatTime } from '../lib/chatContent';
import type { ChatTransfer, TransferDecision } from '../types/chat';

export function TransferCard({
  transfer,
  disabled,
  onDecide,
}: {
  transfer: ChatTransfer;
  disabled: boolean;
  /** Resolves to the reason when the server refused. */
  onDecide: (id: string, decision: TransferDecision) => Promise<string | null>;
}) {
  const { language } = useUiLanguage();
  const tx = CHAT_TEXT[language].transfer;
  const titleId = useId();
  const [sending, setSending] = useState<TransferDecision | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const expiresAt = Date.parse(transfer.expiresAt);
  const status = transfer.status === 'pending' && expiresAt <= now ? 'expired' : transfer.status;
  const open = status === 'pending';

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, expiresAt - Date.now()) + 50);
    return () => window.clearTimeout(timer);
  }, [open, expiresAt]);

  const decide = async (decision: TransferDecision) => {
    setSending(decision);
    setError('');
    const reason = await onDecide(transfer.id, decision);
    setSending(null);
    if (reason) setError(reason);
  };

  const rows = [
    [tx.to, [transfer.toAccount, transfer.toName, transfer.toBank].filter(Boolean).join('\n')],
    [tx.from, transfer.fromAccount],
    [tx.note, transfer.note],
  ].filter(([, value]) => value);

  return (
    <section className={`transfer-card is-${status}`} aria-labelledby={titleId}>
      <header>
        <span id={titleId}>{tx.title}</span>
        <span className="transfer-status" role="status">
          {status === 'confirmed' && <Icon name="check" size={12} />}
          {open ? tx.expires(formatTime(transfer.expiresAt, language)) : tx.status[status]}
        </span>
      </header>
      <strong className="transfer-amount">{transfer.amountText}</strong>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {error && (
        <p className="transfer-error" role="alert">
          {error}
        </p>
      )}
      {open && (
        <div className="transfer-actions">
          <button type="button" disabled={disabled || sending !== null} onClick={() => void decide('cancel')}>
            {tx.cancel}
          </button>
          <button
            type="button"
            className="is-confirm"
            disabled={disabled || sending !== null}
            onClick={() => void decide('confirm')}
          >
            {sending === 'confirm' ? tx.sending : tx.confirm}
          </button>
        </div>
      )}
    </section>
  );
}
