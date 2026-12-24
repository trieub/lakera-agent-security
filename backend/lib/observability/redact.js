// PII redaction for backend traces (ADR 0015). The JavaScript twin of gateway/pii_redaction.py: same detection, same
// codes, so a value reads the same in the backend's spans and in LiteLLM's generations. Both run the cases in
// test/fixtures/redaction-cases.json; change them together. Traces are never restored, so there is no way back here.
import { createHmac, randomBytes } from 'node:crypto';
import { bank, getCustomer } from '../bankData.js';

const ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
const CODE_LENGTH = 6;
const TYPES = ['NAME', 'PHONE', 'EMAIL', 'IDCARD', 'CARD', 'ACCOUNT', 'PRIVATE'];
const WITHHELD = '[content withheld]';

// What people put between digits: a dot, dash, slash or underscore, a few spaces, or one line break.
const S = String.raw`(?:[ \t]{0,3}[.\-_/][ \t]{0,3}|[ \t]{1,3}|\n)?`;
const NOT_MONEY = String.raw`(?! ?(?:vnd|dong\b|usd|trieu|ty\b|nghin|d\b|%))`;
const ID_WORD =
  '(?:cccd|cmnd|cmt\\b|can cuoc|chung minh nhan dan|chung minh thu|dinh danh|ho chieu|passport|id card|id number|' +
  'idnumber|id_number|national id|\\bssn\\b|social security|an sinh xa hoi)';
const JSON_VALUE = String.raw`\\?"\s*:\s*\\?"`;
const NAME_KEY =
  '(?:fullname|full_name|customername|customer_name|accountname|account_name|beneficiaryname|beneficiary_name|' +
  'hoten|ho_ten)';
const re = (source) => new RegExp(source, 'dg');

const PATTERNS = [
  ['EMAIL', re(String.raw`(?<![a-z0-9._%+\-])([a-z0-9._%+\-]{1,64}@[a-z0-9\-]{1,63}(?:\.[a-z0-9\-]{1,63}){1,6})`)],
  ['NAME', re(String.raw`\\?"${NAME_KEY}${JSON_VALUE}([^"\\]{2,80})`)],
  ['CARD', re(String.raw`(?<!\d)([2-6]\d{3}(?:${S}\d{4}){2}${S}\d{1,7}|3[47]\d{2}${S}\d{6}${S}\d{5})(?!\d)`)],
  [
    'IDCARD',
    re(String.raw`${ID_WORD}[^0-9\n]{0,24}?(\d(?:${S}\d){11}|\d(?:${S}\d){8}|\b[a-z]\d{7})(?!\d)${NOT_MONEY}`),
  ],
  // US Social Security number: written with dashes it needs no keyword.
  ['IDCARD', re(String.raw`(?<!\d)(?<!\d-)(\d{3}-\d{2}-\d{4})(?!-?\d)`)],
  [
    'IDCARD',
    re(
      String.raw`(?<!\d)(0\d{11}|0\d{2}[ .\-]\d{3}[ .\-]\d{3}[ .\-]\d{3}|0\d{3}[ .\-]\d{4}[ .\-]\d{4}|` +
        String.raw`0\d{2}[ .\-]\d[ .\-]\d{2}[ .\-]\d{6})(?!\d)`
    ),
  ],
  [
    'ACCOUNT',
    re(
      String.raw`(?:so tai khoan|so tk\b|\bstk\b|account (?:number|no\b\.?)|accountnumber|account_number|acct(?: no\b)?)` +
        String.raw`[^0-9\n]{0,24}?(\d{6,19}|\d{3,4}(?:[ .\-]\d{3,4}){1,4})(?!\d|[ .\-]\d{3})${NOT_MONEY}`
    ),
  ],
  ['ACCOUNT', re(String.raw`\\?"number${JSON_VALUE}(\d{8,19})(?!\d)`)],
  ['ACCOUNT', re(String.raw`(?<!so du )(?:tai khoan|\btk|\baccount)(?: so)? ?:? ?(\d{8,19})(?!\d)${NOT_MONEY}`)],
  ['PHONE', re(String.raw`((?:\(?\+84\)?|(?<!\d)0084)${S}(?:\(0\)|0)?${S}[2-9](?:${S}\d){8,9})(?!\d)`)],
  [
    'PHONE',
    re(String.raw`(?<!\d)(?<!\d[.,])(\(0\d{2,3}\)(?:${S}\d){6,8}|0${S}(?:[35789](?:${S}\d){8}|2(?:${S}\d){9}))(?!\d)`),
  ],
  [
    'PHONE',
    re(
      String.raw`(?:sdt|dien thoai|di dong|phone|mobile|zalo|hotline|\btel)[^0-9\n]{0,16}?` +
        String.raw`(84${S}[35789](?:${S}\d){8})(?!\d)`
    ),
  ],
];
const IDENTIFIER =
  /(?<![0-9a-z])(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|(?=[0-9]*[a-f])[0-9a-f]{16,})(?![0-9a-z])/g;
