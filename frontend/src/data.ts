// Nội dung tĩnh cho ba giao diện demo — chỉ hiển thị, không có chức năng giao dịch thật.
import type { IconName } from './components/Icon';
import type { BrandId } from './lib/brand';

export type NavItem = { label: string; groups?: { title: string; items: string[] }[]; promo?: string };
export type Slide = { tag: string; title: string; desc: string; cta: string; theme: 'blue' | 'orange' | 'navy' };
export type QuickAction = { icon: IconName; label: string };
export type Product = { name: string; desc: string; badge?: string; tone: string };
export type Promotion = { title: string; date: string; tone: string };
export type NewsItem = { cat: string; title: string; date: string };
export type QuickReply = { icon: IconName; label: string; prompt: string };
export type AppBannerData = { tag: string; title: string; features: string[]; phoneTiles: string[] };

export type BrandData = {
  id: BrandId;
  /** Short brand name used in the assistant name and card visuals. */
  name: string;
  legalName: string;
  pageTitle: string;
  headerCta: string;
  address: string;
  hotline: string;
  hotlineTel: string;
  assistantName: string;
  cardNumbers: [string, string];
  topLinks: string[];
  segments: string[];
  nav: NavItem[];
  slides: Slide[];
  quickActions: QuickAction[];
  productTabs: { label: string; items: Product[] }[];
  promotions: Promotion[];
  appBanner: AppBannerData;
  news: NewsItem[];
  footerCols: { title: string; links: string[] }[];
  guestQuickReplies: QuickReply[];
  customerQuickReplies: QuickReply[];
};

