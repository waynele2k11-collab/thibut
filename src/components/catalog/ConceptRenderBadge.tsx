import type { ImageKind } from "@/lib/catalog/keepsakeCatalog";
import { getDictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locale";

/**
 * BRD v1.0 APR-009: a concept render must never be presented as a photograph of a
 * finished product. Rendered on top of every catalog image that is not a product photo.
 */
export function ConceptRenderBadge({
  imageKind,
  locale = "en",
}: {
  imageKind: ImageKind;
  locale?: Locale;
}) {
  // A product photograph carries no label. An uploaded artwork says what it is: the artwork
  // itself, not a picture of a finished piece.
  if (imageKind === "PRODUCT_PHOTO") return null;
  const card = getDictionary(locale).card;
  return (
    <span className="absolute left-2 bottom-2 z-10 rounded bg-inverse-surface/90 text-inverse-on-surface px-2 py-1 font-label-caps text-label-caps uppercase">
      {imageKind === "ARTWORK" ? card.artwork : card.conceptRender}
    </span>
  );
}
