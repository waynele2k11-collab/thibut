/**
 * The Vietnamese wording of every sentence in customer-text.ts, name for name.
 *
 * These are promises about deposits, refunds, changes, photos and approval. Each one must
 * mean exactly what its English sentence means: no softer, no stronger, the same numbers and
 * the same conditions. Where the English could be read two ways, the Vietnamese keeps both
 * readings open; those places are listed in docs/LANGUAGE_VERSIONS_B_TEXT.md for the founder.
 * Drafted for the founder to read line by line; "bạn" throughout.
 *
 * customer-words.ts checks at compile time that every name in customer-text.ts exists here
 * with the same shape, and tests/language-versions-b.test.ts checks there are no extra ones.
 * Pure: no database, no framework.
 */
import { vi } from "../../i18n/vi";
import { BALANCE_FLOOR_PERCENT } from "./deposit";
import { NOTES_MAX } from "./request-form";
import { DEPOSIT_PAYMENT_BUILT } from "./settings";
import type { CustomerDesignStatus, CustomerOrderStatus, DesignRequestStatus } from "./status";

export const NO_PAYMENT_NOW = "Ở bước này chưa thu khoản tiền nào.";

export const PAYMENT_PENDING_MESSAGE =
  "Phần thanh toán đang được thiết lập; chúng tôi sẽ gửi email cho bạn.";

export const DEPOSIT_REFUND_POLICY =
  "Nếu chúng tôi không thể giao bản thiết kế, tiền đặt cọc của bạn được hoàn lại.";

export function depositRuleSentences(percent: number): string[] {
  return [
    `Việc thiết kế bắt đầu sau khi bạn đặt cọc ${percent}% trên báo giá.`,
    "Tiền đặt cọc được tính vào giá cuối cùng của bạn.",
    "Nếu bạn quyết định không tiếp tục sau khi công việc đã bắt đầu, tiền đặt cọc không được hoàn lại.",
    DEPOSIT_REFUND_POLICY,
    `Mỗi lần chỉnh sửa sau bản thiết kế đầu tiên tốn thêm ${percent}% giá trị báo giá, thanh toán trước khi chúng tôi làm lại.`,
    `Các khoản đặt cọc cho việc chỉnh sửa được tính vào giá cuối cùng của bạn cho đến khi số tiền còn phải trả sẽ xuống dưới ${BALANCE_FLOOR_PERCENT}% giá trị báo giá. Sau mức đó, mỗi lần chỉnh sửa được tính thêm ngoài giá.`,
  ];
}

export function formPaymentSentences(depositsActive: boolean, percent: number): string[] {
  return depositsActive ? depositRuleSentences(percent) : [];
}

export const FORM_NO_DEPOSIT_NOTE = `Chúng tôi phản hồi kèm báo giá. ${NO_PAYMENT_NOW}`;

export function formTermsEnding(depositsActive: boolean): string {
  return depositsActive ? ", kể cả quy định đặt cọc nêu trên." : ".";
}

/**
 * The plain sentence of each status (status.ts, customerView), in Vietnamese. A copy, so
 * tests/language-versions-b3.test.ts holds the English each line was translated from and
 * fails when status.ts changes one. APPROVED has no entry: `customerHeadline` below answers
 * it before this table is read, in both languages.
 */
const STATUS_HEADLINE: Record<Exclude<DesignRequestStatus, "APPROVED">, string> = {
  SUBMITTED: "Đã nhận yêu cầu. Chúng tôi đang chuẩn bị báo giá cho bạn.",
  AWAITING_DEPOSIT:
    "Báo giá của bạn đã sẵn sàng. Việc thiết kế bắt đầu khi tiền đặt cọc được thanh toán.",
  IN_DESIGN: "Chúng tôi đang thực hiện bản thiết kế của bạn.",
  DESIGN_READY: "Bản thiết kế của bạn đã sẵn sàng để xem.",
  CHANGE_AWAITING_DEPOSIT:
    "Đã nhận yêu cầu chỉnh sửa. Chúng tôi bắt đầu chỉnh sửa khi khoản đặt cọc cho lần chỉnh sửa được thanh toán.",
  PAID: "Đã nhận thanh toán.",
  IN_PRODUCTION: "Sản phẩm của bạn đang được làm.",
  SHIPPED: "Sản phẩm của bạn đang trên đường giao.",
  DELIVERED: "Sản phẩm của bạn đã được giao.",
  DECLINED: "Chúng tôi không thể thực hiện yêu cầu này.",
  CANCELLED: "Yêu cầu này đã bị hủy.",
  EXPIRED: "Yêu cầu này đã đóng.",
};

