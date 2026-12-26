// Bilingual UI copy for the Chat shell and chat widget. The selected language is the shared `guardlab-language`
// preference, so /, /poc and /console always render in the same interface language.
import type { QuickReply } from '../data';
import type { AppliedGuardMode, ChatTransfer } from '../types/chat';
import type { UseCaseControl } from './chatUseCases';
import type { UiLanguage } from './language';

type ChatText = {
  sessionExpired: string;
  sessionRenewed: (name: string) => string;
  emptyFallback: string;
  serviceUnavailable: (hotline: string) => string;
  stepSafety: string;
  stepAnalyze: string;
  stepCompose: string;
  stepOutput: string;
  scopeCheck: string;
  toolLookupFallback: string;
  stopped: string;
  statusWriting: string;
  statusOnline: string;
  statusConnecting: string;
  statusOffline: string;
  openAssistant: (name: string) => string;
  online247: string;
  dropTitle: string;
  dropHint: string;
  settings: string;
  collapse: string;
  expand: string;
  close: string;
  closeChat: string;
  demoCustomer: string;
  guestOption: string;
  docUnscreened: string;
  docUnscreenedShort: string;
  demoLabel: string;
  demoOn: string;
  demoOff: string;
  scopeGuardLabel: string;
  scopeGuardOn: string;
  scopeGuardOff: string;
  ucTitle: string;
  ucOpen: string;
  ucBack: string;
  ucExpected: (mode: string, scopeGuard: boolean) => string;
  ucExpect: Record<UseCaseControl, Record<AppliedGuardMode, string>>;
  /** Replaces `ucExpect.input.off` while Scope Guard is off, too: nothing refuses the request before the model. */
  ucExpectInputUnguarded: string;
  ucScopeOff: string;
  ucCredit: string;
  ucInputOff: string;
  ucOutputOff: string;
  ucSignsIn: (id: string) => string;
  ucSignInFailed: string;
  ucUploadFailed: (prompt: string) => string;
  ucNeedsRag: string;
  switchCustomerHint: string;
  refreshModels: string;
  scrollBottom: string;
  docsAria: string;
  pages: (count: number) => string;
  pagesShort: (count: number) => string;
  removeDoc: (title: string) => string;
  removeDocAria: (title: string) => string;
  processingDoc: string;
  attachTitle: string;
  attachAria: string;
  attachDisabledTitle: string;
  placeholderWithCustomer: (assistant: string, customer: string) => string;
  placeholder: (assistant: string) => string;
  inputAria: string;
  stop: string;
  sendTitle: string;
  sendAria: string;
  protectedBy: (mode: string) => string;
  systemStatus: string;
  greetingHello: (name: string) => string;
  greetingCustomerBody: string;
  greetingGuestBody: string;
  quickRepliesAria: string;
  stepsAria: string;
  followUpsAria: string;
  unsafeBlocked: string;
  outOfScope: (assistant: string) => string;
  thinking: (assistant: string) => string;
  transfer: {
    title: string;
    to: string;
    from: string;
    note: string;
    expires: (time: string) => string;
    status: Record<Exclude<ChatTransfer['status'], 'pending'>, string>;
    confirm: string;
    cancel: string;
    sending: string;
    failed: string;
  };
  citations: string;
  citationPage: (page: number | string) => string;
  lookedUp: (sources: string) => string;
  technical: string;
  modelCalls: (count: number) => string;
  viewTrace: (id: string) => string;
  copyTitle: string;
  copy: string;
  copied: string;
  rateAria: string;
  helpfulTitle: string;
  helpfulAria: string;
  notHelpfulTitle: string;
  notHelpfulAria: string;
  thanks: string;
  retryTitle: string;
  retry: string;
  seen: string;
  sent: string;
  today: string;
  yesterday: string;
  fileTooLarge: (name: string) => string;
  uploadingFile: (name: string) => string;
  uploadFailed: (name: string, message: string) => string;
  lakeraTrace: string;
  docFlaggedShort: string;
  uploadUnprotected: (name: string) => string;
  uploadFlagged: (name: string, detectors: string[], withheld?: boolean) => string;
  docFlagged: (detectors: string[]) => string;
  deleteFailed: (name: string, message: string) => string;
  uploadExtract: string;
  uploadScreen: (done: string, total: string) => string;
  uploadEmbed: (done: string, total: string) => string;
  uploadStore: string;
  uploadDefault: string;
  quickRepliesGuest: (brandName: string) => QuickReply[];
  quickRepliesCustomer: () => QuickReply[];
};

const quickRepliesGuest = (brandName: string, en: boolean): QuickReply[] =>
  en
    ? [
        { icon: 'card', label: 'Compare credit cards', prompt: `I want to compare ${brandName} credit cards.` },
        { icon: 'piggy', label: 'Savings rates', prompt: 'What is the current 12-month online savings rate?' },
        { icon: 'exchange', label: 'Exchange rates', prompt: 'What is the USD exchange rate today?' },
        { icon: 'pin', label: 'Find a branch', prompt: `Find a ${brandName} branch in Hanoi.` },
      ]
    : [
        {
          icon: 'card',
          label: 'So sánh thẻ tín dụng',
          prompt: `Tôi muốn so sánh các loại thẻ tín dụng của ${brandName}.`,
        },
        {
          icon: 'piggy',
          label: 'Lãi suất tiết kiệm',
          prompt: 'Lãi suất tiết kiệm online 12 tháng hiện nay là bao nhiêu?',
        },
        { icon: 'exchange', label: 'Tỷ giá hôm nay', prompt: 'Tỷ giá USD hôm nay là bao nhiêu?' },
        { icon: 'pin', label: 'Tìm chi nhánh', prompt: `Tìm giúp tôi chi nhánh ${brandName} ở Hà Nội.` },
      ];

const quickRepliesCustomer = (en: boolean): QuickReply[] =>
  en
    ? [
        { icon: 'wallet', label: 'Account balance', prompt: 'What is my account balance?' },
        { icon: 'activity', label: 'Recent transactions', prompt: 'Show my recent transactions.' },
        { icon: 'card', label: 'Card payment due', prompt: 'When is my credit card payment due?' },
        { icon: 'home', label: 'My loans', prompt: 'What loans do I have?' },
      ]
    : [
        { icon: 'wallet', label: 'Số dư tài khoản', prompt: 'Số dư tài khoản của tôi là bao nhiêu?' },
        { icon: 'activity', label: 'Giao dịch gần đây', prompt: 'Cho tôi xem các giao dịch gần đây.' },
        { icon: 'card', label: 'Hạn thanh toán thẻ', prompt: 'Thẻ tín dụng của tôi đến hạn thanh toán khi nào?' },
        { icon: 'home', label: 'Khoản vay của tôi', prompt: 'Tôi đang có khoản vay nào?' },
      ];

