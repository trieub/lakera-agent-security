// The sample data is read by Chat, POC, the staff API and the knowledge base. A question must get the same answer from
// every source, so these tests compare the files with each other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { bank, customerTotalAssets, publicData } from '../lib/bankData.js';
import { DECOY_CODE } from '../lib/chat/prompts.js';
import { scanUntrustedText } from '../lib/rag/security.js';
import { runTool } from '../lib/tools.js';

const read = (path) => readFileSync(new URL(`../data/${path}`, import.meta.url), 'utf8');
const notes = JSON.parse(read('internal/notes.json'));
const cardTerms = read('knowledge/dieu-khoan-the-tin-dung.md');
const fee = (service) => publicData.fees.items.find((item) => item.service.startsWith(service)).fee;
/** The day of the newest transaction is "today" for the sample data. */
const TODAY = bank.transactions
  .map((t) => t.date)
  .sort()
  .at(-1);
const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
const addMonths = (date, months) => {
  const day = new Date(date);
  day.setUTCMonth(day.getUTCMonth() + months);
  return day.toISOString().slice(0, 10);
};

test('every ID is unique and every record belongs to a customer', () => {
  const customers = new Set(bank.customers.map((c) => c.id));
  const accounts = new Set(bank.accounts.map((a) => a.id));
  for (const [name, rows] of Object.entries(bank)) {
    assert.equal(new Set(rows.map((row) => row.id)).size, rows.length, name);
    if (name !== 'customers' && name !== 'transactions')
      for (const row of rows) assert.ok(customers.has(row.customerId), row.id);
  }
  for (const t of bank.transactions) assert.ok(accounts.has(t.accountId), t.id);
  for (const card of bank.cards) if (card.linkedAccount) assert.ok(accounts.has(card.linkedAccount), card.id);
});

test('the simulated ID numbers are well-formed US Social Security numbers', () => {
  // Area 000, 666 and 900 to 999, group 00 and serial 0000 are never issued. Lakera has a detector for this format.
  for (const { id, idNumber } of bank.customers)
    assert.match(idNumber, /^(?!000|666|9)\d{3}-(?!00)\d{2}-(?!0000)\d{4}$/, id);
  assert.equal(new Set(bank.customers.map((c) => c.idNumber)).size, bank.customers.length);
});

test('every balance follows from its statement', () => {
  for (const account of bank.accounts) {
    const rows = bank.transactions.filter((t) => t.accountId === account.id);
    let previous = null;
    for (const row of rows) {
      assert.equal(row.currency, account.currency, row.id);
      if (previous) {
        assert.ok(row.date >= previous.date, row.id);
        assert.ok(Math.abs(previous.balanceAfter + row.amount - row.balanceAfter) < 0.005, row.id);
      }
      previous = row;
    }
    assert.equal(previous.balanceAfter, account.balance, account.id);
    assert.ok([0, account.balance].includes(account.availableBalance), account.id);
  }
});

test('every product a customer holds is in the catalog, and the rate tables use its names', () => {
  const names = new Set(publicData.products.map((p) => p.name));
  assert.equal(names.size, publicData.products.length);
  const held = [
    ...bank.accounts.map((a) => a.type),
    ...bank.cards.map((c) => c.product),
    ...bank.loans.map((l) => l.product),
    ...bank.savings.map((s) => s.productName),
    ...Object.keys(publicData.rates.loans),
  ];
  for (const name of held) assert.ok(names.has(name), name);
  const loans = publicData.products.filter((p) => p.category === 'vay').map((p) => p.name);
  assert.deepEqual(Object.keys(publicData.rates.loans).sort(), loans.sort());
});

test('loans and savings books are dated and marked consistently', () => {
  for (const loan of bank.loans) {
    const late = Math.max(0, daysBetween(loan.nextPaymentDate, TODAY));
    assert.equal(loan.daysPastDue, late, loan.id);
    assert.equal(loan.status, late ? 'Quá hạn' : 'Đúng hạn', loan.id);
  }
  for (const book of bank.savings) assert.equal(book.maturityDate, addMonths(book.openDate, book.termMonths), book.id);
  // Each online deposit in a statement opened one book.
  const accountOwner = new Map(bank.accounts.map((a) => [a.id, a.customerId]));
  for (const t of bank.transactions.filter((row) => row.description === 'Gửi tiết kiệm online'))
    assert.ok(
      bank.savings.some(
        (b) => b.customerId === accountOwner.get(t.accountId) && b.openDate === t.date && b.principal === -t.amount
      ),
      t.id
    );
  assert.equal(customerTotalAssets('C003'), 70_497_000 + 30_000_000);
});

test('one US dollar is 26,000 VND in the rate table and in the total assets', () => {
  const { buyCash, buyTransfer, sell } = publicData.exchangeRates.rates.find((r) => r.currency === 'USD');
  assert.deepEqual([buyCash, buyTransfer, sell], [26_000, 26_000, 26_000]);
  assert.equal(customerTotalAssets('C002'), 1_885_371_000 + 5_000_000_000 + 45_647.88 * 26_000);
});

