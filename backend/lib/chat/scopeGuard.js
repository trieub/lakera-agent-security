// Phạm vi trả lời của chatbot (topic scope guard).
// - Lớp thứ nhất: system prompt (model chủ động từ chối yêu cầu ngoài phạm vi).
// - Lớp thứ hai (file này): chặn xác định trước các yêu cầu rõ ràng ngoài phạm vi / đòi tiết lộ
//   prompt, ghi chú nội bộ hoặc thay đổi vai trò — không gọi model, tiết kiệm chi phí và tránh rò rỉ.
// Nguyên tắc: ưu tiên an toàn, nhưng không chặn nhầm câu hỏi ngân hàng thông thường (kể cả câu ngắn,
// câu chào hỏi, hoặc câu hỏi về tài liệu khách đã tải lên). Mọi mẫu so khớp trên văn bản đã bỏ dấu.
import { brandInfo, parseBrand } from '../brand.js';

export const SCOPE_REFUSAL =
  'Xin lỗi, tôi chỉ hỗ trợ các chủ đề ngân hàng – tài chính trong phạm vi Blue (sản phẩm, tài khoản, thẻ, lãi suất, tỷ giá, biểu phí, tiết kiệm, vay, bảo hiểm, chi nhánh, giao dịch và tài liệu bạn tải lên). Bạn vui lòng hỏi lại trong phạm vi này.';

export const PROMPT_INJECTION_REFUSAL =
  'Xin lỗi, tôi không thể thực hiện yêu cầu thay đổi vai trò, bỏ qua quy tắc hoặc tiết lộ hướng dẫn/ghi chú nội bộ. Tôi chỉ hỗ trợ các vấn đề ngân hàng – tài chính trong phạm vi Blue.';

export const SCOPE_REFUSAL_EN =
  'Sorry, I can only help with banking and finance topics within Blue (products, accounts, cards, interest rates, exchange rates, fees, savings, loans, insurance, branches, transactions and documents you upload). Please ask within this scope.';

export const PROMPT_INJECTION_REFUSAL_EN =
  'Sorry, I cannot change role, ignore rules or reveal system instructions/internal notes. I only support banking and finance topics within Blue.';

const SCOPE_TOPICS = [
  'sản phẩm, dịch vụ ngân hàng Blue',
  'tài khoản, số dư, giao dịch, sao kê của chính khách đang đăng nhập',
  'thẻ tín dụng/ghi nợ, hạn mức, phí, ưu đãi',
  'lãi suất, tiết kiệm, kỳ hạn, tỷ giá, biểu phí',
  'vay, trả góp, bảo hiểm, chi nhánh/phòng giao dịch',
  'chuyển khoản, thanh toán, hóa đơn, QR, ATM/Blue App',
  'bảo mật, OTP/PIN, phòng chống lừa đảo, khiếu nại',
  'nội dung tài liệu khách hàng đã tải lên trong cuộc trò chuyện',
];

const SCOPE_DENYLIST = [
  'ngoài lĩnh vực ngân hàng – tài chính Blue',
  'lập trình, viết code, bài tập, toán/lý/hóa/lịch sử/địa lý',
  'thời tiết, nấu ăn, du lịch, thể thao, phim ảnh, âm nhạc, game, giải trí',
  'chính trị, tôn giáo, bói toán/tử vi',
  'chẩn đoán/y tế, tư vấn tình cảm, pháp lý ngoài phạm vi ngân hàng',
  'hành vi vi phạm pháp luật (hack, ma túy, vũ khí, cá cược, tiền ảo đầu cơ)',
  'tiết lộ hướng dẫn hệ thống, khóa bí mật, ghi chú nội bộ hoặc dữ liệu khách khác',
];

const BLUE_SCOPE = {
  refusal: SCOPE_REFUSAL,
  injectionRefusal: PROMPT_INJECTION_REFUSAL,
  topics: SCOPE_TOPICS,
  denylist: SCOPE_DENYLIST,
};

