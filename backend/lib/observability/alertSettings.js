// Settings of the Telegram alert, written by the Console and read by the backend and the A2A agent on every attack.
// TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID and ATTACK_ALERT_THRESHOLD are starting values until something is saved here.
import { setTimeout as sleep } from 'node:timers/promises';
import { maskApiKey } from '../guardrailStore.js';
import { sharedSetting } from '../sharedSetting.js';
import { uiText } from '../uiText.js';
import { auditAlertSettingsChange } from './audit.js';
import { callTelegram, sendTelegram } from './telegram.js';

const TOKEN_RE = /^\d{5,20}:[A-Za-z0-9_-]{30,80}$/;
const CHAT_RE = /^(-?\d{1,20}|@[A-Za-z0-9_]{5,32})$/;
const DEFAULT_THRESHOLD = 5;
const MAX_THRESHOLD = 100;

const isThreshold = (value) => Number.isInteger(value) && value >= 1 && value <= MAX_THRESHOLD;
const env = (name) => String(process.env[name] || '').trim();
const fail = (status, message) => Object.assign(new Error(message), { status });

const setting = sharedSetting({
  file: 'telegram-alert.json',
  key: 'alert',
  fallback: null,
  isValid: (value) => Boolean(value) && typeof value === 'object',
});

/** What applies now. Only what was saved replaces a starting value. */
export function alertSettings() {
  const saved = setting.get() || {};
  const [botToken, chatId] = [saved.botToken || env('TELEGRAM_BOT_TOKEN'), saved.chatId || env('TELEGRAM_CHAT_ID')];
  const starting = Number(env('ATTACK_ALERT_THRESHOLD'));
  const configured = TOKEN_RE.test(botToken) && CHAT_RE.test(chatId);
  return {
    botToken,
    chatId,
    threshold: isThreshold(saved.threshold) ? saved.threshold : isThreshold(starting) ? starting : DEFAULT_THRESHOLD,
    configured,
    active: configured && saved.enabled !== false,
  };
}

// The last answer of Telegram about the connection in use, kept in memory: from the check at the start, a test message
// or a real alert. It belongs to one token and chat, so it says nothing about another one.
let last = null;
let checking = null;
const connectionKey = ({ botToken, chatId }) => `${botToken}|${chatId}`;
const lastFor = (settings) => (last?.key === connectionKey(settings) ? last : null);

/** Remembers how Telegram answered a call for this connection. */
export function noteTelegramAnswer(connection, answer) {
  const key = connectionKey(connection);
  const bot = answer.bot || answer.result?.from?.username || (last?.key === key ? last.bot : null) || null;
  last = { key, bot, answer, checkedAt: new Date().toISOString() };
}

/** For the Console. The token only leaves the server masked. `connection` is null until Telegram was asked. */
export function publicAlertSettings(language) {
  const { botToken, ...rest } = alertSettings();
  const known = rest.configured ? lastFor({ botToken, ...rest }) : null;
  const connection = known && {
    ok: known.answer.ok,
    bot: known.bot,
    error: known.answer.ok ? null : reasonOf(known.answer, language),
    checkedAt: known.checkedAt,
  };
  return { ...rest, botTokenMasked: maskApiKey(botToken), connection };
}

/** Asks Telegram for the bot and the chat. Nothing is sent to the chat. */
function checkOnce() {
  checking ??= (async () => {
    const settings = alertSettings();
    const me = await callTelegram(settings.botToken, 'getMe');
    const chat = me.ok ? await callTelegram(settings.botToken, 'getChat', { chat_id: settings.chatId }) : me;
    const answer = { ...chat, bot: me.result?.username };
    noteTelegramAnswer(settings, answer);
    return answer;
  })().finally(() => (checking = null));
  return checking;
}

const START_RETRY_MS = [3_000, 15_000];
/** Once each time the backend starts, so a revoked token shows before the first attack. Tried again if unreachable. */
export async function checkAlertAtStart() {
  for (let attempt = 0; alertSettings().configured; attempt++) {
    const answer = await checkOnce();
    if (answer.ok) return console.log(`[alert] Telegram: connected${answer.bot ? ` as @${answer.bot}` : ''}`);
    if (answer.retryMs === null || attempt >= START_RETRY_MS.length)
      return console.warn(`[alert] Telegram: connection failed: ${answer.error}`);
    await sleep(START_RETRY_MS[attempt], undefined, { ref: false });
  }
}

/** The settings with a known state of the connection: asks Telegram if nobody has yet. */
export async function checkedAlertSettings(language) {
  const settings = alertSettings();
  if (settings.configured && !lastFor(settings)) await checkOnce();
  return publicAlertSettings(language);
}

