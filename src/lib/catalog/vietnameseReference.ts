/**
 * The reviewed Vietnamese wording for the catalog's starting content: the three collections,
 * their reference categories (divisions.ts), the seeded products and the two seeded designs.
 * Pure data, written beside the English it translates.
 *
 * It is used in two ways:
 *  - as the fallback on Vietnamese pages while a row has no Vietnamese text of its own, and
 *    only while the row's English still reads exactly as written here (a category the
 *    founder renamed in English is not given a Vietnamese name that no longer fits);
 *  - by scripts/fill-vietnamese-text.ts and the keepsake seed, to store these as each row's
 *    Vietnamese text so they show, and can be edited, in admin.
 *
 * For the founder to read and correct: docs/LANGUAGE_VERSIONS_L2_TEXT.md.
 */
import { DIVISIONS, RESIN_KEEPSAKE_PRODUCT_SLUG, RESIN_TABLETOP_PRODUCT_SLUG, CUSTOM_KEEPSAKE_PRODUCT_SLUG } from "./divisions";

export interface ReferencePair {
  english: string;
  vietnamese: string;
}

export interface ReferenceText {
  name: ReferencePair;
  description: ReferencePair | null;
}

/** Keyed by the address: a division slug, or "<division>/<subcategory>". */
const CATEGORY_VI: Readonly<Record<string, readonly [name: string, description: string]>> = {
  personal: ["Cá nhân", "Cưới hỏi, tình yêu, gia đình, những cột mốc và tưởng nhớ."],
  "personal/wedding-engagement": ["Cưới hỏi & Đính hôn", "Ảnh cô dâu chú rể, tên, ngày cưới, câu thơ."],
  "personal/anniversary": ["Kỷ niệm ngày cưới", "Ảnh chân dung, số năm bên nhau, lời nhắn yêu thương."],
  "personal/parents-family": ["Cha mẹ & Gia đình", "Ảnh gia đình, câu thơ tri ân."],
  "personal/birthday-friendship": ["Sinh nhật & Tình bạn", "Ảnh chân dung, tuổi, lời chúc hoặc câu nói về tình bạn."],
  "personal/graduation": ["Tốt nghiệp", "Ảnh tân khoa, trường, bằng cấp, năm tốt nghiệp."],
  "personal/memorial": ["Tưởng niệm & Tưởng nhớ thú cưng", "Ảnh chân dung, tên, ngày tháng tưởng nhớ, lời tưởng niệm."],
  "personal/new-baby": ["Chào đón em bé", "Ảnh em bé, tên, thông tin ngày sinh."],
  "personal/religious-spiritual": ["Tôn giáo & Tâm linh", "Lời nguyện, kinh văn hoặc hình ảnh tâm linh."],

  business: ["Doanh nghiệp", "Khai trương, giải thưởng, quà tặng bất động sản, vinh danh và sản phẩm mang thương hiệu."],
  "business/grand-opening": ["Khai trương", "Tên doanh nghiệp, logo, ảnh mặt tiền, ngày khai trương, câu chúc phát đạt."],
  "business/awards-trophies": ["Giải thưởng & Cúp", "Người nhận, thành tích, tên giải thưởng, ngày trao."],
  "business/real-estate-closing": ["Quà mừng nhận nhà", "Ảnh ngôi nhà, chìa khóa trang trí, tên gia đình, ngày nhận nhà."],
  "business/corporate-gifts": ["Quà tặng doanh nghiệp", "Logo, người nhận, lời tri ân."],
  "business/employee-recognition": ["Vinh danh nhân viên & Nghỉ hưu", "Ảnh, thành tích, số năm cống hiến."],
  "business/company-anniversary": ["Kỷ niệm thành lập công ty", "Nhận diện thương hiệu, cột mốc, số năm hoạt động."],
  "business/sports-awards": ["Giải thưởng thể thao", "Logo đội, vận động viên, thành tích."],
  "business/professional-appreciation": ["Tri ân nghề nghiệp", "Nghề nghiệp, người nhận, đóng góp."],
  "business/business-signage": ["Bảng hiệu doanh nghiệp", "Logo, thông điệp thương hiệu, tranh trang trí quầy lễ tân."],

  living: ["Không gian", "Tranh treo tường, mặt bàn, khay trang trí và nội thất thương mại."],
  "living/wall-art": ["Tranh treo tường", "Kích thước, chủ đề, màu sắc, khung, số lớp."],
  "living/tabletops": ["Mặt bàn", "Hình dáng, kích thước, họa tiết, độ dày, chân đỡ."],
  "living/feng-shui": ["Phong thủy", "Cá chép, bát mã, rồng, cây tài lộc."],
  "living/nature-landscape": ["Thiên nhiên & Phong cảnh", "Biển, núi, rừng, thác nước."],
  "living/botanical": ["Hoa lá", "Hoa lan, hoa sen, mộc lan, hoa anh đào."],
  "living/poetry-calligraphy": ["Thơ & Thư pháp", "Câu thơ, kiểu chữ, ngôn ngữ, bố cục."],
  "living/abstract-seasonal": ["Trừu tượng & Theo mùa", "Bảng màu, hoa văn, hiệu ứng ánh kim, chủ đề lễ tết."],
  "living/decorative-trays": ["Khay trang trí", "Hình dáng, họa tiết, chi tiết trang trí."],
  "living/commercial-interiors": ["Nội thất thương mại", "Logo, vách lễ tân, bề mặt trang trí."],
  "living/faith-blessings": ["Tín ngưỡng & Phước lành", "Chủ đề hoặc biểu tượng tín ngưỡng, câu kinh, lời nguyện hoặc lời chúc phước."],
  // Bàn Thờ group (15 December 2026). The names are the founder's own.
  "living/memorial-portraits": ["Di Ảnh", "Ảnh chân dung, tên, ngày tháng, lời tưởng nhớ."],
  "living/ancestral-altars": ["Bàn Thờ Gia Tiên", "Kích thước và vị trí đặt bàn thờ, truyền thống gia đình, loại gỗ và màu hoàn thiện."],
  "living/buddhist-altars": ["Bàn Thờ Phật", "Kích thước và vị trí đặt bàn thờ, tượng hoặc tranh thờ, loại gỗ và màu hoàn thiện."],
  "living/catholic-altars": ["Bàn Thờ Công Giáo", "Kích thước và vị trí đặt bàn thờ, thánh giá, tượng hoặc ảnh thánh, loại gỗ và màu hoàn thiện."],
  "living/incense-burners": ["Lư Nhang", "Chất liệu, kích thước, hoa văn, bàn thờ sẽ đặt."],
  "living/flower-vases": ["Bình Hoa", "Chất liệu, chiều cao, hoa văn, một chiếc hoặc một đôi."],
  "living/altar-lamps": ["Đèn Thờ", "Kiểu dáng, kích thước, đèn nến hoặc đèn điện, một chiếc hoặc một đôi."],
  "living/altar-sets": ["Bộ Đồ Thờ", "Kích thước bàn thờ, các món cần có, chất liệu, hoa văn."],
  "living/altar-accessories": ["Phụ Kiện Thờ Cúng", "Món cần tìm, kích thước, chất liệu, bàn thờ sử dụng."],
};

