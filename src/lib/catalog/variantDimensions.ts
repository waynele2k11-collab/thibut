import "server-only";
import prisma from "@/lib/prisma";
import type { DimensionsMm } from "./sizeLabel";
import {
  newDimensionsReadState,
  readVariantDimensions,
  type VariantDimensionsRow,
} from "./variantDimensionsRead";

/**
 * The columns migration 0009 adds to CatalogVariant, named by hand so this file type-checks
 * against a database client generated before it. tests/variant-dimensions.test.ts checks the
 * names against prisma/schema.prisma.
 */
interface VariantDimensionsDb {
  catalogVariant: {
    findMany(args: {
      where: { id: { in: string[] } };
      select: { id: true; widthMm: true; heightMm: true };
    }): Promise<VariantDimensionsRow[]>;
    update(args: {
      where: { id: string };
      data: { widthMm: number | null; heightMm: number | null };
    }): Promise<unknown>;
  };
}

function db(): VariantDimensionsDb {
  return prisma as unknown as VariantDimensionsDb;
}

const readState = newDimensionsReadState();

/**
 * Real dimensions for these variants, by id. Read separately from the pages' own queries so
 * that those keep using only the columns that existed before migration 0009: a database
 * without it shows every size by name, and no page fails.
 */
export function loadVariantDimensions(
  ids: ReadonlyArray<string | null | undefined>
): Promise<Map<string, DimensionsMm>> {
  return readVariantDimensions(
    ids,
    (wanted) =>
      db().catalogVariant.findMany({
        where: { id: { in: [...wanted] } },
        select: { id: true, widthMm: true, heightMm: true },
      }),
    readState,
    (line) => console.error(line)
  );
}

/** Stores (or clears, with null) a variant's dimensions. Throws when the columns are missing. */
export async function saveVariantDimensions(
  variantId: string,
  dimensions: DimensionsMm | null
): Promise<void> {
  await db().catalogVariant.update({
    where: { id: variantId },
    data: {
      widthMm: dimensions ? dimensions.widthMm : null,
      heightMm: dimensions ? dimensions.heightMm : null,
    },
  });
}