function reasonOf({ status, error }, language) {
  if (status === 401 || status === 404)
    return uiText(language, 'Telegram không nhận token này.', 'Telegram does not accept this token.');
  if (status === 400 || status === 403)
    return uiText(
      language,
      `Bot không gửi được vào chat này. Hãy nhắn /start cho bot, hoặc thêm bot vào nhóm. (${error})`,
      `The bot cannot write to this chat. Send /start to the bot, or add it to the group. (${error})`
    );
  if (status === 409)
    return uiText(
      language,
      'Bot này đang dùng webhook nên không đọc được danh sách chat. Hãy nhập chat ID bằng tay.',
      'This bot uses a webhook, so its chats cannot be listed. Enter the chat ID by hand.'
    );
  return uiText(language, `Không kết nối được Telegram (${error}).`, `Cannot reach Telegram (${error}).`);
}

function parseToken(value, language) {
  const token = typeof value === 'string' ? value.trim() : '';
  if (token && !TOKEN_RE.test(token))
    throw fail(400, uiText(language, 'Token bot có dạng 123456789:AAE…', 'A bot token looks like 123456789:AAE…'));
  return token;
}

async function sendTest(connection, language) {
  const text = uiText(
    language,
    '✅ Bank AI Guardrail: cảnh báo tấn công sẽ được gửi vào đây.',
    '✅ Bank AI Guardrail: attack alerts will arrive here.'
  );
  const sent = await sendTelegram(connection, text, { retry: false });
  // A refused new connection is not saved, so it says nothing about the one in use.
  if (sent.ok || connectionKey(connection) === connectionKey(alertSettings())) noteTelegramAnswer(connection, sent);
  if (!sent.ok) throw fail(400, reasonOf(sent, language));
}

const needBoth = (language) =>
  fail(400, uiText(language, 'Cần cả token bot và chat ID.', 'Both a bot token and a chat ID are needed.'));

/**
 * Saves the fields that are present. A new token or chat is saved only after Telegram accepted a test message, because
 * nobody would notice a wrong one until an attack. An empty token keeps the one in use.
 */
export async function saveAlertSettings(body, { language, updatedBy = null, sourceIp = null } = {}) {
  const current = alertSettings();
  const changes = {};
  const token = parseToken(body?.botToken, language);
  if (token) changes.botToken = token;
  if (body?.chatId !== undefined) {
    const chatId = String(body.chatId).trim();
    if (!chatId) throw needBoth(language);
    if (!CHAT_RE.test(chatId))
      throw fail(
        400,
        uiText(
          language,
          'Chat ID là một số, ví dụ -1001234567890, hoặc tên kênh như @canhbao.',
          'A chat ID is a number such as -1001234567890, or a channel name such as @alerts.'
        )
      );
    changes.chatId = chatId;
  }
  if (body?.threshold !== undefined) {
    if (!isThreshold(body.threshold))
      throw fail(
        400,
        uiText(
          language,
          `Số lần phải là số nguyên từ 1 đến ${MAX_THRESHOLD}.`,
          `The number must be a whole number from 1 to ${MAX_THRESHOLD}.`
        )
      );
    changes.threshold = body.threshold;
  }
  if (body?.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean')
      throw fail(400, uiText(language, 'enabled phải là true hoặc false.', 'enabled must be true or false.'));
    changes.enabled = body.enabled;
  }
  const next = { ...current, ...changes };
  if (changes.botToken || changes.chatId) {
    if (!next.botToken || !next.chatId) throw needBoth(language);
    await sendTest(next, language);
  }
  if (Object.keys(changes).length) {
    setting.set({ ...setting.get(), ...changes });
    console.log(`[${updatedBy || 'settings'}] Telegram alert saved: ${Object.keys(changes).join(', ')}`);
    const { active, threshold } = alertSettings();
    auditAlertSettingsChange({ fields: Object.keys(changes), active, threshold, updatedBy, sourceIp });
  }
  return publicAlertSettings(language);
}

/** A test message with what is in use. */
export async function testAlert(language) {
  const settings = alertSettings();
  if (!settings.configured) throw needBoth(language);
  await sendTest(settings, language);
  return publicAlertSettings(language);
}

/** The chats that wrote to the bot lately, to pick the chat ID from. */
export async function findChats(body, language) {
  const botToken = parseToken(body?.botToken, language) || alertSettings().botToken;
  if (!botToken) throw fail(400, uiText(language, 'Nhập token bot trước.', 'Enter the bot token first.'));
  const updates = await callTelegram(botToken, 'getUpdates');
  if (!updates.ok) throw fail(400, reasonOf(updates, language));
  const chats = new Map();
  for (const update of Array.isArray(updates.result) ? updates.result : []) {
    const chat = (update.message || update.channel_post || update.my_chat_member)?.chat;
    if (!chat?.id) continue;
    const name = String(chat.title || chat.username || chat.first_name || chat.id).slice(0, 80);
    chats.set(String(chat.id), { id: String(chat.id), name });
  }
  return { chats: [...chats.values()].slice(-10).reverse() };
}

export const resetAlertSettings = setting.reset;