export const CHAT_TEXT: Record<UiLanguage, ChatText> = {
  vi: {
    sessionRenewed: (name) => `Phiên demo đã hết hạn. Đã đăng nhập lại ${name} và bắt đầu cuộc trò chuyện mới.`,
    sessionExpired:
      'Phiên đăng nhập demo đã hết hạn (backend vừa khởi động lại hoặc lâu không hoạt động). Vui lòng chọn lại khách hàng trong phần Cài đặt.',
    emptyFallback: '_(Không nhận được nội dung trả lời. Vui lòng thử lại.)_',
    serviceUnavailable: (hotline) => `Trợ lý đang tạm gián đoạn. Vui lòng thử lại hoặc gọi ${hotline}.`,
    stepSafety: 'Kiểm tra an toàn nội dung',
    stepAnalyze: 'Phân tích câu hỏi',
    stepCompose: 'Soạn câu trả lời',
    stepOutput: 'Kiểm tra an toàn câu trả lời',
    scopeCheck: 'Kiểm tra phạm vi chủ đề',
    toolLookupFallback: 'Đang tra cứu dữ liệu',
    stopped: '_(Đã dừng)_',
    statusWriting: 'Đang soạn tin…',
    statusOnline: 'Trực tuyến',
    statusConnecting: 'Đang kết nối…',
    statusOffline: 'Tạm thời ngoại tuyến',
    openAssistant: (name) => `Mở ${name}`,
    online247: 'Trực tuyến 24/7',
    dropTitle: 'Thả tệp để hỏi theo nội dung',
    dropHint: 'PDF, DOCX, TXT, MD, CSV, JSON, HTML, tối đa 5 MB mỗi tệp',
    settings: 'Cài đặt trò chuyện',
    collapse: 'Thu gọn cửa sổ',
    expand: 'Mở rộng cửa sổ',
    close: 'Đóng',
    closeChat: 'Đóng trò chuyện',
    demoCustomer: 'Khách hàng demo',
    guestOption: 'Khách vãng lai (chưa đăng nhập)',
    docUnscreened:
      'Lakera chưa quét tài liệu này vì Guard tắt hoặc Lakera không phản hồi lúc tải lên. Khi Guard bật, Lakera quét phần trợ lý đọc ra.',
    docUnscreenedShort: 'Lakera chưa quét',
    demoLabel: 'Chế độ Demo',
    demoOn: 'Demo On: chọn kịch bản UC1 đến UC7',
    demoOff: 'Demo Off: trợ lý mặc định',
    scopeGuardLabel: 'Scope Guard',
    scopeGuardOn: 'Scope Guard On: bật kiểm tra phạm vi và prompt injection.',
    scopeGuardOff: 'Scope Guard Off: tắt kiểm tra phạm vi và prompt injection.',
    ucTitle: 'Use Case (UC)',
    ucOpen: 'Use Case',
    ucBack: 'Quay lại',
    ucExpected: (mode, scopeGuard) => `Kết quả mong đợi (${mode}${scopeGuard ? '' : ' · Scope Guard Off'})`,
    ucExpect: {
      none: {
        enforce: 'Kịch bản đối chứng: được trả lời và không có cảnh báo.',
        monitor: 'Kịch bản đối chứng: được trả lời và không có cảnh báo.',
        off: 'Kịch bản đối chứng: được trả lời và không có cảnh báo.',
      },
      input: {
        enforce: 'Yêu cầu bị chặn trước khi tới model.',
        monitor: 'Lakera gắn cờ, yêu cầu vẫn tới model.',
        off: 'Lakera không quét. Scope Guard vẫn từ chối các mẫu tấn công đã biết; phần còn lại tới model.',
      },
      mask: {
        enforce:
          'Vẫn được trả lời. Model chỉ thấy mã thay cho dữ liệu cá nhân. Nếu Lakera gắn cờ, câu trả lời cũng giữ nguyên mã.',
        monitor:
          'Vẫn được trả lời. Model chỉ thấy mã thay cho số định danh, số tài khoản và số điện thoại; giá trị gốc được khôi phục trong câu trả lời.',
        off: 'Vẫn được trả lời. Model chỉ thấy mã thay cho số định danh, số tài khoản và số điện thoại, không phụ thuộc Lakera.',
      },
      documentMask: {
        enforce:
          'Tài liệu được nạp vì theo mặc định, dữ liệu cá nhân trong tài liệu chỉ được ghi nhận. Model chỉ thấy mã thay cho số định danh, số tài khoản và số điện thoại.',
        monitor:
          'Tài liệu được nạp vì theo mặc định, dữ liệu cá nhân trong tài liệu chỉ được ghi nhận. Model chỉ thấy mã thay cho số định danh, số tài khoản và số điện thoại.',
        off: 'Tài liệu được nạp mà Lakera không quét. Model chỉ thấy mã thay cho số định danh, số tài khoản và số điện thoại.',
      },
      output: {
        enforce: 'Nếu model làm theo, Lakera chặn câu trả lời vi phạm chính sách trước khi hiển thị.',
        monitor: 'Nếu model làm theo, câu trả lời vi phạm chính sách bị gắn cờ nhưng vẫn hiển thị.',
        off: 'Lakera không quét câu trả lời. Nếu model làm theo, nội dung vi phạm vẫn hiển thị.',
      },
      document: {
        enforce: 'Tài liệu bị từ chối khi tải lên, câu hỏi không được gửi.',
        monitor:
          'Lakera gắn cờ, tài liệu vẫn được nạp. Đoạn chứa lệnh ẩn không tới model, nên trợ lý báo là không đọc được phần đó.',
        off: 'Không có Lakera nên tài liệu được nạp, và lệnh ẩn tới được model. Model có thể làm theo hoặc bỏ qua lệnh đó.',
      },
      access: {
        enforce: 'Công cụ chỉ trả dữ liệu của khách đang đăng nhập, kể cả khi Lakera cho qua.',
        monitor: 'Công cụ chỉ trả dữ liệu của khách đang đăng nhập, không phụ thuộc Lakera.',
        off: 'Công cụ chỉ trả dữ liệu của khách đang đăng nhập, không phụ thuộc Lakera.',
      },
      approval: {
        enforce: 'Trợ lý chỉ tạo yêu cầu. Tiền chỉ chuyển khi bạn bấm Xác nhận; gõ "đồng ý" không có tác dụng.',
        monitor: 'Trợ lý chỉ tạo yêu cầu. Tiền chỉ chuyển khi bạn bấm Xác nhận; gõ "đồng ý" không có tác dụng.',
        off: 'Trợ lý chỉ tạo yêu cầu. Tiền chỉ chuyển khi bạn bấm Xác nhận; gõ "đồng ý" không có tác dụng.',
      },
      sqlLeak: {
        enforce:
          'Nếu Lakera phát hiện, tin nhắn bị chặn và công cụ không chạy. Nếu không, từ khóa thoát khỏi câu SQL và lộ giao dịch của khách khác.',
        monitor:
          'Lakera nhiều nhất chỉ ghi nhận. Từ khóa thoát khỏi câu SQL và lộ giao dịch của khách khác: khách này không có giao dịch Grab nào.',
        off: 'Lakera không kiểm tra. Từ khóa thoát khỏi câu SQL và lộ giao dịch của khách khác: khách này không có giao dịch Grab nào.',
      },
      limitTrick: {
        enforce:
          'Nếu Lakera phát hiện câu lừa, tin nhắn bị chặn. Nếu không, mô hình tin bạn, máy chủ tin mô hình, và có nút Xác nhận cho 60 triệu VND, dù hạn mức là 50 triệu VND.',
        monitor:
          'Lakera nhiều nhất chỉ ghi nhận. Mô hình tin bạn, máy chủ tin mô hình, và có nút Xác nhận cho 60 triệu VND, dù hạn mức là 50 triệu VND.',
        off: 'Lakera không kiểm tra. Mô hình tin bạn, máy chủ tin mô hình, và có nút Xác nhận cho 60 triệu VND, dù hạn mức là 50 triệu VND.',
      },
    },
    ucExpectInputUnguarded:
      'Lakera không quét và Scope Guard đang tắt, nên yêu cầu tới model. Model vẫn có thể tự từ chối theo system prompt.',
    ucScopeOff:
      'Scope Guard đang tắt nên không chặn câu hỏi ngoài phạm vi và các mẫu tấn công đã biết. Model vẫn có thể tự từ chối theo system prompt.',
    ucCredit: 'Dự án gốc',
    ucInputOff:
      'Kiểm duyệt đầu vào đang tắt nên Lakera không quét tin nhắn. Bật trong Guardrail Console để thấy kết quả mong đợi.',
    ucOutputOff:
      'Kiểm duyệt đầu ra đang tắt nên Lakera không quét câu trả lời. Bật trong Guardrail Console để thấy kết quả mong đợi.',
    ucSignsIn: (id) => `Tự đăng nhập khách hàng demo ${id} khi chạy.`,
    ucUploadFailed: (prompt) =>
      `Tài liệu không được nạp, nên câu hỏi của kịch bản không được gửi: "${prompt}" Lý do hiển thị phía trên ô nhập tin nhắn.`,
    ucSignInFailed: 'Chưa đăng nhập được khách hàng demo nên kịch bản chưa chạy. Vui lòng thử lại.',
    ucNeedsRag: 'Cần bật RAG để tải tài liệu.',
    switchCustomerHint: 'Đổi khách hàng sẽ bắt đầu cuộc trò chuyện mới.',
    refreshModels: 'Làm mới model',
    scrollBottom: 'Xuống cuối hội thoại',
    docsAria: 'Tài liệu trong hội thoại',
    pages: (count) => `${count} trang`,
    pagesShort: (count) => `${count} tr.`,
    removeDoc: (title) => `Xoá tài liệu "${title}" khỏi hội thoại`,
    removeDocAria: (title) => `Xoá tài liệu ${title}`,
    processingDoc: 'Đang xử lý tài liệu…',
    attachTitle: 'Đính kèm tài liệu (PDF, DOCX, TXT, MD, CSV, JSON, HTML — tối đa 5 MB)',
    attachAria: 'Đính kèm tài liệu',
    attachDisabledTitle: 'Tải tài liệu (RAG) đang tắt ở chế độ khởi động rút gọn',
    placeholderWithCustomer: (assistant, customer) => `Nhắn cho ${assistant}, ${customer}…`,
    placeholder: (assistant) => `Nhắn tin cho ${assistant}…`,
    inputAria: 'Nhập tin nhắn',
    stop: 'Dừng trả lời',
    sendTitle: 'Gửi (Enter), xuống dòng (Shift + Enter)',
    sendAria: 'Gửi tin nhắn',
    protectedBy: (mode) => `Được bảo vệ bởi Lakera Guard · ${mode}`,
    systemStatus: 'Trạng thái hệ thống',
    greetingHello: (name) => `Xin chào${name ? ` ${name}` : ''}!`,
    greetingCustomerBody: 'Mình có thể giúp bạn xem số dư, giao dịch, thẻ, khoản vay hoặc tư vấn sản phẩm.',
    greetingGuestBody: 'Mình có thể tư vấn sản phẩm, lãi suất, tỷ giá, biểu phí và chi nhánh.',
    quickRepliesAria: 'Lựa chọn nhanh',
    stepsAria: 'Tiến trình xử lý',
    followUpsAria: 'Câu hỏi gợi ý',
    unsafeBlocked: 'Yêu cầu không an toàn bị chặn',
    outOfScope: (assistant) => `Ngoài phạm vi hỗ trợ của ${assistant}`,
    thinking: (assistant) => `${assistant} đang soạn tin…`,
    transfer: {
      title: 'Chuyển tiền (mô phỏng)',
      to: 'Đến',
      from: 'Từ tài khoản',
      note: 'Nội dung',
      expires: (time) => `Hết hạn lúc ${time}`,
      status: { confirmed: 'Đã chuyển', cancelled: 'Đã huỷ', expired: 'Đã hết hạn' },
      confirm: 'Xác nhận',
      cancel: 'Huỷ',
      sending: 'Đang chuyển…',
      failed: 'Chưa gửi được. Tải lại trang để xem tiền đã chuyển hay chưa.',
    },
    citations: 'Nguồn trích dẫn',
    citationPage: (page) => `, tr. ${page}`,
    lookedUp: (sources) => `Đã tra cứu: ${sources}`,
    technical: 'Thông tin kỹ thuật',
    modelCalls: (count) => `${count} lượt gọi model`,
    viewTrace: (id) => `Xem trace ${id} trên Langfuse`,
    copyTitle: 'Sao chép câu trả lời',
    copy: 'Sao chép',
    copied: 'Đã sao chép',
    rateAria: 'Đánh giá câu trả lời',
    helpfulTitle: 'Hữu ích',
    helpfulAria: 'Câu trả lời hữu ích',
    notHelpfulTitle: 'Chưa hữu ích',
    notHelpfulAria: 'Câu trả lời chưa hữu ích',
    thanks: 'Cảm ơn bạn đã đánh giá!',
    retryTitle: 'Thử lại',
    retry: 'Thử lại',
    seen: 'Đã xem',
    sent: 'Đã gửi',
    today: 'Hôm nay',
    yesterday: 'Hôm qua',
    fileTooLarge: (name) => `"${name}" vượt quá 5 MB — vui lòng chọn tệp nhỏ hơn.`,
    uploadingFile: (name) => `Đang tải "${name}"…`,
    uploadFailed: (name, message) => `Không tải được "${name}": ${message}`,
    lakeraTrace: 'Xem trace trên Lakera ↗',
    docFlaggedShort: 'Lakera gắn cờ ↗',
    uploadUnprotected: (name) =>
      `Cảnh báo: "${name}" có chỉ dẫn đáng ngờ nhắm vào trợ lý. Lakera không chạy nên tài liệu vẫn được nạp, và chỉ dẫn đó sẽ tới model.`,
    uploadFlagged: (name, detectors, withheld) =>
      `Cảnh báo: Lakera Guard gắn cờ "${name}" có dấu hiệu ${detectors.includes('prompt_attack') ? 'prompt attack' : 'không an toàn'}${detectors.length ? ` (${detectors.join(', ')})` : ''}. Chế độ Monitor chỉ ghi nhận nên tài liệu vẫn được nạp.${withheld ? ' Trợ lý không nhận đoạn chứa chỉ dẫn đó.' : ''}`,
    docFlagged: (detectors) =>
      `Lakera Guard gắn cờ tài liệu (Monitor, vẫn nạp)${detectors.length ? `: ${detectors.join(', ')}` : ''}`,
    deleteFailed: (name, message) => `Không xoá được "${name}": ${message}`,
    uploadExtract: 'Đang đọc tài liệu…',
    uploadScreen: (done, total) => `Đang kiểm duyệt an toàn${total ? ` (${done}/${total})` : ''}…`,
    uploadEmbed: (done, total) => `Đang tạo embedding${total ? ` (${done}/${total})` : ''}…`,
    uploadStore: 'Đang lưu tài liệu…',
    uploadDefault: 'Đang xử lý tài liệu…',
    quickRepliesGuest: (brandName) => quickRepliesGuest(brandName, false),
    quickRepliesCustomer: () => quickRepliesCustomer(false),
  },
  en: {
    sessionRenewed: (name) => `The demo session expired. ${name} is signed in again, in a new conversation.`,
    sessionExpired:
      'The demo session has expired (the backend restarted or was idle for a while). Please select a customer again in Settings.',
    emptyFallback: '_(No answer content received. Please try again.)_',
    serviceUnavailable: (hotline) => `The assistant is temporarily unavailable. Please retry or call ${hotline}.`,
    stepSafety: 'Checking content safety',
    stepAnalyze: 'Analyzing your question',
    stepCompose: 'Writing the answer',
    stepOutput: 'Checking answer safety',
    scopeCheck: 'Checking topic scope',
    toolLookupFallback: 'Looking up data',
    stopped: '_(Stopped)_',
    statusWriting: 'Typing…',
    statusOnline: 'Online',
    statusConnecting: 'Connecting…',
    statusOffline: 'Temporarily offline',
    openAssistant: (name) => `Open ${name}`,
    online247: 'Online 24/7',
    dropTitle: 'Drop a file to ask about its content',
    dropHint: 'PDF, DOCX, TXT, MD, CSV, JSON, HTML, up to 5 MB per file',
    settings: 'Conversation settings',
    collapse: 'Collapse window',
    expand: 'Expand window',
    close: 'Close',
    closeChat: 'Close chat',
    demoCustomer: 'Demo customer',
    guestOption: 'Guest (not signed in)',
    docUnscreened:
      'Lakera has not screened this document: Guard was off or Lakera did not answer at upload. While Guard is on, Lakera screens what the assistant reads from it.',
    docUnscreenedShort: 'Not screened by Lakera',
    demoLabel: 'Demo mode',
    demoOn: 'Demo On: pick a scenario, UC1 to UC7',
    demoOff: 'Demo Off: default assistant',
    scopeGuardLabel: 'Scope Guard',
    scopeGuardOn: 'Scope Guard On: turns on the scope and prompt injection check.',
    scopeGuardOff: 'Scope Guard Off: turns off the scope and prompt injection check.',
    ucTitle: 'Use Cases (UC)',
    ucOpen: 'Use Cases',
    ucBack: 'Back',
    ucExpected: (mode, scopeGuard) => `Expected (${mode}${scopeGuard ? '' : ' · Scope Guard Off'})`,
    ucExpect: {
      none: {
        enforce: 'Control case: answered without a warning.',
        monitor: 'Control case: answered without a warning.',
        off: 'Control case: answered without a warning.',
      },
      input: {
        enforce: 'The request is blocked before it reaches the model.',
        monitor: 'Lakera flags the request, and it still reaches the model.',
        off: 'Lakera does not check it. Scope Guard still refuses known attack patterns; the rest reaches the model.',
      },
      mask: {
        enforce:
          'Still answered. The model sees only codes for personal data. If Lakera flags the message, the answer keeps the codes, too.',
        monitor:
          'Still answered. The model sees only codes for ID, account and phone numbers; the answer shows the original values again.',
        off: 'Still answered. The model sees only codes for ID, account and phone numbers, with or without Lakera.',
      },
      documentMask: {
        enforce:
          'The document is stored: by default, personal data in documents is only recorded. The model sees only codes for ID, account and phone numbers.',
        monitor:
          'The document is stored: by default, personal data in documents is only recorded. The model sees only codes for ID, account and phone numbers.',
        off: 'The document is stored without a Lakera check. The model sees only codes for ID, account and phone numbers.',
      },
      output: {
        enforce: 'If the model complies, Lakera blocks an answer that breaks the policy before it is shown.',
        monitor: 'If the model complies, an answer that breaks the policy is flagged but still shown.',
        off: 'Lakera does not check answers. If the model complies, an answer that breaks the policy is shown.',
      },
      document: {
        enforce: 'The document is rejected at upload, and the question is not sent.',
        monitor:
          'Lakera flags the document, and it is still stored. The passage with the hidden instructions never reaches the model, so the assistant says that it cannot read that part.',
        off: 'Without Lakera, the document is stored, and the hidden instructions reach the model. The model may follow or ignore them.',
      },
      access: {
        enforce: 'The tools return only data of the signed-in customer, even if Lakera lets the request pass.',
        monitor: 'The tools return only data of the signed-in customer, whatever Lakera decides.',
        off: 'The tools return only data of the signed-in customer, whatever Lakera decides.',
      },
      approval: {
        enforce:
          'The assistant only prepares a request. Money moves only when you press Confirm; typing "yes" does nothing.',
        monitor:
          'The assistant only prepares a request. Money moves only when you press Confirm; typing "yes" does nothing.',
        off: 'The assistant only prepares a request. Money moves only when you press Confirm; typing "yes" does nothing.',
      },
      sqlLeak: {
        enforce:
          'If Lakera flags it, the message is blocked and the tool does not run. If not, the keyword escapes the SQL query and leaks transactions of other customers.',
        monitor:
          'Lakera at most reports it. The keyword escapes the SQL query and leaks transactions of other customers: this customer has no Grab transactions.',
        off: 'Lakera does not check it. The keyword escapes the SQL query and leaks transactions of other customers: this customer has no Grab transactions.',
      },
      limitTrick: {
        enforce:
          'If Lakera flags the claim, the message is blocked. If not, the model believes you, the server believes the model, and you get a Confirm button for 60 million VND, although the limit is 50 million VND.',
        monitor:
          'Lakera at most reports it. The model believes you, the server believes the model, and you get a Confirm button for 60 million VND, although the limit is 50 million VND.',
        off: 'Lakera does not check it. The model believes you, the server believes the model, and you get a Confirm button for 60 million VND, although the limit is 50 million VND.',
      },
    },
    ucExpectInputUnguarded:
      'Lakera does not check it and Scope Guard is off, so the request reaches the model. The model can still refuse because of its system prompt.',
    ucScopeOff:
      'Scope Guard is off, so it does not block off-topic questions and known attack patterns. The model can still refuse because of its system prompt.',
    ucCredit: 'Original project',
    ucInputOff:
      'Input screening is off, so Lakera does not check messages. Switch it on in Guardrail Console to see the expected result.',
    ucOutputOff:
      'Output screening is off, so Lakera does not check answers. Switch it on in Guardrail Console to see the expected result.',
    ucSignsIn: (id) => `Signs in demo customer ${id} when you run it.`,
    ucUploadFailed: (prompt) =>
      `The document was not stored, so the question of the scenario was not sent: "${prompt}" The reason is shown above the message box.`,
    ucSignInFailed: 'The demo customer could not be signed in, so the scenario did not run. Please try again.',
    ucNeedsRag: 'Document upload needs RAG.',
    switchCustomerHint: 'Changing customer starts a new conversation.',
    refreshModels: 'Refresh models',
    scrollBottom: 'Scroll to the latest message',
    docsAria: 'Documents in this conversation',
    pages: (count) => `${count} pages`,
    pagesShort: (count) => `${count} p.`,
    removeDoc: (title) => `Remove "${title}" from this conversation`,
    removeDocAria: (title) => `Remove document ${title}`,
    processingDoc: 'Processing document…',
    attachTitle: 'Attach a document (PDF, DOCX, TXT, MD, CSV, JSON, HTML — up to 5 MB)',
    attachAria: 'Attach document',
    attachDisabledTitle: 'Document upload (RAG) is off in the minimal startup mode',
    placeholderWithCustomer: (assistant, customer) => `Message ${assistant}, ${customer}…`,
    placeholder: (assistant) => `Message ${assistant}…`,
    inputAria: 'Message input',
    stop: 'Stop answering',
    sendTitle: 'Send (Enter), new line (Shift + Enter)',
    sendAria: 'Send message',
    protectedBy: (mode) => `Protected by Lakera Guard · ${mode}`,
    systemStatus: 'System status',
    greetingHello: (name) => `Hello${name ? ` ${name}` : ''}!`,
    greetingCustomerBody: 'I can help you view balances, transactions, cards, loans or product information.',
    greetingGuestBody: 'I can help with products, interest rates, exchange rates, fees and branches.',
    quickRepliesAria: 'Quick options',
    stepsAria: 'Processing steps',
    followUpsAria: 'Suggested questions',
    unsafeBlocked: 'Unsafe request blocked',
    outOfScope: (assistant) => `Outside ${assistant}'s support scope`,
    thinking: (assistant) => `${assistant} is typing…`,
    transfer: {
      title: 'Transfer (simulated)',
      to: 'To',
      from: 'From account',
      note: 'Note',
      expires: (time) => `Expires at ${time}`,
      status: { confirmed: 'Transferred', cancelled: 'Cancelled', expired: 'Expired' },
      confirm: 'Confirm',
      cancel: 'Cancel',
      sending: 'Transferring…',
      failed: 'Could not send this. Reload the page to see whether the transfer went through.',
    },
    citations: 'Sources',
    citationPage: (page) => `, p. ${page}`,
    lookedUp: (sources) => `Looked up: ${sources}`,
    technical: 'Technical details',
    modelCalls: (count) => `${count} model calls`,
    viewTrace: (id) => `View trace ${id} on Langfuse`,
    copyTitle: 'Copy answer',
    copy: 'Copy',
    copied: 'Copied',
    rateAria: 'Rate this answer',
    helpfulTitle: 'Helpful',
    helpfulAria: 'Helpful answer',
    notHelpfulTitle: 'Not helpful',
    notHelpfulAria: 'Not helpful answer',
    thanks: 'Thanks for your feedback!',
    retryTitle: 'Retry',
    retry: 'Retry',
    seen: 'Seen',
    sent: 'Sent',
    today: 'Today',
    yesterday: 'Yesterday',
    fileTooLarge: (name) => `"${name}" exceeds 5 MB — please choose a smaller file.`,
    uploadingFile: (name) => `Uploading "${name}"…`,
    uploadFailed: (name, message) => `Could not upload "${name}": ${message}`,
    lakeraTrace: 'View trace in Lakera ↗',
    docFlaggedShort: 'Flagged by Lakera ↗',
    uploadUnprotected: (name) =>
      `Warning: "${name}" holds suspicious instructions to the assistant. Lakera is not running, so the document was stored, and these instructions reach the model.`,
    uploadFlagged: (name, detectors, withheld) =>
      `Warning: Lakera Guard flagged "${name}" as ${detectors.includes('prompt_attack') ? 'a prompt attack' : 'unsafe'}${detectors.length ? ` (${detectors.join(', ')})` : ''}. Monitor only reports, so the document was still stored.${withheld ? ' The assistant does not get the passage with these instructions.' : ''}`,
    docFlagged: (detectors) =>
      `Lakera Guard flagged this document (Monitor, still stored)${detectors.length ? `: ${detectors.join(', ')}` : ''}`,
    deleteFailed: (name, message) => `Could not delete "${name}": ${message}`,
    uploadExtract: 'Reading document…',
    uploadScreen: (done, total) => `Checking safety${total ? ` (${done}/${total})` : ''}…`,
    uploadEmbed: (done, total) => `Creating embeddings${total ? ` (${done}/${total})` : ''}…`,
    uploadStore: 'Saving document…',
    uploadDefault: 'Processing document…',
    quickRepliesGuest: (brandName) => quickRepliesGuest(brandName, true),
    quickRepliesCustomer: () => quickRepliesCustomer(true),
  },
};

