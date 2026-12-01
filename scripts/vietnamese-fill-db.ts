/**
 * The database side of the Vietnamese text fill, shared by scripts/fill-vietnamese-text.ts
 * and scripts/seed-keepsakes.ts. The CatalogTextVi delegate (migration 0011) is typed by hand
 * so these scripts type-check against a database client generated before that migration.
 */
import type { PrismaClient } from "@prisma/client";
import type { VietnameseFillDb } from "../src/lib/catalog/vietnameseFill";
import type { VietnameseText, VietnameseTextKind } from "../src/lib/catalog/vietnameseText";

interface TextDb {
  category: {
    findMany(args: {
      select: { id: true; slug: true; name: true; description: true };
    }): Promise<{ id: string; slug: string; name: string; description: string | null }[]>;
  };
  catalogTextVi: {
    findMany(args: {
      where: { kind: VietnameseTextKind; rowId: { in: string[] } };
      select: { rowId: true; name: true; description: true };
    }): Promise<{ rowId: string; name: string | null; description: string | null }[]>;
    upsert(args: {
      where: { kind_rowId: { kind: VietnameseTextKind; rowId: string } };
      create: { kind: VietnameseTextKind; rowId: string; name: string | null; description: string | null };
      update: { name: string | null; description: string | null };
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
            select: { rowId: true, name: true, description: true },
          }),
    save: async (kind: VietnameseTextKind, rowId: string, text: VietnameseText) => {
      await db.catalogTextVi.upsert({
        where: { kind_rowId: { kind, rowId } },
        create: { kind, rowId, name: text.name, description: text.description },
        update: { name: text.name, description: text.description },
      });
    },
  };
}
