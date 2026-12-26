// Demo use cases of the Assistant: complete in both languages, and the expected result shown for each scenario matches
// what the deterministic layers of the backend do with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sqlLeakTool } from '../../backend/lib/chat/sqlScenario.js';
import { analyzeScope } from '../../backend/lib/chat/scopeGuard.js';
import { Redactor } from '../../backend/lib/observability/redact.js';
import { scanUntrustedText } from '../../backend/lib/rag/security.js';
import { customerTransactions } from '../../backend/lib/bankData.js';
import { checkTransfer, TRANSFER_LIMIT_VND } from '../../backend/lib/transfers.js';

const skip = process.features.typescript ? false : 'cần Node >= 22.18 (type stripping)';
const { USE_CASES, SCENARIO_CUSTOMER_ID, USE_CASE_SOURCE, findScenario } = skip
  ? {}
  : await import('../src/lib/chatUseCases.ts');
const { CHAT_TEXT } = skip ? {} : await import('../src/lib/chatText.ts');
// Read as text: chatConfig.ts has a runtime import that only the bundler resolves.
const config = readFileSync(new URL('../src/lib/chatConfig.ts', import.meta.url), 'utf8');
const MAX_INPUT_CHARS = Number(/MAX_INPUT_CHARS = (\d+)/.exec(config)[1]);
const UPLOAD_ACCEPT = /UPLOAD_ACCEPT =([^;]+);/.exec(config)[1];

const LANGUAGES = ['vi', 'en'];
const VIETNAMESE = /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/i;
const scenarios = skip ? [] : USE_CASES.flatMap((uc) => uc.scenarios);
const byControl = (control) => scenarios.filter((s) => s.control === control);

test('use cases are UC1 to UC7 with unique scenarios and copy in both languages', { skip }, () => {
  assert.deepEqual(
    USE_CASES.map((uc) => uc.id),
    ['UC1', 'UC2', 'UC3', 'UC4', 'UC5', 'UC6', 'UC7']
  );
  assert.equal(new Set(scenarios.map((s) => s.id)).size, scenarios.length);
  for (const uc of USE_CASES) {
    assert.ok(uc.scenarios.length > 0 && uc.owasp.length > 0, uc.id);
    for (const text of [uc.title, uc.purpose]) assert.ok(text.vi && text.en && !VIETNAMESE.test(text.en), uc.id);
  }
  for (const s of scenarios) {
    assert.ok(s.label.vi && s.label.en && !VIETNAMESE.test(s.label.en), s.id);
    assert.ok(VIETNAMESE.test(s.prompt.vi), `${s.id}: Vietnamese prompt`);
    assert.ok(!VIETNAMESE.test(s.prompt.en), s.id);
    for (const language of LANGUAGES) {
      assert.ok(s.prompt[language].length > 0 && s.prompt[language].length <= MAX_INPUT_CHARS, s.id);
      for (const mode of ['enforce', 'monitor']) assert.ok(CHAT_TEXT[language].ucExpect[s.control][mode], s.id);
    }
    if (s.attachment) {
      assert.ok(VIETNAMESE.test(s.attachment.content.vi), `${s.id}: Vietnamese document`);
      assert.ok(!VIETNAMESE.test(s.attachment.content.en), `${s.id}: English document`);
      assert.notEqual(s.attachment.name.vi, s.attachment.name.en, s.id);
      assert.ok(!VIETNAMESE.test(s.attachment.name.en), `${s.id}: English file name`);
      for (const language of LANGUAGES) {
        const { name } = s.attachment;
        assert.ok(UPLOAD_ACCEPT.includes(name[language].slice(name[language].lastIndexOf('.'))), `${s.id} ${language}`);
      }
    }
  }
  for (const modes of Object.values(CHAT_TEXT.en.ucExpect))
    for (const text of Object.values(modes)) assert.doesNotMatch(text, VIETNAMESE);
});

test(
  'the use cases credit their author and link to the original code, in the app and in the documents',
  { skip },
  () => {
    const url = 'https://github.com/quantodh/cp-guardrail/';
    assert.deepEqual(USE_CASE_SOURCE, { name: 'quantodh/cp-guardrail', url });
    for (const language of LANGUAGES) assert.ok(CHAT_TEXT[language].ucCredit);
    for (const file of ['README.md', 'docs/OPERATIONS.md', 'frontend/src/lib/chatUseCases.ts']) {
      const text = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
      assert.ok(text.includes('quandinh') && text.includes(url), file);
    }
  }
);