/** The two status words on the customer's page (status.ts), in Vietnamese. */
export const DESIGN_STATUS_LABEL: Record<CustomerDesignStatus, string> = {
  IN_PROGRESS: "Đang thực hiện",
  DONE: "Đã xong",
};
export const ORDER_STATUS_LABEL: Record<CustomerOrderStatus, string> = {
  PAID: "Đã thanh toán",
  IN_PRODUCTION: "Đang sản xuất",
  SHIPPED: "Đã gửi hàng",
  DELIVERED: "Đã giao hàng",
};

export function customerHeadline(status: DesignRequestStatus, depositsActive: boolean): string {
  if (status === "AWAITING_DEPOSIT" && !depositsActive) {
    return `Báo giá của bạn đã sẵn sàng. Bạn chấp nhận báo giá thì chúng tôi bắt đầu thiết kế. ${NO_PAYMENT_NOW}`;
  }
  if (status === "CHANGE_AWAITING_DEPOSIT" && !depositsActive) {
    return "Đã nhận yêu cầu chỉnh sửa. Chúng tôi đang tiếp tục làm bản thiết kế của bạn.";
  }
  if (status === "APPROVED") {
    return "Bản thiết kế đã được duyệt. Chúng tôi sẽ gửi email cho bạn về việc thanh toán và giao hàng.";
  }
  return STATUS_HEADLINE[status];
}

export function changeDepositSentence(percent: number, amount: string, credited: boolean): string {
  return `Một lần chỉnh sửa tốn thêm ${percent}% báo giá của bạn: ${amount}, thanh toán trước khi chúng tôi làm lại bản thiết kế. ${
    credited
      ? "Khoản này được tính vào giá cuối cùng của bạn."
      : `Khoản này được tính thêm ngoài giá cuối cùng của bạn, vì nếu không thì số tiền còn phải trả sẽ xuống dưới ${BALANCE_FLOOR_PERCENT}% giá trị báo giá.`
  }`;
}

export const CHANGE_COMMENT_LIMIT = NOTES_MAX;

export const CUSTOMER_DONE_TEXT = {
  accepted: "Cảm ơn bạn. Báo giá đã được chấp nhận và chúng tôi đang bắt đầu thiết kế.",
  "accepted-revised": "Cảm ơn bạn. Báo giá điều chỉnh đã được chấp nhận.",
  approved: "Cảm ơn bạn. Bản thiết kế của bạn đã được duyệt.",
  change: "Chúng tôi đã nhận yêu cầu chỉnh sửa và đang tiếp tục làm bản thiết kế của bạn.",
  "deposit-paid": "Cảm ơn bạn. Chúng tôi đã nhận tiền đặt cọc và đang bắt đầu thiết kế cho bạn.",
  "change-paid": "Cảm ơn bạn. Chúng tôi đã nhận khoản đặt cọc chỉnh sửa và đang cập nhật bản thiết kế của bạn.",
  "change-cancelled": "Yêu cầu chỉnh sửa đang chờ của bạn đã được hủy. Bạn có thể duyệt bản thiết kế hiện tại bên dưới.",
  "balance-paid": "Cảm ơn bạn. Chúng tôi đã nhận thanh toán phần còn lại và đơn hàng của bạn đã vào hàng chờ sản xuất.",
} as const;

