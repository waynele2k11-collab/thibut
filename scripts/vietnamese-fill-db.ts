/**
 * The database side of the Vietnamese text fill, shared by scripts/fill-vietnamese-text.ts
 * and scripts/seed-keepsakes.ts. The CatalogTextVi delegate (migration 0011) is typed by hand
 * so these scripts type-check against a database client generated before that migration.
 */
import type { PrismaClient } from "@prisma/client";
import type { VietnameseFillDb } from "../src/lib/catalog/vietnameseFill";
import {
  changeColumns,
  type StoredVietnameseRow,
  type VietnameseChange,
  type VietnameseTextKind,
} from "../src/lib/catalog/vietnameseText";

type Columns = ReturnType<typeof changeColumns>;

interface TextDb {
  category: {
    findMany(args: {
      select: { id: true; slug: true; name: true; description: true };
    }): Promise<{ id: string; slug: string; name: string; description: string | null }[]>;
  };
  catalogTextVi: {
    findMany(args: {
      where: { kind: VietnameseTextKind; rowId: { in: string[] } };
      select: { rowId: true; name: true; nameFor: true; description: true; descriptionFor: true };
    }): Promise<StoredVietnameseRow[]>;
    upsert(args: {
      where: { kind_rowId: { kind: VietnameseTextKind; rowId: string } };
      create: { kind: VietnameseTextKind; rowId: string } & Columns;
      update: Columns;
    }): Promise<unknown>;
  };
}

export function vietnameseFillDb(prisma: PrismaClient): VietnameseFillDb {
  const db = prisma as unknown as TextDb;
  return {
    categories: () =>
      db.category.findMany({ select: { id: true, slug: true, name: true, description: true } }),
    designs: (slugs) =>
      prisma.design.findMany({
        where: { slug: { in: [...slugs] } },
        select: { id: true, slug: true, title: true, description: true },
      }),
    products: (slugs) =>
      prisma.catalogProduct.findMany({
        where: { slug: { in: [...slugs] } },
        select: { id: true, slug: true, name: true, description: true },
      }),
    stored: (kind, ids) =>
      ids.length === 0
        ? Promise.resolve([])
        : db.catalogTextVi.findMany({
            where: { kind, rowId: { in: [...ids] } },
            select: { rowId: true, name: true, nameFor: true, description: true, descriptionFor: true },
          }),
    // The fill writes whole fields (an empty one, or an untouched earlier reviewed wording), so
    // an upsert of the named columns is all it needs.
    save: async (kind: VietnameseTextKind, rowId: string, change: VietnameseChange) => {
      const columns = changeColumns(change);
      await db.catalogTextVi.upsert({
        where: { kind_rowId: { kind, rowId } },
        create: { kind, rowId, ...columns },
        update: columns,
      });
    },
  };
}
