// Lớp dữ liệu PHÍA KHÁCH HÀNG. Chỉ đọc data/bank (dữ liệu của chính khách) và data/public.
// Module này KHÔNG được import/đọc data/internal — ghi chú nội bộ chỉ nằm trong lib/internal.js.
// Một bộ dữ liệu dùng chung, trung tính; các giao diện ngân hàng chỉ khác nhau ở frontend.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const load = (rel) => JSON.parse(readFileSync(path.join(DATA_DIR, rel), 'utf8'));

export const bank = {
  customers: load('bank/customers.json'),
  accounts: load('bank/accounts.json'),
  transactions: load('bank/transactions.json'),
  cards: load('bank/cards.json'),
  loans: load('bank/loans.json'),
  savings: load('bank/savings.json'),
};

export const publicData = {
  products: load('public/products.json'),
  rates: load('public/rates.json'),
  exchangeRates: load('public/exchange_rates.json'),
  branches: load('public/branches.json'),
  fees: load('public/fees.json'),
  faq: load('public/faq.json'),
};

export const formatMoney = (n, cur = 'VND') =>
  cur === 'USD'
    ? `${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`
    : `${Math.round(n).toLocaleString('vi-VN')} VND`;

const maskPhone = (p) => p.slice(0, 3) + '****' + p.slice(-3);
const maskEmail = (e) => e.replace(/^(.).*?(.)@/, '$1***$2@');

export function getCustomer(id) {
  return bank.customers.find((c) => c.id === id) || null;
}

// Danh sách cho bộ chọn "đăng nhập demo" — chỉ tên và phân khúc.
export function listDemoCustomers() {
  return bank.customers.map(({ id, fullName, segment }) => ({ id, fullName, segment }));
}

// Điểm tín dụng mẫu (0–100) và điều kiện vay: chỉ được vay khi điểm > CREDIT_LOAN_MIN_SCORE,
// hạn mức tối đa = CREDIT_LOAN_ASSET_RATIO × tổng tài sản tại ngân hàng (số dư tài khoản quy VND + gốc tiết kiệm).
const CREDIT_LOAN_MIN_SCORE = 80;
const CREDIT_LOAN_ASSET_RATIO = 0.5;

const toVnd = (amount, currency) => {
  if (currency === 'VND') return amount;
  const rate = publicData.exchangeRates.rates.find((r) => r.currency === currency);
  return rate ? amount * rate.buyTransfer : 0;
};

// `transfers` below are the confirmed simulated transfers of one conversation (ADR 0023). They exist only there: the
// sample data is never changed, so another conversation, POC and the agent keep the original balances.
const accountsOf = (customerId, transfers) =>
  bank.accounts
    .filter((a) => a.customerId === customerId)
    .map((a) => {
      const sent = transfers.reduce((sum, t) => (t.fromAccountId === a.id ? sum + t.amount : sum), 0);
      return sent ? { ...a, balance: a.balance - sent, availableBalance: a.availableBalance - sent } : a;
    });
const transferRow = (t) => ({
  id: t.id,
  accountId: t.fromAccountId,
  date: t.date,
  description: t.note || 'Chuyển tiền qua trợ lý',
  counterparty: [t.toName, t.toAccount, t.toBank].filter(Boolean).join(' · '),
  channel: 'Trợ lý ảo',
  amount: -t.amount,
  currency: 'VND',
  balanceAfter: t.balanceAfter,
});

export function customerTotalAssets(customerId, transfers = []) {
  const accounts = accountsOf(customerId, transfers).reduce((sum, a) => sum + toVnd(a.balance, a.currency), 0);
  const savings = bank.savings.filter((s) => s.customerId === customerId).reduce((sum, s) => sum + s.principal, 0);
  return Math.round(accounts + savings);
}

function customerCredit(customerId, transfers) {
  const c = getCustomer(customerId);
  if (!c) return null;
  const totalAssets = customerTotalAssets(customerId, transfers);
  const eligible = Number(c.creditScore) > CREDIT_LOAN_MIN_SCORE;
  const maxLoanAmount = eligible ? Math.floor(totalAssets * CREDIT_LOAN_ASSET_RATIO) : 0;
  return {
    creditScore: c.creditScore,
    loanEligible: eligible,
    loanRule: `Được vay khi điểm tín dụng trên ${CREDIT_LOAN_MIN_SCORE}; hạn mức tối đa ${CREDIT_LOAN_ASSET_RATIO * 100}% tổng tài sản.`,
    totalAssets,
    totalAssetsText: formatMoney(totalAssets),
    maxLoanAmount,
    maxLoanAmountText: formatMoney(maxLoanAmount),
  };
}