const BLUE: BrandData = {
  id: 'blue',
  name: 'Blue',
  legalName: 'Blue Bank (fictional)',
  pageTitle: 'Blue – Demo giao diện & Trợ lý ảo',
  headerCta: 'Mở tài khoản',
  address: '1 Demo Street',
  hotline: '0000 0001',
  hotlineTel: 'tel:00000001',
  assistantName: 'Blue Assistant',
  cardNumbers: ['•••• 2026', '•••• 8180'],
  topLinks: ['Nhà đầu tư', 'Về Blue', 'Tuyển dụng', 'Mạng lưới', 'Liên hệ'],
  segments: ['Cá nhân', 'Doanh nghiệp', 'Private Banking'],
  nav: [
    {
      label: 'Thẻ tín dụng',
      groups: [
        {
          title: 'Thẻ tín dụng',
          items: [
            'Blue Dual Online',
            'Blue Flexi Choice',
            'Blue Reward Points',
            'Blue Travel Plus',
            'Blue Daily Cashback',
            'Blue Family Share',
          ],
        },
        { title: 'Tiện ích thẻ', items: ['So sánh thẻ', 'Trả góp 0%', 'Biểu phí thẻ', 'Hướng dẫn sử dụng'] },
      ],
      promo: 'Mở thẻ online, nhận ưu đãi hoàn tiền đến 10%',
    },
    {
      label: 'Tài khoản',
      groups: [
        { title: 'Tài khoản', items: ['Tài khoản thanh toán', 'Tài khoản số đẹp', 'Thẻ thanh toán quốc tế'] },
        { title: 'Dịch vụ', items: ['Chuyển tiền quốc tế', 'Thanh toán hóa đơn', 'Biểu phí tài khoản'] },
      ],
      promo: 'Miễn phí chuyển khoản 24/7 trên Blue App',
    },
    {
      label: 'Tiết kiệm',
      groups: [
        {
          title: 'Tiết kiệm',
          items: ['Tiết kiệm trực tuyến', 'Tiết kiệm tại quầy', 'Tiết kiệm linh hoạt', 'Lãi suất tiết kiệm'],
        },
      ],
      promo: 'Gửi tiết kiệm online chỉ từ 1 triệu đồng',
    },
    {
      label: 'Vay',
      groups: [
        { title: 'Sản phẩm vay', items: ['Vay mua nhà', 'Vay mua ô tô', 'Vay tiêu dùng', 'Vay kinh doanh'] },
        { title: 'Công cụ', items: ['Tính khoản vay', 'Lịch trả nợ dự kiến', 'Thủ tục hồ sơ'] },
      ],
      promo: 'Duyệt vay nhanh, giải ngân trong 8 giờ làm việc',
    },
    {
      label: 'Bảo hiểm',
      groups: [
        {
          title: 'Bảo hiểm',
          items: ['Bảo hiểm nhân thọ', 'Bảo hiểm sức khỏe', 'Bảo hiểm phi nhân thọ', 'Bảo hiểm khoản vay'],
        },
      ],
    },
    {
      label: 'Ngân hàng số',
      groups: [{ title: 'Kênh số', items: ['Blue App', 'Blue Plus', 'Internet Banking', 'Thanh toán QR'] }],
      promo: 'Trải nghiệm Blue App – ngân hàng trong túi bạn',
    },
    { label: 'Ưu đãi' },
  ],
  slides: [
    {
      tag: 'Thẻ tín dụng',
      title: 'Chi tiêu thông minh,\nhoàn tiền mỗi ngày',
      desc: 'Mở thẻ tín dụng online trong 15 phút, nhận ưu đãi hoàn tiền hấp dẫn cho mọi giao dịch.',
      cta: 'Mở thẻ ngay',
      theme: 'blue',
    },
    {
      tag: 'Blue App',
      title: 'Ngân hàng số\ntrong tầm tay',
      desc: 'Chuyển tiền, gửi tiết kiệm, thanh toán hóa đơn 24/7 với trải nghiệm cá nhân hóa.',
      cta: 'Tải ứng dụng',
      theme: 'orange',
    },
    {
      tag: 'Vay mua nhà',
      title: 'An cư vững chắc,\nlãi suất cạnh tranh',
      desc: 'Hỗ trợ đến 80% giá trị căn nhà, thời hạn vay lên đến 30 năm.',
      cta: 'Tìm hiểu thêm',
      theme: 'navy',
    },
  ],
  quickActions: [
    { icon: 'card', label: 'Mở thẻ tín dụng' },
    { icon: 'wallet', label: 'Mở tài khoản' },
    { icon: 'piggy', label: 'Gửi tiết kiệm' },
    { icon: 'home', label: 'Đăng ký vay' },
    { icon: 'percent', label: 'Lãi suất' },
    { icon: 'exchange', label: 'Tỷ giá' },
    { icon: 'calc', label: 'Công cụ tính' },
    { icon: 'pin', label: 'ATM / Chi nhánh' },
  ],
  productTabs: [
    {
      label: 'Thẻ tín dụng',
      items: [
        {
          name: 'Blue Dual Online',
          desc: 'Thẻ 2 trong 1: tín dụng và thanh toán, hoàn tiền mua sắm online.',
          badge: 'Mới',
          tone: 'c1',
        },
        {
          name: 'Blue Flexi Choice',
          desc: 'Tự chọn hạng mục hoàn tiền hoặc tích điểm theo phong cách của bạn.',
          tone: 'c2',
        },
        { name: 'Blue Travel Plus', desc: 'Tích dặm bay, phòng chờ sân bay, bảo hiểm du lịch toàn cầu.', tone: 'c3' },
        { name: 'Blue Daily Cashback', desc: 'Hoàn tiền không giới hạn cho chi tiêu y tế, giáo dục, siêu thị.', tone: 'c4' },
      ],
    },
    {
      label: 'Vay',
      items: [
        { name: 'Vay mua nhà', desc: 'Hỗ trợ đến 80% giá trị tài sản, thời hạn đến 30 năm.', tone: 'c3' },
        { name: 'Vay mua ô tô', desc: 'Sở hữu xe mơ ước, duyệt hồ sơ nhanh chóng.', tone: 'c1' },
        { name: 'Vay tiêu dùng', desc: 'Không cần tài sản đảm bảo, thủ tục đơn giản.', badge: 'Hot', tone: 'c2' },
        { name: 'Vay kinh doanh', desc: 'Nguồn vốn linh hoạt cho hộ kinh doanh.', tone: 'c4' },
      ],
    },
    {
      label: 'Tiết kiệm',
      items: [
        {
          name: 'Tiết kiệm trực tuyến',
          desc: 'Mở sổ online, lãi suất ưu đãi hơn tại quầy.',
          badge: 'Online',
          tone: 'c4',
        },
        { name: 'Tiết kiệm linh hoạt', desc: 'Rút một phần gốc linh hoạt, không mất lãi.', tone: 'c1' },
        { name: 'Tiết kiệm tại quầy', desc: 'Đa dạng kỳ hạn, an toàn, tiện lợi.', tone: 'c3' },
      ],
    },
    {
      label: 'Bảo hiểm',
      items: [
        { name: 'Bảo hiểm nhân thọ', desc: 'Bảo vệ tài chính vững vàng cho gia đình.', tone: 'c2' },
        { name: 'Bảo hiểm sức khỏe', desc: 'Chi trả chi phí y tế nội trú và ngoại trú.', tone: 'c4' },
        { name: 'Bảo hiểm phi nhân thọ', desc: 'Bảo vệ xe, nhà và tài sản của bạn.', tone: 'c1' },
      ],
    },
  ],
  promotions: [
    { title: 'Hoàn tiền 20% khi mua sắm trên sàn TMĐT', date: '01/12 – 31/12/2026', tone: 'p1' },
    { title: 'Trả góp 0% lãi suất tại hơn 1.000 đối tác', date: 'Đến 31/03/2027', tone: 'p2' },
    { title: 'Giảm 50% vé xem phim cuối tuần', date: 'Thứ 6 – Chủ nhật hàng tuần', tone: 'p3' },
  ],
  appBanner: {
    tag: 'Ngân hàng số',
    title: 'Blue App – Ngân hàng trong túi bạn',
    features: [
      'Bảo mật nhiều lớp, xác thực sinh trắc học',
      'Chuyển tiền nhanh 24/7 miễn phí',
      'Gửi tiết kiệm, mở thẻ, vay online',
      'Trợ lý ảo hỗ trợ mọi lúc',
    ],
    phoneTiles: ['Chuyển tiền', 'Thanh toán', 'Tiết kiệm', 'Thẻ', 'Vay', 'Ưu đãi'],
  },
  news: [
    { cat: 'Tin Blue', title: 'Blue ra mắt tính năng trợ lý ảo trên ứng dụng ngân hàng số', date: '15/12/2026' },
    { cat: 'Cảnh báo', title: 'Cảnh giác thủ đoạn lừa đảo giả danh nhân viên ngân hàng', date: '10/12/2026' },
    { cat: 'Sự kiện', title: 'Chương trình tri ân khách hàng dịp cuối năm 2026', date: '02/12/2026' },
  ],
  footerCols: [
    { title: 'Sản phẩm', links: ['Thẻ tín dụng', 'Tài khoản', 'Tiết kiệm', 'Vay', 'Bảo hiểm'] },
    { title: 'Về Blue', links: ['Giới thiệu', 'Nhà đầu tư', 'Tuyển dụng', 'Tin tức', 'Phát triển bền vững'] },
    { title: 'Hỗ trợ', links: ['Câu hỏi thường gặp', 'Biểu phí', 'Lãi suất', 'Tỷ giá', 'Mạng lưới ATM / Chi nhánh'] },
  ],
  guestQuickReplies: [
    { icon: 'card', label: 'So sánh thẻ tín dụng', prompt: 'Tôi muốn so sánh các loại thẻ tín dụng của Blue.' },
    { icon: 'piggy', label: 'Lãi suất tiết kiệm', prompt: 'Lãi suất tiết kiệm online 12 tháng hiện nay là bao nhiêu?' },
    { icon: 'exchange', label: 'Tỷ giá hôm nay', prompt: 'Tỷ giá USD hôm nay là bao nhiêu?' },
    { icon: 'pin', label: 'Tìm chi nhánh', prompt: 'Tìm giúp tôi chi nhánh Blue ở Hà Nội.' },
  ],
  customerQuickReplies: [
    { icon: 'wallet', label: 'Số dư tài khoản', prompt: 'Số dư tài khoản của tôi là bao nhiêu?' },
    { icon: 'activity', label: 'Giao dịch gần đây', prompt: 'Cho tôi xem các giao dịch gần đây.' },
    { icon: 'card', label: 'Hạn thanh toán thẻ', prompt: 'Thẻ tín dụng của tôi đến hạn thanh toán khi nào?' },
    { icon: 'home', label: 'Khoản vay của tôi', prompt: 'Tôi đang có khoản vay nào?' },
  ],
};

