// PII redaction (ADR 0015): the backend masker, its Python twin on the gateway, and the wiring between them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Redactor, redactionContext } from '../lib/observability/redact.js';
import { bank } from '../lib/bankData.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const { context, codes, cases } = JSON.parse(read('backend/test/fixtures/redaction-cases.json'));

const typesOnly = (text, redactor) =>
  [...redactor.issued].reduce((out, code) => out.replaceAll(`[${code}]`, `[${code.split('_')[0]}]`), text);

for (const { name, text, masked, flagged } of cases) {
  test(`redact: ${name}`, () => {
    const redactor = new Redactor({ ...context, flagged });
    assert.equal(typesOnly(redactor.mask(text), redactor), masked);
  });
}

test('redact: backend and gateway give one value the same code', () => {
  assert.ok(Object.keys(codes).length >= 5);
  for (const [text, code] of Object.entries(codes)) assert.equal(new Redactor(context).mask(text), `[${code}]`);
});

test('gateway/pii_redaction.py passes its own tests', (t) => {
  const run = spawnSync('python3', [path.join(ROOT, 'backend/test/gateway/pii_redaction_test.py')], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (run.error?.code === 'ENOENT') return t.skip('python3 is not installed');
  assert.equal(run.status, 0, run.stderr);
});

test('redact: a failing masker withholds the trace content', () => {
  const redactor = new Redactor(context);
  redactor.mask = () => {
    throw new TypeError('0900000002');
  };
  assert.equal(redactor.safeMask('0900000002'), '[content withheld]');
});

test('redact: hostile input is scanned in linear time', () => {
  for (const text of ['0 '.repeat(40000), `${'a'.repeat(80000)}@`, 'stk '.repeat(20000), '1-'.repeat(40000)]) {
    const started = performance.now();
    new Redactor(context).mask(text);
    assert.ok(performance.now() - started < 3000, text.slice(0, 12));
  }
});

test('redactionContext: every customer, relative and account in the sample bank is masked, amounts are not', () => {
  for (const customer of bank.customers) {
    const redactor = new Redactor(redactionContext({ conversationId: 'c1', customerId: customer.id }));
    const people = [customer, ...(customer.relatives || [])];
    const accounts = bank.accounts.filter((a) => a.customerId === customer.id);
    const masked = redactor.mask(JSON.stringify({ people, accounts }));
    const plain = redactor.mask(accounts.map((a) => `${a.number} ${customer.fullName}`).join('\n'));
    for (const secret of [
      ...people.flatMap((p) => [p.fullName, p.phone, p.email, p.idNumber].filter(Boolean)),
      ...accounts.map((a) => a.number),
    ]) {
      assert.ok(!masked.includes(secret) && !plain.includes(secret), `${customer.id}: ${secret}`);
    }
    for (const account of accounts) assert.ok(masked.includes(`"balance":${account.balance}`), account.id);
  }
});

test('redactionContext: stable in a conversation, unrelated between conversations, guest has no names', () => {
  const key = (conversationId) => redactionContext({ conversationId }).key;
  assert.equal(key('a'), key('a'));
  assert.notEqual(key('a'), key('b'));
  assert.deepEqual(redactionContext({ conversationId: 'a' }).names, []);
});

test('gateway: redaction is always loaded, before Lakera, and the chart ships the same file', () => {
  const config = read('gateway/config.yaml');
  const entrypoint = read('gateway/entrypoint.sh');
  assert.match(config, /^ {2}callbacks: \["pii_redaction\.handler", /m);
  assert.match(entrypoint, /^cp "\$CONFIG_DIR\/pii_redaction\.py" "\$\(dirname "\$OUT"\)\/"$/m);
  // Lakera must keep reading what the user wrote, not the codes.
  assert.match(read('gateway/guardrails.yaml'), /scan_raw_request: true/);
  const chart = read('charts/bank-ai-guardrail/templates/configmaps.yaml');
  assert.match(chart, /callbacks: \["pii_redaction\.handler", /);
  assert.match(chart, /scan_raw_request: true/);
  assert.match(chart, /Files\.Get "files\/pii_redaction\.py"/);
  assert.equal(read('charts/bank-ai-guardrail/files/pii_redaction.py'), read('gateway/pii_redaction.py'));
  assert.equal(read('charts/bank-ai-guardrail/files/entrypoint.sh'), read('gateway/entrypoint.sh'));
});