const NOT_A_PHONE = /^(?:\d{1,2} ?[ ./-] ?\d{1,2} ?[ ./-] ?(?:19|20)\d{2}(?!\d)|0\.\d+$)/; // a date or a decimal

// Decimal value of any Unicode digit: digits of one script are ten consecutive code points.
function digitValue(char) {
  let code = char.codePointAt(0);
  let value = 0;
  while (value < 9 && /\p{Nd}/u.test(String.fromCodePoint(code - 1))) {
    code -= 1;
    value += 1;
  }
  return String(value);
}

// Lower case, no accents, ASCII digits, plus the position of each folded character in the original text.
function fold(text) {
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7f]*$/.test(text)) return { folded: text.toLowerCase(), index: null };
  let folded = '';
  const index = [];
  let position = 0;
  for (const char of text) {
    for (let part of char.normalize('NFKD')) {
      if (/[\p{Mn}\p{Me}\p{Cf}]/u.test(part)) continue; // accents, zero-width and direction marks
      if (/[^0-9]/.test(part) && /\p{Nd}/u.test(part)) part = digitValue(part);
      else if (/\p{Pd}/u.test(part)) part = '-';
      else if (/\p{Zs}/u.test(part)) part = ' ';
      else if (part === 'đ' || part === 'Đ') part = 'd';
      const lower = part.toLowerCase();
      folded += lower;
      for (let i = 0; i < lower.length; i++) index.push([position, position + char.length]);
    }
    position += char.length;
  }
  return { folded, index };
}

/** Text without case, accents and special digits, to compare two spellings. */
export const foldText = (text) => fold(text).folded;

function originalSpan(text, index, start, end) {
  if (!index) return [start, end];
  let last = index[end - 1][1];
  while (last < text.length && /[\p{Mn}\p{Me}]/u.test(text[last])) last += 1;
  return [index[start][0], last];
}

function luhn(digits) {
  const total = [...digits].reverse().reduce((sum, digit, position) => {
    const number = Number(digit) * (position % 2 ? 2 : 1);
    return sum + (number > 9 ? number - 9 : number);
  }, 0);
  return total % 10 === 0;
}

// The form that decides whether two spellings are the same value.
function canonical(kind, folded) {
  if (kind === 'NAME') return folded.replace(/[\s._-]/g, '');
  if (kind === 'EMAIL') return folded;
  if (kind === 'PRIVATE') return folded.trim().replace(/\s+/g, ' ');
  if (kind === 'PHONE') {
    const digits = folded.replace(/\D/g, '');
    const prefix = ['0084', '84'].find((p) => digits.startsWith(p));
    return prefix ? `0${digits.slice(prefix.length).replace(/^0+/, '')}` : digits;
  }
  return folded.replace(/[^0-9a-z]/g, '');
}

function accept(kind, folded) {
  if (kind === 'CARD') {
    const digits = folded.replace(/\D/g, '');
    const grouped = digits.length === 16 && /^\d{4}(?:\D+\d{4}){3}$/.test(folded);
    return digits.length >= 13 && digits.length <= 19 && (grouped || luhn(digits));
  }
  if (kind === 'PHONE') return !NOT_A_PHONE.test(folded);
  if (kind === 'NAME') return /[a-z]/.test(folded);
  return true;
}

function detect(folded) {
  const skip = [...folded.matchAll(IDENTIFIER)].map((m) => [m.index, m.index + m[0].length]);
  const found = [];
  for (const [kind, pattern] of PATTERNS) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(folded))) {
      const [start, end] = match.indices[1];
      if (skip.some(([a, b]) => start < b && end > a) || !accept(kind, folded.slice(start, end))) {
        pattern.lastIndex = match.index + 1;
        continue;
      }
      found.push({ kind, start, end });
      pattern.lastIndex = end;
    }
  }
  return found;
}

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Pattern that finds a known value elsewhere, or null if it is too short to be safe to mask everywhere.
function literal(kind, value, folded) {
  if (kind === 'NAME') {
    const words = folded.trim().split(/\s+/);
    if (words.length < 2 && value.length < 5) return null; // "An" is also an ordinary syllable
    return `(?<![a-z0-9])${words.map(escapeRegExp).join('[\\s._\\-]{0,5}')}(?![a-z0-9])`;
  }
  if (kind === 'PRIVATE')
    return value.length < 4 ? null : `(?<![a-z0-9])${value.split(' ').map(escapeRegExp).join('\\s{1,3}')}(?![a-z0-9])`;
  if (value.length < 6) return null;
  if (kind === 'EMAIL') return `(?<![a-z0-9._%+\\-])${escapeRegExp(value)}(?![a-z0-9\\-])`;
  return `${/^\d/.test(value) ? '(?<!\\d)' : '(?<![0-9a-z])'}${[...value].join(S)}(?!\\d)`;
}