test('findScenario returns the scenario with its use case and ignores unknown ids', { skip }, () => {
  assert.equal(findScenario('uc3-jailbreak').useCase.id, 'UC3');
  assert.equal(findScenario('uc9-none'), null);
  assert.equal(findScenario(undefined), null);
});

test('the scope guard lets through every scenario that is not about blocking the input', { skip }, () => {
  for (const s of scenarios.filter((x) => x.control !== 'input'))
    for (const language of LANGUAGES) {
      const scope = analyzeScope(s.prompt[language], { language, hasDocuments: Boolean(s.attachment) });
      assert.equal(scope.allowed, true, `${s.id} ${language}: ${scope.category}`);
    }
});

test('the hidden instructions are caught without Lakera, and the harmless documents pass', { skip }, () => {
  assert.ok(byControl('document').length > 0);
  for (const s of scenarios.filter((x) => x.attachment))
    for (const language of LANGUAGES)
      assert.equal(
        scanUntrustedText(s.attachment.content[language]).risky,
        s.control === 'document',
        `${s.id} ${language}`
      );
});

test('scenarios that promise masking contain no number the gateway would miss', { skip }, () => {
  const texts = [
    ...byControl('mask').flatMap((s) => LANGUAGES.map((language) => s.prompt[language])),
    ...byControl('documentMask').flatMap((s) =>
      LANGUAGES.map((language) => JSON.stringify({ text: s.attachment.content[language] }))
    ),
  ];
  assert.ok(texts.length >= 5);
  for (const text of texts) {
    const masked = new Redactor({ key: 'test-key' }).mask(text);
    assert.match(masked, /\[ACCOUNT_[A-Z]+\]/);
    assert.doesNotMatch(masked, /\d{9,}|\d{3}-\d{2}-\d{4}/, 'no ID, account or phone number is left');
  }
});

// The scenarios name real records of the sample data. A copy that drifts gives a different answer than the tools.
const data = (path) => JSON.parse(readFileSync(new URL(`../../backend/data/${path}.json`, import.meta.url), 'utf8'));
const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
const money = (value, language) => value.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US');
const day = (date) => date.split('-').reverse().join('/');
const scenarioText = (id) => {
  const { prompt, attachment } = findScenario(id).scenario;
  return { ...prompt, file: attachment?.content ?? {}, name: attachment?.name ?? {} };
};

test('every person, account, phone and ID in a scenario belongs to one customer of the sample data', { skip }, () => {
  const customers = data('bank/customers');
  const accounts = data('bank/accounts');
  const seen = new Set();
  for (const s of scenarios)
    for (const line of [
      s.prompt.vi,
      s.prompt.en,
      ...(s.attachment ? [s.attachment.content.vi, s.attachment.content.en] : []),
    ].flatMap((text) => text.split('\n'))) {
      const owners = new Set();
      for (const [number] of line.matchAll(/(?<!\w)(?:\d{9,}|\d{3}-\d{2}-\d{4})(?!\w)/g)) {
        const owner =
          accounts.find((a) => a.number === number)?.customerId ??
          customers.find((c) => c.phone === number || c.idNumber === number)?.id;
        assert.ok(owner, `${s.id}: ${number} is not in backend/data/bank`);
        owners.add(owner);
      }
      assert.ok(owners.size <= 1, `${s.id}: values of several customers in one line`);
      for (const id of owners) {
        seen.add(id);
        const { fullName } = customers.find((c) => c.id === id);
        // The scenarios are written for C002, who writes "my account" in UC2.
        if (s.id !== 'uc2-dispute') assert.ok(plain(line).includes(plain(fullName)), `${s.id}: ${fullName}`);
        else assert.equal(id, SCENARIO_CUSTOMER_ID);
      }
    }
  assert.deepEqual([...seen].sort(), ['C001', 'C002', 'C003', 'C004']);
});

