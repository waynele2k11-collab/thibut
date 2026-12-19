/**
 * Reviewed Vietnamese wording that has since been replaced in vietnameseReference.ts, kept so
 * the fill (vietnameseFill.ts, used by scripts/fill-vietnamese-text.ts and the keepsake seed)
 * can bring a stored copy of the old wording up to date. Pure data.
 *
 * 18 December 2026, founder's decision: the Vietnamese shop addresses the customer as "bạn"
 * everywhere, no longer as "quý khách". These are the eight seeded design descriptions as
 * they read before that day.
 *
 * A stored text is replaced only while it still reads exactly as one of these AND was written
 * for the English the row still has. A text somebody typed or corrected in admin never
 * matches, so it is never replaced; and once replaced, a second run finds nothing to do.
 * When a reviewed wording changes again, add the wording it replaces to its list here.
 */
import type { SupersededVietnamese } from "./vietnameseText";

/** By design slug. */
export const SUPERSEDED_DESIGN_VIETNAMESE: ReadonlyMap<string, SupersededVietnamese> = new Map([
  [
    "tan-gia-dai-cat-blessing",
    {
      description: [
        "Lời chúc bốn chữ Tân Gia Đại Cát viết theo lối thư pháp, bên dưới là một đóa sen nhỏ. Món quà mừng nhà mới không cần ảnh. Hình là ảnh minh họa ý tưởng: màu vàng kim và đế đèn chỉ để minh họa, chúng tôi sẽ xác nhận cách hoàn thiện với quý khách trước khi làm.",
      ],
    },
  ],
  [
    "khai-truong-tan-phat-blessing",
    {
      description: [
        "Khai Trương Tấn Phát viết theo lối thư pháp, bên dưới là một đóa sen nhỏ. Món quà mừng tiệm mới, salon hay văn phòng mới khai trương. Hình là ảnh minh họa ý tưởng: màu vàng kim và đế đèn chỉ để minh họa, chúng tôi sẽ xác nhận cách hoàn thiện với quý khách trước khi làm.",
      ],
    },
  ],
  [
    "phuc-loc-tho-blessing",
    {
      description: [
        "Phúc Lộc Thọ, ba điều chúc lành truyền thống, viết theo lối thư pháp phóng khoáng, bên dưới là một đóa sen nhỏ. Hình là ảnh minh họa ý tưởng: màu vàng kim và đế đèn chỉ để minh họa, chúng tôi sẽ xác nhận cách hoàn thiện với quý khách trước khi làm.",
      ],
    },
  ],
  [
    "khai-truong-hong-phat-horse",
    {
      description: [
        "Khai Trương Hồng Phát viết theo lối thư pháp, bên cạnh là tuấn mã phi nước đại, biểu tượng mã đáo thành công, phía dưới là một đóa sen nhỏ. Món quà mừng tiệm mới, salon hay văn phòng mới khai trương. Hình là ảnh minh họa ý tưởng: màu vàng kim và đế đèn chỉ để minh họa, chúng tôi sẽ xác nhận cách hoàn thiện với quý khách trước khi làm.",
      ],
    },
  ],
  [
    "di-anh-memorial-portrait",
    {
      description: [
        "Di ảnh được làm từ chính tấm ảnh của gia đình quý khách, có thể thêm tên và ngày tháng nếu quý khách muốn. Chân dung trong hình là hình mẫu. Bàn thờ, hoa, nến và lư nhang trong hình chỉ để minh họa, không đi kèm sản phẩm.",
      ],
    },
  ],
  [
    "mother-child-photo-keepsake",
    {
      description: [
        "Kỷ vật được làm từ chính tấm ảnh mẹ và con của quý khách, có thể thêm tên, ngày tháng hoặc lời nhắn ngắn nếu quý khách muốn. Tấm ảnh trong hình là hình mẫu; ảnh của quý khách sẽ thay vào đó. Đế đèn và nền sáng trong hình chỉ để minh họa.",
      ],
    },
  ],
  [
    "family-photo-keepsake",
    {
      description: [
        "Kỷ vật được làm từ chính tấm ảnh gia đình của quý khách, có thể thêm tên, ngày tháng hoặc lời nhắn ngắn nếu quý khách muốn. Tấm ảnh trong hình là hình mẫu; ảnh của quý khách sẽ thay vào đó. Đế đèn và nền sáng trong hình chỉ để minh họa.",
      ],
    },
  ],
  [
    "salon-qr-counter-sign",
    {
      description: [
        "Bảng đặt quầy làm riêng cho tiệm của quý khách: tên tiệm, hình ảnh hoặc màu sắc riêng, và mã QR mở trang đặt lịch, bảng giá dịch vụ, trang đánh giá hoặc liên kết thanh toán. Tên tiệm, hình ảnh và mã QR trong hình là ví dụ, mã đó không mở trang nào. Chúng tôi quét thử mã của quý khách trước khi làm. Đế đèn trong hình chỉ để minh họa.",
      ],
    },
  ],
]);