function buildCategoryReference(): Map<string, ReferenceText> {
  const map = new Map<string, ReferenceText>();
  for (const division of DIVISIONS) {
    const root = CATEGORY_VI[division.slug];
    if (root) {
      map.set(division.slug, {
        name: { english: division.name, vietnamese: root[0] },
        description: { english: division.tagline, vietnamese: root[1] },
      });
    }
    for (const sub of division.subcategories) {
      const text = CATEGORY_VI[`${division.slug}/${sub.slug}`];
      if (!text) continue;
      // Stored slugs are "<division>-<subcategory>".
      map.set(`${division.slug}-${sub.slug}`, {
        name: { english: sub.name, vietnamese: text[0] },
        description: { english: sub.inputs, vietnamese: text[1] },
      });
    }
  }
  return map;
}

/** By stored category slug: "living", "living-wall-art". */
export const CATEGORY_REFERENCE: ReadonlyMap<string, ReferenceText> = buildCategoryReference();

/**
 * By product slug. The English is what scripts/seed-keepsakes.ts installs. Reworded on
 * 17 December 2026 (productRewording.ts): the names no longer call every piece resin.
 */
export const PRODUCT_REFERENCE: ReadonlyMap<string, ReferenceText> = new Map([
  [
    RESIN_KEEPSAKE_PRODUCT_SLUG,
    {
      name: {
        english: "Clear Keepsake — Rectangle",
        vietnamese: "Kỷ vật trong suốt — Hình chữ nhật",
      },
      description: {
        english: "A clear block that carries the artwork, in resin or acrylic depending on the design. Made to order.",
        vietnamese: "Khối trong suốt mang hình thiết kế, bằng resin hoặc acrylic tùy theo mẫu. Làm riêng theo đơn.",
      },
    },
  ],
  [
    RESIN_TABLETOP_PRODUCT_SLUG,
    {
      name: { english: "Tabletop", vietnamese: "Mặt bàn" },
      description: {
        english: "Custom dimensions by quotation.",
        vietnamese: "Kích thước theo yêu cầu, giá theo báo giá.",
      },
    },
  ],
  [
    CUSTOM_KEEPSAKE_PRODUCT_SLUG,
    {
      name: { english: "Custom Keepsake", vietnamese: "Kỷ vật thiết kế riêng" },
      description: {
        english: "Made to a customer's own size and design. Priced by quotation.",
        vietnamese: "Làm theo kích thước và thiết kế riêng của khách. Giá theo báo giá.",
      },
    },
  ],
]);

