/**
 * The divisions, subcategories and products "Save as sample" offers in the Admin Studio.
 * Pure: the reference list (DIVISIONS) merged with what the Category table holds, so a
 * subcategory named in the list but not yet seeded (for example Faith & Blessings) can
 * still be chosen, and one an administrator switched off is not offered.
 */
import { DIVISIONS, categorySlug, type DivisionSlug } from "../../catalog/divisions";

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
  return DIVISIONS.map((division) => {
    const prefix = `${division.slug}-`;
    const stored = rows.filter((row) => row.parentSlug === division.slug && row.slug.startsWith(prefix));
    const storedSlugs = new Set(stored.map((row) => row.slug));
    const options = stored
      .filter((row) => row.active)
      .map((row) => ({ slug: row.slug.slice(prefix.length), name: row.name, sortOrder: row.sortOrder }));
    division.subcategories.forEach((sub, index) => {
      // Named in the reference list, not in the database yet: saving creates it.
      if (!storedSlugs.has(categorySlug(division.slug, sub.slug))) {
        options.push({ slug: sub.slug, name: sub.name, sortOrder: index });
      }
    });
    options.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    return {
      division: division.slug,
      divisionName: division.name,
      subcategories: options.filter((o) => o.slug.length > 0).map(({ slug, name }) => ({ slug, name })),
    };
  });
}