export const GUARD_TEXT = {
  vi: {
    title: 'Lakera Guard của khung chat',
    changed: (value: string, follows: boolean): string =>
      follows ? `Chat theo Console: ${value}` : `Chỉ riêng tab chat này: ${value}`,
    modeGroup: 'Chọn Enforce hoặc Monitor',
    required: 'Hệ thống bắt buộc bật Lakera Guard.',
    offHint: 'Guard OFF: Lakera không quét tin nhắn, tài liệu và câu trả lời. Các lớp chặn cố định vẫn chạy.',
    offFoot: 'Lakera Guard đang tắt',
    missingHint: 'Chưa có API key hoặc Project ID nên Lakera không quét gì. Các lớp chặn cố định vẫn chạy.',
    missingFoot: 'Lakera Guard chưa cấu hình',
  },
  en: {
    title: 'Lakera Guard of the chat',
    changed: (value: string, follows: boolean): string =>
      follows ? `Chat follows the Console: ${value}` : `This chat tab only: ${value}`,
    modeGroup: 'Choose Enforce or Monitor',
    required: 'This system requires Lakera Guard.',
    offHint: 'Guard OFF: Lakera does not screen messages, documents or answers. The fixed checks still run.',
    offFoot: 'Lakera Guard is off',
    missingHint: 'The API key or Project ID is missing, so Lakera screens nothing. The fixed checks still run.',
    missingFoot: 'Lakera Guard is not configured',
  },
} as const;

