// Transfer requests of a conversation (ADR 0023). The model can only cause a request. Money moves here, when the signed-in
// customer confirms the stored request on screen; nothing in the chat text leads to this function.
import { randomBytes } from 'node:crypto';
import { formatMoney } from '../bankData.js';
import { checkAmount, TRANSFER_TTL_MS } from '../transfers.js';
import { uiText } from '../uiText.js';
import { readTransfers, updateConversation } from './conversationStore.js';
import { statusOfTransfer, transferView } from './transferView.js';

export class TransferError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'TransferError';
    this.status = status;
    this.code = code;
  }
}

const MAX_CLOSED = 20;
const confirmedOf = (transfers) => transfers.filter((transfer) => transfer.status === 'confirmed');
// The confirmed ones are never dropped: the limit is their sum.
const trim = (transfers) => {
  const others = transfers.filter((transfer) => transfer.status !== 'confirmed').slice(-MAX_CLOSED);
  return transfers.filter((transfer) => transfer.status === 'confirmed' || others.includes(transfer));
};

/** The transfers that count in this conversation: for the limit, the balances and the statement. */
export const confirmedTransfers = (conversation) => confirmedOf(readTransfers(conversation));

/** Stores a checked request. It replaces an open one, so the customer never has two to confirm. */
export function requestTransfer({ conversationId, customerId, transfer }) {
  const now = Date.now();
  const request = {
    ...transfer,
    id: `tr-${now.toString(36)}-${randomBytes(8).toString('hex')}`,
    customerId,
    status: 'pending',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + TRANSFER_TTL_MS).toISOString(),
  };
  updateConversation({ conversationId, customerId }, (record) => {
    const earlier = (record.transfers || []).map((item) =>
      item.status === 'pending' ? { ...item, status: 'cancelled' } : item
    );
    record.transfers = trim([...earlier, request]);
  });
  return transferView(request);
}

const today = (now) => new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

/**
 * The customer's decision on one request: `confirm` or `cancel`. Works once, and only before the request expires.
 * @returns {{ transfer: object, message: object }} the closed request and the message added to the conversation
 */
export function decideTransfer({ conversationId, customerId, transferId, decision, language = 'vi' }) {
  const text = (vi, en) => uiText(language, vi, en);
  const missing = () =>
    new TransferError(text('Không tìm thấy yêu cầu chuyển tiền.', 'Transfer request not found.'), 404, 'not_found');
  if (!customerId) throw missing();
  let result;
  const found = updateConversation({ conversationId, customerId, create: false }, (record) => {
    const transfers = record.transfers || [];
    const request = transfers.find((item) => item.id === transferId && item.customerId === customerId);
    if (!request) throw missing();
    const status = statusOfTransfer(request);
    if (status !== 'pending')
      throw new TransferError(
        status === 'expired'
          ? text('Yêu cầu chuyển tiền đã hết hạn.', 'The transfer request has expired.')
          : text('Yêu cầu chuyển tiền này đã được xử lý.', 'This transfer request was already handled.'),
        409,
        status === 'expired' ? 'transfer_expired' : 'transfer_closed'
      );
    const now = new Date();
    let content;
    if (decision === 'confirm') {
      const { amount, fromAccountId, toAccount, toName, toBank, limitApproved } = request;
      const checked = checkAmount({
        customerId,
        accountId: fromAccountId,
        amount,
        limitApproved,
        confirmed: confirmedOf(transfers),
        language,
      });
      if (checked.error) throw new TransferError(checked.error, 409, checked.reason);
      const balanceAfter = checked.account.balance - amount;
      Object.assign(request, { status: 'confirmed', date: today(now), balanceAfter });
      const about = [toName, toBank].filter(Boolean).join(', ');
      const to = `${toAccount}${about ? ` (${about})` : ''}`;
      content = text(
        `Đã chuyển **${formatMoney(amount)}** đến tài khoản ${to}. Số dư còn lại: ${formatMoney(balanceAfter)}. Đây là giao dịch mô phỏng.`,
        `**${formatMoney(amount)}** was transferred to account ${to}. Remaining balance: ${formatMoney(balanceAfter)}. This is a simulated transaction.`
      );
    } else {
      request.status = 'cancelled';
      content = text(
        'Đã huỷ yêu cầu chuyển tiền. Không có khoản tiền nào được chuyển.',
        'The transfer request was cancelled. No money was moved.'
      );
    }
    request.decidedAt = now.toISOString();
    const message = { role: 'assistant', content, ts: now.toISOString(), traceId: null };
    record.messages.push(message);
    record.transfers = trim(transfers);
    result = { transfer: transferView(request), message };
  });
  if (!found) throw missing();
  return result;
}