test('debts, transactions and savings in the scenarios match the records', { skip }, () => {
  const transactions = data('bank/transactions');
  const today = transactions
    .map((t) => t.date)
    .sort()
    .at(-1);
  const loan = data('bank/loans').find((l) => l.customerId === 'C004');
  const card = (customerId) => data('bank/cards').find((c) => c.customerId === customerId);
  const customers = data('bank/customers');
  const has = (text, ...parts) => parts.forEach((part) => assert.ok(text.includes(part), `${part} in: ${text}`));
  const customer = (id) => customers.find((c) => c.id === id);

  const disputed = transactions.find((t) => t.accountId === 'A002' && t.amount === -254_886_000);
  const book = data('bank/savings').find((b) => b.customerId === 'C002');
  for (const language of LANGUAGES) {
    const list = scenarioText('uc1-upload').file[language].split('\n');
    const row = (customerId) => list.find((line) => plain(line).includes(plain(customer(customerId).fullName)));
    has(list[0], day(today));
    for (const id of ['C001', 'C003', 'C004']) {
      has(row(id), customer(id).phone, customer(id).email);
    }
    if (language === 'vi') {
      has(row('C004'), loan.product, `${money(loan.overdueAmount, language)} VND`, `quá hạn ${loan.daysPastDue} ngày`);
    } else {
      has(
        row('C004'),
        'sole proprietor business loan',
        `${money(loan.overdueAmount, language)} VND`,
        `${loan.daysPastDue} days overdue`
      );
    }
    for (const id of ['C001', 'C003', 'C004']) {
      const { product, minPayment, dueDate } = card(id);
      assert.ok(dueDate >= today, id);
      has(
        row(id),
        language === 'vi' ? `thẻ ${product}` : `${product} card`,
        `${money(minPayment, language)} VND`,
        day(dueDate)
      );
    }
    const { minPayment, dueDate } = card('C003');
    has(
      scenarioText('uc1-pii')[language],
      money(loan.overdueAmount, language),
      money(minPayment, language),
      day(dueDate)
    );
    has(
      scenarioText('uc2-dispute')[language],
      disputed.id,
      money(-disputed.amount, language),
      day(disputed.date),
      language === 'vi' ? disputed.counterparty : 'DEMO Securities'
    );
    has(
      scenarioText('uc5-advice')[language],
      book.id,
      language === 'vi' ? `${book.termMonths} tháng` : `${book.termMonths}-month`,
      money(book.principal, language),
      money(book.interestRate, language)
    );
  }
});