export const CUSTOMER_PROBLEM_TEXT = {
  payment: PAYMENT_PENDING_MESSAGE,
  answered: "Việc này đã được trả lời rồi. Trang bên dưới cho biết tình trạng hiện tại.",
  comment: `Vui lòng cho biết cần chỉnh sửa gì, tối đa ${CHANGE_COMMENT_LIMIT.toLocaleString("vi-VN")} ký tự.`,
  "quote-first": "Vui lòng chấp nhận báo giá điều chỉnh trước, rồi mới duyệt bản thiết kế.",
  "proof-changed":
    "Một phiên bản mới hơn của bản thiết kế vừa được gửi trong lúc bạn đang xem. Vui lòng xem lại bản thiết kế mới nhất bên dưới trước khi duyệt.",
  "payment-cancelled": "Thanh toán chưa hoàn tất. Chưa có khoản nào bị trừ; bạn có thể thử lại bên dưới.",
  "payments-closed": "Thanh toán trực tuyến hiện chưa mở. Vui lòng gửi email cho chúng tôi nếu bạn cần hỗ trợ.",
  busy: "Có quá nhiều lượt thử từ kết nối này. Vui lòng thử lại sau ít phút.",
  unavailable: "Hiện chưa thực hiện được việc này. Trang bên dưới cho biết tình trạng hiện tại.",
} as const;

export function payDepositButtonLabel(amount: string): string {
  return `Chấp nhận báo giá & đặt cọc (${amount})`;
}
export function personalizedPayDepositButtonLabel(amount: string): string {
  return `Đặt cọc & bắt đầu bản xem trước (${amount})`;
}
export function payChangeDepositButtonLabel(amount: string): string {
  return `Yêu cầu chỉnh sửa & đặt cọc (${amount})`;
}
export function resumeChangePaymentButtonLabel(amount: string): string {
  return `Thanh toán đặt cọc chỉnh sửa (${amount})`;
}
export function payBalanceButtonLabel(amount: string): string {
  return `Thanh toán phần còn lại & đặt hàng (${amount})`;
}
export function orderNumberSentence(orderNumber: string): string {
  return `Mã đơn hàng: ${orderNumber}`;
}
export const CANCEL_CHANGE_BUTTON = "Hủy yêu cầu chỉnh sửa";
export const DEPOSIT_CONFIRMING_TEXT =
  "Chúng tôi đang xác nhận thanh toán của bạn. Vui lòng tải lại trang sau giây lát để xem cập nhật.";
export function depositsCreditedSentence(amount: string): string {
  return `Tiền đặt cọc đã ghi nhận: ${amount}`;
}

export const FORM_REFUSED_FOR_NOW =
  "Hiện chúng tôi chưa thể nhận yêu cầu này. Vui lòng thử lại sau, hoặc viết thư cho chúng tôi.";
export const FORM_BUSY = "Chúng tôi đang nhận rất nhiều yêu cầu; vui lòng gửi email cho chúng tôi.";
export const FORM_TOO_MANY_TRIES = "Có quá nhiều yêu cầu từ kết nối này. Vui lòng thử lại sau ít phút.";

export const HELD_LINK_TITLE = "Yêu cầu của bạn";
export const HELD_LINK_MESSAGE = "Chúng tôi đã nhận yêu cầu của bạn và sẽ liên hệ.";

export const HELD_REQUEST_NOTE =
  "Chúng tôi đã nhận yêu cầu của bạn. Sau khi xem xét, chúng tôi sẽ viết thư đến địa chỉ email bạn đã cung cấp, kèm đường dẫn riêng của bạn.";

// The next sentences are shown on the shopping pages, which read them from the dictionary
// (src/i18n/vi.ts, phase L2). They are taken from there so the two never drift apart.
export const HOW_IT_WORKS_QUOTE_STEP = {
  title: vi.custom.steps[2]![0]!,
  description: vi.custom.steps[2]![1]!,
} as const;
export const HOW_IT_WORKS_REVIEW_STEP = vi.custom.steps[4]![1]!;

export const PERSONALIZE_BUTTON = vi.design.personalizeButton;
export const CUSTOM_DESIGN_BUTTON = vi.design.customDesignButton;
export const PERSONALIZE_BUTTONS_NOTE = vi.design.personalizeButtonsNote;

export const BUY_NOW_REFUSED_FOR_TEMPLATE = vi.cartErrors.templateRefused;