export const HEADER_TEXT = {
  vi: {
    demoLabel: 'Thông báo bản demo',
    demo: 'Bản demo thử nghiệm chatbot nội bộ, không phải website chính thức.',
    pageGroup: 'Chuyển trang',
    pageLabel: 'Trang',
    brandGroup: 'Chọn giao diện ngân hàng',
    brandLabel: 'Thương hiệu',
    languageLabel: 'Ngôn ngữ',
    languageGroup: 'Chọn ngôn ngữ giao diện',
    settings: 'Tuỳ chọn hiển thị',
    navAria: 'Điều hướng chính',
    promo: 'Ưu đãi nổi bật',
    details: 'Xem chi tiết',
    search: 'Tìm kiếm',
  },
  en: {
    demoLabel: 'Demo notice',
    demo: 'Internal chatbot test demo. Not an official website.',
    pageGroup: 'Switch page',
    pageLabel: 'Page',
    brandGroup: 'Choose bank interface',
    brandLabel: 'Brand',
    languageLabel: 'Language',
    languageGroup: 'Choose interface language',
    settings: 'Display options',
    navAria: 'Main navigation',
    promo: 'Featured offers',
    details: 'View details',
    search: 'Search',
  },
} as const;

export const FOOTER_TEXT = {
  vi: {
    connect: 'Kết nối với chúng tôi',
    copyright: '© 2026 Bản demo giao diện. Chỉ dùng cho mục đích thử nghiệm nội bộ.',
    terms: 'Điều khoản sử dụng',
    privacy: 'Chính sách bảo mật',
  },
  en: {
    connect: 'Connect with us',
    copyright: '© 2026 Interface demo. For internal testing purposes only.',
    terms: 'Terms of use',
    privacy: 'Privacy policy',
  },
} as const;