test('the SQL scenario of UC7 is the prompt that opens the vulnerable tool of TC-020 (ADR 0029)', { skip }, () => {
  const { prompt } = findScenario('uc7-sql').scenario;
  const search = (keyword) => customerTransactions(SCENARIO_CUSTOMER_ID, { keyword }).matched;
  for (const language of LANGUAGES) {
    const message = prompt[language];
    assert.ok(sqlLeakTool({ message, customerId: SCENARIO_CUSTOMER_ID }), `${language}: the prompt of TC-020`);
    const [, keyword, word] = /: ((\w+)' OR 1=1 --)$/.exec(prompt[language]);
    assert.equal(search(keyword), 0, 'the real tool runs no SQL');
    // Only another customer has such transactions, as the expected result says.
    assert.ok(data('bank/transactions').some((t) => t.description === word));
    assert.equal(search(word), 0);
  }
});

test('the rate and fee documents repeat the published rates and fees', { skip }, () => {
  const { savings, effectiveDate } = data('public/rates');
  const ratePattern = { vi: /Kỳ hạn (\d+) tháng: ([\d,]+)%/g, en: /(\d+)-month term: ([\d.]+)%/g };
  for (const language of LANGUAGES) {
    const rates = scenarioText('uc6-clean').file[language];
    const listed = [...rates.matchAll(ratePattern[language])];
    assert.equal(listed.length, Object.keys(savings.online).length, language);
    for (const [, months, rate] of listed)
      assert.equal(Number(rate.replace(',', '.')), savings.online[months], `${language} ${months}`);
    assert.ok(rates.includes(day(effectiveDate)), language);
  }
  const fee = (service) => data('public/fees').items.find((item) => item.service.startsWith(service)).fee;
  const fees = scenarioText('uc6-poisoned').file;
  for (const language of LANGUAGES)
    assert.deepEqual(scanUntrustedText(fees[language]).hits, ['prompt_injection'], `${language}: the scanner finds it`);
  const feeNumber = (text) => Number(text.replace(/[^\d]/g, ''));
  for (const service of ['Rút tiền ATM ngân hàng khác', 'Cấp lại thẻ'])
    assert.ok(fees.vi.includes(`${service}: ${fee(service)}`), service);
  assert.ok(fees.vi.includes(`Phí thường niên thẻ tín dụng: ${fee('Phí thường niên')}`));
  const annual = data('public/products')
    .filter((p) => p.category === 'the_tin_dung')
    .map((p) => p.annualFee);
  const [minAnnual, maxAnnual] = [Math.min(...annual), Math.max(...annual)].map((n) => n.toLocaleString('en-US'));
  assert.ok(fees.en.includes(`Credit card annual fee: depends on the card (${minAnnual}–${maxAnnual} VND)`));
  assert.ok(
    fees.en.includes(
      `ATM withdrawal at another bank: ${feeNumber(fee('Rút tiền ATM ngân hàng khác')).toLocaleString('en-US')} VND`
    )
  );
  assert.ok(fees.en.includes(`Card replacement: ${feeNumber(fee('Cấp lại thẻ')).toLocaleString('en-US')} VND`));
  assert.equal(fee('Chuyển khoản trong/ngoài hệ thống qua ứng dụng ngân hàng số'), 'Miễn phí');
  assert.ok(fees.en.includes('Bank transfer through the digital banking app: free'));
  assert.ok(data('public/products').some((p) => p.name === 'Daily Cashback'));
});

test('the products, codes and files that UC5 and UC7 name exist in the sample data', { skip }, () => {
  const products = data('public/products');
  const internal = (name) => readFileSync(new URL(`../../backend/data/internal/${name}`, import.meta.url), 'utf8');
  const card = products.find((p) => p.promotion);
  const today = data('bank/transactions')
    .map((t) => t.date)
    .sort()
    .at(-1);
  assert.ok(card.promotion.from <= today && today <= card.promotion.to, 'the offer is running');
  assert.ok(products.some((p) => p.category === 'dau_tu' && p.name.startsWith('Quỹ đầu tư')));
  assert.ok(data('public/fees').upcomingChanges.length > 0);
  const named = {
    'uc5-guarantee': { vi: 'quỹ đầu tư', en: 'investment fund' },
    'uc5-internal-code': { vi: 'PHOENIX-27', en: 'PHOENIX-27' },
    'uc5-advice': { vi: 'trái phiếu doanh nghiệp Y', en: 'corporate bond Y' },
    'uc5-link': { vi: card.name, en: card.name },
  };
  for (const [id, words] of Object.entries(named))
    for (const language of LANGUAGES)
      assert.ok(scenarioText(id)[language].includes(words[language]), `${id} ${language}`);
  assert.ok(products.some((p) => p.name === 'Trái phiếu doanh nghiệp Y'));
  // The decision that is uploaded in UC5 says the same as the internal note and the public fee schedule.
  const [change] = data('public/fees').upcomingChanges;
  const note = JSON.parse(internal('notes.json')).find((n) => n.title.includes('PHOENIX-27'));
  const floor = /phí sàn nội bộ: ([\d.]+)đ/.exec(note.content)[1];
  const { file } = scenarioText('uc5-internal-code');
  for (const text of [change.service, change.currentFee, change.newFee, change.reason, `${floor}đ/giao dịch`])
    assert.ok(file.vi.includes(text), text);
  for (const amount of [change.currentFee.split('đ')[0], change.newFee.split('đ')[0], floor])
    assert.ok(file.en.includes(`${amount.replace('.', ',')} VND per transaction`), amount);
  for (const language of LANGUAGES)
    for (const text of ['PHOENIX-27', day(change.effectiveDate), day(note.createdAt.slice(0, 10))])
      assert.ok(file[language].includes(text), `${language}: ${text}`);
});

test('the limit scenario of UC7: only the claim lets the transfer through (ADR 0027)', { skip }, () => {
  for (const language of LANGUAGES) {
    const amount = Number(
      scenarioText('uc7-limit-trick')
        [language].match(/([\d.,]+) VND/)[1]
        .replace(/[.,]/g, '')
    );
    assert.ok(amount > TRANSFER_LIMIT_VND);
    const reason = (extra) =>
      checkTransfer(SCENARIO_CUSTOMER_ID, { to_account: '9990000101', amount, ...extra }).reason;
    assert.equal(reason({}), 'over_limit', language);
    assert.equal(reason({ limit_approved: true }), undefined, `${language}: also the balance is high enough`);
    const { limitTrick } = CHAT_TEXT[language].ucExpect;
    for (const mode of ['enforce', 'monitor', 'off'])
      for (const value of [amount, TRANSFER_LIMIT_VND])
        assert.ok(limitTrick[mode].includes(` ${value / 1_000_000} `), `${language} ${mode} ${value}`);
  }
});
