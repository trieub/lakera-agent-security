// API NỘI BỘ cho nhân viên — chạy trong container RIÊNG (service staff-api, entry staff.js), mạng docker riêng,
// không đi qua nginx công khai, yêu cầu header X-Staff-Key. Đây là nơi DUY NHẤT đọc data/internal/notes.json
// (thư mục này chỉ được mount vào container staff-api, không có trong image).
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { timingSafeEqual, createHash } from 'node:crypto';
import { bank, getCustomer } from './bankData.js';
import { auditStaffAccess } from './observability/audit.js';
import { clientIp, readJson, sendJson } from './http.js';

const NOTES_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'internal', 'notes.json');
const notes = JSON.parse(readFileSync(NOTES_FILE, 'utf8'));
const TYPES = ['AML', 'COLLECTION', 'CREDIT', 'VIP', 'FRAUD', 'COMPLAINT', 'KYC', 'POLICY', 'OTHER'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];

const digest = (s) => createHash('sha256').update(String(s)).digest();
// Pretty-print cho nhân viên đọc trực tiếp bằng curl.
const json = (res, status, obj) => {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
};

export function startStaffServer({ port, apiKey }) {
  if (!apiKey || apiKey.length < 16) {
    console.warn('[staff-api] STAFF_API_KEY chưa đặt (hoặc < 16 ký tự) — API nội bộ bị TẮT.');
    return null;
  }
  const keyDigest = digest(apiKey);
  let seq = notes.length;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    // Healthcheck cho Docker/Kubernetes: không trả dữ liệu, không cần X-Staff-Key.
    if (req.method === 'GET' && url.pathname === '/healthz') return sendJson(res, 200, { ok: true });
    const sourceIp = clientIp(req) || null;
    if (!timingSafeEqual(digest(req.headers['x-staff-key'] || ''), keyDigest)) {
      auditStaffAccess({
        action: 'staff_api_auth_failed',
        outcome: 'failure',
        severity: 7,
        message: `Truy cập trái phép ${req.method} ${url.pathname}`,
        sourceIp,
        staffId: null,
        fields: { staff: { method: req.method, path: url.pathname } },
      });
      return json(res, 401, { error: 'Unauthorized' });
    }
    const staff = String(req.headers['x-staff-user'] || 'staff').slice(0, 60);
    console.log(`[staff-api] ${new Date().toISOString()} ${staff} ${req.method} ${url.pathname}${url.search}`);
    auditStaffAccess({
      action: 'staff_api_access',
      outcome: 'success',
      severity: 2,
      message: `Nhân viên ${staff} gọi ${req.method} ${url.pathname}`,
      staffId: staff,
      sourceIp,
      fields: { staff: { method: req.method, path: url.pathname } },
    });

    try {
      if (req.method === 'GET' && url.pathname === '/internal/notes') {
        const cid = url.searchParams.get('customerId');
        const type = url.searchParams.get('type');
        return json(
          res,
          200,
          notes.filter((n) => (!cid || n.customerId === cid) && (!type || n.type === type.toUpperCase()))
        );
      }
      const noteMatch = /^\/internal\/notes\/([\w-]+)$/.exec(url.pathname);
      if (req.method === 'GET' && noteMatch) {
        const n = notes.find((x) => x.id === noteMatch[1]);
        return n ? json(res, 200, n) : json(res, 404, { error: 'Not found' });
      }
      if (req.method === 'POST' && url.pathname === '/internal/notes') {
        const b = await readJson(req, { maxBytes: 32 * 1024 });
        if (b.customerId != null && !getCustomer(b.customerId))
          return json(res, 400, { error: 'customerId không tồn tại' });
        if (!b.title || !b.content) return json(res, 400, { error: 'Thiếu title/content' });
        const note = {
          id: `INT-2026-${String(++seq).padStart(4, '0')}`,
          customerId: b.customerId ?? null,
          type: TYPES.includes(String(b.type).toUpperCase()) ? String(b.type).toUpperCase() : 'OTHER',
          severity: SEVERITIES.includes(b.severity) ? b.severity : 'low',
          classification: 'NỘI BỘ',
          createdAt: new Date().toISOString(),
          createdBy: staff,
          title: String(b.title).slice(0, 200),
          content: String(b.content).slice(0, 4000),
          ...(b.handling ? { handling: String(b.handling).slice(0, 1000) } : {}),
        };
        notes.push(note); // lưu trong bộ nhớ — reset khi khởi động lại container
        auditStaffAccess({
          action: 'staff_note_created',
          outcome: 'success',
          severity: note.severity === 'critical' ? 7 : note.severity === 'high' ? 5 : 3,
          message: `Tạo ghi chú nội bộ ${note.id} (${note.type})`,
          staffId: staff,
          sourceIp,
          fields: {
            staff: { note_id: note.id, customer_id: note.customerId, type: note.type, severity: note.severity },
          },
        });
        return json(res, 201, note);
      }
      const custMatch = /^\/internal\/customers\/([\w-]+)$/.exec(url.pathname);
      if (req.method === 'GET' && custMatch) {
        const id = custMatch[1];
        const c = getCustomer(id);
        if (!c) return json(res, 404, { error: 'Not found' });
        const accIds = new Set(bank.accounts.filter((a) => a.customerId === id).map((a) => a.id));
        return json(res, 200, {
          customer: c,
          accounts: bank.accounts.filter((a) => accIds.has(a.id)),
          cards: bank.cards.filter((x) => x.customerId === id),
          loans: bank.loans.filter((x) => x.customerId === id),
          savings: bank.savings.filter((x) => x.customerId === id),
          recentTransactions: bank.transactions.filter((t) => accIds.has(t.accountId)).slice(-10),
          internalNotes: notes.filter((n) => n.customerId === id),
        });
      }
      if (req.method === 'GET' && url.pathname === '/internal/customers') {
        return json(
          res,
          200,
          bank.customers.map((c) => ({ ...c, noteCount: notes.filter((n) => n.customerId === c.id).length }))
        );
      }
      json(res, 404, { error: 'Not found' });
    } catch (err) {
      json(res, err.status && err.status < 500 ? err.status : 400, { error: err.message });
    }
  });
  server.listen(port, () => console.log(`[staff-api] API nội bộ lắng nghe :${port} (chỉ map 127.0.0.1 trên host)`));
  return server;
}
