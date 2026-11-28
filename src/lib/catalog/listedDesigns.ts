/**
 * One rule for where a design is LISTED (home, collection and category pages, the reference
 * picker on the custom request form): its category and its collection must both be shown.
 * A design with no category is listed.
 *
 * Hiding a category or a collection takes its designs out of every listing. Each design
 * keeps its own page and can still be bought from it, so an order that is under way or a
 * link already shared keeps working while the category is hidden.
 *
 * A Prisma `where` fragment for Design. Pure data: it uses only columns that existed before
 * migration 0008.
 */
export const LISTED_CATEGORY_WHERE = {
  OR: [
    { categoryId: null },
    {
      category: {
        active: true,
        OR: [{ parentId: null }, { parent: { active: true } }],
      },
    },
  ],
};

/** True when a design's category (with its collection) is shown; a design with none is. */
export function categoryIsListed(
  category: { active: boolean; parent: { active: boolean } | null } | null
): boolean {
  if (!category) return true;
  return category.active && (category.parent === null || category.parent.active);
}