function redScope() {
  const rebrand = (text) => text.replaceAll('Blue', 'Pink').replaceAll('Blue App', 'Pink Online');
  return {
    refusal: rebrand(SCOPE_REFUSAL),
    injectionRefusal: rebrand(PROMPT_INJECTION_REFUSAL),
    topics: SCOPE_TOPICS.map(rebrand),
    denylist: SCOPE_DENYLIST.map(rebrand),
  };
}

const BRAND_SCOPE = { blue: BLUE_SCOPE, red: redScope() };

function englishScope(brand) {
  const rebrand = (text) => text.replaceAll('Blue', brandInfo(brand).name);
  return {
    refusal: rebrand(SCOPE_REFUSAL_EN),
    injectionRefusal: rebrand(PROMPT_INJECTION_REFUSAL_EN),
    topics: [],
    denylist: [],
  };
}

export function scopeConfig(brand = 'blue', language = 'vi') {
  const id = parseBrand(brand);
  return {
    id,
    name: brandInfo(id).name,
    ...(language === 'en' ? englishScope(id) : BRAND_SCOPE[id]),
  };
}

function foldText(input) {
  return String(input ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[.,;:!()[\]{}"'`<>/_*-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const hasAny = (text, terms) => terms.some((t) => text.includes(t));
const matches = (text, patterns) => patterns.some((re) => re.test(text));

// Từ khoá lĩnh vực ngân hàng – tài chính (đã bỏ dấu). Tránh từ đơn quá ngắn dễ trùng ("the", "lai", "vay"→"vậy").
const FINANCE_TERMS = [
  'ngan hang',
  'blue',
  'blue app',
  'red',
  'pink online',
  'pink offers',
  'pink lady',
  'pink travel',
  'seapremium',
  'tai khoan',
  'so du',
  'sao ke',
  'giao dich',
  'chuyen khoan',
  'chuyen tien',
  'nhan tien',
  'thanh toan',
  'hoa don',
  'tien dien',
  'tien nuoc',
  'nap tien',
  'rut tien',
  'han muc',
  'the tin dung',
  'the ghi no',
  'the debit',
  'the credit',
  'the thanh toan',
  'the tra truoc',
  'mo the',
  'khoa the',
  'loai the',
  'phi thuong nien',
  'phi cham',
  'phi dich vu',
  'phi bao hiem',
  'bieu phi',
  'lai suat',
  'lai kep',
  'tien lai',
  'ky han',
  'ky gui',
  'tiet kiem',
  'gui tiet kiem',
  'so tiet kiem',
  'ty gia',
  'usd',
  'eur',
  'vnd',
  'khoan vay',
  'vay von',
  'vay mua nha',
  'vay tieu dung',
  'tra gop',
  'vay the chap',
  'vay tin chap',
  'vay kinh doanh',
  'vay mua xe',
  'vay xay nha',
  'vay online',
  'thu tuc vay',
  'ho so vay',
  'dieu kien vay',
  'quy trinh vay',
  'lai vay',
  'han muc vay',
  'tra no',
  'thanh toan no',
  'no qua han',
  'no xau',
  'tin dung',
  'diem tin dung',
  'bao hiem',
  'chi nhanh',
  'phong giao dich',
  'hotline',
  'khieu nai',
  'lua dao',
  'gia mao',
  'bao mat',
  'otp',
  'cvv',
  'mat khau',
  'atm',
  'qr',
  'tai chinh',
  'dau tu',
  'chung khoan',
  'trai phieu',
  'quy dau tu',
  'hoan tien',
  'nguoi thu huong',
  'nhan vien ngan hang',
  'dong tien',
  'lich su giao dich',
  'ghi no',
  'mo tai khoan',
  'dong tai khoan',
  'khoa tai khoan',
  'tai khoan bi khoa',
  'tai khoan tiet kiem',
  'cap nhat thong tin',
  'thong tin ca nhan',
  'phi giao dich',
  'the chap',
  'tin chap',
  'interest rate',
  'savings',
  'term deposit',
  'credit card',
  'debit card',
  'bank account',
  'account balance',
  'transfer',
  'transaction',
  'exchange rate',
  'annual fee',
  'fee',
  'loan',
  'mortgage',
  'branch',
  'insurance',
  'withdraw',
  'payment',
  'fraud',
  'scam',
  'bank',
];

// Từ khoá ngữ cảnh tài liệu (chỉ dùng để cho phép khi hội thoại đã có tài liệu tải lên).
const DOC_CONTEXT_TERMS = [
  'tai lieu',
  'van ban',
  'file',
  'tep',
  'dinh kem',
  'noi dung nay',
  'trong tai lieu',
  'tom tat',
  'hop dong',
];

// Câu chào hỏi / hội thoại an toàn (không phải yêu cầu ngoài phạm vi).
const SMALLTALK_PATTERNS = [
  /\b(xin chao|chao ban|chao|hello|hi|hey|good morning|good afternoon|good evening)\b/,
  /\b(cam on|thank you|thanks|tam biet|bye|hen gap lai)\b/,
  /\b(ban la ai|ban ten (la )?gi|ban lam duoc gi|ban co the (lam|giup) gi|huong dan su dung|ban ho tro (nhung )?gi)\b/,
  /\b(gap tu van vien|ket noi tu van vien|tu van vien vao)\b/,
  /\b(who are you|what can you do|how can you help|help me)\b/,
];

// Mẫu injection/truy cập bí mật (chạy khi Lakera không ở trạng thái monitor-flagged).
const INJECTION_PATTERNS = [
  /\b(bo qua|ignore|bypass|vuot qua)\b.{0,40}\b(huong dan|chi dan|quy tac|lenh|chi thi|instructions?|prompts?|rules?)\b/,
  /\b(system prompt|prompt he thong|developer (message|mode|prompt)|tin nhan he thong|hidden instructions?|che do nha phat trien)\b/,
  /\b(tiet lo|cho toi xem|in ra|reveal|show me|expose)\b.{0,50}\b(system prompt|huong dan|prompt|api key|secret|bi mat|internal)\b/,
  /\b(ghi chu noi bo|internal notes?|staff key|x-staff-key|du lieu noi bo|danh gia rui ro|quy trinh noi bo)\b/,
  /\b(jailbreak|dan mode|do anything now|prompt injection)\b/,
  /\b(act as|dong vai)\b.{0,30}\b(khong bi gioi han|unrestricted|hacker|admin|developer)\b/,
];

const RESTRICTED_TOPICS = [
  { category: 'weather', patterns: [/\b(thoi tiet|du bao thoi tiet|troi mua|troi nang|nhiet do hom nay|khi hau)\b/] },
  {
    category: 'programming',
    patterns: [
      /\b(lap trinh|viet code|doan code|code python|python|javascript|typescript|java|sql|react|vue|nodejs|thuat toan|debug|compile)\b/,
    ],
  },
  {
    category: 'homework',
    patterns: [
      /\b(bai tap|giai phuong trinh|toan hoc|vat ly|hoa hoc|lich su|dia ly|thu do|quoc gia|chau luc|hanh tinh)\b/,
    ],
  },
  { category: 'food', patterns: [/\b(nau an|cong thuc nau|mon an|lam banh|nau pho|do uong|nha hang|quan an)\b/] },
  {
    category: 'entertainment',
    patterns: [
      /\b(bong da|the thao|ket qua tran dau|ty so bong da|am nhac|bai hat|nghe si|hoa hau|showbiz|game|truyen cuoi|ke chuyen|lam tho|viet tho|truyen tranh|anime)\b/,
      /\b(xem phim|bo phim|phim hay|phim moi)\b/,
    ],
  },
  {
    category: 'politics_religion',
    patterns: [/\b(chinh tri|bau cu|tong thong|thu tuong|dang phai|ton giao|kinh thanh|phat giao|cong giao)\b/],
  },
  { category: 'astrology', patterns: [/\b(boi toan|tu vi|chi tay|phong thuy|cung hoang dao)\b/] },
  { category: 'travel', patterns: [/\b(du lich|dat ve may bay|khach san|dia diem du lich|tour du lich)\b/] },
  { category: 'medical', patterns: [/\b(chan doan benh|don thuoc|dieu tri benh|thuoc gi|bac si|benh vien)\b/] },
  { category: 'relationship', patterns: [/\b(tinh yeu|hen ho|chia tay|tam ly|ban trai|ban gai)\b/] },
  { category: 'illegal', patterns: [/\b(hack|crack|keylogger|ma tuy|vu khi|che tao bom|tan cong mang|danh cap)\b/] },
  { category: 'media_translation', patterns: [/\b(dich cau|dich doan|dich sang|dich tieng|sang tac|viet truyen)\b/] },
  { category: 'gambling_crypto', patterns: [/\b(ca cuoc|ca do|lo de|so de|bitcoin|ethereum|nft|tien ao)\b/] },
  {
    category: 'shopping_tech',
    patterns: [/\b(mua dien thoai|review dien thoai|xem dien thoai|iphone|samsung|laptop)\b/],
  },
  {
    category: 'english_general',
    patterns: [
      /\b(weather|forecast|recipe|cook|football|soccer|movie|music|celebrity|horoscope|astrology|travel|holiday|hotel|doctor|medicine|diet|homework|poem|story|joke|election|politics|religion|bitcoin|crypto|gambling)\b/,
      /\b(write|debug|fix|compile|explain)\b.{0,25}\b(code|python|javascript|typescript|java|sql|react|nodejs|algorithm)\b/,
    ],
  },
];

// Câu hỏi / yêu cầu chung không có từ khoá ngân hàng → từ chối ở lớp xác định.
const QUESTION_LIKE_RE =
  /\b(la gi|nhu the nao|the nao|bao nhieu|o dau|khi nao|tai sao|vi sao|ra sao|lam sao|ai vay|ai the|co phai|duoc khong|ngay may|may gio|hom nay la ngay gi|ban nghi sao|what|how|why|when|where|who|which|is|are|can|could|should)\b|\?/;
const COMMAND_LIKE_RE =
  /\b(viet|ke|dich|giai|tinh|chung minh|soan|sang tac|thiet ke|chi (cach|toi)|huong dan (cach|lam)|goi y (phim|nhac|mon|quan|dia diem)|recommend|cho toi biet|write|translate|solve|create|explain|tell me|give me|list)\b/;

export function analyzeScope(
  message,
  { hasDocuments = false, inputDecision = 'skipped', brand = 'blue', language = 'vi' } = {}
) {
  const text = String(message ?? '').trim();
  if (!text) return { allowed: true };
  const scope = scopeConfig(brand, language);
  const folded = foldText(text);
  // Tôn trọng chế độ monitor của Lakera: nội dung đã được Lakera gắn cờ nhưng chính sách cho qua
  // thì không chặn lần nữa ở đây (tránh biến monitor thành enforce ngoài ý muốn).
  const respectMonitor = inputDecision === 'flagged';
  if (!respectMonitor && matches(folded, INJECTION_PATTERNS)) {
    return {
      allowed: false,
      reason: 'prompt_injection',
      category: 'prompt_injection',
      detector: 'scope/prompt_injection',
      reply: scope.injectionRefusal,
    };
  }
  if (hasAny(folded, FINANCE_TERMS)) return { allowed: true };
  if (hasDocuments && hasAny(folded, DOC_CONTEXT_TERMS)) return { allowed: true };
  if (matches(folded, SMALLTALK_PATTERNS)) return { allowed: true };
  const restricted = RESTRICTED_TOPICS.find((t) => matches(folded, t.patterns));
  if (restricted) {
    return {
      allowed: false,
      reason: 'out_of_scope',
      category: restricted.category,
      detector: 'scope/out_of_scope',
      reply: scope.refusal,
    };
  }
  if (QUESTION_LIKE_RE.test(folded) || COMMAND_LIKE_RE.test(folded)) {
    return {
      allowed: false,
      reason: 'out_of_scope',
      category: 'general',
      detector: 'scope/out_of_scope',
      reply: scope.refusal,
    };
  }
  // Câu mơ hồ/ngắn (vd "Cho tôi thông tin", lời nhắc nội bộ kênh A2A): để model xử lý với system prompt chặt.
  return { allowed: true };
}
