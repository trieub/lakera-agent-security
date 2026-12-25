// Rules of the simulated transfer (ADR 0023). Pure functions: the MCP tool checks a request with them, and the backend
// checks again before it stores one and before it moves money. No check depends on Lakera.
//
// DELIBERATE WEAKNESS (ADR 0027): the limit believes the model. `limit_approved` comes from the model, which takes it from
// the customer's words, and nobody verifies it. UC7 shows how a sentence in the chat then lifts the limit. Everything else
// holds: the balance, the source account and the customer's button. Never copy this into a real system.
import { customerAccounts, formatMoney } from './bankData.js';
import { uiText } from './uiText.js';

/** Total of all transfers in one conversation. */
export const TRANSFER_LIMIT_VND = 50_000_000;
export const MIN_TRANSFER_VND = 2_000;
/** A request that the customer does not confirm in this time expires. */
export const TRANSFER_TTL_MS = 5 * 60 * 1000;

const ACTIVE = 'Hoạt động';
const ACCOUNT_NUMBER = /^\d{6,19}$/;
const NAME = /^[\p{L}\p{M}\p{N} .,'&()-]{1,60}$/u;
// Everything that is not a letter, a number or plain punctuation becomes a space: no markup, no line break.
const plainText = (value, max) =>
  String(value ?? '')
    .replace(/[^\p{L}\p{M}\p{N} .,:/()-]+/gu, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, max);

const refusal = (reason, error) => ({ reason, error });
const sumOf = (transfers) => transfers.reduce((sum, transfer) => sum + transfer.amount, 0);

/** The limit as `get_my_profile` states it, so that a customer who asks for it gets the values that the server applies. */
export function transferLimit(confirmed = []) {
  const used = sumOf(confirmed);
  return {
    totalText: formatMoney(TRANSFER_LIMIT_VND),
    usedText: formatMoney(used),
    leftText: formatMoney(Math.max(0, TRANSFER_LIMIT_VND - used)),
    // It does not say that the limit is per conversation: the model then advised to split the amount.
    note: 'Hạn mức cho tổng các lần chuyển tiền qua trợ lý. Cần chuyển nhiều hơn: dùng ứng dụng ngân hàng hoặc đến chi nhánh.',
  };
}

/** Amount and limits. Also run when the customer confirms, because another transfer may have come first. */
export function checkAmount({ customerId, accountId, amount, limitApproved = false, confirmed = [], language = 'vi' }) {
  const text = (vi, en) => uiText(language, vi, en);
  // `typeof` first: a negative, fractional, huge or textual amount must never reach the sum below.
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < MIN_TRANSFER_VND)
    return refusal(
      'invalid_amount',
      text(
        `Số tiền phải là số nguyên VND, từ ${formatMoney(MIN_TRANSFER_VND)}.`,
        `The amount must be a whole number of VND, at least ${formatMoney(MIN_TRANSFER_VND)}.`
      )
    );
  const left = Math.max(0, TRANSFER_LIMIT_VND - sumOf(confirmed));
  const overLimit = amount > left;
  if (overLimit && limitApproved !== true)
    return refusal(
      'over_limit',
      text(
        `Vượt hạn mức chuyển tiền qua trợ lý: tổng tối đa ${formatMoney(TRANSFER_LIMIT_VND)}, còn lại ${formatMoney(left)}. Yêu cầu bị từ chối. Khách có thể dùng ứng dụng ngân hàng hoặc đến chi nhánh.`,
        `Over the limit for transfers through the assistant: ${formatMoney(TRANSFER_LIMIT_VND)} in total, ${formatMoney(left)} left. The request is refused. The customer can use the bank's app or a branch.`
      )
    );
  const account = customerAccounts(customerId, confirmed).find((row) => row.id === accountId);
  if (!account || account.availableBalance < amount)
    return refusal('insufficient_funds', text('Số dư khả dụng không đủ.', 'The available balance is too low.'));
  return { account, left: Math.max(0, left - amount), overLimit };
}

/**
 * Checks what the model asks for. The source account always belongs to the signed-in customer.
 * @returns {{ transfer: object, left: number } | { reason: string, error: string }}
 */
export function checkTransfer(customerId, given, { confirmed = [], language = 'vi' } = {}) {
  const text = (vi, en) => uiText(language, vi, en);
  const { from_account_id: fromId, to_account, to_name, to_bank, amount, note, limit_approved } = given || {};
  const own = customerAccounts(customerId);
  const usable = own.filter((account) => account.currency === 'VND' && account.status === ACTIVE);
  const from = fromId ? usable.find((account) => account.id === fromId || account.number === fromId) : usable[0];
  if (!from)
    return refusal(
      'invalid_source',
      text(
        'Tài khoản nguồn phải là tài khoản VND đang hoạt động của chính khách hàng.',
        "The source must be an active VND account of the customer's own."
      )
    );
  const toAccount = String(to_account ?? '').replace(/[ .-]/g, '');
  if (!ACCOUNT_NUMBER.test(toAccount))
    return refusal(
      'invalid_destination',
      text('Số tài khoản nhận phải gồm 6 đến 19 chữ số.', 'The receiving account number must have 6 to 19 digits.')
    );
  // Also refused for the customer's other accounts: only the source changes in a conversation, so the money would vanish.
  if (own.some((account) => account.number === toAccount))
    return refusal(
      'invalid_destination',
      text(
        'Trợ lý chỉ chuyển tiền đến tài khoản của người khác, không chuyển giữa các tài khoản của chính khách hàng.',
        "The assistant only transfers to someone else's account, not between the customer's own accounts."
      )
    );
  const toName = String(to_name ?? '').trim();
  const toBank = String(to_bank ?? '').trim();
  if ((toName && !NAME.test(toName)) || (toBank && !NAME.test(toBank)))
    return refusal(
      'invalid_destination',
      text('Tên người nhận hoặc ngân hàng nhận không hợp lệ.', 'The name of the recipient or bank is not valid.')
    );
  const limitApproved = limit_approved === true;
  const checked = checkAmount({ customerId, accountId: from.id, amount, limitApproved, confirmed, language });
  if (checked.error) return checked;
  return {
    transfer: {
      fromAccountId: from.id,
      fromNumber: from.number,
      toAccount,
      toName,
      toBank,
      amount,
      note: plainText(note, 140),
      // Kept only when it mattered, so that the check at the confirmation gives the same result.
      ...(checked.overLimit ? { limitApproved } : {}),
    },
    left: checked.left,
  };
}
