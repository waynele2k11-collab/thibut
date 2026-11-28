/**
 * The category tree the shop, the forms and the Admin Studio all read. Pure.
 *
 * The Category table is the single source of truth: an administrator adds, renames, hides,
 * reorders, moves or deletes categories in admin and every page follows. The reference list
 * in `divisions.ts` is only the starting content (the seed) and the fallback used when the
 * database cannot be read or holds no divisions yet.
 */
import { DIVISIONS, isDivisionSlug, type DivisionSlug } from "./divisions";

/** One Category row, as much of it as the tree needs. */
export interface CategoryTreeRow {
  id: string;
  /** The stored slug: "living" for a division, "living-wall-art" for a subcategory. */
  slug: string;
  name: string;
  description: string | null;
  active: boolean;
  sortOrder: number;
  /** The stored slug of the parent row; null for a division. */
  parentSlug: string | null;
}

export interface TreeSubcategory {
  id: string;
  /** The address segment inside the division, for example "wall-art". */
  slug: string;
  /** The stored slug, for example "living-wall-art". */
  fullSlug: string;
  name: string;
  description: string | null;
}

export interface TreeDivision {
  id: string;
  slug: DivisionSlug;
  name: string;
  description: string | null;
  subcategories: TreeSubcategory[];
}

export interface CategoryTree {
  /** Visible divisions in shop order, each with its visible subcategories in order. */
  divisions: TreeDivision[];
  /** "seed" means the database was empty or unreadable and the reference list was used. */
  source: "database" | "seed";
}

/** "living-wall-art" inside "living" is "wall-art". A slug without the prefix is kept whole. */
export function subcategorySegment(division: string, storedSlug: string): string {
  const prefix = `${division}-`;
  return storedSlug.startsWith(prefix) && storedSlug.length > prefix.length
    ? storedSlug.slice(prefix.length)
    : storedSlug;
}

function seedDivisionText(slug: string): { name: string; tagline: string } | null {
  const seed = DIVISIONS.find((d) => d.slug === slug);
  return seed ? { name: seed.name, tagline: seed.tagline } : null;
}

function seedSubcategoryText(division: string, segment: string): string | null {
  const seed = DIVISIONS.find((d) => d.slug === division)?.subcategories.find((s) => s.slug === segment);
  return seed ? seed.inputs : null;
}

/** The reference list as a tree: the starting content, and the fallback. */
export function seedCategoryTree(): CategoryTree {
  return {
    source: "seed",
    divisions: DIVISIONS.map((division) => ({
      id: `seed:${division.slug}`,
      slug: division.slug,
      name: division.name,
      description: division.tagline,
      subcategories: division.subcategories.map((sub) => ({
        id: `seed:${division.slug}-${sub.slug}`,
        slug: sub.slug,
        fullSlug: `${division.slug}-${sub.slug}`,
        name: sub.name,
        description: sub.inputs,
      })),
    })),
  };
}

function byOrder<T extends { sortOrder: number; name: string }>(a: T, b: T): number {
  return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
}

function clean(text: string | null): string | null {
  const trimmed = typeof text === "string" ? text.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Builds the visible tree from Category rows. Hidden divisions and hidden subcategories are
 * left out. A row with no description of its own shows the reference list's text for the
 * same address, so nothing changes on screen until an administrator edits it. When the rows
 * hold none of the three divisions, the reference list is returned instead.
 */
export function buildCategoryTree(rows: readonly CategoryTreeRow[]): CategoryTree {
  const roots = rows.filter((row) => row.parentSlug === null && isDivisionSlug(row.slug));
  if (roots.length === 0) return seedCategoryTree();

  const divisions: TreeDivision[] = [...roots]
    .filter((row) => row.active)
    .sort(byOrder)
    .map((root) => {
      const slug = root.slug as DivisionSlug;
      const seed = seedDivisionText(slug);
      const children = rows
        // A child is addressed as "<division>-<segment>"; a row filed under a division whose
        // slug does not carry that prefix has no address there and is left out.
        .filter(
          (row) =>
            row.parentSlug === slug &&
            row.active &&
            row.slug.startsWith(`${slug}-`) &&
            row.slug.length > slug.length + 1
        )
        .sort(byOrder)
        .map((row) => {
          const segment = subcategorySegment(slug, row.slug);
          return {
            id: row.id,
            slug: segment,
            fullSlug: row.slug,
            name: row.name,
            description: clean(row.description) ?? seedSubcategoryText(slug, segment),
          };
        })
        .filter((sub) => sub.slug.length > 0);
      return {
        id: root.id,
        slug,
        name: root.name,
        description: clean(root.description) ?? seed?.tagline ?? null,
        subcategories: children,
      };
    });
  return { source: "database", divisions };
}

export function findTreeDivision(tree: CategoryTree, division: string): TreeDivision | null {
  return tree.divisions.find((d) => d.slug === division) ?? null;
}

export function findTreeSubcategory(
  tree: CategoryTree,
  division: string,
  segment: string
): TreeSubcategory | null {
  return findTreeDivision(tree, division)?.subcategories.find((s) => s.slug === segment) ?? null;
}

/** Division slug to the address segments of its visible subcategories. */
export type OccasionIndex = Readonly<Record<string, readonly string[]>>;

export function occasionIndex(tree: CategoryTree): OccasionIndex {
  const index: Record<string, readonly string[]> = {};
  for (const division of tree.divisions) {
    index[division.slug] = division.subcategories.map((sub) => sub.slug);
  }
  return index;
}

/** The reference list's occasions, used when no live tree is supplied. */
export const SEED_OCCASION_INDEX: OccasionIndex = occasionIndex(seedCategoryTree());
