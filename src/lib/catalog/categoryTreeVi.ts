/**
 * The category tree in the page's language. Pure: the stored Vietnamese text is passed in.
 * See vietnameseText.ts for the order of preference (stored text, reviewed list, English).
 */
import type { Locale } from "@/i18n/locale";
import type { CategoryTree } from "./categoryTree";
import { CATEGORY_REFERENCE } from "./vietnameseReference";
import { localizedText, type StoredVietnamese } from "./vietnameseText";

/** Every row id in the tree, for one read of the stored Vietnamese text. */
export function treeCategoryIds(tree: CategoryTree): string[] {
  return tree.divisions.flatMap((division) => [division.id, ...division.subcategories.map((sub) => sub.id)]);
}

/** Names and descriptions in the page's language. The English tree is returned as it is. */
export function localizeCategoryTree(
  tree: CategoryTree,
  locale: Locale,
  stored: ReadonlyMap<string, StoredVietnamese>
): CategoryTree {
  if (locale !== "vi") return tree;
  return {
    ...tree,
    divisions: tree.divisions.map((division) => ({
      ...division,
      ...localizedText(
        locale,
        { name: division.name, description: division.description },
        stored.get(division.id),
        CATEGORY_REFERENCE.get(division.slug)
      ),
      subcategories: division.subcategories.map((sub) => ({
        ...sub,
        ...localizedText(
          locale,
          { name: sub.name, description: sub.description },
          stored.get(sub.id),
          CATEGORY_REFERENCE.get(sub.fullSlug)
        ),
      })),
    })),
  };
}