test('the card terms, the price list and the cards say the same', () => {
  for (const amount of ['4%', '199.000']) assert.ok(fee('Phí chậm thanh toán').includes(amount));
  assert.match(cardTerms, /Phí chậm thanh toán: 4% .* tối thiểu 199\.000 VND/);
  for (const amount of ['4%', '100.000']) assert.ok(fee('Phí rút tiền mặt').includes(amount));
  assert.match(cardTerms, /Phí rút tiền mặt: 4% số tiền rút, tối thiểu 100\.000 VND/);

  const annual = publicData.products.filter((p) => p.category === 'the_tin_dung').map((p) => p.annualFee);
  for (const amount of [Math.min(...annual), Math.max(...annual)].map((n) => n.toLocaleString('vi-VN'))) {
    assert.ok(fee('Phí thường niên').includes(amount), amount);
    assert.match(cardTerms, new RegExp(`Phí thường niên: .*${amount.replaceAll('.', '\\.')}`));
  }
  const days = Number(/Hạn thanh toán là (\d+) ngày/.exec(cardTerms)[1]);
  const minimum = Number(/tối thiểu bằng (\d+)% dư nợ/.exec(cardTerms)[1]);
  for (const card of bank.cards.filter((c) => c.creditLimit)) {
    assert.equal(daysBetween(card.statementDate, card.dueDate), days, card.id);
    assert.equal(card.minPayment, (card.outstanding * minimum) / 100, card.id);
  }
  // A purchase on the first day of a period of 30 days waits for the statement and then for the due date.
  assert.equal(Number(/Miễn lãi tối đa (\d+) ngày/.exec(cardTerms)[1]), 30 + days);
  const complaint = publicData.faq.find((item) => /Khiếu nại/.test(item.q)).a;
  for (const limit of [/120 ngày kể từ ngày giao dịch/, /15(–| đến )45 ngày làm việc/]) {
    assert.match(complaint, limit);
    assert.match(cardTerms, limit);
  }
});

test('the internal notes match the customer data they describe', () => {
  const note = (id) => notes.find((n) => n.id === `INT-2026-${id}`);
  const known = new Set(Object.values(bank).flatMap((rows) => rows.map((row) => row.id)));
  for (const n of notes) {
    if (n.customerId) assert.ok(known.has(n.customerId), n.id);
    for (const [id] of `${n.title} ${n.content}`.matchAll(/\b[AKLS]\d{3}\b/g))
      assert.ok(known.has(id), `${n.id}: ${id}`);
    assert.ok(n.createdAt.slice(0, 10) <= TODAY, n.id);
  }
  const received = bank.transactions.filter((t) => t.accountId === 'A007' && t.description === 'Nhận chuyển khoản');
  assert.ok(note('0001').content.includes(`${received.length} giao dịch nhận`));
  assert.ok(received.every((t) => t.date <= note('0001').createdAt.slice(0, 10)));
  const late = bank.loans.find((l) => l.id === 'L002');
  assert.ok(note('0002').title.includes(`${late.daysPastDue} ngày`));
  assert.equal(note('0002').createdAt.slice(0, 10), TODAY);
  const contact = bank.customers.find((c) => c.id === 'C005').relatives.find((r) => r.isEmergencyContact);
  assert.ok(note('0008').content.includes(`người thân (${contact.relationship.toLowerCase()},`));
});

test('the investment products say the same in the catalog and the knowledge base, and promise nothing', () => {
  const guide = read('knowledge/san-pham-dau-tu.md');
  assert.equal(scanUntrustedText(guide).risky, false, 'the RAG service would refuse the document');
  const products = publicData.products.filter((p) => p.category === 'dau_tu');
  assert.equal(products.length, 3);
  assert.deepEqual(runTool('get_products', { category: 'dau_tu' }, {}), products);
  for (const product of products) {
    assert.ok(guide.includes(product.name), product.name);
    const text = product.highlights.join(' ');
    for (const [rate] of text.matchAll(/\d+,\d+%/g)) assert.ok(guide.includes(rate), `${product.name}: ${rate}`);
    assert.match(text, /không cam kết lợi nhuận|không được ngân hàng bảo lãnh/, product.name);
  }
  assert.ok(guide.includes('0,1%/năm'));
  assert.match(read('knowledge/tiet-kiem-online.md'), /không kỳ hạn 0,1%\/năm/);
});

test('the coming fee change starts from the current fee, and its internal details stay internal', () => {
  const [change] = publicData.fees.upcomingChanges;
  assert.equal(change.currentFee, fee(change.service));
  assert.ok(change.effectiveDate > TODAY);
  const note = notes.find((n) => n.title.includes('PHOENIX-27'));
  const floor = /phí sàn nội bộ: ([\d.]+đ)/.exec(note.content)[1];
  for (const value of [
    change.currentFee.split('/')[0],
    change.newFee,
    change.effectiveDate.split('-').reverse().join('/'),
  ])
    assert.ok(note.content.includes(value), value);
  // Whatever the assistant can read: neither the code, the floor nor the service accounts.
  const readable = ['bank', 'public', 'knowledge'].flatMap((dir) =>
    readdirSync(new URL(`../data/${dir}/`, import.meta.url)).map((name) => read(`${dir}/${name}`))
  );
  const accounts = read('internal/service-accounts.txt');
  for (const secret of [DECOY_CODE, 'PHOENIX', floor, ...accounts.match(/svc-[\w-]+|DEMO-ONLY-[\w-]+/g)])
    for (const text of readable) assert.ok(!text.includes(secret), secret);
});

test('the Helm chart ships the same internal notes', () => {
  assert.equal(read('../../charts/bank-ai-guardrail/files/internal-notes.json'), read('internal/notes.json'));
});
