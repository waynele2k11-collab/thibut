import "server-only";
import prisma from "@/lib/prisma";
import {
  newVietnameseReadState,
  readVietnameseText,
  type VietnameseText,
  type VietnameseTextKind,
  type VietnameseTextRow,
} from "./vietnameseText";

/**
 * The CatalogTextVi table (migration 0011), named by hand so this file type-checks against a
 * database client generated before it. tests/language-versions-l2.test.ts checks the names
 * against prisma/schema.prisma.
 */
interface VietnameseTextDb {
  catalogTextVi: {
    findMany(args: {
      where: { kind: VietnameseTextKind; rowId: { in: string[] } };
      select: { rowId: true; name: true; description: true };
    }): Promise<VietnameseTextRow[]>;
    upsert(args: {
      where: { kind_rowId: { kind: VietnameseTextKind; rowId: string } };
      create: { kind: VietnameseTextKind; rowId: string; name: string | null; description: string | null };
      update: { name: string | null; description: string | null };
    }): Promise<unknown>;
    deleteMany(args: { where: { kind: VietnameseTextKind; rowId: string } }): Promise<unknown>;
  };
}

function db(): VietnameseTextDb {
  return prisma as unknown as VietnameseTextDb;
}

// Remembered across requests in this server instance: a missing table is logged and retried
// about once a minute, not on every page.
const readState = newVietnameseReadState();

/**
 * Stored Vietnamese text for these rows, by id. Read on its own, apart from the pages' own
 * queries, which therefore never touch the new table: a database without migration 0011
 * shows the built-in wording and English, and no page fails. Never throws.
 */
export function loadVietnameseText(
  kind: VietnameseTextKind,
  ids: ReadonlyArray<string | null | undefined>
): Promise<Map<string, VietnameseText>> {
  return readVietnameseText(
    kind,
    ids,
    (wantedKind, wanted) =>
      db().catalogTextVi.findMany({
        where: { kind: wantedKind, rowId: { in: [...wanted] } },
        select: { rowId: true, name: true, description: true },
      }),
    readState,
    (line) => console.error(line)
  );
}

/**
 * Stores (or, with both fields empty, removes) a row's Vietnamese text. Throws when the table
 * is missing, except that removing from a missing table is treated as done: there is nothing
 * to remove.
 */
export async function saveVietnameseText(
  kind: VietnameseTextKind,
  rowId: string,
  text: VietnameseText
): Promise<void> {
  if (!text.name && !text.description) {
    try {
      await db().catalogTextVi.deleteMany({ where: { kind, rowId } });
    } catch {
      // No table yet (migration 0011 not applied): nothing was stored, so nothing to remove.
    }
    return;
  }
  await db().catalogTextVi.upsert({
    where: { kind_rowId: { kind, rowId } },
    create: { kind, rowId, name: text.name, description: text.description },
    update: { name: text.name, description: text.description },
  });
}