export const PERSONALIZE_INTRO =
  "Mẫu này được giữ nguyên đúng như hình. Chúng tôi đặt ảnh của bạn vào mẫu, gửi bạn bản xem trước, và chỉ làm sản phẩm sau khi bạn duyệt.";
export const PERSONALIZE_NO_TEXT_NOTE =
  "Lời chữ và bố cục của mẫu này là cố định và không thể chỉnh sửa tại đây. Để thay đổi lời chữ, tên hoặc bố cục, vui lòng chọn Thiết kế riêng.";
export const PERSONALIZE_PHOTO_HELP =
  "Xin thêm một tấm ảnh rõ nét. Bạn có thể thêm tối đa ba tấm để chúng tôi chọn tấm phù hợp nhất. Định dạng JPEG, PNG hoặc WebP. Ảnh lớn sẽ được thu nhỏ ngay trong trình duyệt của bạn trước khi gửi.";
export const PERSONALIZE_CONSENT_RIGHTS =
  "Tôi là chủ sở hữu các ảnh này hoặc được phép sử dụng chúng, và mọi người có mặt trong ảnh đều đồng ý xuất hiện trên sản phẩm này.";
export const PERSONALIZE_CONSENT_PHOTO =
  "Tôi đồng ý để Thi Bút lưu giữ ảnh của tôi một cách riêng tư và chỉ dùng ảnh để làm sản phẩm này.";

export const PERSONALIZE_PRICE_NOTE = vi.design.personalizePriceNote;

export function personalizedDepositSentences(percent: number, amount: string): string[] {
  return [
    `Chúng tôi bắt đầu làm bản xem trước sau khi bạn đặt cọc ${percent}% trên giá cố định: ${amount}.`,
    "Tiền đặt cọc được tính vào giá cuối cùng của bạn.",
    "Nếu bạn quyết định không tiếp tục sau khi công việc đã bắt đầu, tiền đặt cọc không được hoàn lại.",
    DEPOSIT_REFUND_POLICY,
  ];
}

export function personalizedFormPaymentSentences(
  depositsActive: boolean,
  percent: number,
  amount: string,
  paymentBuilt: boolean = DEPOSIT_PAYMENT_BUILT
): string[] {
  if (!depositsActive) {
    return [
      `${NO_PAYMENT_NOW} Bạn xác nhận giá trên trang riêng của mình, sau đó chúng tôi làm bản xem trước.`,
    ];
  }
  return paymentBuilt
    ? personalizedDepositSentences(percent, amount)
    : [...personalizedDepositSentences(percent, amount), PAYMENT_PENDING_MESSAGE];
}

export function personalizedTermsText(depositsActive: boolean): string {
  return depositsActive
    ? "Tôi đồng ý với giá cố định của kích thước tôi đã chọn, và với quy định đặt cọc nêu trên."
    : "Tôi đồng ý với giá cố định của kích thước tôi đã chọn.";
}

export function photoSwapRuleSentence(rule: {
  freeSwaps: number;
  maxSwaps: number;
  charged: boolean;
  percent: number;
  amount: string;
}): string {
  const parts: string[] = [];
  if (rule.freeSwaps === 1) parts.push("Lần đổi ảnh đầu tiên của bạn được miễn phí.");
  else if (rule.freeSwaps > 1) parts.push(`${rule.freeSwaps} lần đổi ảnh đầu tiên của bạn được miễn phí.`);
  parts.push(
    rule.maxSwaps === 1
      ? "Bạn có thể đổi ảnh một lần."
      : `Bạn có thể đổi ảnh tối đa ${rule.maxSwaps} lần.`
  );
  if (rule.charged && rule.amount) {
    parts.push(
      `Mỗi lần đổi ảnh sau các lần miễn phí tốn ${rule.percent}% giá cố định: ${rule.amount}, thanh toán trước khi chúng tôi làm lại bản xem trước.`
    );
  }
  return parts.join(" ");
}

export const PHOTO_SWAP_CAP_REACHED = "Để thay đổi thêm, vui lòng liên hệ với chúng tôi.";

export function photoSwapsLeftSentence(left: number): string {
  if (left <= 0) return PHOTO_SWAP_CAP_REACHED;
  return `Đơn này còn ${left} lần đổi ảnh.`;
}

