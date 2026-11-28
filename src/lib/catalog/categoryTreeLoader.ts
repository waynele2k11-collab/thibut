import "server-only";
/**
 * Loads the category tree once per request. Pages, the header and footer, the custom
 * request form and the Admin Studio all call this, so a change made in admin shows
 * everywhere (admin actions revalidate the whole layout).
 *
 * If the database cannot be read, the reference list is used and one fixed line is logged:
 * the shop keeps its menu and pages instead of failing.
 */
import { cache } from "react";
import {
  buildCategoryTree,
  seedCategoryTree,
  type CategoryTree,
} from "@/lib/catalog/categoryTree";
import {
  findCategoryRedirectTarget,
  loadCategoryTreeRows,
} from "@/lib/catalog/categoryAdminStore";
import { isDivisionSlug } from "@/lib/catalog/divisions";
import { subcategorySegment } from "@/lib/catalog/categoryTree";

export const CATEGORY_TREE_FALLBACK_LOG =
  "[catalog] Category tree could not be read from the database; using the built-in list.";

export const loadCategoryTree = cache(async (): Promise<CategoryTree> => {
  try {
    return buildCategoryTree(await loadCategoryTreeRows());
  } catch {
    console.error(CATEGORY_TREE_FALLBACK_LOG);
    return seedCategoryTree();
  }
});

/**
 * The current address for an old one, as a site path, or null. Never throws: a missing
 * redirect table (migration 0008 not applied yet) just means "no redirect".
 */
export async function findCategoryRedirectPath(
  division: string,
  segment: string
): Promise<string | null> {
  if (!isDivisionSlug(division) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(segment) || segment.length > 80) {
    return null;
  }
  try {
    const target = await findCategoryRedirectTarget(`${division}-${segment}`);
    if (!target || !isDivisionSlug(target.division)) return null;
    const tree = await loadCategoryTree();
    // Only redirect to something a visitor can open.
    if (!tree.divisions.some((d) => d.slug === target.division)) return null;
    return `/${target.division}/${subcategorySegment(target.division, target.storedSlug)}`;
  } catch {
    return null;
  }
}