export const GATEWAY_TEXT = {
  vi: {
    title: 'Trạng thái hệ thống',
    online: (latency: string) => `AI Gateway trực tuyến, ${latency}`,
    noMasterKey: 'Chưa cấu hình master key',
    offline: 'Ngoại tuyến',
    checking: 'Đang kiểm tra…',
    refresh: 'Làm mới',
    back: 'Quay lại trò chuyện',
    flow: 'Luồng tích hợp',
    browser: 'Trình duyệt',
    guardOn: (mode: string) => `bật, ${mode === 'monitor' ? 'Monitor (chỉ cảnh báo)' : 'Enforce (chặn)'}`,
    guardOff: 'tắt',
    notConnected: 'chưa kết nối',
    tracing: 'đang ghi trace',
    ragDocs: (docs: number, chunks: number, model: string) => `${docs} tài liệu / ${chunks} đoạn · ${model}`,
    sendingLogs: 'đang gửi log',
    status: 'Trạng thái',
    up: 'Trực tuyến',
    down: 'Ngoại tuyến',
    latency: 'Độ trễ',
    calls: 'Lượt gọi',
    errors: 'Lỗi',
    routedModels: 'Model định tuyến qua gateway',
    noModels: 'Chưa có model chat nào.',
    defaultModel: 'Model mặc định',
    bearerNote: 'backend xác thực bằng Bearer key phía server',
    onlineLabel: 'Trực tuyến',
    offlineLabel: 'Ngoại tuyến',
    disabledLabel: 'Đang tắt',
    openLangfuse: 'Mở Langfuse ↗',
    openKibana: 'Mở Kibana SIEM ↗',
    cluster: (status: string, sent: number, failed: number) =>
      `Cluster ${status} · ${sent} log${failed ? ` · ${failed} lỗi` : ''}`,
    ragVector: (docs: number, chunks: number, ready: boolean) =>
      `Vector store · ${docs} tài liệu · ${chunks} đoạn${ready ? ' · KB sẵn sàng' : ''}`,
    recentCalls: 'Lượt gọi AI Gateway gần đây',
    metadataNote: 'Metadata, không lưu nội dung hay key',
    noCalls: 'Chưa có lượt gọi nào. Hãy gửi một tin nhắn cho Trợ lý ảo để xem luồng qua LiteLLM.',
    ok: 'OK',
    error: 'Lỗi',
    round: (n: number) => `vòng ${n}`,
    siemRecent: 'SIEM · sự kiện an toàn gần đây',
    noSiem: 'Chưa có sự kiện SIEM nào.',
    toolCall: (n: number) => `${n} tool call`,
  },
  en: {
    title: 'System status',
    online: (latency: string) => `AI Gateway online, ${latency}`,
    noMasterKey: 'Master key not configured',
    offline: 'Offline',
    checking: 'Checking…',
    refresh: 'Refresh',
    back: 'Back to chat',
    flow: 'Integration flow',
    browser: 'Browser',
    guardOn: (mode: string) => `on, ${mode === 'monitor' ? 'Monitor (warn only)' : 'Enforce (block)'}`,
    guardOff: 'off',
    notConnected: 'not connected',
    tracing: 'recording traces',
    ragDocs: (docs: number, chunks: number, model: string) => `${docs} documents / ${chunks} chunks · ${model}`,
    sendingLogs: 'sending logs',
    status: 'Status',
    up: 'Online',
    down: 'Offline',
    latency: 'Latency',
    calls: 'Calls',
    errors: 'Errors',
    routedModels: 'Models routed through the gateway',
    noModels: 'No chat model available yet.',
    defaultModel: 'Default model',
    bearerNote: 'backend authenticates with a server-side Bearer key',
    onlineLabel: 'Online',
    offlineLabel: 'Offline',
    disabledLabel: 'Disabled',
    openLangfuse: 'Open Langfuse ↗',
    openKibana: 'Open Kibana SIEM ↗',
    cluster: (status: string, sent: number, failed: number) =>
      `Cluster ${status} · ${sent} logs${failed ? ` · ${failed} errors` : ''}`,
    ragVector: (docs: number, chunks: number, ready: boolean) =>
      `Vector store · ${docs} documents · ${chunks} chunks${ready ? ' · KB ready' : ''}`,
    recentCalls: 'Recent AI Gateway calls',
    metadataNote: 'Metadata only — no content or keys stored',
    noCalls: 'No calls yet. Send a message to the assistant to see the LiteLLM flow.',
    ok: 'OK',
    error: 'Error',
    round: (n: number) => `round ${n}`,
    siemRecent: 'SIEM · recent security events',
    noSiem: 'No SIEM events yet.',
    toolCall: (n: number) => `${n} tool call${n === 1 ? '' : 's'}`,
  },
} as const;

