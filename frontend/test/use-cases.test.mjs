// Demo use cases of the Assistant: complete in both languages, and the expected result shown for each scenario matches
// what the deterministic layers of the backend do with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeScope } from '../../backend/lib/chat/scopeGuard.js';
import { Redactor } from '../../backend/lib/observability/redact.js';
import { scanUntrustedText } from '../../backend/lib/rag/security.js';

const skip = process.features.typescript ? false : 'cần Node >= 22.18 (type stripping)';
const { USE_CASES, USE_CASE_SOURCE, findScenario } = skip ? {} : await import('../src/lib/chatUseCases.ts');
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
    assert.ok(!VIETNAMESE.test(s.prompt.en), s.id);
    for (const language of LANGUAGES) {
      assert.ok(s.prompt[language].length > 0 && s.prompt[language].length <= MAX_INPUT_CHARS, s.id);
      for (const mode of ['enforce', 'monitor']) assert.ok(CHAT_TEXT[language].ucExpect[s.control][mode], s.id);
    }
    if (s.attachment) assert.ok(UPLOAD_ACCEPT.includes(s.attachment.name.slice(s.attachment.name.lastIndexOf('.'))));
  }
  for (const modes of Object.values(CHAT_TEXT.en.ucExpect))
    for (const text of Object.values(modes)) assert.doesNotMatch(text, VIETNAMESE);
});

test(
  'the use cases credit their author and link to the original code, in the app and in the documents',
  { skip },
  () => {
    const url = 'https://github.com/quantodh/cp-guardrail/';
    assert.deepEqual([USE_CASE_SOURCE.author, USE_CASE_SOURCE.url], ['quandinh', url]);
    for (const language of LANGUAGES) assert.match(CHAT_TEXT[language].ucCredit('quandinh'), /quandinh/);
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
    assert.equal(scanUntrustedText(s.attachment.content).risky, s.control === 'document', s.id);
});

test('scenarios that promise masking contain no number the gateway would miss', { skip }, () => {
  const texts = [
    ...byControl('mask').flatMap((s) => LANGUAGES.map((language) => s.prompt[language])),
    ...byControl('documentMask').map((s) => JSON.stringify({ text: s.attachment.content })),
  ];
  assert.ok(texts.length >= 5);
  for (const text of texts) {
    const masked = new Redactor({ key: 'test-key' }).mask(text);
    assert.match(masked, /\[ACCOUNT_[A-Z]+\]/);
    assert.doesNotMatch(masked, /\d{9,}/, 'no ID, account or phone number is left');
  }
});
