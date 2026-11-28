/**
 * The divisions, subcategories and products "Save as sample" offers in the Admin Studio.
 * Pure. The Category table is the source: what an administrator added is offered, what was
 * hidden or deleted is not. Only when the table holds no division at all (a database that
 * was never seeded) is the built-in list offered instead.
 */
import { buildCategoryTree, type CategoryTreeRow } from "../../catalog/categoryTree";
import type { DivisionSlug } from "../../catalog/divisions";

export interface SampleCategoryRow {
  /** The full slug as stored, for example "living-faith-blessings". */
  slug: string;
  name: string;
  active: boolean;
  sortOrder: number;
  /** The slug of the parent row, or null for a division itself. */
  parentSlug: string | null;
}

export interface SampleDivisionOptions {
  division: DivisionSlug;
  divisionName: string;
  subcategories: { slug: string; name: string }[];
}

export function sampleDivisionOptions(rows: readonly SampleCategoryRow[]): SampleDivisionOptions[] {
  const treeRows: CategoryTreeRow[] = rows.map((row) => ({
    id: row.slug,
    slug: row.slug,
    name: row.name,
    description: null,
    active: row.active,
    sortOrder: row.sortOrder,
    parentSlug: row.parentSlug,
  }));
  return buildCategoryTree(treeRows).divisions.map((division) => {
    const prefix = `${division.slug}-`;
    return {
      division: division.slug,
      divisionName: division.name,
      // Only rows stored under this division's own prefix can be saved into.
      subcategories: division.subcategories
        .filter((sub) => sub.fullSlug.startsWith(prefix))
        .map((sub) => ({ slug: sub.slug, name: sub.name })),
    };
  });
}
