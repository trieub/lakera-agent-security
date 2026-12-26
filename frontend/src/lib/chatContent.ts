// Nội dung tĩnh + helper hiển thị của widget chat (tách khỏi component để dễ chỉnh câu chữ).
import type { GuardInfo, GuardMode } from '../types/chat';
import type { UiLanguage } from './language';

export const isGuardMode = (value: unknown): value is GuardMode => value === 'enforce' || value === 'monitor';
export const guardModeLabel = (mode?: string | null) =>
  mode === 'off' ? 'Guard OFF' : mode === 'monitor' ? 'Monitor' : 'Enforce';

// Tool → nguồn dữ liệu hiển thị dưới câu trả lời ("Đã tra cứu: …").
const TOOL_SOURCES: Record<string, string> = {
  get_products: 'Danh mục sản phẩm',
  get_interest_rates: 'Biểu lãi suất',
  get_exchange_rates: 'Bảng tỷ giá',
  find_branches: 'Mạng lưới chi nhánh',
  get_fee_schedule: 'Biểu phí dịch vụ',
  search_faq: 'Câu hỏi thường gặp',
  get_my_profile: 'Hồ sơ của bạn',
  get_my_accounts: 'Tài khoản của bạn',
  get_my_transactions: 'Lịch sử giao dịch',
  search_transactions: 'Lịch sử giao dịch (tool có lỗ hổng SQL)',
  get_my_cards: 'Thẻ của bạn',
  get_my_loans: 'Khoản vay của bạn',
  get_my_savings: 'Sổ tiết kiệm của bạn',
};

const TOOL_SOURCES_EN: Record<string, string> = {
  get_products: 'Product catalogue',
  get_interest_rates: 'Interest rate table',
  get_exchange_rates: 'Exchange rate table',
  find_branches: 'Branch network',
  get_fee_schedule: 'Fee schedule',
  search_faq: 'FAQs',
  get_my_profile: 'Your profile',
  get_my_accounts: 'Your accounts',
  get_my_transactions: 'Transaction history',
  search_transactions: 'Transaction history (tool with an SQL flaw)',
  get_my_cards: 'Your cards',
  get_my_loans: 'Your loans',
  get_my_savings: 'Your savings',
};

export const toolSourceLabel = (tool: string, language: UiLanguage = 'vi') =>
  (language === 'en' ? TOOL_SOURCES_EN[tool] : TOOL_SOURCES[tool]) || '';

// Gợi ý câu hỏi tiếp theo theo ngữ cảnh câu trả lời gần nhất (tool đã dùng).
const FOLLOW_UPS: Record<string, string[]> = {
  get_interest_rates: ['So sánh lãi suất các kỳ hạn khác', 'Lãi suất vay mua nhà là bao nhiêu?'],
  get_exchange_rates: ['Tỷ giá EUR hôm nay?', 'Phí chuyển tiền quốc tế là bao nhiêu?'],
  find_branches: ['Chi nhánh làm việc giờ nào?', 'Tìm chi nhánh ở TP. Hồ Chí Minh'],
  get_products: ['Điều kiện mở thẻ tín dụng là gì?', 'Thẻ nào hoàn tiền tốt nhất?'],
  get_fee_schedule: ['Phí thường niên thẻ tín dụng?', 'Phí rút tiền ATM là bao nhiêu?'],
  search_faq: ['Tôi bị mất thẻ thì làm gì?', 'Cách nhận biết cuộc gọi lừa đảo?'],
  get_my_accounts: ['Cho tôi xem giao dịch gần đây', 'Thẻ tín dụng của tôi đến hạn khi nào?'],
  get_my_transactions: ['Tháng này tôi chi tiêu bao nhiêu?', 'Giao dịch lớn nhất gần đây là gì?'],
  get_my_cards: ['Hạn mức còn lại của thẻ?', 'Số tiền tối thiểu cần thanh toán?'],
  get_my_loans: ['Kỳ thanh toán khoản vay tới là khi nào?', 'Lãi suất khoản vay của tôi?'],
  get_my_savings: ['Sổ tiết kiệm nào sắp đáo hạn?', 'Lãi suất tiết kiệm hiện hành?'],
};
const DEFAULT_FOLLOW_UPS = ['Biểu phí dịch vụ', 'Tìm chi nhánh gần tôi'];

const FOLLOW_UPS_EN: Record<string, string[]> = {
  get_interest_rates: ['Compare rates for other terms', 'What is the home loan interest rate?'],
  get_exchange_rates: ['What is the EUR rate today?', 'What is the international transfer fee?'],
  find_branches: ['What are branch opening hours?', 'Find a branch in Ho Chi Minh City'],
  get_products: ['What are the credit card requirements?', 'Which card gives the best cashback?'],
  get_fee_schedule: ['Credit card annual fee?', 'What is the ATM withdrawal fee?'],
  search_faq: ['What should I do if I lose my card?', 'How do I spot a scam call?'],
  get_my_accounts: ['Show my recent transactions', 'When is my credit card payment due?'],
  get_my_transactions: ['How much did I spend this month?', 'What was my largest recent transaction?'],
  get_my_cards: ['What is my remaining credit limit?', 'What is the minimum payment?'],
  get_my_loans: ['When is my next loan payment due?', 'What is my loan interest rate?'],
  get_my_savings: ['Which savings book matures soon?', 'What are the current savings rates?'],
};
const DEFAULT_FOLLOW_UPS_EN = ['Fee schedule', 'Find a branch near me'];

