/**
 * Which design pages the sitemap lists. Pure, so the rule can be tested without a database.
 *
 * The sitemap is given the shop's own lists (listShopDesigns in keepsakeCatalog.ts), which
 * already leave out a design that is hidden, in a hidden category or collection, or (for an
 * uploaded design) has nothing to buy. This file only turns those lists into addresses and
 * decides whether a design has a Vietnamese page worth listing.
 */
import { designPath } from "../shop-paths";

export interface SitemapDesign {
  /** The English address of the design page. */
  path: string;
  /** False when the design reads the same in both languages: it has no /vi entry. */
  hasVietnamese: boolean;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function designEntries(
  english: readonly { slug: string; title: string }[],
  vietnamese: readonly { slug: string; title: string }[]
): SitemapDesign[] {
  const vietnameseTitle = new Map(vietnamese.map((design) => [design.slug, design.title]));
  const seen = new Set<string>();
  const entries: SitemapDesign[] = [];
  for (const design of english) {
    // A slug is [a-z0-9-]; anything else is not an address this shop writes.
    if (!SLUG.test(design.slug) || seen.has(design.slug)) continue;
    seen.add(design.slug);
    const title = vietnameseTitle.get(design.slug);
    entries.push({
      path: designPath(design.slug),
      hasVietnamese: title !== undefined && title !== design.title,
    });
  }
  return entries;
}