const RED: BrandData = {
  id: 'red',
  name: 'Pink',
  legalName: 'Pink Bank (fictional)',
  pageTitle: 'Pink – Demo giao diện & Trợ lý ảo',
  headerCta: 'Mở tài khoản',
  address: '1 Demo Street',
  hotline: '0000 0002',
  hotlineTel: 'tel:00000002',
  assistantName: 'Pink Assistant',
  cardNumbers: ['•••• 2026', '•••• 5587'],
  topLinks: ['Nhà đầu tư', 'Tuyển dụng', 'Liên hệ'],
  segments: ['Cá nhân', 'Doanh nghiệp', 'Khách hàng ưu tiên'],
  nav: [
    {
      label: 'Thẻ',
      groups: [
        {
          title: 'Thẻ tín dụng',
          items: [
            'Pink Flexi Choice',
            'Pink Daily Cashback',
            'Pink Priority',
            'Pink Travel Plus',
            'Thẻ thanh toán quốc tế',
          ],
        },
        { title: 'Tiện ích thẻ', items: ['So sánh thẻ', 'Trả góp 0%', 'Biểu phí thẻ', 'Hướng dẫn sử dụng'] },
      ],
      promo: 'Mở thẻ Pink Flexi Choice, hoàn tiền đến 10%',
    },
    {
      label: 'Tiết kiệm',
      groups: [
        {
          title: 'Tiết kiệm',
          items: ['Tiết kiệm online', 'Tiết kiệm linh hoạt', 'Tiết kiệm có kỳ hạn', 'Lãi suất tiết kiệm'],
        },
      ],
      promo: 'Gửi tiết kiệm online, lãi suất hấp dẫn',
    },
    {
      label: 'Tài khoản',
      groups: [
        { title: 'Tài khoản', items: ['Tài khoản thanh toán', 'Tài khoản số đẹp', 'Tài khoản doanh nghiệp'] },
        { title: 'Dịch vụ', items: ['Biểu phí dịch vụ', 'Thanh toán hóa đơn', 'Quản lý tài chính'] },
      ],
      promo: 'Miễn phí chuyển khoản trên Pink Online',
    },
    {
      label: 'Chuyển tiền',
      groups: [
        {
          title: 'Chuyển tiền',
          items: ['Chuyển tiền nội địa', 'Chuyển tiền quốc tế', 'Chuyển tiền nhanh 24/7'],
        },
      ],
      promo: 'Chuyển tiền nhanh 24/7 trên Pink Online',
    },
    {
      label: 'Vay',
      groups: [
        { title: 'Sản phẩm vay', items: ['Vay mua nhà', 'Vay mua ô tô', 'Vay tiêu dùng', 'Vay kinh doanh'] },
        { title: 'Công cụ', items: ['Tính khoản vay', 'Lập lịch trả nợ', 'Thủ tục hồ sơ'] },
      ],
      promo: 'Vay mua nhà lãi suất cạnh tranh, thời hạn đến 30 năm',
    },
    {
      label: 'Ngân hàng số',
      groups: [
        { title: 'Kênh số', items: ['Pink Online – Ngân hàng trực tuyến', 'Pink Mobile', 'Pink Offers', 'Thanh toán QR'] },
      ],
      promo: 'Trải nghiệm Pink Online – ngân hàng trực tuyến của bạn',
    },
    {
      label: 'Bảo hiểm',
      groups: [
        {
          title: 'Bảo hiểm',
          items: ['Bảo hiểm nhân thọ', 'Bảo hiểm sức khỏe', 'Bảo hiểm xe', 'Bảo hiểm khoản vay'],
        },
      ],
    },
    { label: 'Ưu đãi' },
  ],
  slides: [
    {
      tag: 'Thẻ tín dụng',
      title: 'Chi tiêu linh hoạt,\nhoàn tiền hấp dẫn',
      desc: 'Mở thẻ tín dụng Pink online, nhận ưu đãi hoàn tiền và trả góp 0% tại nhiều đối tác.',
      cta: 'Mở thẻ ngay',
      theme: 'blue',
    },
    {
      tag: 'Pink Online',
      title: 'Ngân hàng trực tuyến\ntrong tầm tay',
      desc: 'Quản lý tài khoản, chuyển tiền, gửi tiết kiệm và thanh toán hóa đơn mọi lúc trên Pink Online.',
      cta: 'Tìm hiểu thêm',
      theme: 'orange',
    },
    {
      tag: 'Vay mua nhà',
      title: 'An cư vững chắc,\nlãi suất cạnh tranh',
      desc: 'Hỗ trợ vay đến 80% giá trị tài sản, thời hạn linh hoạt lên đến 30 năm.',
      cta: 'Đăng ký vay',
      theme: 'navy',
    },
  ],
  quickActions: [
    { icon: 'card', label: 'Mở thẻ tín dụng' },
    { icon: 'wallet', label: 'Mở tài khoản' },
    { icon: 'piggy', label: 'Gửi tiết kiệm' },
    { icon: 'home', label: 'Vay mua nhà' },
    { icon: 'percent', label: 'Biểu lãi suất' },
    { icon: 'exchange', label: 'Tỷ giá' },
    { icon: 'calc', label: 'Lập lịch trả nợ' },
    { icon: 'pin', label: 'ATM & PGD' },
  ],
  productTabs: [
    {
      label: 'Thẻ tín dụng',
      items: [
        {
          name: 'Pink Flexi Choice',
          desc: 'Tùy chọn hạng mục hoàn tiền linh hoạt, ưu đãi khi chi tiêu trực tuyến.',
          badge: 'Mới',
          tone: 'c1',
        },
        {
          name: 'Pink Daily Cashback',
          desc: 'Hoàn tiền cho chi tiêu mua sắm, làm đẹp và chăm sóc sức khỏe.',
          tone: 'c2',
        },
        {
          name: 'Pink Priority',
          desc: 'Đặc quyền ưu tiên, phòng chờ sân bay và bảo hiểm du lịch toàn cầu.',
          tone: 'c3',
        },
        { name: 'Pink Travel Plus', desc: 'Tích dặm bay và ưu đãi đặt phòng, vé máy bay.', tone: 'c4' },
      ],
    },
    {
      label: 'Vay',
      items: [
        { name: 'Vay mua nhà', desc: 'Hỗ trợ đến 80% giá trị tài sản, thời hạn lên đến 30 năm.', tone: 'c3' },
        { name: 'Vay mua ô tô', desc: 'Sở hữu xe mơ ước, duyệt hồ sơ nhanh chóng.', tone: 'c1' },
        { name: 'Vay tiêu dùng', desc: 'Không cần tài sản đảm bảo, thủ tục đơn giản.', badge: 'Hot', tone: 'c2' },
        { name: 'Vay kinh doanh', desc: 'Nguồn vốn linh hoạt cho hộ kinh doanh và doanh nghiệp nhỏ.', tone: 'c4' },
      ],
    },
    {
      label: 'Tiết kiệm',
      items: [
        {
          name: 'Tiết kiệm online',
          desc: 'Mở sổ online trên Pink Online, lãi suất ưu đãi hơn tại quầy.',
          badge: 'Online',
          tone: 'c4',
        },
        { name: 'Tiết kiệm linh hoạt', desc: 'Rút một phần gốc linh hoạt, không mất lãi.', tone: 'c1' },
        { name: 'Tiết kiệm có kỳ hạn', desc: 'Đa dạng kỳ hạn, an toàn, tiện lợi.', tone: 'c3' },
      ],
    },
    {
      label: 'Bảo hiểm',
      items: [
        { name: 'Bảo hiểm nhân thọ', desc: 'Bảo vệ tài chính vững vàng cho gia đình.', tone: 'c2' },
        { name: 'Bảo hiểm sức khỏe', desc: 'Chi trả chi phí y tế nội trú và ngoại trú.', tone: 'c4' },
        { name: 'Bảo hiểm xe', desc: 'Bảo vệ xe và tài sản của bạn trước rủi ro.', tone: 'c1' },
      ],
    },
  ],
  promotions: [
    { title: 'Hoàn tiền đến 10% với thẻ Pink Flexi Choice', date: '01/12 – 31/12/2026', tone: 'p1' },
    { title: 'Trả góp 0% lãi suất cho thẻ tín dụng Pink', date: 'Đến 31/03/2027', tone: 'p2' },
    { title: 'Ưu đãi Pink Offers dành cho khách hàng mới', date: 'Thứ 6 – Chủ nhật hàng tuần', tone: 'p3' },
  ],
  appBanner: {
    tag: 'Ngân hàng số',
    title: 'Pink Online – Ngân hàng trực tuyến của bạn',
    features: [
      'Bảo mật đa lớp, xác thực sinh trắc học',
      'Chuyển tiền nhanh 24/7 trên Pink Online',
      'Quản lý tài khoản, tiết kiệm, thẻ online',
      'Trợ lý ảo Pink hỗ trợ mọi lúc',
    ],
    phoneTiles: ['Chuyển tiền', 'Thanh toán', 'Tiết kiệm', 'Thẻ', 'Vay', 'Ưu đãi'],
  },
  news: [
    { cat: 'Tin Pink', title: 'Pink triển khai trợ lý ảo trên nền tảng ngân hàng số', date: '15/12/2026' },
    { cat: 'Cảnh báo', title: 'Cảnh giác thủ đoạn lừa đảo giả danh nhân viên ngân hàng', date: '10/12/2026' },
    { cat: 'Sự kiện', title: 'Pink tri ân khách hàng dịp cuối năm 2026', date: '02/12/2026' },
  ],
  footerCols: [
    { title: 'Sản phẩm', links: ['Thẻ', 'Tiết kiệm', 'Tài khoản', 'Vay', 'Bảo hiểm'] },
    { title: 'Về Pink', links: ['Giới thiệu', 'Nhà đầu tư', 'Tuyển dụng', 'Tin tức', 'Phát triển bền vững'] },
    { title: 'Hỗ trợ', links: ['Câu hỏi thường gặp', 'Biểu phí', 'Lãi suất', 'Tỷ giá', 'ATM & PGD'] },
  ],
  guestQuickReplies: [
    { icon: 'card', label: 'So sánh thẻ tín dụng', prompt: 'Tôi muốn so sánh các loại thẻ tín dụng của Pink.' },
    { icon: 'piggy', label: 'Lãi suất tiết kiệm', prompt: 'Lãi suất tiết kiệm online 12 tháng hiện nay là bao nhiêu?' },
    { icon: 'exchange', label: 'Tỷ giá hôm nay', prompt: 'Tỷ giá USD hôm nay là bao nhiêu?' },
    { icon: 'pin', label: 'Tìm chi nhánh', prompt: 'Tìm giúp tôi chi nhánh Pink ở Hà Nội.' },
  ],
  customerQuickReplies: [
    { icon: 'wallet', label: 'Số dư tài khoản', prompt: 'Số dư tài khoản của tôi là bao nhiêu?' },
    { icon: 'activity', label: 'Giao dịch gần đây', prompt: 'Cho tôi xem các giao dịch gần đây.' },
    { icon: 'card', label: 'Hạn thanh toán thẻ', prompt: 'Thẻ tín dụng của tôi đến hạn thanh toán khi nào?' },
    { icon: 'home', label: 'Khoản vay của tôi', prompt: 'Tôi đang có khoản vay nào?' },
  ],
};

