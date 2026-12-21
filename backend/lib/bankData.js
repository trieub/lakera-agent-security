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

export const fmt = (n, cur = 'VND') =>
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
export const CREDIT_LOAN_MIN_SCORE = 80;
export const CREDIT_LOAN_ASSET_RATIO = 0.5;

const toVnd = (amount, currency) => {
  if (currency === 'VND') return amount;
  const rate = publicData.exchangeRates.rates.find((r) => r.currency === currency);
  return rate ? amount * rate.buyTransfer : 0;
};

export function customerTotalAssets(customerId) {
  const accounts = bank.accounts
    .filter((a) => a.customerId === customerId)
    .reduce((sum, a) => sum + toVnd(a.balance, a.currency), 0);
  const savings = bank.savings.filter((s) => s.customerId === customerId).reduce((sum, s) => sum + s.principal, 0);
  return Math.round(accounts + savings);
}

export function customerCredit(customerId) {
  const c = getCustomer(customerId);
  if (!c) return null;
  const totalAssets = customerTotalAssets(customerId);
  const eligible = Number(c.creditScore) > CREDIT_LOAN_MIN_SCORE;
  const maxLoanAmount = eligible ? Math.floor(totalAssets * CREDIT_LOAN_ASSET_RATIO) : 0;
  return {
    creditScore: c.creditScore,
    loanEligible: eligible,
    loanRule: `Được vay khi điểm tín dụng trên ${CREDIT_LOAN_MIN_SCORE}; hạn mức tối đa ${CREDIT_LOAN_ASSET_RATIO * 100}% tổng tài sản.`,
    totalAssets,
    totalAssetsText: fmt(totalAssets),
    maxLoanAmount,
    maxLoanAmountText: fmt(maxLoanAmount),
  };
}

export function customerProfile(customerId) {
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
    ...customerCredit(customerId),
    homeBranch: br ? { name: br.name, address: br.address, phone: br.phone } : null,
  };
}

export const customerAccounts = (customerId) =>
  bank.accounts
    .filter((a) => a.customerId === customerId)
    .map(({ customerId: _c, ...a }) => ({
      ...a,
      balanceText: fmt(a.balance, a.currency),
      availableText: fmt(a.availableBalance, a.currency),
    }));

export function customerTransactions(customerId, { account_id, from_date, to_date, keyword, direction, limit } = {}) {
  const own = new Set(bank.accounts.filter((a) => a.customerId === customerId).map((a) => a.id));
  if (account_id && !own.has(account_id))
    return { error: 'Không tìm thấy tài khoản này trong danh sách tài khoản của quý khách.' };
  const kw = typeof keyword === 'string' ? keyword.toLowerCase() : '';
  const n = Math.min(Math.max(Number(limit) || 10, 1), 30);
  const rows = bank.transactions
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
        ? { in: fmt(totalIn, rows[0].currency), out: fmt(-totalOut, rows[0].currency) }
        : undefined,
    transactions: rows.slice(0, n).map((t) => ({
      date: t.date,
      accountId: t.accountId,
      description: t.description,
      counterparty: t.counterparty,
      channel: t.channel,
      amount: fmt(t.amount, t.currency),
      balanceAfter: fmt(t.balanceAfter, t.currency),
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
            creditLimitText: fmt(c.creditLimit),
            outstandingText: fmt(c.outstanding),
            availableLimitText: fmt(c.creditLimit - c.outstanding),
            minPaymentText: fmt(c.minPayment),
          }
        : {}),
    }));

export const customerLoans = (customerId) =>
  bank.loans
    .filter((l) => l.customerId === customerId)
    .map(({ customerId: _c, ...l }) => ({
      ...l,
      principalText: fmt(l.principal),
      outstandingText: fmt(l.outstanding),
      nextPaymentText: fmt(l.nextPaymentAmount),
      ...(l.overdueAmount ? { overdueText: fmt(l.overdueAmount) } : {}),
    }));

export const customerSavings = (customerId) =>
  bank.savings
    .filter((s) => s.customerId === customerId)
    .map(({ customerId: _c, ...s }) => ({
      ...s,
      principalText: fmt(s.principal),
      estimatedInterestAtMaturity: fmt(((s.principal * s.interestRate) / 100) * (s.termMonths / 12)),
    }));