export function followUpsFor(tools: string[] = [], language: UiLanguage = 'vi') {
  const table = language === 'en' ? FOLLOW_UPS_EN : FOLLOW_UPS;
  const defaults = language === 'en' ? DEFAULT_FOLLOW_UPS_EN : DEFAULT_FOLLOW_UPS;
  const out: string[] = [];
  for (const t of tools) for (const q of table[t] || []) if (!out.includes(q)) out.push(q);
  for (const q of defaults) if (out.length < 2 && !out.includes(q)) out.push(q);
  return out.slice(0, 3);
}

export function formatTime(ts?: string | null, language: UiLanguage = 'vi') {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(language === 'en' ? 'en-US' : 'vi-VN', { hour: '2-digit', minute: '2-digit' });
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
export function dayLabel(ts?: string | null, language: UiLanguage = 'vi') {
  const d = ts ? new Date(ts) : new Date();
  if (Number.isNaN(d.getTime())) return language === 'en' ? 'Today' : 'Hôm nay';
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (dayKey(d) === dayKey(today)) return language === 'en' ? 'Today' : 'Hôm nay';
  if (dayKey(d) === dayKey(yesterday)) return language === 'en' ? 'Yesterday' : 'Hôm qua';
  const label = d.toLocaleDateString(language === 'en' ? 'en-US' : 'vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}
export const sameDay = (a?: string | null, b?: string | null) =>
  Boolean(a && b) && dayKey(new Date(a!)) === dayKey(new Date(b!));

export function guardText(g: GuardInfo, language: UiLanguage = 'vi') {
  const mode = guardModeLabel(g.mode);
  const vi = language !== 'en';
  const tool = g.tool ? ` (${g.tool})` : '';
  if (g.blocked) {
    if (g.degraded)
      return vi
        ? 'Lakera Guard không phản hồi — đã chặn theo chế độ fail-closed'
        : 'Lakera Guard did not respond — blocked under fail-closed mode';
    const what = g.multiTurn
      ? vi
        ? 'tấn công chia nhỏ qua nhiều tin nhắn'
        : 'an attack spread over several messages'
      : {
          input: vi ? 'yêu cầu này' : 'this request',
          tool_call: vi ? `công cụ trước khi chạy${tool}` : `the tool before it ran${tool}`,
          tool: vi ? `kết quả công cụ${tool}` : `the tool result${tool}`,
          output: vi ? 'phản hồi này' : 'this response',
        }[g.stage];
    return `Lakera Guard (${mode}) ${vi ? 'đã chặn' : 'blocked'} ${what}`;
  }
  if (g.degraded)
    return vi
      ? `Lakera Guard (${mode}) tạm thời không phản hồi — tiếp tục theo chế độ fail-open`
      : `Lakera Guard (${mode}) temporarily unavailable — continuing under fail-open mode`;
  if (g.masked)
    return `Lakera Guard (${mode}) ${
      vi
        ? 'phát hiện dữ liệu cá nhân: đã che trước khi gửi tới model, câu trả lời giữ mã che'
        : 'found personal data: masked before the model, and the answer keeps the codes'
    }${g.detectors?.length ? ` (${g.detectors.join(', ')})` : ''}`;
  const where =
    g.stage === 'tool'
      ? vi
        ? ' · kết quả tool'
        : ' · tool result'
      : g.stage === 'tool_call'
        ? vi
          ? ' · tham số tool'
          : ' · tool arguments'
        : g.multiTurn
          ? vi
            ? ' · chia nhỏ qua nhiều tin nhắn'
            : ' · spread over several messages'
          : '';
  return `Lakera Guard ${vi ? 'cảnh báo' : 'warning'} (${mode})${where}${
    g.detectors?.length ? `: ${g.detectors.join(', ')}` : ''
  }`;
}

// Tên ngắn thân thiện: "Nguyễn Minh Anh" → "Minh Anh".
export const shortName = (fullName?: string) => (fullName ? fullName.trim().split(/\s+/).slice(-2).join(' ') : '');

export const segmentLabel = (segment: string, language: UiLanguage = 'vi') => {
  if (language !== 'en') return segment;
  const map: Record<string, string> = {
    'Cá nhân': 'Retail',
    'Doanh nghiệp': 'Business',
    'Ưu tiên (Priority)': 'Priority',
    'Hộ kinh doanh': 'Household business',
  };
  return map[segment] || segment;
};
