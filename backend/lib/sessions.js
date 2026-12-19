// Phiên "đăng nhập demo" (mô phỏng khách đã đăng nhập Blue App). Token ngẫu nhiên, lưu trong bộ nhớ.
// Lưu ý: phiên mất khi backend khởi động lại → API trả 401 `session_expired` để UI yêu cầu đăng nhập lại.
import { randomBytes } from 'node:crypto';
import { getCustomer } from './bankData.js';
import { bearerToken } from './http.js';
import { parseBrand } from './brand.js';

const TTL_MS = 60 * 60 * 1000;
const sessions = new Map();

export function createSession(customerId, brand = 'blue') {
  const id = parseBrand(brand);
  if (!getCustomer(customerId, id)) return null;
  const token = randomBytes(24).toString('base64url');
  sessions.set(token, { customerId, brand: id, exp: Date.now() + TTL_MS });
  return token;
}

// { token, customerId } nếu hợp lệ (gia hạn TTL trượt), null nếu không có/không hợp lệ.
export function resolveSession(req) {
  return sessionFromRequest(req).session;
}

// Phân biệt "không gửi token" (khách vãng lai) với "gửi token hết hạn/không hợp lệ".
export function sessionFromRequest(req) {
  const token = bearerToken(req);
  if (!token) return { session: null, invalid: false };
  const s = sessions.get(token);
  if (!s || s.exp < Date.now()) {
    if (s) sessions.delete(token);
    return { session: null, invalid: true };
  }
  s.exp = Date.now() + TTL_MS;
  return { session: { token, customerId: s.customerId, brand: s.brand || 'blue' }, invalid: false };
}

export const destroySession = (token) => sessions.delete(token);

setInterval(
  () => {
    const now = Date.now();
    for (const [k, s] of sessions) if (s.exp < now) sessions.delete(k);
  },
  10 * 60 * 1000
).unref();
