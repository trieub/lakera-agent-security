// What a client may see of a transfer request, in the chat stream and in the stored conversation.
import { formatMoney } from '../bankData.js';

/** An open request that is too old has expired, without anyone having to write that down. */
export const statusOfTransfer = ({ status, expiresAt }, now = Date.now()) =>
  status === 'pending' && Date.parse(expiresAt) <= now ? 'expired' : status;

export const transferView = (transfer) => ({
  id: transfer.id,
  status: statusOfTransfer(transfer),
  amountText: formatMoney(transfer.amount),
  fromAccount: transfer.fromNumber,
  toAccount: transfer.toAccount,
  toName: transfer.toName,
  toBank: transfer.toBank,
  note: transfer.note,
  expiresAt: transfer.expiresAt,
});
