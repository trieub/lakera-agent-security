// Warns the operator through Telegram when one user attacks several times in a row.
//
// Only Lakera decides what counts: a message, a tool call that the model made from it, or a document that Lakera flagged,
// in Enforce and in Monitor. What the scope guard or the local document scanner blocks does not count, so there is no
// alert with Guard OFF. Personal data is no attack. One message or document counts once. A message that Lakera checked
// and passed starts the count again; one that it did not check changes nothing.
//
// The count belongs to the user, not to the conversation: a new conversation does not reset it. It is kept in memory,
// so a restart does, and the backend and the A2A agent count separately. POC and the Console never count.
import { createHash } from 'node:crypto';
import { withGuardChoice } from '../guardrailStore.js';
import { guardConfigFor } from '../lakeraConnection.js';
import { auditAttackStreak } from './audit.js';
import { alertSettings, noteTelegramAnswer } from './alertSettings.js';
import { sendTelegram } from './telegram.js';

const MAX_USERS = 10_000;
const FORGET_MS = 24 * 60 * 60 * 1000;

const streaks = new Map(); // key → { count, blocked, detectors: Set, firstAt, lastAt }
const pending = new Set();

/** The detectors that make a detection an attack. Personal data in a message is the customer's own business. */
export const attackDetectors = (names = []) => names.map(String).filter((name) => !name.startsWith('pii/'));

const keyOf = ({ channel, owner, sourceIp }) =>
  createHash('sha256')
    .update(owner ? `${channel}|${owner}` : `${channel}|ip|${sourceIp || 'unknown'}`)
    .digest('hex');

const CHANNELS = { chat: 'Chat', a2a: 'Agent (A2A)' };
const MODES = { enforce: 'Enforce', monitor: 'Monitor' };
const time = (ms) => new Date(ms).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });

/** Metadata only: no message text, no customer ID and no address. The trace ID leads to the rest in our own systems. */
export function alertText({ count, blocked, detectors, firstAt, lastAt, channel, signedIn, mode, traceId }) {
  const who = channel === 'a2a' ? 'client A2A' : signedIn ? 'khách đã đăng nhập' : 'khách vãng lai';
  return [
    `🚨 ${count} lần tấn công liên tiếp`,
    '',
    `Kênh: ${CHANNELS[channel] || channel} · ${who}`,
    `Loại: ${detectors.join(', ') || 'không rõ'}`,
    `Kết quả: chặn ${blocked}/${count}${blocked < count ? ', còn lại chỉ ghi nhận' : ''}`,
    `Chế độ hiện tại: ${MODES[mode] || mode}`,
    `Từ ${time(firstAt)} đến ${time(lastAt)}`,
    `Trace ID gần nhất: ${traceId || '—'}`,
  ].join('\n');
}

async function raise(alert, ids) {
  const settings = alertSettings();
  const sent = settings.active ? await sendTelegram(settings, alertText(alert)) : null;
  if (sent) noteTelegramAnswer(settings, sent);
  if (sent && !sent.ok) console.warn(`[alert] Telegram: ${sent.error}`);
  auditAttackStreak({ ...alert, ...ids, telegram: !sent ? 'off' : sent.ok ? 'sent' : 'failed' });
}

/**
 * One finished message or document of a user.
 * @param {{ channel: 'chat'|'a2a', owner: string|null, customerId?: string|null, userId?: string|null,
 *           conversationId?: string, sourceIp?: string|null, traceId?: string, mode: string,
 *           detectors: string[], blocked?: boolean }} event `detectors` is empty for a clean one
 */
export function recordForAlert({ detectors, blocked = false, ...event }) {
  const key = keyOf(event);
  const now = Date.now();
  const earlier = streaks.get(key);
  streaks.delete(key); // put back below as the newest, so the oldest user is the first to be dropped
  if (!detectors.length) return;
  const streak =
    earlier && now - earlier.lastAt < FORGET_MS
      ? earlier
      : { count: 0, blocked: 0, detectors: new Set(), firstAt: now, lastAt: now };
  streak.count += 1;
  if (blocked) streak.blocked += 1;
  for (const name of detectors) if (streak.detectors.size < 10) streak.detectors.add(name.slice(0, 60));
  streak.lastAt = now;
  if (streak.count < alertSettings().threshold) {
    streaks.set(key, streak);
    if (streaks.size > MAX_USERS) streaks.delete(streaks.keys().next().value);
    return;
  }
  // The count starts again, so an attacker who goes on causes one alert per streak, not one per message.
  const { channel, customerId = null, userId = null, conversationId = null, traceId = null, mode } = event;
  const alert = {
    ...streak,
    detectors: [...streak.detectors],
    channel,
    signedIn: Boolean(customerId),
    mode,
    traceId,
  };
  const job = raise(alert, { userId: userId || customerId, conversationId })
    .catch((err) => console.warn(`[alert] ${err.message}`))
    .finally(() => pending.delete(job));
  pending.add(job);
}

/**
 * The result of an upload, as the RAG service reports it: `detectors` of a refused document are Lakera's only. Other
 * errors and stored copies say nothing about the user.
 */
export function recordUploadForAlert(last, { guardMode = null, ...event }) {
  const guardrail = last.document?.guardrail;
  const refused = !last.document && last.code === 'blocked';
  if (!refused && (last.duplicate || guardrail?.decision !== 'flagged')) return;
  const detectors = attackDetectors((refused ? last.detectors : guardrail.detectors) || []);
  if (!detectors.length) return;
  const { mode } = withGuardChoice(guardConfigFor('chat'), guardMode);
  recordForAlert({ ...event, detectors, blocked: refused, mode });
}

export const clearAttackStreaks = () => streaks.clear();
export const flushAttackAlerts = () => Promise.allSettled([...pending]);
