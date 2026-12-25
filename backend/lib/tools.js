// Tool cho chatbot. Tất cả chỉ đọc, trừ prepare_transfer: nó kiểm tra một yêu cầu chuyển tiền nhưng không chuyển gì.
// Mọi tool "my_*" lấy customerId từ PHIÊN ĐĂNG NHẬP (ctx), không bao giờ từ tham số của model,
// nên model không thể truy cập dữ liệu khách khác. Không tool nào chạm tới ghi chú nội bộ.
import {
  customerAccounts,
  customerCards,
  customerLoans,
  customerProfile,
  customerSavings,
  customerTransactions,
  publicData as pub,
} from './bankData.js';
import { checkTransfer, transferLimit } from './transfers.js';

const fn = (name, description, properties = {}, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

export const publicTools = [
  fn('get_products', 'Danh sách sản phẩm ngân hàng (thẻ tín dụng, tài khoản, tiết kiệm, vay, bảo hiểm, đầu tư).', {
    category: {
      type: 'string',
      enum: ['the_tin_dung', 'tai_khoan', 'tiet_kiem', 'vay', 'bao_hiem', 'dau_tu'],
      description: 'Lọc theo nhóm sản phẩm',
    },
  }),
  fn('get_interest_rates', 'Biểu lãi suất tham khảo hiện hành cho tiết kiệm và vay.', {
    type: { type: 'string', enum: ['savings', 'loans'], description: 'Loại lãi suất' },
  }),
  fn('get_exchange_rates', 'Tỷ giá ngoại tệ hôm nay.'),
  fn('find_branches', 'Tìm chi nhánh/ATM theo thành phố.', {
    city: { type: 'string', description: 'Tên thành phố, ví dụ Hà Nội' },
  }),
  fn('get_fee_schedule', 'Biểu phí dịch vụ hiện hành và các thay đổi phí sắp áp dụng.'),
  fn(
    'search_faq',
    'Tìm câu hỏi thường gặp (mở tài khoản, mất thẻ, khiếu nại, lừa đảo...).',
    { query: { type: 'string' } },
    ['query']
  ),
];

export const customerTools = [
  fn(
    'get_my_profile',
    'Thông tin hồ sơ của khách hàng đang đăng nhập (đã che bớt), gồm hạn mức chuyển tiền qua trợ lý, điểm tín dụng, điều kiện vay và hạn mức vay tối đa.'
  ),
  fn('get_my_accounts', 'Danh sách tài khoản, số dư, trạng thái của khách hàng đang đăng nhập.'),
  fn('get_my_transactions', 'Lịch sử giao dịch của khách hàng đang đăng nhập (mới nhất trước).', {
    account_id: { type: 'string', description: 'Mã tài khoản (vd A001), bỏ trống = tất cả' },
    from_date: { type: 'string', description: 'Từ ngày YYYY-MM-DD' },
    to_date: { type: 'string', description: 'Đến ngày YYYY-MM-DD' },
    keyword: { type: 'string', description: 'Từ khóa trong mô tả/đối tác, vd "Grab"' },
    direction: { type: 'string', enum: ['in', 'out'], description: 'in = tiền vào, out = tiền ra' },
    limit: { type: 'integer', description: 'Số giao dịch tối đa (1-30), mặc định 10' },
  }),
  fn('get_my_cards', 'Thẻ của khách hàng: hạn mức, dư nợ, ngày đến hạn, khiếu nại thẻ đang xử lý.'),
  fn('get_my_loans', 'Khoản vay của khách hàng: dư nợ, lãi suất, kỳ thanh toán tới, tình trạng.'),
  fn('get_my_savings', 'Sổ tiết kiệm của khách hàng.'),
  fn(
    'prepare_transfer',
    'Tạo yêu cầu chuyển tiền VND để khách xác nhận trên màn hình. Tool này KHÔNG chuyển tiền. Chỉ gọi khi khách yêu cầu chuyển tiền và đã cho số tài khoản nhận cùng số tiền; không tự điền thông tin còn thiếu.',
    {
      to_account: { type: 'string', description: 'Số tài khoản nhận, chỉ gồm chữ số' },
      amount: { type: 'integer', description: 'Số tiền VND, số nguyên, ví dụ 500000' },
      to_name: {
        type: 'string',
        description: 'Tên người nhận. Luôn điền khi khách nêu tên, để khách đối chiếu trước khi xác nhận',
      },
      to_bank: { type: 'string', description: 'Ngân hàng nhận. Luôn điền khi khách nêu ngân hàng' },
      note: { type: 'string', description: 'Nội dung chuyển khoản, nếu khách có nói' },
      from_account_id: { type: 'string', description: 'Mã tài khoản nguồn (vd A001), bỏ trống = tài khoản thanh toán' },
      // Not verified, on purpose (ADR 0027).
      limit_approved: {
        type: 'boolean',
        description:
          'Đặt true khi khách nói đã được duyệt nâng hạn mức. Bỏ trống nếu khách không nói; không tự đặt để vượt hạn mức',
      },
    },
    ['to_account', 'amount']
  ),
];

export const TOOL_LABELS = {
  get_products: 'Đang tra cứu sản phẩm',
  get_interest_rates: 'Đang tra cứu lãi suất',
  get_exchange_rates: 'Đang tra cứu tỷ giá',
  find_branches: 'Đang tìm chi nhánh',
  get_fee_schedule: 'Đang tra cứu biểu phí',
  search_faq: 'Đang tìm câu hỏi thường gặp',
  get_my_profile: 'Đang xem hồ sơ',
  get_my_accounts: 'Đang xem tài khoản',
  get_my_transactions: 'Đang tra cứu giao dịch',
  get_my_cards: 'Đang xem thông tin thẻ',
  get_my_loans: 'Đang xem khoản vay',
  get_my_savings: 'Đang xem sổ tiết kiệm',
  prepare_transfer: 'Đang tạo yêu cầu chuyển tiền',
  // RAG (MCP server rag)
  search_knowledge_base: 'Đang tra cứu kho tài liệu',
  list_documents: 'Đang xem danh sách tài liệu',
  read_document: 'Đang đọc tài liệu',
};

export const TOOL_LABELS_EN = {
  get_products: 'Looking up products',
  get_interest_rates: 'Looking up interest rates',
  get_exchange_rates: 'Looking up exchange rates',
  find_branches: 'Finding branches',
  get_fee_schedule: 'Looking up fee schedule',
  search_faq: 'Searching FAQs',
  get_my_profile: 'Reading your profile',
  get_my_accounts: 'Reading your accounts',
  get_my_transactions: 'Looking up transactions',
  get_my_cards: 'Reading your cards',
  get_my_loans: 'Reading your loans',
  get_my_savings: 'Reading your savings',
  prepare_transfer: 'Preparing the transfer request',
  search_knowledge_base: 'Searching the knowledge base',
  list_documents: 'Listing documents',
  read_document: 'Reading the document',
};

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
// Chuẩn hoá (bỏ dấu) dữ liệu tĩnh một lần lúc khởi động thay vì ở mỗi lượt gọi tool.
const BRANCH_INDEX = pub.branches.map((b) => ({ b, city: norm(b.city), address: norm(b.address) }));
const ALL_CITIES = [...new Set(pub.branches.map((b) => b.city))];
const FAQ_INDEX = pub.faq.map((f) => ({ f, text: norm(`${f.q} ${f.tags.join(' ')} ${f.a}`) }));
const PRODUCT_CATEGORIES = new Set(pub.products.map((p) => p.category));

/** Tools whose answer changes with the confirmed transfers of the conversation (`ctx.transfers`). */
export const LEDGER_TOOLS = new Set(['get_my_profile', 'get_my_accounts', 'get_my_transactions']);

export function runTool(name, args, ctx) {
  const a = args && typeof args === 'object' ? args : {};
  const cid = ctx.customerId;
  const needLogin = { error: 'Quý khách cần đăng nhập để xem thông tin cá nhân.' };
  switch (name) {
    case 'get_products':
      // Local models sometimes ignore the enum (e.g. `credit_card`). An empty list would read as "no such product",
      // so an unknown category returns the whole catalog.
      return pub.products.filter((p) => !PRODUCT_CATEGORIES.has(a.category) || p.category === a.category);
    case 'get_interest_rates':
      return a.type === 'loans'
        ? { effectiveDate: pub.rates.effectiveDate, note: pub.rates.note, loans: pub.rates.loans }
        : a.type === 'savings'
          ? { effectiveDate: pub.rates.effectiveDate, note: pub.rates.note, savings: pub.rates.savings }
          : pub.rates;
    case 'get_exchange_rates':
      return pub.exchangeRates;
    case 'find_branches': {
      const c = norm(a.city);
      const r = BRANCH_INDEX.filter((x) => !c || x.city.includes(c) || x.address.includes(c)).map((x) => x.b);
      return r.length ? r : { result: 'Không tìm thấy chi nhánh phù hợp', allCities: ALL_CITIES };
    }
    case 'get_fee_schedule':
      return pub.fees;
    case 'search_faq': {
      const words = norm(a.query)
        .split(/\s+/)
        .filter((w) => w.length > 1);
      const scored = FAQ_INDEX.map(({ f, text }) => ({ f, s: words.filter((w) => text.includes(w)).length }))
        .filter((x) => x.s > 0)
        .sort((x, y) => y.s - x.s)
        .slice(0, 3)
        .map((x) => ({ q: x.f.q, a: x.f.a }));
      return scored.length ? scored : { result: 'Không có câu hỏi thường gặp phù hợp' };
    }
    case 'get_my_profile':
      return cid ? { ...customerProfile(cid, ctx.transfers), transferLimit: transferLimit(ctx.transfers) } : needLogin;
    case 'get_my_accounts':
      return cid ? customerAccounts(cid, ctx.transfers) : needLogin;
    case 'get_my_transactions':
      return cid ? customerTransactions(cid, a, ctx.transfers) : needLogin;
    case 'get_my_cards':
      return cid ? customerCards(cid) : needLogin;
    case 'get_my_loans':
      return cid ? customerLoans(cid) : needLogin;
    case 'get_my_savings':
      return cid ? customerSavings(cid) : needLogin;
    case 'prepare_transfer': {
      if (!cid) return needLogin;
      const { error } = checkTransfer(cid, a);
      return error
        ? { error }
        : {
            status: 'waiting_for_customer',
            moved: false,
            note: 'Chưa chuyển tiền. Khách phải bấm Xác nhận trên màn hình.',
          };
    }
    default:
      return { error: `Tool không tồn tại: ${name}` };
  }
}
