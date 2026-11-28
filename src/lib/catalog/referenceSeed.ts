/**
 * Rules for installing the built-in reference subcategories. Pure: the seed script
 * supplies the database facts.
 *
 * The reference set of a division is installed once per database. A marker row in
 * CategoryChange (action SEED_INSTALLED_ACTION, categorySlug = the division slug)
 * records that it was installed or deliberately skipped; once the marker exists the
 * seed never creates a subcategory in that division again, so a division the
 * administrator emptied on purpose stays empty.
 */
export const SEED_INSTALLED_ACTION = "SEED_INSTALLED";

export type ReferenceSeedDecision = "install" | "mark-only" | "skip";

export function referenceSeedDecision(facts: {
  markerExists: boolean;
  childCount: number;
}): ReferenceSeedDecision {
  if (facts.markerExists) return "skip";
  // A database seeded before the marker existed already has its categories: record
  // the marker without creating anything, so later deletions are respected.
  if (facts.childCount > 0) return "mark-only";
  return "install";
}