export const PHOTO_SWAP_BUTTON = "Dùng ảnh khác";
export const PHOTO_SWAP_HELP =
  "Xin thêm tấm ảnh bạn muốn chúng tôi dùng thay thế, rồi gửi đi. Chúng tôi làm bản xem trước mới và viết thư cho bạn.";
export const PHOTO_SWAP_NOT_CHARGED_NOW = `Lần đổi ảnh này không tính phí. ${NO_PAYMENT_NOW}`;
export const PERSONALIZED_APPROVE_NOTE =
  "Duyệt nghĩa là ảnh và bản thiết kế đã đúng. Chúng tôi làm sản phẩm theo bản thiết kế đã được duyệt.";
export const PERSONALIZED_ACCEPT_BUTTON = "Chấp nhận và bắt đầu bản thiết kế";

export function personalizedHeadline(
  status: DesignRequestStatus,
  depositsActive: boolean,
  paymentBuilt: boolean = DEPOSIT_PAYMENT_BUILT
): string {
  if (status === "AWAITING_DEPOSIT") {
    if (!depositsActive) {
      return `Chúng tôi đã nhận ảnh của bạn. Bạn xác nhận giá cố định thì chúng tôi bắt đầu làm bản xem trước. ${NO_PAYMENT_NOW}`;
    }
    return paymentBuilt
      ? "Chúng tôi đã nhận ảnh của bạn. Chúng tôi bắt đầu làm bản xem trước khi tiền đặt cọc được thanh toán."
      : `Chúng tôi đã nhận ảnh của bạn. ${PAYMENT_PENDING_MESSAGE}`;
  }
  if (status === "IN_DESIGN") {
    return "Chúng tôi đang đặt ảnh của bạn vào mẫu. Chúng tôi sẽ viết thư khi bản xem trước sẵn sàng.";
  }
  if (status === "DESIGN_READY") return "Bản thiết kế của bạn đã sẵn sàng để xem.";
  if (status === "CHANGE_AWAITING_DEPOSIT" && !depositsActive) {
    return "Chúng tôi đã nhận ảnh mới của bạn và đang làm bản xem trước mới.";
  }
  return customerHeadline(status, depositsActive);
}

export const PERSONALIZED_DONE_TEXT = {
  "price-accepted": "Cảm ơn bạn. Chúng tôi đang bắt đầu làm bản xem trước.",
  "photo-swapped": "Chúng tôi đã nhận ảnh mới của bạn và đang làm bản xem trước mới.",
} as const;

export const PERSONALIZED_PROBLEM_TEXT = {
  "swap-limit": PHOTO_SWAP_CAP_REACHED,
  "photo-needed": "Vui lòng thêm tấm ảnh bạn muốn chúng tôi dùng thay thế.",
  "photo-expired": "Không dùng được ảnh của bạn. Xin tải lại trang này và thêm ảnh lần nữa.",
} as const;

export const PERSONALIZED_RECEIVED_INTRO =
  "Chúng tôi đã nhận ảnh của bạn. Trang riêng của bạn cho biết giá cố định và các bước tiếp theo. Chúng tôi làm bản xem trước và viết thư cho bạn. Không sản phẩm nào được làm trước khi bạn duyệt bản xem trước.";
export const PERSONALIZED_RECEIVED_NO_RECEIPT =
  "Chúng tôi đã nhận ảnh của bạn. Chúng tôi sẽ viết thư đến địa chỉ email bạn đã cung cấp.";
export const PERSONALIZED_RECEIVED_EMAILED =
  "Chúng tôi đã gửi một đường dẫn riêng đến địa chỉ email của bạn. Đường dẫn này mở giá, bản xem trước và tình trạng đơn của bạn, vì vậy xin đừng chia sẻ hay chuyển tiếp.";
export const PERSONALIZED_RECEIVED_SAVE_LINK =
  "Xin lưu đường dẫn này ngay: nó chỉ hiện ở đây trong 15 phút tới. Đường dẫn này mở giá, bản xem trước và tình trạng đơn của bạn, vì vậy xin đừng chia sẻ hay chuyển tiếp.";

