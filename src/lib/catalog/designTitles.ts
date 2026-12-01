import "server-only";
import type { Locale } from "@/i18n/locale";
import { DESIGN_REFERENCE } from "./vietnameseReference";
import { localizedName } from "./vietnameseText";
import { loadVietnameseText } from "./vietnameseTextStore";

/**
 * Design titles in the page's language, by design id, for lists that are not catalog pages
 * (the reference picker on the request form, the Personalize page). English reads nothing.
 * Vietnamese reads the stored text once and never fails; the order of preference is the
 * catalog's own (stored text, reviewed list, English: see vietnameseText.ts).
 */
export async function localizedDesignTitles(
  locale: Locale,
  designs: ReadonlyArray<{ id: string; slug: string; title: string }>
): Promise<Map<string, string>> {
  const titles = new Map(designs.map((design) => [design.id, design.title]));
  if (locale !== "vi" || designs.length === 0) return titles;
  const stored = await loadVietnameseText(
    "DESIGN",
    designs.map((design) => design.id)
  );
  for (const design of designs) {
    titles.set(
      design.id,
      localizedName(locale, design.title, stored.get(design.id), DESIGN_REFERENCE.get(design.slug))
    );
  }
  return titles;
}
