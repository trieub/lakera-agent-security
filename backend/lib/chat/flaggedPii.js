// Personal data that Lakera flags in a message (ADR 0024). In Enforce it is masked instead of blocking the message, but
// only when every flagged value is known and really disappears from what the model gets. Anything else stays blocked.
import { foldText, Redactor } from '../observability/redact.js';

// Personal data of a customer. Other detectors, also `pii/ip_address` and custom ones, point at something else, such as a
// pasted configuration, so their messages stay blocked.
const KINDS = {
  'pii/name': 'NAME',
  'pii/phone_number': 'PHONE',
  'pii/email': 'EMAIL',
  'pii/us_social_security_number': 'IDCARD',
  'pii/credit_card': 'CARD',
  'pii/iban_code': 'ACCOUNT',
  'pii/address': 'PRIVATE',
};
const isPii = (type) => Object.hasOwn(KINDS, type);
// Masking does not hide a password or a key. A message with one next to personal data stays blocked.
const SECRET =
  /(?:api[_-]?key|secret|password|passwd|pwd|token|mật khẩu)["']?\s*(?:[:=]|là\s)\s*["']?\S{4,}|:\/\/[^\s:@/]+:[^\s@/]+@|\bsk-[\w-]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY/i;
const MAX_VALUES = 50;
const MAX_LENGTH = 200;
const TITLES = new Set(
  'khách hàng quý anh chị ông bà cô chú bác em bạn tên là tôi mr mrs ms miss dear customer name'.split(' ')
);

/**
 * Lakera's name detector is unreliable in Vietnamese: it includes the word before the name, or takes ordinary words
 * ("i cần chuyển"). Only two or more capitalized words after the form of address are a name.
 */
export function cleanName(text) {
  const words = text.trim().split(/\s+/);
  while (words.length && TITLES.has(words[0].toLowerCase().replace(/[.,:]$/, ''))) words.shift();
  return words.length >= 2 && words.every((word) => /^\p{Lu}[\p{L}\p{M}'-]*[.,]?$/u.test(word))
    ? words.join(' ')
    : null;
}

/** What Lakera found, as `flagged` of the redaction context. `active` are the detectors that count in this turn. */
export function flaggedValues(payload, active = []) {
  if (!active.some(isPii)) return [];
  const values = new Map();
  for (const { detector_type: type, text } of payload || []) {
    if (!isPii(type) || typeof text !== 'string' || !text.trim() || text.length > MAX_LENGTH) continue;
    // A detector that the settings ignore only helps: it adds a name if that is clearly one.
    const value = type === 'pii/name' ? (cleanName(text) ?? (active.includes(type) ? text.trim() : null)) : text.trim();
    if (value) values.set(value, { kind: KINDS[type], text: value });
  }
  return [...values.values()].slice(0, MAX_VALUES);
}

/**
 * @param {object} opts
 * @param {string[]} opts.active   detectors that would block the message
 * @param {object[]} opts.payload  Lakera's matches, with `message_id` referring to `messages`
 * @param {object[]} opts.messages the conversation as the model gets it
 * @param {object} opts.redaction  redaction context of the conversation
 * @returns the redaction context for this turn, or null when the message has to stay blocked
 */
export function maskingFor({ active, payload, messages, redaction }) {
  if (!active.length || !active.every(isPii)) return null;
  const matches = (payload || []).filter((match) => active.includes(match?.detector_type));
  // Without the position of a value nobody can say that it was masked.
  if (!active.every((type) => matches.some((match) => match.detector_type === type))) return null;
  if (matches.length > MAX_VALUES) return null;
  if (messages.some(({ role, content }) => role === 'user' && SECRET.test(String(content ?? '').normalize('NFKC'))))
    return null;
  const context = { ...redaction, flagged: flaggedValues(payload, active), restore: false };
  const redactor = new Redactor(context);
  const has = (text, value) => foldText(text).includes(foldText(value));
  const isMasked = ({ text, message_id: id }) => {
    const content = messages[id]?.content;
    if (typeof text !== 'string' || !text.trim() || typeof content !== 'string' || !has(content, text)) return false;
    return !has(redactor.mask(content), text);
  };
  return matches.every(isMasked) ? context : null;
}