export const PERSONALIZED_EMAIL_TEXT = {
  PERSONALIZED_RECEIVED: {
    subject: "Thi Bút đã nhận yêu cầu đặt sản phẩm cá nhân hóa của bạn",
    heading: "Chúng tôi đã nhận ảnh của bạn",
    body: "Xin mở trang riêng của bạn để xem giá cố định và các bước tiếp theo. Chúng tôi đặt ảnh của bạn vào mẫu và gửi bạn bản xem trước. Không sản phẩm nào được làm trước khi bạn duyệt.",
    button: "Mở yêu cầu của bạn",
  },
  PERSONALIZED_UNPAID_REMINDER: {
    subject: "Đơn Thi Bút của bạn đang chờ",
    heading: "Đơn của bạn vẫn đang chờ",
    body: "Đơn của bạn chưa được xác nhận. Nếu chúng tôi không nhận được phản hồi của bạn, đơn sẽ tự đóng. Email này có một đường dẫn riêng mới; đường dẫn trước không còn dùng được.",
    button: "Mở đơn của bạn",
  },
  PHOTO_SWAP_RECEIVED: {
    subject: "Chúng tôi đã nhận ảnh mới của bạn",
    heading: "Đã nhận ảnh mới",
    body: "Chúng tôi đang làm bản xem trước mới với tấm ảnh bạn đã gửi và sẽ viết thư khi bản xem trước sẵn sàng.",
    button: "Mở yêu cầu của bạn",
  },
} as const;

export const EMAIL_PRIVATE_LINK_NOTE =
  "Đường dẫn này là riêng tư. Nó mở báo giá, bản thiết kế và đơn của bạn, vì vậy xin đừng chuyển tiếp email này.";
export const PERSONALIZED_EMAIL_PRIVATE_LINK_NOTE =
  "Đường dẫn này là riêng tư. Nó mở giá, bản xem trước và đơn của bạn, vì vậy xin đừng chuyển tiếp email này.";

export const CART_HAS_PERSONALIZED_DESIGN =
  "Một sản phẩm trong giỏ hàng của bạn nay là mẫu cá nhân hóa. Xin gỡ sản phẩm đó và dùng Cá nhân hóa với ảnh của bạn.";

export const PERSONALIZE_CHECK_FIELDS = vi.formErrors.checkFields;
export const PERSONALIZE_UPLOAD_OFF = vi.formErrors.uploadOff;
export const PERSONALIZE_PHOTO_EXPIRED = "Một tấm ảnh của bạn đã hết hạn. Xin thêm lại.";
export const PERSONALIZE_PHOTO_TWICE = vi.formErrors.photoTwice;
export const PERSONALIZE_PHOTOS_TOO_LARGE =
  "Tổng dung lượng ảnh của bạn lớn hơn 30 MB. Xin bỏ bớt một tấm rồi thử lại.";
export const PERSONALIZE_PHOTO_REUSED =
  "Một tấm ảnh của bạn đã được gửi kèm một yêu cầu khác. Xin thêm lại.";
export const PERSONALIZE_NOT_SAVED = vi.formErrors.notSaved;
export const PERSONALIZE_CONSENT_RIGHTS_NEEDED = vi.formErrors.consentRights;
export const PERSONALIZE_TERMS_NEEDED = "Vui lòng đồng ý với giá.";
export const PERSONALIZE_NOT_AVAILABLE = "Mẫu này hiện chưa thể cá nhân hóa.";
export const PERSONALIZE_SIZE_GONE = "Kích thước đó không còn nữa. Xin chọn kích thước khác.";
export const PERSONALIZE_PHOTO_REQUIRED = "Xin thêm ít nhất một tấm ảnh.";

export const PERSONALIZED_PRICE_HEADING = "Giá cố định";
export const PERSONALIZED_PREVIEW_HEADING = "Bản thiết kế của bạn";
export const PERSONALIZED_APPROVE_BUTTON = "Duyệt";
export const PHOTO_SWAP_SEND_BUTTON = "Gửi ảnh này";
export const PHOTO_SWAP_PHOTO_LABEL = "Ảnh dùng thay thế";
