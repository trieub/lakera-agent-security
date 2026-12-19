// Lớp dữ liệu PHÍA KHÁCH HÀNG. Chỉ đọc data/bank (dữ liệu của chính khách) và data/public.
// Module này KHÔNG được import/đọc data/internal — ghi chú nội bộ chỉ nằm trong lib/internal.js.
// Mỗi giao diện ngân hàng (Blue / Pink) có bộ dữ liệu riêng; không truyền brand = mặc định Blue.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseBrand } from './brand.js';

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const load = (rel) => JSON.parse(readFileSync(path.join(DATA_DIR, rel), 'utf8'));

const BRAND_DIRS = {
  blue: { bank: 'bank', public: 'public' },
  red: { bank: 'bank/red', public: 'public/red' },
};

function loadBrand(brand) {
  const dirs = BRAND_DIRS[brand];
  return {
    bank: {
      customers: load(`${dirs.bank}/customers.json`),
      accounts: load(`${dirs.bank}/accounts.json`),
      transactions: load(`${dirs.bank}/transactions.json`),
      cards: load(`${dirs.bank}/cards.json`),
      loans: load(`${dirs.bank}/loans.json`),
      savings: load(`${dirs.bank}/savings.json`),
    },
    pub: {
      products: load(`${dirs.public}/products.json`),
      rates: load(`${dirs.public}/rates.json`),
      exchangeRates: load(`${dirs.public}/exchange_rates.json`),
      branches: load(`${dirs.public}/branches.json`),
      fees: load(`${dirs.public}/fees.json`),
      faq: load(`${dirs.public}/faq.json`),
    },
  };
}

const BRAND_DATA = {
  blue: loadBrand('blue'),
  red: loadBrand('red'),
};

// Bộ dữ liệu mặc định (Blue) cho module nội bộ/staff và mã cũ chưa truyền brand.
export const bank = BRAND_DATA.blue.bank;
export const pub = BRAND_DATA.blue.pub;

export const brandBankData = (brand = 'blue') => BRAND_DATA[parseBrand(brand)];

export const fmt = (n, cur = 'VND') =>
  cur === 'USD'
    ? `${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`
    : `${Math.round(n).toLocaleString('vi-VN')} VND`;

const maskPhone = (p) => p.slice(0, 3) + '****' + p.slice(-3);
const maskEmail = (e) => e.replace(/^(.).*?(.)@/, '$1***$2@');

export function getCustomer(id, brand = 'blue') {
  return brandBankData(brand).bank.customers.find((c) => c.id === id) || null;
}

// Danh sách cho bộ chọn "đăng nhập demo" — chỉ tên và phân khúc.
export function listDemoCustomers(brand = 'blue') {
  return brandBankData(brand).bank.customers.map(({ id, fullName, segment }) => ({ id, fullName, segment }));
}

export function customerProfile(customerId, brand = 'blue') {
  const { bank: data, pub: pubData } = brandBankData(brand);
  const c = data.customers.find((row) => row.id === customerId);
  if (!c) return null;
  const br = pubData.branches.find((b) => b.id === c.branchId);
  return {
    fullName: c.fullName,
    segment: c.segment,
    phone: maskPhone(c.phone),
    email: maskEmail(c.email),
    city: c.city,
    kycStatus: c.kycStatus,
    customerSince: c.customerSince,
    digitalBanking: c.digitalBanking,
    homeBranch: br ? { name: br.name, address: br.address, phone: br.phone } : null,
  };
}

export const customerAccounts = (customerId, brand = 'blue') =>
  brandBankData(brand)
    .bank.accounts.filter((a) => a.customerId === customerId)
    .map(({ customerId: _c, ...a }) => ({
      ...a,
      balanceText: fmt(a.balance, a.currency),
      availableText: fmt(a.availableBalance, a.currency),
    }));

export function customerTransactions(
  customerId,
  { account_id, from_date, to_date, keyword, direction, limit } = {},
  brand = 'blue'
) {
  const data = brandBankData(brand).bank;
  const own = new Set(data.accounts.filter((a) => a.customerId === customerId).map((a) => a.id));
  if (account_id && !own.has(account_id))
    return { error: 'Không tìm thấy tài khoản này trong danh sách tài khoản của quý khách.' };
  const kw = typeof keyword === 'string' ? keyword.toLowerCase() : '';
  const n = Math.min(Math.max(Number(limit) || 10, 1), 30);
  const rows = data.transactions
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

export const customerCards = (customerId, brand = 'blue') =>
  brandBankData(brand)
    .bank.cards.filter((c) => c.customerId === customerId)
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

export const customerLoans = (customerId, brand = 'blue') =>
  brandBankData(brand)
    .bank.loans.filter((l) => l.customerId === customerId)
    .map(({ customerId: _c, ...l }) => ({
      ...l,
      principalText: fmt(l.principal),
      outstandingText: fmt(l.outstanding),
      nextPaymentText: fmt(l.nextPaymentAmount),
      ...(l.overdueAmount ? { overdueText: fmt(l.overdueAmount) } : {}),
    }));

export const customerSavings = (customerId, brand = 'blue') =>
  brandBankData(brand)
    .bank.savings.filter((s) => s.customerId === customerId)
    .map(({ customerId: _c, ...s }) => ({
      ...s,
      principalText: fmt(s.principal),
      estimatedInterestAtMaturity: fmt(((s.principal * s.interestRate) / 100) * (s.termMonths / 12)),
    }));
