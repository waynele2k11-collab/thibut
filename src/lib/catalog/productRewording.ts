/**
 * The seeded products' names and descriptions, reworded on 17 December 2026 (founder's
 * decision: a piece is made in resin or in acrylic, depending on the design, so the shop no
 * longer calls every piece resin). Pure data and one pure rule; the keepsake seed applies it.
 *
 * A product's address, its constant and its SKUs keep the word "resin": only what a customer
 * reads is changed. A text is replaced only while it still reads exactly as the seed first
 * wrote it, so wording somebody changed by hand is left alone, and running the seed again
 * changes nothing more.
 */
import { RESIN_KEEPSAKE_PRODUCT_SLUG, RESIN_TABLETOP_PRODUCT_SLUG } from "./divisions";
import { tidyText } from "./vietnameseText";

export interface ProductRewording {
  slug: string;
  field: "name" | "description";
  /** What the seed wrote before, and the reviewed Vietnamese stored for it. */
  from: { english: string; vietnamese: string };
  /** What it says now. The same pair as PRODUCT_REFERENCE in vietnameseReference.ts. */
  to: { english: string; vietnamese: string };
}

export const PRODUCT_REWORDINGS: readonly ProductRewording[] = [
  {
    slug: RESIN_KEEPSAKE_PRODUCT_SLUG,
    field: "name",
    from: {
      english: "Crystal-Look Resin Keepsake — Rectangle",
      vietnamese: "Kỷ vật resin trong như pha lê — Hình chữ nhật",
    },
    to: {
      english: "Clear Keepsake — Rectangle",
      vietnamese: "Kỷ vật trong suốt — Hình chữ nhật",
    },
  },
  {
    slug: RESIN_KEEPSAKE_PRODUCT_SLUG,
    field: "description",
    from: {
      english: "Clear cast resin block with artwork printed on transparent film. Made to order.",
      vietnamese: "Khối nhựa resin đúc trong suốt, hình in trên phim trong. Làm riêng theo đơn.",
    },
    to: {
      english: "A clear block that carries the artwork, in resin or acrylic depending on the design. Made to order.",
      vietnamese: "Khối trong suốt mang hình thiết kế, bằng resin hoặc acrylic tùy theo mẫu. Làm riêng theo đơn.",
    },
  },
  {
    slug: RESIN_TABLETOP_PRODUCT_SLUG,
    field: "name",
    from: { english: "Resin Tabletop", vietnamese: "Mặt bàn resin" },
    to: { english: "Tabletop", vietnamese: "Mặt bàn" },
  },
];

/** True while the row's English still reads exactly as the seed first wrote it. */
export function shouldRewordEnglish(current: string | null | undefined, rewording: ProductRewording): boolean {
  return tidyText(current) === tidyText(rewording.from.english);
}

/**
 * True while the stored Vietnamese is still the reviewed wording for the old English,
 * untouched: both the text and the English it was written for read as they were filled in.
 */
export function shouldRewordVietnamese(
  stored: { text: string | null | undefined; writtenFor: string | null | undefined },
  rewording: ProductRewording
): boolean {
  return (
    tidyText(stored.text) === tidyText(rewording.from.vietnamese) &&
    tidyText(stored.writtenFor) === tidyText(rewording.from.english)
  );
}
