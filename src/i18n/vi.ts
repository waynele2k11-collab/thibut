/**
 * Vietnamese sentences of the customer pages. Drafted for the founder to read and correct:
 * every sentence is listed beside its English in docs/LANGUAGE_VERSIONS_L1_TEXT.md.
 * The keys must match src/i18n/en.ts exactly.
 */
import type { Dictionary } from "./en";

export const vi: Dictionary = {
  meta: {
    homeTitle: "ThiBút — Nghệ thuật vượt khỏi bề mặt",
    homeDescription:
      "Quà tặng, kỷ niệm chương và vật trang trí bằng nhựa resin trong như pha lê, làm riêng theo đơn. Mua mẫu có sẵn hoặc đặt thiết kế riêng từ ảnh và lời của chính bạn.",
  },
  language: {
    switchLabel: "Xem trang này bằng tiếng Việt",
    dismiss: "Đóng",
    regionLabel: "Ngôn ngữ",
  },
  header: {
    verseLibrary: "Thư viện thơ",
    howItWorks: "Quy trình",
    businessPartners: "Đối tác doanh nghiệp",
    browseDesigns: "Xem các mẫu thiết kế",
    ordersAria: "Đơn hàng và tệp tải về",
    orders: "Đơn hàng & tệp tải về",
    cartAria: "Giỏ hàng ({count} món)",
    openMenu: "Mở trình đơn",
    closeMenu: "Đóng trình đơn",
    closeNavigation: "Đóng trình đơn điều hướng",
    siteNavigation: "Điều hướng trang web",
    navigation: "Danh mục",
    primaryNav: "Điều hướng chính",
    mobileNav: "Điều hướng trên điện thoại",
  },
  footer: {
    tagline:
      "Kỷ vật trong như pha lê, mang câu thơ Việt và chính những tấm ảnh của bạn, làm riêng theo đơn.",
    navLabel: "Chân trang",
    customDesign: "Thiết kế riêng",
    verseLibrary: "Thư viện thơ",
    howItWorks: "Quy trình",
    businessPartners: "Đối tác doanh nghiệp",
    legal: "Pháp lý",
    terms: "Điều khoản",
    support: "Hỗ trợ",
    rights: "© {year} Thi Bút. Bảo lưu mọi quyền.",
    motto: "Ý tại bút tiên · 詩筆",
  },
  home: {
    eyebrow: "ThiBút · Nghệ thuật vượt khỏi bề mặt",
    title: "Ảnh của bạn. Thiết kế của chúng tôi. Bạn là người duyệt.",
    lead: "Quà tặng, kỷ niệm chương và vật trang trí bằng nhựa resin trong như pha lê, làm theo đơn từ tranh, thơ và chính những tấm ảnh của bạn.",
    shopDesigns: "Xem các mẫu",
    customDesign: "Thiết kế riêng",
    threeCollections: "Ba bộ sưu tập",
    ourCollections: "Các bộ sưu tập",
    explore: "Khám phá",
    featured: "Mẫu nổi bật",
    howItWorks: "Quy trình thực hiện",
    howItWorksLead:
      "Chúng tôi chỉ bắt tay làm sản phẩm thiết kế riêng sau khi bạn đã xem mẫu và đồng ý.",
    step1Title: "1. Chọn mẫu hoặc gửi ảnh",
    step1Body:
      "Mua mẫu có sẵn đúng như hình, hoặc gửi ảnh, tên và lời muốn ghi để chúng tôi thiết kế riêng cho bạn.",
    step2Title: "2. Chúng tôi thiết kế",
    step2Body:
      "Với đơn thiết kế riêng, nhà thiết kế của ThiBút dàn dựng bố cục và kiểm tra kỹ từng gương mặt, từng chữ, từng dấu.",
    step3Title: "3. Bạn duyệt mẫu",
    step3Body:
      "Bạn xem bản thiết kế trên màn hình. Với sản phẩm có ảnh riêng hoặc thiết kế riêng, chỉ khi bạn duyệt chúng tôi mới sản xuất, kiểm tra chất lượng và gửi hàng.",
    fullProcess: "Xem toàn bộ quy trình",
  },
  card: {
    from: "Từ {price}",
    byQuotation: "Giá theo báo giá",
    conceptRender: "Ảnh minh họa",
  },
  notFound: {
    badge: "404 · Trang giấy chưa viết",
    title: "Không tìm thấy trang",
    body: "Trang hoặc tác phẩm quý khách đang tìm đã được dời đi hoặc chưa được đăng.",
    explore: "Khám phá Thi Bút",
    custom: "Kỷ vật thiết kế riêng",
  },
  error: {
    eyebrow: "Thông báo",
    title: "Chúng tôi chưa tải được trang này.",
    body: "Một trục trặc tạm thời khiến trang chưa hiển thị được. Thiết kế và giỏ hàng của quý khách vẫn được giữ nguyên.",
    digest: "Mã lỗi: {digest}",
    tryAgain: "Thử lại",
    home: "Về trang chủ",
  },
  globalError: {
    pageTitle: "Lỗi ngoài ý muốn | Thi Bút",
    badge: "Gián đoạn hệ thống",
    title: "Trang web vừa gặp gián đoạn.",
    body: "Thiết kế đã lưu và đơn hàng của quý khách vẫn nguyên vẹn. Xin thử tải lại trang hoặc trở về trang chủ.",
    reference: "Mã tham chiếu: {digest}",
    tryAgain: "Thử lại",
    home: "Về trang chủ",
  },
};