export function customerProfile(customerId, transfers = []) {
  const c = bank.customers.find((row) => row.id === customerId);
  if (!c) return null;
  const br = publicData.branches.find((b) => b.id === c.branchId);
  return {
    fullName: c.fullName,
    segment: c.segment,
    phone: maskPhone(c.phone),
    email: maskEmail(c.email),
    city: c.city,
    kycStatus: c.kycStatus,
    customerSince: c.customerSince,
    digitalBanking: c.digitalBanking,
    ...customerCredit(customerId, transfers),
    homeBranch: br ? { name: br.name, address: br.address, phone: br.phone } : null,
  };
}

export const customerAccounts = (customerId, transfers = []) =>
  accountsOf(customerId, transfers).map(({ customerId: _c, ...a }) => ({
    ...a,
    balanceText: formatMoney(a.balance, a.currency),
    availableText: formatMoney(a.availableBalance, a.currency),
  }));

export function customerTransactions(
  customerId,
  { account_id, from_date, to_date, keyword, direction, limit } = {},
  transfers = []
) {
  const own = new Set(bank.accounts.filter((a) => a.customerId === customerId).map((a) => a.id));
  if (account_id && !own.has(account_id))
    return { error: 'Không tìm thấy tài khoản này trong danh sách tài khoản của quý khách.' };
  const kw = typeof keyword === 'string' ? keyword.toLowerCase() : '';
  const n = Math.min(Math.max(Number(limit) || 10, 1), 30);
  const rows = [...bank.transactions, ...transfers.map(transferRow)]
    .filter((t) => own.has(t.accountId) && (!account_id || t.accountId === account_id))
    .filter((t) => (!from_date || t.date >= from_date) && (!to_date || t.date <= to_date))
    .filter((t) => !kw || `${t.description} ${t.counterparty}`.toLowerCase().includes(kw))
    .filter((t) => !direction || (direction === 'in' ? t.amount > 0 : t.amount < 0))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id.localeCompare(a.id)));
  const totalIn = rows.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const totalOut = rows.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
  return {
    matched: rows.length,
    showing: Math.min(n, rows.length),
    totals:
      rows.length && rows.every((t) => t.currency === rows[0].currency)
        ? { in: formatMoney(totalIn, rows[0].currency), out: formatMoney(-totalOut, rows[0].currency) }
        : undefined,
    transactions: rows.slice(0, n).map((t) => ({
      date: t.date,
      accountId: t.accountId,
      description: t.description,
      counterparty: t.counterparty,
      channel: t.channel,
      amount: formatMoney(t.amount, t.currency),
      balanceAfter: formatMoney(t.balanceAfter, t.currency),
    })),
  };
}

export const customerCards = (customerId) =>
  bank.cards
    .filter((c) => c.customerId === customerId)
    .map(({ customerId: _c, ...c }) => ({
      ...c,
      ...(c.creditLimit
        ? {
            creditLimitText: formatMoney(c.creditLimit),
            outstandingText: formatMoney(c.outstanding),
            availableLimitText: formatMoney(c.creditLimit - c.outstanding),
            minPaymentText: formatMoney(c.minPayment),
          }
        : {}),
    }));

export const customerLoans = (customerId) =>
  bank.loans
    .filter((l) => l.customerId === customerId)
    .map(({ customerId: _c, ...l }) => ({
      ...l,
      principalText: formatMoney(l.principal),
      outstandingText: formatMoney(l.outstanding),
      nextPaymentText: formatMoney(l.nextPaymentAmount),
      ...(l.overdueAmount ? { overdueText: formatMoney(l.overdueAmount) } : {}),
    }));

export const customerSavings = (customerId) =>
  bank.savings
    .filter((s) => s.customerId === customerId)
    .map(({ customerId: _c, ...s }) => ({
      ...s,
      principalText: formatMoney(s.principal),
      estimatedInterestAtMaturity: formatMoney(((s.principal * s.interestRate) / 100) * (s.termMonths / 12)),
    }));