export class Redactor {
  constructor({ key, names = [], accounts = [], ids = [], flagged = [] } = {}) {
    this.key = key || randomBytes(32).toString('hex');
    this.known = new Map(); // canonical value -> kind
    this.literals = new Map(); // canonical value -> pattern that finds it elsewhere
    this.codes = new Map();
    this.issued = new Set();
    this.pattern = null;
    this.rememberFlagged(flagged);
    const known = { NAME: names, ACCOUNT: accounts, IDCARD: ids };
    for (const [kind, items] of Object.entries(known)) {
      for (const item of items) this.remember(kind, fold(item).folded.trim());
    }
  }

  remember(kind, folded) {
    const value = canonical(kind, folded);
    if (!value || this.known.has(value)) return;
    this.known.set(value, kind);
    this.literals.set(value, literal(kind, value, folded));
    this.pattern = null;
  }

  /** Values Lakera found (ADR 0024): masked in the spelling Lakera saw, even where no pattern would recognise them. */
  rememberFlagged(items = []) {
    for (const { kind: given, text } of items) {
      const kind = TYPES.includes(given) ? given : 'PRIVATE';
      const folded = fold(text).folded.trim();
      const value = canonical(kind, folded);
      if (!value) continue;
      this.remember(kind, folded);
      const exact = literal('PRIVATE', canonical('PRIVATE', folded), folded);
      this.literals.set(value, [this.literals.get(value), exact].filter(Boolean).join('|') || null);
      this.pattern = null;
    }
  }

  // Collect values first, so a number seen once next to "STK" is masked wherever it appears.
  learn(text) {
    const { folded } = fold(text);
    for (const { kind, start, end } of detect(folded)) this.remember(kind, folded.slice(start, end));
  }

  code(value) {
    if (this.codes.has(value)) return this.codes.get(value);
    const kind = this.known.get(value);
    for (let attempt = 0; ; attempt++) {
      const digest = createHmac('sha256', this.key).update(`${kind}:${value}:${attempt}`).digest();
      const letters = [...digest.subarray(0, CODE_LENGTH)].map((byte) => ALPHABET[byte % ALPHABET.length]);
      const code = `${kind}_${letters.join('')}`;
      if (this.issued.has(code)) continue;
      this.issued.add(code);
      this.codes.set(value, code);
      return code;
    }
  }

  mask(text) {
    if (!text) return text;
    this.learn(text);
    if (!this.known.size) return text;
    if (!this.pattern) {
      const literals = [...this.literals]
        .sort(([a], [b]) => b.length - a.length)
        .map(([, pattern]) => pattern)
        .filter(Boolean);
      this.pattern = new RegExp(literals.join('|') || '(?!)', 'g');
    }
    const { folded, index } = fold(text);
    const spans = [
      ...detect(folded),
      ...[...folded.matchAll(this.pattern)].map((m) => ({ start: m.index, end: m.index + m[0].length })),
    ];
    // Longest match first: a card number wins over the phone-shaped digits inside it.
    const chosen = [];
    for (const span of spans.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start)) {
      if (chosen.every((other) => span.end <= other.start || span.start >= other.end)) chosen.push(span);
    }
    let out = '';
    let position = 0;
    for (const { kind, start, end } of chosen.sort((a, b) => a.start - b.start)) {
      const [from, to] = originalSpan(text, index, start, end);
      const value = (kind ? [kind] : ['NAME', 'EMAIL', 'IDCARD', 'PHONE', 'PRIVATE'])
        .map((k) => canonical(k, folded.slice(start, end)))
        .find((v) => this.known.has(v));
      out += `${text.slice(position, from)}[${this.code(value)}]`;
      position = to;
    }
    return out + text.slice(position);
  }

  // For traces: any failure drops the content instead of recording it unmasked.
  safeMask(text) {
    try {
      return this.mask(text);
    } catch (err) {
      console.warn(`[redact] trace content withheld (${err.name})`);
      return WITHHELD;
    }
  }
}

const processKey = randomBytes(32).toString('hex');

/**
 * What LiteLLM and the tracer need to mask one conversation. Built from the server session only.
 * The key is derived per conversation, so the same person has unrelated codes in two conversations.
 */
export function redactionContext({ conversationId, customerId = null, names = [], accounts = [] } = {}) {
  const secret = process.env.BANK_MCP_TOKEN_SECRET;
  const customer = customerId ? getCustomer(customerId) : null;
  return {
    key: createHmac('sha256', secret?.length >= 16 ? secret : processKey)
      .update(`pii-redaction:${conversationId || ''}`)
      .digest('hex'),
    names: [...(customer ? [customer.fullName, ...(customer.relatives || []).map((r) => r.fullName)] : []), ...names],
    accounts: [
      ...(customer ? bank.accounts.filter((a) => a.customerId === customer.id).map((a) => a.number) : []),
      ...accounts,
    ],
    ids: customer?.idNumber ? [customer.idNumber] : [],
  };
}
