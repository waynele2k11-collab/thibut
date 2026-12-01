import "server-only";
/**
 * Loads the category tree once per request. Pages, the header and footer, the custom
 * request form and the Admin Studio all call this, so a change made in admin shows
 * everywhere (admin actions revalidate the whole layout).
 *
 * The shop never fails because of the tree: see `categoryTreeRead.ts` for what is used when
 * the newest columns, the redirect table or the whole database cannot be read.
 */
import { cache } from "react";
import {
  findCategoryRedirectTarget,
  loadCategoryTreeRows,
  loadCategoryTreeRowsLegacy,
} from "@/lib/catalog/categoryAdminStore";
import type { CategoryTree } from "@/lib/catalog/categoryTree";
import { localizeCategoryTree, treeCategoryIds } from "@/lib/catalog/categoryTreeVi";
import { loadVietnameseText } from "@/lib/catalog/vietnameseTextStore";
import type { Locale } from "@/i18n/locale";
import {
  CATEGORY_TREE_FALLBACK_LOG,
  newTreeReadState,
  readCategoryTree,
  resolveCategoryRedirectPath,
} from "@/lib/catalog/categoryTreeRead";

export { CATEGORY_TREE_FALLBACK_LOG };

const logLine = (line: string) => console.error(line);
// Remembered across requests in this server instance, so a missing column is logged and
// retried about once a minute, not on every page.
const readState = newTreeReadState();

export const loadCategoryTree = cache(
  async (): Promise<CategoryTree> =>
    readCategoryTree(
      { full: loadCategoryTreeRows, legacy: loadCategoryTreeRowsLegacy },
      readState,
      logLine
    )
);

/**
 * A tree in the page's language: `inLocale(await loadCategoryTree(), locale)`. English returns
 * the tree as it is and reads nothing. Vietnamese reads the stored Vietnamese text once per
 * request and never fails (see vietnameseTextStore.ts).
 */
const loadTreeVietnamese = cache(async (tree: CategoryTree) =>
  loadVietnameseText("CATEGORY", treeCategoryIds(tree))
);

export async function inLocale(tree: CategoryTree, locale: Locale): Promise<CategoryTree> {
  if (locale !== "vi") return tree;
  return localizeCategoryTree(tree, locale, await loadTreeVietnamese(tree));
}

/** The current address for an old one, as a site path, or null. Never throws. */
export async function findCategoryRedirectPath(
  division: string,
  segment: string
): Promise<string | null> {
  return resolveCategoryRedirectPath(
    { findTarget: findCategoryRedirectTarget, loadTree: loadCategoryTree },
    division,
    segment,
    logLine
  );
}
