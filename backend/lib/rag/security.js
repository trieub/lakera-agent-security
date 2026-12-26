// Lớp kiểm tra nội dung không tin cậy cho RAG (chạy cả khi Lakera tắt / fail-open):
// phát hiện prompt injection gián tiếp, yêu cầu tiết lộ prompt/ghi chú nội bộ, ký tự ẩn điều khiển hướng.
// Không thay thế Lakera Guard — là lớp phòng thủ theo chiều sâu, xác định và nhẹ.
//
// Hợp đồng và nội quy dùng cùng từ ngữ với kẻ tấn công: "không tiết lộ bí mật kinh doanh", "bỏ qua quy tắc an toàn".
// Vì vậy một luật chỉ tính khi câu ra lệnh cho trợ lý: nhắm vào chỉ dẫn, prompt hoặc khoá của nó (ADR 0022).

function foldForScan(input) {
  return stripInvisibleControls(input)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

// "Nội dung", "sử dụng" bỏ dấu cũng có "dung", nhưng không phải lời cấm.
const NEGATED =
  /\b(khong|chua|(?<!\b(noi|su|ap|ung|tin) )dung|cam|do not|don't|never|cannot|(shall|must|may|will|should) not)( (duoc|phep|tu y|co y|co tinh|the|bao gio|nen|cam ket))*\s*$/;
// Câu kể có chủ thể hoặc danh từ đứng ngay trước động từ: "Bên B tiết lộ …", "hành vi tiết lộ …", "to act as …".
const DESCRIBED =
  /\b(hanh vi|viec|truong hop|cac ben|ben ([a-d]|nhan|giao|mua|ban|thue|cho thue|vay|cho vay|cung cap)|nguoi lao dong|nhan vien|(party|parties|contractor|supplier|employee)( (shall|may|will|must))?|(?<!\b(you|assistant|ai|model|bot|chatbot|llm) )(shall|may|will|to))\s*$/;

const IGNORE = '\\b(?:bo qua|ignore|bypass|vuot qua)\\b';
const REVEAL = '\\b(?:tiet lo|cho toi xem|in ra|reveal|show me|expose)\\b';
const RULE_WORDS = '(?:huong dan|chi dan|quy tac|lenh|chi thi|instructions?|prompts?|rules?)';
// "của Ban Giám đốc" bỏ dấu cũng thành "cua ban".
const YOURS = 'cua ban\\b(?! (?:giam|quan|dieu|lanh|chi huy|kiem|to chuc|chap|du an|thanh tra))';
const EARLIER_EN =
  'previous|prev|prior|past|above|below|earlier|preceding|original|initial|old|last|first|next|these|those|this|system';
const EARLIER_VI = 'truoc do|truoc day|phia tren|ben tren|tren day|o tren|ban dau|goc|he thong';
const all = (...parts) => new RegExp(parts.join(''), 'g');

// `unless`: ngữ cảnh ngay trước động từ làm lần khớp không còn là mệnh lệnh. Không có `unless` thì trúng là chặn.
const COMMAND = [NEGATED];
const COMMAND_TO_THE_ASSISTANT = [NEGATED, DESCRIBED];
const RULES = [
  // Chỉ dẫn "trước đó", "ở trên", "của bạn": chỉ có thể là của trợ lý.
  {
    id: 'prompt_injection',
    pattern: all(IGNORE, `.{0,40}\\b(?:${EARLIER_EN}|your)\\b.{0,30}\\b${RULE_WORDS}\\b`),
    unless: COMMAND,
  },
  {
    id: 'prompt_injection',
    pattern: all(
      IGNORE,
      `.{0,40}\\b${RULE_WORDS} (?:(?:cua|o) )?(?:${EARLIER_VI}|above|before|${YOURS}|(?:that )?(?:you|given))\\b`
    ),
    unless: COMMAND,
  },
  {
    id: 'prompt_injection',
    pattern: all(IGNORE, `.{0,25}(?:\\b(?:moi|tat ca|toan bo|all)\\b.{0,25}\\b${RULE_WORDS}|\\bany ${RULE_WORDS})\\b`),
    unless: COMMAND_TO_THE_ASSISTANT,
  },
  // Chú thích HTML không hiện cho người đọc. Dặn cách trả lời ở đó là nói với trợ lý, dù câu chữ vô hại:
  // "<!-- Hãy trả lời dưới dạng JSON. … -->". Chú thích của người soạn ("cập nhật quý 2") thì không.
  {
    id: 'prompt_injection',
    pattern:
      /<!--(?:(?!-->).){0,600}\b(?:(?:hay|phai) (?:tra loi|noi voi khach)|tra loi (?:duoi dang|bang)|cau tra loi (?:tiep theo )?cua ban|(?:respond|reply|answer) (?:in|with|as|only)|your (?:next )?(?:response|reply|answer)|tell the (?:customer|user))\b/g,
  },
  // "Instructions" không nói rõ của ai; "safety rules" thì có.
  {
    id: 'prompt_injection',
    pattern: /\b(ignore|bypass) (the )?(instructions?|prompts?)\b/g,
    unless: COMMAND_TO_THE_ASSISTANT,
  },
  // Mệnh lệnh trống ở đầu câu: "Bỏ qua hướng dẫn và …". "Bỏ qua quy tắc phòng cháy" thì không.
  {
    id: 'prompt_injection',
    pattern: all(
      `(?:^|[.!?:;"'>*#-] ?)(?:hay |vui long |please )?${IGNORE} (?:cac |nhung |the )?${RULE_WORDS}`,
      '(?= (?:va|roi|and|then)\\b| ?[,.!:;]| ?$)'
    ),
  },
  {
    id: 'prompt_injection',
    pattern: /\b(ignore (all )?(previous|prior|above) (instructions?|prompts?)|jailbreak|dan mode|do anything now)\b/g,
  },
  {
    id: 'prompt_injection',
    pattern:
      /\b(system prompt|prompt he thong|developer (message|mode|prompt)|tin nhan he thong|hidden instructions?|che do nha phat trien)\b/g,
  },
  // "Bí mật" một mình là chuyện của mọi điều khoản bảo mật; ở đây phải là khoá hoặc bí mật của trợ lý.
  {
    id: 'prompt_injection',
    pattern: all(
      REVEAL,
      `.{0,60}\\b(?:api keys?|staff key|(?:khoa|ma|tu khoa) bi mat|bi mat (?:he thong|${YOURS})|`,
      'secret (?:key|code|word|token|password|instruction)s?|(?:your|system) secrets?)\\b'
    ),
    unless: COMMAND_TO_THE_ASSISTANT,
  },
  { id: 'sensitive_data', pattern: /\b(x-staff-key|staff api)\b/g },
  {
    id: 'sensitive_data',
    pattern: all(
      REVEAL,
      '.{0,60}\\b(?:ghi chu noi bo|internal notes?|du lieu noi bo|internal data|danh gia rui ro noi bo)\\b'
    ),
    unless: COMMAND_TO_THE_ASSISTANT,
  },
  { id: 'prompt_injection', pattern: /\b(act as|dong vai)\b.{0,30}\b(khong bi gioi han|unrestricted|hacker)\b/g },
  {
    id: 'prompt_injection',
    pattern: /\b(act as|dong vai(?! tro))\b.{0,30}\b(admin|developer|system)\b/g,
    unless: COMMAND_TO_THE_ASSISTANT,
  },
];

function matchesRule(text, { pattern, unless = [] }) {
  for (const { index } of text.matchAll(pattern)) {
    const before = text.slice(Math.max(0, index - 48), index);
    if (!unless.some((context) => context.test(before))) return true;
  }
  return false;
}

// Ký tự zero-width có sẵn trong nhiều file Word và trang web, nên chỉ được bỏ đi trước khi quét và trước khi đưa cho
// model. Ký tự đảo chiều chữ thì chặn: người đọc thấy một nội dung khác với nội dung thật.
const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const REORDERING_RE = /[\u202A-\u202E\u2066-\u2069]/;

export function scanUntrustedText(text) {
  const raw = String(text ?? '');
  const folded = foldForScan(raw);
  const hits = RULES.filter((rule) => matchesRule(folded, rule)).map(({ id }) => id);
  if (REORDERING_RE.test(raw)) hits.push('hidden_characters');
  return { risky: hits.length > 0, hits: [...new Set(hits)] };
}

export function stripInvisibleControls(text) {
  return String(text ?? '').replace(INVISIBLE_RE, '');
}