/** By design slug. The English is what scripts/seed-keepsakes.ts installs. */
export const DESIGN_REFERENCE: ReadonlyMap<string, ReferenceText> = new Map([
  [
    "wedding-tram-nam-hanh-phuc",
    {
      name: {
        english: "Trăm Năm Hạnh Phúc — Wedding Blessing",
        vietnamese: "Trăm Năm Hạnh Phúc — Lời chúc ngày cưới",
      },
      description: {
        english:
          "A wedding couple in red áo dài with a blessing verse, apricot blossom, lotus and a double-happiness seal. The second image shows a matching reverse-side composition for double-sided pieces.",
        vietnamese:
          "Cô dâu chú rể trong áo dài đỏ cùng câu thơ chúc phúc, hoa mai, hoa sen và dấu song hỷ. Hình thứ hai là bố cục mặt sau đi kèm, dành cho sản phẩm hai mặt.",
      },
    },
  ],
  [
    "parents-nghia-me-cong-cha",
    {
      name: {
        english: "Nghĩa Mẹ · Công Cha — Parents Tribute",
        vietnamese: "Nghĩa Mẹ · Công Cha — Tri ân cha mẹ",
      },
      description: {
        english:
          "Matching mother and father portraits with the folk verse honouring a mother's devotion and a father's labour, framed in orchid and blossom. Sold per piece; the image shows two.",
        vietnamese:
          "Cặp chân dung mẹ và cha cùng câu ca dao ghi nhớ nghĩa mẹ, công cha, viền hoa lan và hoa mai. Bán theo từng chiếc; hình minh họa gồm hai chiếc.",
      },
    },
  ],
  [
    "tan-gia-dai-cat-blessing",
    {
      name: {
        english: "Tân Gia Đại Cát — New Home Blessing",
        vietnamese: "Tân Gia Đại Cát — Lời chúc tân gia",
      },
      description: {
        english:
          "The four-word blessing Tân Gia Đại Cát, great fortune in your new home, in brush calligraphy with a small lotus beneath. A housewarming gift that needs no photo. The picture is a concept image: the gold finish and the lit base are shown for illustration, and we confirm the finish with you before your piece is made.",
        vietnamese:
          "Lời chúc bốn chữ Tân Gia Đại Cát viết theo lối thư pháp, bên dưới là một đóa sen nhỏ. Món quà mừng nhà mới không cần ảnh. Hình là ảnh minh họa ý tưởng: màu vàng kim và đế đèn chỉ để minh họa, chúng tôi sẽ xác nhận cách hoàn thiện với quý khách trước khi làm.",
      },
    },
  ],
  [
    "khai-truong-tan-phat-blessing",
    {
      name: {
        english: "Khai Trương Tấn Phát — Grand Opening Blessing",
        vietnamese: "Khai Trương Tấn Phát — Lời chúc khai trương",
      },
      description: {
        english:
          "Khai Trương Tấn Phát, a wish for a prosperous opening, in brush calligraphy with a small lotus beneath. A gift for a new shop, salon or office. The picture is a concept image: the gold finish and the lit base are shown for illustration, and we confirm the finish with you before your piece is made.",
        vietnamese:
          "Khai Trương Tấn Phát viết theo lối thư pháp, bên dưới là một đóa sen nhỏ. Món quà mừng tiệm mới, salon hay văn phòng mới khai trương. Hình là ảnh minh họa ý tưởng: màu vàng kim và đế đèn chỉ để minh họa, chúng tôi sẽ xác nhận cách hoàn thiện với quý khách trước khi làm.",
      },
    },
  ],
  [
    "phuc-loc-tho-blessing",
    {
      name: {
        english: "Phúc Lộc Thọ — Blessing, Prosperity, Longevity",
        vietnamese: "Phúc Lộc Thọ — Ba điều chúc lành",
      },
      description: {
        english:
          "Phúc Lộc Thọ, the three traditional wishes of blessing, prosperity and long life, in expressive brush calligraphy with a small lotus beneath. The picture is a concept image: the gold finish and the lit base are shown for illustration, and we confirm the finish with you before your piece is made.",
        vietnamese:
          "Phúc Lộc Thọ, ba điều chúc lành truyền thống, viết theo lối thư pháp phóng khoáng, bên dưới là một đóa sen nhỏ. Hình là ảnh minh họa ý tưởng: màu vàng kim và đế đèn chỉ để minh họa, chúng tôi sẽ xác nhận cách hoàn thiện với quý khách trước khi làm.",
      },
    },
  ],
  [
    "khai-truong-hong-phat-horse",
    {
      name: {
        english: "Khai Trương Hồng Phát — Galloping Horse",
        vietnamese: "Khai Trương Hồng Phát — Tuấn mã phi nước đại",
      },
      description: {
        english:
          "Khai Trương Hồng Phát, a wish for a flourishing opening, in brush calligraphy beside a galloping horse, the traditional sign of swift success, with a small lotus beneath. A gift for a new shop, salon or office. The picture is a concept image: the gold finish and the lit base are shown for illustration, and we confirm the finish with you before your piece is made.",
        vietnamese:
          "Khai Trương Hồng Phát viết theo lối thư pháp, bên cạnh là tuấn mã phi nước đại, biểu tượng mã đáo thành công, phía dưới là một đóa sen nhỏ. Món quà mừng tiệm mới, salon hay văn phòng mới khai trương. Hình là ảnh minh họa ý tưởng: màu vàng kim và đế đèn chỉ để minh họa, chúng tôi sẽ xác nhận cách hoàn thiện với quý khách trước khi làm.",
      },
    },
  ],
  [
    "di-anh-memorial-portrait",
    {
      name: {
        english: "Memorial Portrait — Clear Keepsake",
        vietnamese: "Di Ảnh — Kỷ vật trong suốt",
      },
      description: {
        english:
          "A memorial portrait made from your family's own photo, with the name and dates added if you wish. The portrait in the picture is an example. The altar, flowers, candles and incense burner are shown for illustration and are not included.",
        vietnamese:
          "Di ảnh được làm từ chính tấm ảnh của gia đình quý khách, có thể thêm tên và ngày tháng nếu quý khách muốn. Chân dung trong hình là hình mẫu. Bàn thờ, hoa, nến và lư nhang trong hình chỉ để minh họa, không đi kèm sản phẩm.",
      },
    },
  ],
  [
    "mother-child-photo-keepsake",
    {
      name: {
        english: "Mother & Child — Photo Keepsake",
        vietnamese: "Mẹ và Con — Kỷ vật từ ảnh",
      },
      description: {
        english:
          "A keepsake made from your own photo of a mother and child, with a name, date or short message added if you wish. The photo in the picture is an example; yours takes its place. The lit base and the glowing background are shown for illustration.",
        vietnamese:
          "Kỷ vật được làm từ chính tấm ảnh mẹ và con của quý khách, có thể thêm tên, ngày tháng hoặc lời nhắn ngắn nếu quý khách muốn. Tấm ảnh trong hình là hình mẫu; ảnh của quý khách sẽ thay vào đó. Đế đèn và nền sáng trong hình chỉ để minh họa.",
      },
    },
  ],
  [
    "family-photo-keepsake",
    {
      name: {
        english: "Family Portrait — Photo Keepsake",
        vietnamese: "Gia Đình — Kỷ vật từ ảnh",
      },
      description: {
        english:
          "A keepsake made from your own family photo, with names, a date or a short message added if you wish. The photo in the picture is an example; yours takes its place. The lit base and the glowing background are shown for illustration.",
        vietnamese:
          "Kỷ vật được làm từ chính tấm ảnh gia đình của quý khách, có thể thêm tên, ngày tháng hoặc lời nhắn ngắn nếu quý khách muốn. Tấm ảnh trong hình là hình mẫu; ảnh của quý khách sẽ thay vào đó. Đế đèn và nền sáng trong hình chỉ để minh họa.",
      },
    },
  ],
  [
    "salon-qr-counter-sign",
    {
      name: {
        english: "Salon Counter Sign with QR Code",
        vietnamese: "Bảng quầy tiệm có mã QR",
      },
      description: {
        english:
          "A counter sign made for your salon: your name, your own picture or colours, and a QR code that opens your booking page, service menu, reviews or payment link. The name, photo and QR code in the picture are examples, and that code does not open anything. We test your code before your piece is made. The lit base is shown for illustration.",
        vietnamese:
          "Bảng đặt quầy làm riêng cho tiệm của quý khách: tên tiệm, hình ảnh hoặc màu sắc riêng, và mã QR mở trang đặt lịch, bảng giá dịch vụ, trang đánh giá hoặc liên kết thanh toán. Tên tiệm, hình ảnh và mã QR trong hình là ví dụ, mã đó không mở trang nào. Chúng tôi quét thử mã của quý khách trước khi làm. Đế đèn trong hình chỉ để minh họa.",
      },
    },
  ],
]);