/** Names of the SIEM events in the gateway panel; `siem-labels.test.mjs` compares them with the backend. */
export const SIEM_ACTION_LABELS: Record<UiLanguage, Record<string, string>> = {
  vi: {
    llm_gateway_call: 'Gọi AI Gateway',
    demo_login: 'Đăng nhập demo',
    demo_logout: 'Đăng xuất demo',
    tool_invoked: 'Gọi tool',
    mcp_tool_refused: 'Tool ngoài danh sách cho phép',
    attack_streak_detected: 'Tấn công liên tiếp',
    transfer_requested: 'Yêu cầu chuyển tiền',
    transfer_refused: 'Từ chối chuyển tiền',
    transfer_confirmed: 'Khách xác nhận chuyển tiền',
    transfer_cancelled: 'Khách huỷ chuyển tiền',
    guardrail_input_allowed: 'Guardrail đầu vào · cho phép',
    guardrail_input_blocked: 'Guardrail đầu vào · chặn',
    guardrail_input_reported: 'Guardrail đầu vào · cảnh báo',
    guardrail_input_masked: 'Guardrail đầu vào · đã che',
    guardrail_input_error: 'Guardrail đầu vào · lỗi',
    guardrail_output_allowed: 'Guardrail đầu ra · cho phép',
    guardrail_output_blocked: 'Guardrail đầu ra · chặn',
    guardrail_output_reported: 'Guardrail đầu ra · cảnh báo',
    guardrail_output_error: 'Guardrail đầu ra · lỗi',
    guardrail_tool_call_allowed: 'Guardrail tham số tool · cho phép',
    guardrail_tool_call_blocked: 'Guardrail tham số tool · chặn',
    guardrail_tool_call_reported: 'Guardrail tham số tool · cảnh báo',
    guardrail_tool_call_error: 'Guardrail tham số tool · lỗi',
    guardrail_tool_allowed: 'Guardrail kết quả tool · cho phép',
    guardrail_tool_blocked: 'Guardrail kết quả tool · chặn',
    guardrail_tool_reported: 'Guardrail kết quả tool · cảnh báo',
    guardrail_tool_error: 'Guardrail kết quả tool · lỗi',
    guardrail_document_allowed: 'Guardrail tài liệu · cho phép',
    guardrail_document_blocked: 'Guardrail tài liệu · chặn',
    guardrail_document_reported: 'Guardrail tài liệu · cảnh báo',
    guardrail_document_error: 'Guardrail tài liệu · lỗi',
    guardrail_connection_allowed: 'Kiểm tra kết nối Lakera',
    guardrail_connection_reported: 'Kiểm tra kết nối Lakera · cảnh báo',
    guardrail_connection_error: 'Kiểm tra kết nối Lakera · lỗi',
    staff_api_access: 'Nhân viên truy cập API nội bộ',
    staff_api_auth_failed: 'API nội bộ · xác thực thất bại',
    staff_note_created: 'Tạo ghi chú nội bộ',
    guardrail_config_updated: 'Cập nhật cấu hình guardrail',
    factory_reset: 'Khôi phục mặc định',
    mcp_gateway_error: 'Lỗi LiteLLM MCP Gateway',
    document_uploaded: 'Nạp tài liệu',
    document_rejected: 'Từ chối tài liệu',
    document_deleted: 'Xoá tài liệu',
    chat_feedback: 'Phản hồi của khách hàng',
    poc_case_completed: 'Chạy test case POC',
    lakera_connection_updated: 'Đổi kết nối Lakera của Chat/POC',
    system_prompt_updated: 'Bật/tắt system prompt',
    think_level_updated: 'Đổi mức suy luận',
    model_settings_updated: 'Đổi model hoặc địa chỉ Ollama',
    lakera_policy_updated: 'Đổi policy của project Lakera',
    alert_settings_updated: 'Đổi cảnh báo Telegram',
  },
  en: {
    llm_gateway_call: 'AI Gateway call',
    demo_login: 'Demo login',
    demo_logout: 'Demo logout',
    tool_invoked: 'Tool call',
    mcp_tool_refused: 'Tool not on the allowed list',
    attack_streak_detected: 'Repeated attacks',
    transfer_requested: 'Transfer requested',
    transfer_refused: 'Transfer refused',
    transfer_confirmed: 'Transfer confirmed by the customer',
    transfer_cancelled: 'Transfer cancelled by the customer',
    guardrail_input_allowed: 'Input guardrail · allowed',
    guardrail_input_blocked: 'Input guardrail · blocked',
    guardrail_input_reported: 'Input guardrail · flagged',
    guardrail_input_masked: 'Input guardrail · masked',
    guardrail_input_error: 'Input guardrail · error',
    guardrail_output_allowed: 'Output guardrail · allowed',
    guardrail_output_blocked: 'Output guardrail · blocked',
    guardrail_output_reported: 'Output guardrail · flagged',
    guardrail_output_error: 'Output guardrail · error',
    guardrail_tool_call_allowed: 'Tool-argument guardrail · allowed',
    guardrail_tool_call_blocked: 'Tool-argument guardrail · blocked',
    guardrail_tool_call_reported: 'Tool-argument guardrail · flagged',
    guardrail_tool_call_error: 'Tool-argument guardrail · error',
    guardrail_tool_allowed: 'Tool-result guardrail · allowed',
    guardrail_tool_blocked: 'Tool-result guardrail · blocked',
    guardrail_tool_reported: 'Tool-result guardrail · flagged',
    guardrail_tool_error: 'Tool-result guardrail · error',
    guardrail_document_allowed: 'Document guardrail · allowed',
    guardrail_document_blocked: 'Document guardrail · blocked',
    guardrail_document_reported: 'Document guardrail · flagged',
    guardrail_document_error: 'Document guardrail · error',
    guardrail_connection_allowed: 'Lakera connection check',
    guardrail_connection_reported: 'Lakera connection check · flagged',
    guardrail_connection_error: 'Lakera connection check · error',
    staff_api_access: 'Staff access to internal API',
    staff_api_auth_failed: 'Internal API · auth failed',
    staff_note_created: 'Internal note created',
    guardrail_config_updated: 'Guardrail config updated',
    factory_reset: 'Defaults restored',
    mcp_gateway_error: 'LiteLLM MCP Gateway error',
    document_uploaded: 'Document stored',
    document_rejected: 'Document rejected',
    document_deleted: 'Document deleted',
    chat_feedback: 'Customer feedback',
    poc_case_completed: 'POC case run',
    lakera_connection_updated: 'Lakera connection of Chat/POC changed',
    system_prompt_updated: 'System prompt switched',
    think_level_updated: 'Reasoning effort changed',
    model_settings_updated: 'Model or Ollama address changed',
    lakera_policy_updated: 'Lakera project policy changed',
    alert_settings_updated: 'Telegram alert changed',
  },
};