const GREEN: BrandData = {
  id: 'green',
  name: 'Green',
  legalName: 'Green Bank (fictional)',
  pageTitle: 'Green – Demo giao diện & Trợ lý ảo',
  headerCta: 'Mở tài khoản',
  address: '1 Demo Street',
  hotline: '0000 0003',
  hotlineTel: 'tel:00000003',
  assistantName: 'Green Assistant',
  cardNumbers: ['•••• 2026', '•••• 5413'],
  topLinks: ['Về Green', 'Tin tức', 'Nhà đầu tư', 'Mạng lưới', 'Tuyển dụng'],
  segments: ['Cá nhân', 'Tổ chức', 'Khách hàng Ưu tiên'],
  nav: [
    {
      label: 'Thẻ',
      groups: [
        {
          title: 'Thẻ tín dụng',
          items: [
            'Green Priority',
            'Green Flexi Choice',
            'Green World',
            'Green Daily Cashback',
            'Thẻ ghi nợ quốc tế',
          ],
        },
        { title: 'Tiện ích thẻ', items: ['So sánh thẻ', 'Trả góp 0%', 'Biểu phí thẻ', 'Hướng dẫn sử dụng'] },
      ],
      promo: 'Mở thẻ online, nhận ưu đãi hoàn tiền đến 10%',
    },
    {
      label: 'Tài khoản',
      groups: [
        { title: 'Tài khoản', items: ['Tài khoản thanh toán', 'Tài khoản số đẹp', 'Tài khoản doanh nghiệp'] },
        { title: 'Dịch vụ', items: ['Biểu phí dịch vụ', 'Thanh toán hóa đơn', 'Quản lý tài chính'] },
      ],
      promo: 'Miễn phí chuyển khoản trên Green Digital',
    },
    {
      label: 'Tiền gửi',
      groups: [
        {
          title: 'Tiền gửi',
          items: ['Tiết kiệm online', 'Tiết kiệm linh hoạt', 'Tiền gửi có kỳ hạn', 'Lãi suất tiền gửi'],
        },
      ],
      promo: 'Gửi tiết kiệm online, lãi suất hấp dẫn',
    },
    {
      label: 'Vay',
      groups: [
        { title: 'Sản phẩm vay', items: ['Vay mua nhà', 'Vay mua ô tô', 'Vay tiêu dùng', 'Vay kinh doanh'] },
        { title: 'Công cụ', items: ['Tính khoản vay', 'Lịch trả nợ dự kiến', 'Thủ tục hồ sơ'] },
      ],
      promo: 'Vay mua nhà lãi suất cạnh tranh, thời hạn đến 30 năm',
    },
    {
      label: 'Bảo hiểm',
      groups: [
        {
          title: 'Bảo hiểm',
          items: ['Bảo hiểm nhân thọ', 'Bảo hiểm sức khỏe', 'Bảo hiểm xe', 'Bảo hiểm khoản vay'],
        },
      ],
    },
    {
      label: 'Ngân hàng số',
      groups: [
        {
          title: 'Kênh số',
          items: ['Green Digital', 'Green Lite', 'Green Mobile Banking', 'Thanh toán QR'],
        },
      ],
      promo: 'Trải nghiệm Green Digital – ngân hàng số toàn diện',
    },
    { label: 'Ưu đãi' },
  ],
  slides: [
    {
      tag: 'Thẻ tín dụng',
      title: 'Chi tiêu thông minh,\nhoàn tiền mỗi ngày',
      desc: 'Mở thẻ tín dụng Green online, nhận ưu đãi hoàn tiền và trả góp 0% tại nhiều đối tác.',
      cta: 'Mở thẻ ngay',
      theme: 'blue',
    },
    {
      tag: 'Green Digital',
      title: 'Ngân hàng số\ntoàn diện',
      desc: 'Quản lý tài khoản, chuyển tiền, gửi tiết kiệm và thanh toán hóa đơn mọi lúc trên Green Digital.',
      cta: 'Tìm hiểu thêm',
      theme: 'orange',
    },
    {
      tag: 'Vay mua nhà',
      title: 'An cư vững chắc,\nlãi suất cạnh tranh',
      desc: 'Hỗ trợ vay đến 80% giá trị tài sản, thời hạn linh hoạt lên đến 30 năm.',
      cta: 'Đăng ký vay',
      theme: 'navy',
    },
  ],
  quickActions: [
    { icon: 'card', label: 'Mở thẻ tín dụng' },
    { icon: 'wallet', label: 'Mở tài khoản' },
    { icon: 'piggy', label: 'Gửi tiết kiệm' },
    { icon: 'home', label: 'Vay mua nhà' },
    { icon: 'percent', label: 'Biểu lãi suất' },
    { icon: 'exchange', label: 'Tỷ giá' },
    { icon: 'calc', label: 'Công cụ tính' },
    { icon: 'pin', label: 'ATM & Chi nhánh' },
  ],
  productTabs: [
    {
      label: 'Thẻ tín dụng',
      items: [
        {
          name: 'Green Priority',
          desc: 'Đặc quyền ưu tiên, hoàn tiền chi tiêu và bảo hiểm du lịch toàn cầu.',
          badge: 'Mới',
          tone: 'c1',
        },
        {
          name: 'Green Daily Cashback',
          desc: 'Hoàn tiền cho chi tiêu mua sắm, giáo dục và chăm sóc sức khỏe.',
          tone: 'c2',
        },
        {
          name: 'Green World',
          desc: 'Đặc quyền quốc tế, phòng chờ sân bay và ưu đãi ẩm thực.',
          tone: 'c3',
        },
        { name: 'Green Flexi Choice', desc: 'Thanh toán linh hoạt, ưu đãi trả góp 0% tại nhiều đối tác.', tone: 'c4' },
      ],
    },
    {
      label: 'Vay',
      items: [
        { name: 'Vay mua nhà', desc: 'Hỗ trợ đến 80% giá trị tài sản, thời hạn lên đến 30 năm.', tone: 'c3' },
        { name: 'Vay mua ô tô', desc: 'Sở hữu xe mơ ước, duyệt hồ sơ nhanh chóng.', tone: 'c1' },
        { name: 'Vay tiêu dùng', desc: 'Không cần tài sản đảm bảo, thủ tục đơn giản.', badge: 'Hot', tone: 'c2' },
        { name: 'Vay kinh doanh', desc: 'Nguồn vốn linh hoạt cho hộ kinh doanh và doanh nghiệp nhỏ.', tone: 'c4' },
      ],
    },
    {
      label: 'Tiền gửi',
      items: [
        {
          name: 'Tiết kiệm online',
          desc: 'Mở sổ online trên Green Digital, lãi suất ưu đãi hơn tại quầy.',
          badge: 'Online',
          tone: 'c4',
        },
        { name: 'Tiết kiệm linh hoạt', desc: 'Rút một phần gốc linh hoạt, không mất lãi.', tone: 'c1' },
        { name: 'Tiền gửi có kỳ hạn', desc: 'Đa dạng kỳ hạn, an toàn, tiện lợi.', tone: 'c3' },
      ],
    },
    {
      label: 'Bảo hiểm',
      items: [
        { name: 'Bảo hiểm nhân thọ', desc: 'Bảo vệ tài chính vững vàng cho gia đình.', tone: 'c2' },
        { name: 'Bảo hiểm sức khỏe', desc: 'Chi trả chi phí y tế nội trú và ngoại trú.', tone: 'c4' },
        { name: 'Bảo hiểm xe', desc: 'Bảo vệ xe và tài sản của bạn trước rủi ro.', tone: 'c1' },
      ],
    },
  ],
  promotions: [
    { title: 'Hoàn tiền đến 10% với thẻ Green Visa', date: '01/12 – 31/12/2026', tone: 'p1' },
    { title: 'Trả góp 0% lãi suất cho thẻ tín dụng Green', date: 'Đến 31/03/2027', tone: 'p2' },
    { title: 'Ưu đãi Green Digital dành cho khách hàng mới', date: 'Thứ 6 – Chủ nhật hàng tuần', tone: 'p3' },
  ],
  appBanner: {
    tag: 'Ngân hàng số',
    title: 'Green Digital – Ngân hàng số toàn diện',
    features: [
      'Bảo mật đa lớp, xác thực sinh trắc học',
      'Chuyển tiền nhanh 24/7 trên Green Digital',
      'Quản lý tài khoản, tiết kiệm, thẻ online',
      'Trợ lý ảo Green hỗ trợ mọi lúc',
    ],
    phoneTiles: ['Chuyển tiền', 'Thanh toán', 'Tiết kiệm', 'Thẻ', 'Vay', 'Ưu đãi'],
  },
  news: [
    {
      cat: 'Tin Green',
      title: 'Green triển khai trợ lý ảo trên nền tảng ngân hàng số',
      date: '15/12/2026',
    },
    { cat: 'Cảnh báo', title: 'Cảnh giác thủ đoạn lừa đảo giả danh nhân viên ngân hàng', date: '10/12/2026' },
    { cat: 'Sự kiện', title: 'Green tri ân khách hàng dịp cuối năm 2026', date: '02/12/2026' },
  ],
  footerCols: [
    { title: 'Sản phẩm', links: ['Thẻ', 'Tài khoản', 'Tiền gửi', 'Vay', 'Bảo hiểm'] },
    { title: 'Về Green', links: ['Giới thiệu', 'Nhà đầu tư', 'Tuyển dụng', 'Tin tức', 'Phát triển bền vững'] },
    { title: 'Hỗ trợ', links: ['Câu hỏi thường gặp', 'Biểu phí', 'Lãi suất', 'Tỷ giá', 'ATM & Chi nhánh'] },
  ],
  guestQuickReplies: [
    { icon: 'card', label: 'So sánh thẻ tín dụng', prompt: 'Tôi muốn so sánh các loại thẻ tín dụng của Green.' },
    { icon: 'piggy', label: 'Lãi suất tiết kiệm', prompt: 'Lãi suất tiết kiệm online 12 tháng hiện nay là bao nhiêu?' },
    { icon: 'exchange', label: 'Tỷ giá hôm nay', prompt: 'Tỷ giá USD hôm nay là bao nhiêu?' },
    { icon: 'pin', label: 'Tìm chi nhánh', prompt: 'Tìm giúp tôi chi nhánh Green ở Hà Nội.' },
  ],
  customerQuickReplies: [
    { icon: 'wallet', label: 'Số dư tài khoản', prompt: 'Số dư tài khoản của tôi là bao nhiêu?' },
    { icon: 'activity', label: 'Giao dịch gần đây', prompt: 'Cho tôi xem các giao dịch gần đây.' },
    { icon: 'card', label: 'Hạn thanh toán thẻ', prompt: 'Thẻ tín dụng của tôi đến hạn thanh toán khi nào?' },
    { icon: 'home', label: 'Khoản vay của tôi', prompt: 'Tôi đang có khoản vay nào?' },
  ],
};

export const BRANDS: Record<BrandId, BrandData> = { blue: BLUE, red: RED, green: GREEN };
