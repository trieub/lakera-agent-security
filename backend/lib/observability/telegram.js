// Calls to the Telegram Bot API. Best effort: a failure is reported to the caller and never stops a chat.
// The bot token is part of the address, so neither the address nor a raw fetch error may reach a log.
import { setTimeout as sleep } from 'node:timers/promises';

const TIMEOUT_MS = 5000;
const RETRY_MS = [1000, 4000];
const MAX_WAIT_MS = 30_000;

const apiUrl = () => (process.env.TELEGRAM_API_URL || 'https://api.telegram.org').trim().replace(/\/+$/, '');

/** `{ ok, result }`, or `{ ok: false, status, error, retryMs }` where `retryMs` is null if trying again is useless. */
export async function callTelegram(botToken, method, body = {}) {
  try {
    const res = await fetch(`${apiUrl()}/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok) return { ok: true, result: data.result };
    const temporary = res.status === 429 || res.status >= 500;
    return {
      ok: false,
      status: res.status,
      error: `HTTP ${res.status}${data?.description ? ` ${String(data.description).slice(0, 150)}` : ''}`,
      retryMs: temporary ? (Number(data?.parameters?.retry_after) || 0) * 1000 : null,
    };
  } catch (err) {
    const error = err?.name === 'TimeoutError' ? 'timeout' : err?.cause?.code || 'network';
    return { ok: false, status: null, error, retryMs: 0 };
  }
}

/** Plain text without a parse mode, so nothing in it becomes formatting. Temporary failures are tried again. */
export async function sendTelegram({ botToken, chatId }, text, { retry = true } = {}) {
  for (let attempt = 0; ; attempt++) {
    const sent = await callTelegram(botToken, 'sendMessage', { chat_id: chatId, text });
    if (sent.ok || !retry || sent.retryMs === null || attempt >= RETRY_MS.length) return sent;
    await sleep(Math.min(Math.max(RETRY_MS[attempt], sent.retryMs), MAX_WAIT_MS));
  }
}
