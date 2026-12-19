/**
 * Stores the reviewed Vietnamese wording (vietnameseReference.ts) for the catalog rows that
 * still read as that list has them in English. Used by scripts/fill-vietnamese-text.ts and
 * by the keepsake seed. No framework here; the database is passed in, so the choice of what
 * to write is tested with fakes.
 *
 * It fills an empty field. A Vietnamese text somebody has stored is never replaced, with one
 * exception: a stored text that still reads exactly as an earlier reviewed wording the list
 * has since replaced (vietnameseSuperseded.ts) is brought up to date. A row whose English was
 * changed is left alone (its Vietnamese is for a person to write).
 * Each text is stored with the English it was written for, so a later English change stops
 * it being shown (vietnameseText.ts).
 */
import { DIVISIONS } from "./divisions";
import { CATEGORY_REFERENCE, DESIGN_REFERENCE, PRODUCT_REFERENCE } from "./vietnameseReference";
import { SUPERSEDED_DESIGN_VIETNAMESE } from "./vietnameseSuperseded";
import {
  planVietnameseFill,
  type FillCandidate,
  type FillWrite,
  type StoredVietnamese,
  type StoredVietnameseRow,
  type VietnameseChange,
  type VietnameseTextKind,
} from "./vietnameseText";

/** What the fill needs from a database. The scripts adapt a PrismaClient to it. */
export interface VietnameseFillDb {
  categories(): Promise<{ id: string; slug: string; name: string; description: string | null }[]>;
  designs(slugs: readonly string[]): Promise<{ id: string; slug: string; title: string; description: string | null }[]>;
  products(slugs: readonly string[]): Promise<{ id: string; slug: string; name: string; description: string | null }[]>;
  /** Stored Vietnamese text of one kind, for these rows. */
  stored(kind: VietnameseTextKind, ids: readonly string[]): Promise<StoredVietnameseRow[]>;
  /** Writes only the fields named in the change, each with the English it was written for. */
  save(kind: VietnameseTextKind, rowId: string, change: VietnameseChange): Promise<void>;
}

/** The English description the shop shows for a category that never had one set. */
function shownCategoryDescription(slug: string, stored: string | null): string | null {
  if (stored !== null) return stored;
  for (const division of DIVISIONS) {
    if (division.slug === slug) return division.tagline;
    const sub = division.subcategories.find((s) => `${division.slug}-${s.slug}` === slug);
    if (sub) return sub.inputs;
  }
  return null;
}

/** Reads the rows and answers what would be written. Writes nothing. */
export async function planCatalogVietnameseFill(db: VietnameseFillDb): Promise<FillWrite[]> {
  const [categories, designs, products] = await Promise.all([
    db.categories(),
    db.designs([...DESIGN_REFERENCE.keys()]),
    db.products([...PRODUCT_REFERENCE.keys()]),
  ]);
  const [categoryText, designText, productText] = await Promise.all([
    db.stored("CATEGORY", categories.map((row) => row.id)),
    db.stored("DESIGN", designs.map((row) => row.id)),
    db.stored("PRODUCT", products.map((row) => row.id)),
  ]);
  const byRow = (rows: StoredVietnameseRow[]) =>
    new Map<string, StoredVietnamese>(
      rows.map((row) => [
        row.rowId,
        { name: row.name, nameFor: row.nameFor, description: row.description, descriptionFor: row.descriptionFor },
      ])
    );
  const storedCategories = byRow(categoryText);
  const storedDesigns = byRow(designText);
  const storedProducts = byRow(productText);

  const candidates: FillCandidate[] = [
    ...categories.map((row) => ({
      kind: "CATEGORY" as const,
      rowId: row.id,
      label: `category ${row.slug}`,
      english: { name: row.name, description: shownCategoryDescription(row.slug, row.description) },
      stored: storedCategories.get(row.id) ?? null,
      reference: CATEGORY_REFERENCE.get(row.slug) ?? null,
    })),
    ...designs.map((row) => ({
      kind: "DESIGN" as const,
      rowId: row.id,
      label: `design ${row.slug}`,
      english: { name: row.title, description: row.description },
      stored: storedDesigns.get(row.id) ?? null,
      reference: DESIGN_REFERENCE.get(row.slug) ?? null,
      superseded: SUPERSEDED_DESIGN_VIETNAMESE.get(row.slug) ?? null,
    })),
    ...products.map((row) => ({
      kind: "PRODUCT" as const,
      rowId: row.id,
      label: `product ${row.slug}`,
      english: { name: row.name, description: row.description },
      stored: storedProducts.get(row.id) ?? null,
      reference: PRODUCT_REFERENCE.get(row.slug) ?? null,
    })),
  ];
  return planVietnameseFill(candidates);
}

/** Plans, and stores when `apply` is true. Returns what was (or would be) written. */
export async function fillCatalogVietnamese(
  db: VietnameseFillDb,
  options: { apply: boolean }
): Promise<FillWrite[]> {
  const writes = await planCatalogVietnameseFill(db);
  if (options.apply) {
    for (const write of writes) await db.save(write.kind, write.rowId, write.change);
  }
  return writes;
}