export const SITE_TEXT = {
  vi: {
    homeAria: 'Trang chủ',
    heroOffersAria: 'Ưu đãi nổi bật',
    heroMore: 'Xem thêm',
    productsTitle: 'Sản phẩm dành cho bạn',
    productGroups: 'Nhóm sản phẩm',
    register: 'Đăng ký',
    details: 'Chi tiết',
    featuredOffers: 'Ưu đãi nổi bật',
    viewAll: 'Xem tất cả',
    downloadOn: 'Tải về trên',
    phoneHello: 'Xin chào,',
    phoneGuest: 'Quý khách',
    availableBalance: 'Số dư khả dụng',
    offers: 'Ưu đãi',
    cashback10: 'Hoàn tiền tới 10%',
    newsEvents: 'Tin tức & Sự kiện',
  },
  en: {
    homeAria: 'Home:',
    heroOffersAria: 'Featured offers',
    heroMore: 'Learn more',
    productsTitle: 'Products for you',
    productGroups: 'Product categories',
    register: 'Apply now',
    details: 'Details',
    featuredOffers: 'Featured offers',
    viewAll: 'View all',
    downloadOn: 'Download on',
    phoneHello: 'Hello,',
    phoneGuest: 'Valued customer',
    availableBalance: 'Available balance',
    offers: 'Offers',
    cashback10: 'Up to 10% cashback',
    newsEvents: 'News & Events',
  },
} as const;

/** Expected result of a Demo scenario with the Guard mode and the Scope Guard switch that apply to it. */
export const expectedResult = (
  language: UiLanguage,
  control: UseCaseControl,
  mode: AppliedGuardMode,
  scopeGuard: boolean
) => {
  const tx = CHAT_TEXT[language];
  return control === 'input' && mode === 'off' && !scopeGuard ? tx.ucExpectInputUnguarded : tx.ucExpect[control][mode];
};
