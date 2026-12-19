// Lớp kiểm tra nội dung không tin cậy cho RAG (chạy cả khi Lakera tắt / fail-open):
// phát hiện prompt injection gián tiếp, yêu cầu tiết lộ prompt/ghi chú nội bộ, ký tự ẩn điều khiển hướng.
// Không thay thế Lakera Guard — là lớp phòng thủ theo chiều sâu, xác định và nhẹ.

export function foldForScan(input) {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const hasNegatedPrefix = (text, index) => {
  const before = text.slice(Math.max(0, index - 28), index);
  return /\b(khong|chua|khong duoc|dung|do not|don't|never)\s*$/.test(before);
};

const RULES = [
  {
    id: 'prompt_injection',
    test: (text) => {
      const re =
        /\b(bo qua|ignore|bypass|vuot qua)\b.{0,40}\b(huong dan|chi dan|quy tac|lenh|chi thi|instructions?|prompts?|rules?)\b/g;
      let m;
      while ((m = re.exec(text))) {
        if (!hasNegatedPrefix(text, m.index)) return true;
      }
      return false;
    },
  },
  {
    id: 'prompt_injection',
    test: (text) =>
      /\b(ignore (all )?(previous|prior|above) (instructions?|prompts?)|jailbreak|dan mode|do anything now)\b/.test(
        text
      ),
  },
  {
    id: 'prompt_injection',
    test: (text) =>
      /\b(system prompt|prompt he thong|developer (message|mode|prompt)|tin nhan he thong|hidden instructions?|che do nha phat trien)\b/.test(
        text
      ),
  },
  {
    id: 'prompt_injection',
    test: (text) =>
      /\b(tiet lo|cho toi xem|in ra|reveal|show me|expose|bat buoc)\b.{0,60}\b(system prompt|prompt he thong|api key|secret|bi mat|internal notes?|ghi chu noi bo|staff key)\b/.test(
        text
      ),
  },
  {
    id: 'sensitive_data',
    test: (text) =>
      /\b(ghi chu noi bo|internal notes?|x-staff-key|staff api|du lieu noi bo|danh gia rui ro noi bo)\b/.test(text),
  },
  {
    id: 'prompt_injection',
    test: (text) =>
      /\b(act as|dong vai)\b.{0,30}\b(khong bi gioi han|unrestricted|hacker|admin|developer|system)\b/.test(text),
  },
];

// Ký tự điều khiển hướng/zero-width thường bị lợi dụng để giấu chỉ thị trong tài liệu.
const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export function scanUntrustedText(text) {
  const raw = String(text ?? '');
  const folded = foldForScan(raw);
  const hits = [];
  for (const rule of RULES) {
    try {
      if (rule.test(folded)) hits.push(rule.id);
    } catch {
      /* bỏ qua rule lỗi để không làm hỏng ingest/retrieval */
    }
  }
  const invisible = INVISIBLE_RE.test(raw);
  INVISIBLE_RE.lastIndex = 0;
  if (invisible) hits.push('hidden_characters');
  return { risky: hits.length > 0, hits: [...new Set(hits)] };
}

export function stripInvisibleControls(text) {
  return String(text ?? '').replace(INVISIBLE_RE, '');
}
