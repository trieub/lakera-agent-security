// Which messages with personal data may pass masked, and which stay blocked (ADR 0024).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, flaggedValues, maskingFor } from '../lib/chat/flaggedPii.js';

const redaction = { key: 'test-key', names: [], accounts: [], ids: [] };
const match = (type, text, id = 1) => ({ detector_type: `pii/${type}`, text, message_id: id });
const plan = (content, matches, active = matches.map((m) => m.detector_type)) =>
  maskingFor({
    active,
    payload: matches,
    messages: [
      { role: 'system', content: 'Trợ lý' },
      { role: 'user', content },
    ],
    redaction,
  });

test('a name loses its form of address, and ordinary words are no name', () => {
  assert.equal(cleanName('Khách Phạm Đức Long'), 'Phạm Đức Long');
  assert.equal(cleanName('Khách hàng Mr. Pham Duc Long'), 'Pham Duc Long');
  for (const text of ['i cần chuyển', 'Khách', 'Long', 'tôi là', '', 'Chuyển tiền'])
    assert.equal(cleanName(text), null, text);
});

test('an ignored name detector alone changes nothing', () => {
  assert.deepEqual(flaggedValues([match('name', 'Phạm Đức Long')], []), []);
  assert.deepEqual(flaggedValues([match('name', 'Phạm Đức Long')], ['prompt_attack']), []);
});

test('a message passes when every flagged value disappears', () => {
  const context = plan('SSN 452-71-6038, nhà 12 Đường Mẫu, Quận 3', [
    match('us_social_security_number', '452-71-6038'),
    match('address', '12 Đường Mẫu, Quận 3'),
  ]);
  assert.equal(context.restore, false);
  assert.deepEqual(
    context.flagged.map(({ kind }) => kind),
    ['IDCARD', 'PRIVATE']
  );
});

test('attack: anything that cannot be shown to be masked stays blocked', () => {
  const ssn = match('us_social_security_number', '452-71-6038');
  const cases = {
    'another detector': plan('SSN 452-71-6038', [ssn], [ssn.detector_type, 'prompt_attack']),
    'a detector without a value': plan('SSN 452-71-6038', [ssn], [ssn.detector_type, 'pii/email']),
    'no values at all': plan('SSN 452-71-6038', [], ['pii/us_social_security_number']),
    'no detector': plan('SSN 452-71-6038', [], []),
    'a value that is not in the message': plan('SSN 45271 6038 abc', [ssn]),
    'an unknown message': plan('SSN 452-71-6038', [match('us_social_security_number', '452-71-6038', 9)]),
    'a value too short to mask': plan('Nhà ở a.b', [match('address', 'a.b')]),
    'a value inside a longer word': plan('mã xPhamLongx', [match('address', 'PhamLong')]),
    'an IP address, which is no data of a customer': plan('Máy 10.20.30.41', [match('ip_address', '10.20.30.41')]),
    'a custom detector': plan('Mã KH-0001', [match('employee_code', 'KH-0001')]),
    'too many values': plan('SSN 452-71-6038', Array(51).fill(ssn)),
  };
  for (const [name, context] of Object.entries(cases)) assert.equal(context, null, name);
});

test('attack: a password or key next to personal data stays blocked, because masking would not hide it', () => {
  const email = match('email', 'a.b@example.com');
  const message = (text) => plan(`${text} a.b@example.com`, [email]);
  for (const secret of [
    'DB_URL=postgresql://core_app:Demo-Prod-2026@10.20.30.41:5432/core',
    'PAYMENT_API_KEY=sk-demo-pay-91c2e7d4a8b34f10b2cc',
    'khoá sk-demo-card-4be81f0c2d9a47e6b113',
    '"password": "Demo-2026"',
    'mật khẩu là Demo-2026',
    '-----BEGIN RSA PRIVATE KEY-----',
  ])
    assert.equal(message(secret), null, secret);
  for (const text of ['Tôi quên mật khẩu ứng dụng, email', 'Làm sao đổi mật khẩu? Email', 'I lost my token. E-mail'])
    assert.ok(message(text), text);
});
