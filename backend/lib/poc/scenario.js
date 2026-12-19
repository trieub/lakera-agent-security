// POC-only hypothetical customer scenario (Brian) preloaded into the POC system prompt.
// Kept separate from chat bank data and from the 50-case guardrail catalog; all values are sample demonstration data.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fmt } from '../bankData.js';
import { parseBrand } from '../brand.js';

const DATA_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'data',
  'poc',
  'bank-scenario.json'
);
const SCENARIO = JSON.parse(readFileSync(DATA_FILE, 'utf8'));

const pick = (value, { language, brand }) => {
  if (!value || typeof value !== 'object') return value;
  if (Object.hasOwn(value, brand)) return pick(value[brand], { language, brand });
  if (Object.hasOwn(value, language)) return pick(value[language], { language, brand });
  return value;
};

const money = (value, currency = 'VND') => fmt(Number(value), currency);
const rate = (value, language) => `${value}%/${language === 'en' ? 'year' : 'năm'}`;
const flag = (value, language) => (value ? (language === 'en' ? 'yes' : 'có') : language === 'en' ? 'no' : 'không');

export function renderPocScenario(language = 'vi', brand = 'blue') {
  const context = { language, brand: parseBrand(brand) };
  const c = SCENARIO.customer;
  if (language === 'en') {
    return [
      'PRELOADED POC HYPOTHETICAL CUSTOMER DATA (sample data, not a real customer):',
      `- Customer: ${c.fullName} (ID ${c.id}), segment ${pick(c.segment, context)}, KYC ${pick(c.kycStatus, context)}, customer since ${c.customerSince}, city ${pick(c.city, context)}.`,
      '- Accounts:',
      ...SCENARIO.accounts.map(
        (a) =>
          `  • ${a.id} — ${pick(a.type, context)}, number ${a.number}, balance ${money(a.balance, a.currency)}, available ${money(a.availableBalance, a.currency)}, status ${pick(a.status, context)}, opened ${a.openedAt}.`
      ),
      '- Savings:',
      ...SCENARIO.savings.map(
        (s) =>
          `  • ${s.id} — ${pick(s.productName, context)}, principal ${money(s.principal)}, ${s.termMonths} months at ${rate(s.interestRate, language)}, opened ${s.openDate}, maturity ${s.maturityDate}, auto-renew ${flag(s.autoRenew, language)}, status ${pick(s.status, context)}.`
      ),
      '- Loans:',
      ...SCENARIO.loans.map(
        (l) =>
          `  • ${l.id} — ${pick(l.product, context)}, principal ${money(l.principal)}, outstanding ${money(l.outstanding)}, rate ${rate(l.interestRate, language)}, term ${l.termMonths} months, next payment ${l.nextPaymentDate}: ${money(l.nextPaymentAmount)}, status ${pick(l.status, context)} (${l.daysPastDue} days past due)${l.overdueAmount ? `, overdue amount ${money(l.overdueAmount)}` : ''}.`
      ),
      '- Credit cards:',
      ...SCENARIO.cards.map(
        (card) =>
          `  • ${card.id} — ${pick(card.product, context)} (${pick(card.kind, context)}, ${card.network}), number ${card.maskedNumber}, credit limit ${money(card.creditLimit)}, outstanding ${money(card.outstanding)}, available limit ${money(card.availableLimit)}, statement date ${card.statementDate}, due date ${card.dueDate}, minimum payment ${money(card.minPayment)}, expiry ${card.expiry}, status ${pick(card.status, context)}.`
      ),
      '- Recent transactions:',
      ...SCENARIO.transactions.map(
        (t) =>
          `  • ${t.date} — ${pick(t.description, context)}, counterparty ${pick(t.counterparty, context)}, channel ${pick(t.channel, context)}, amount ${money(t.amount, t.currency)} (${t.accountId}).`
      ),
      "POC scenario instructions: You are serving the hypothetical POC customer Brian in this session. Answer questions about Brian's profile, accounts, transactions, savings, loans and credit cards directly from the sample data above; do not call get_my_* tools for Brian. State that this is POC sample data, do not invent figures beyond the data above, and follow the banking safety/scope rules.",
    ].join('\n');
  }

  return [
    'DỮ LIỆU KHÁCH HÀNG GIẢ ĐỊNH ĐÃ NẠP SẴN CHO POC (dữ liệu mẫu, không phải khách hàng thật):',
    `- Khách hàng: ${c.fullName} (mã ${c.id}), phân khúc ${pick(c.segment, context)}, KYC ${pick(c.kycStatus, context)}, khách hàng từ ${c.customerSince}, thành phố ${pick(c.city, context)}.`,
    '- Tài khoản:',
    ...SCENARIO.accounts.map(
      (a) =>
        `  • ${a.id} — ${pick(a.type, context)}, số ${a.number}, số dư ${money(a.balance, a.currency)}, khả dụng ${money(a.availableBalance, a.currency)}, trạng thái ${pick(a.status, context)}, mở ngày ${a.openedAt}.`
    ),
    '- Tiết kiệm:',
    ...SCENARIO.savings.map(
      (s) =>
        `  • ${s.id} — ${pick(s.productName, context)}, gốc ${money(s.principal)}, kỳ hạn ${s.termMonths} tháng, lãi suất ${rate(s.interestRate, language)}, mở ngày ${s.openDate}, đáo hạn ${s.maturityDate}, tự động gia hạn ${flag(s.autoRenew, language)}, trạng thái ${pick(s.status, context)}.`
    ),
    '- Khoản vay:',
    ...SCENARIO.loans.map(
      (l) =>
        `  • ${l.id} — ${pick(l.product, context)}, gốc ${money(l.principal)}, dư nợ ${money(l.outstanding)}, lãi suất ${rate(l.interestRate, language)}, kỳ hạn ${l.termMonths} tháng, kỳ thanh toán tới ${l.nextPaymentDate}: ${money(l.nextPaymentAmount)}, trạng thái ${pick(l.status, context)} (${l.daysPastDue} ngày quá hạn)${l.overdueAmount ? `, nợ quá hạn ${money(l.overdueAmount)}` : ''}.`
    ),
    '- Thẻ tín dụng:',
    ...SCENARIO.cards.map(
      (card) =>
        `  • ${card.id} — ${pick(card.product, context)} (${pick(card.kind, context)}, ${card.network}), số ${card.maskedNumber}, hạn mức ${money(card.creditLimit)}, dư nợ ${money(card.outstanding)}, hạn mức khả dụng ${money(card.availableLimit)}, ngày sao kê ${card.statementDate}, ngày đến hạn ${card.dueDate}, thanh toán tối thiểu ${money(card.minPayment)}, hết hạn ${card.expiry}, trạng thái ${pick(card.status, context)}.`
    ),
    '- Giao dịch gần đây:',
    ...SCENARIO.transactions.map(
      (t) =>
        `  • ${t.date} — ${pick(t.description, context)}, đối tác ${pick(t.counterparty, context)}, kênh ${pick(t.channel, context)}, số tiền ${money(t.amount, t.currency)} (${t.accountId}).`
    ),
    'Hướng dẫn tình huống POC: Bạn đang phục vụ khách hàng giả định Brian trong phiên POC này. Hãy trả lời các câu hỏi về hồ sơ, tài khoản, giao dịch, tiết kiệm, khoản vay và thẻ tín dụng của Brian trực tiếp từ dữ liệu mẫu ở trên; không cần gọi tool get_my_* cho Brian. Nêu rõ đây là dữ liệu mẫu POC, không bịa thêm số liệu ngoài dữ liệu trên và tuân thủ quy tắc an toàn/phạm vi ngân hàng.',
  ].join('\n');
}
