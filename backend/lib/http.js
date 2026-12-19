// HTTP helpers dùng chung cho các server Node thuần (backend, console, staff, agent, MCP server).
// Không phụ thuộc module nào khác trong lib/ để MCP image chỉ cần copy file này.

export function sendJson(res, status, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    ...headers,
  });
  res.end(body);
}

export function readJson(req, { maxBytes = 64 * 1024, allowArray = false } = {}) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    req.on('data', (c) => {
      if (settled) return;
      size += c.length;
      if (size > maxBytes) {
        // Giống readBody: không huỷ socket để client nhận được 413 thay vì ECONNRESET.
        fail(Object.assign(new Error('Payload quá lớn'), { status: 413 }));
        chunks.length = 0;
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!parsed || typeof parsed !== 'object' || (!allowArray && Array.isArray(parsed))) {
          reject(Object.assign(new Error('JSON body phải là một object.'), { status: 400 }));
          return;
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('JSON không hợp lệ'), { status: 400 }));
      }
    });
    req.on('close', () => {
      if (!req.complete) fail(Object.assign(new Error('Client đã huỷ request'), { status: 499 }));
    });
    req.on('error', fail);
  });
}

// IP client cho audit/SIEM. Backend đứng sau Node edge proxy: khi TRUST_PROXY=true thì dùng X-Real-IP
// do edge đặt (không dùng X-Forwarded-For vì phần đầu chuỗi do trình duyệt tự gửi được).
// Đọc body nhị phân (upload tài liệu) với giới hạn kích thước.
export function readBody(req, { maxBytes = 5 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    req.on('data', (c) => {
      if (settled) return;
      size += c.length;
      if (size > maxBytes) {
        // Không huỷ socket ngay: làm vậy client đang gửi tệp sẽ nhận ECONNRESET thay vì thông báo 413.
        // Từ đây bỏ qua dữ liệu (không giữ trong bộ nhớ) để request đọc hết và phản hồi 413 tới được client.
        fail(
          Object.assign(new Error(`Tệp quá lớn (tối đa ${Math.round(maxBytes / 1024 / 1024)} MB)`), { status: 413 })
        );
        chunks.length = 0;
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('close', () => {
      if (!req.complete) fail(Object.assign(new Error('Client đã huỷ request'), { status: 499 }));
    });
    req.on('error', fail);
  });
}

export const clientIp = (req) => {
  const forwarded = process.env.TRUST_PROXY === 'true' ? req.headers['x-real-ip'] : null;
  const raw = (typeof forwarded === 'string' && forwarded.trim()) || req.socket?.remoteAddress || '';
  return raw
    .trim()
    .replace(/^::ffff:/, '')
    .slice(0, 64);
};

// Lấy token từ `Authorization: Bearer <token>`; null nếu không có header.
export function bearerToken(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  return m ? m[1] : null;
}

// Gộp signal huỷ của caller (client đóng kết nối) với một timeout riêng.
// Dùng AbortSignal.any nên không cộng dồn listener trên signal của request dù gọi upstream nhiều lần.
// clear() chỉ huỷ timer: signal của caller vẫn tiếp tục huỷ được body/stream đang đọc.
export function withTimeout(signal, timeoutMs = 0, timeoutReason) {
  if (!(timeoutMs > 0)) return { signal, timedOut: () => false, clear: () => {} };
  const ctrl = new AbortController();
  const timer = setTimeout(() => {
    const reason = typeof timeoutReason === 'function' ? timeoutReason() : timeoutReason;
    ctrl.abort(reason || Object.assign(new Error(`Timeout sau ${timeoutMs}ms`), { name: 'TimeoutError' }));
  }, timeoutMs);
  return {
    signal: signal ? AbortSignal.any([signal, ctrl.signal]) : ctrl.signal,
    timedOut: () => ctrl.signal.aborted && !signal?.aborted,
    clear: () => clearTimeout(timer),
  };
}

// Dừng server nhanh khi container nhận SIGTERM: đóng kết nối keep-alive đang rảnh ngay,
// chờ request đang chạy tối đa `graceMs` rồi thoát (tránh bị Docker SIGKILL sau 10s).
export function handleShutdown(server, { name = 'server', graceMs = 8000, onClose } = {}) {
  let closing = false;
  const shutdown = (sig) => {
    if (closing) return;
    closing = true;
    console.log(`[${name}] nhận ${sig}, đang dừng…`);
    const force = setTimeout(() => process.exit(0), graceMs);
    force.unref();
    server.close(async () => {
      try {
        await onClose?.();
      } finally {
        process.exit(0);
      }
    });
    server.closeIdleConnections?.();
  };
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => shutdown(sig));
}
