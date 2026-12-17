import "server-only";
import prisma from "@/lib/prisma";
import {
  changeColumns,
  changeIsEmpty,
  newVietnameseReadState,
  readVietnameseText,
  strictVietnameseRead,
  vietnameseFailure,
  type StoredVietnamese,
  type StoredVietnameseRow,
  type StrictVietnameseRead,
  type VietnameseChange,
  type VietnameseTextKind,
} from "./vietnameseText";

/**
 * The CatalogTextVi table (migration 0011), named by hand so this file type-checks against a
 * database client generated before it. tests/language-versions-l2.test.ts checks the names
 * against prisma/schema.prisma.
 */
type Columns = {
  name?: string | null;
  nameFor?: string | null;
  description?: string | null;
  descriptionFor?: string | null;
};
interface VietnameseTextDb {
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
    updateMany(args: { where: { kind: VietnameseTextKind; rowId: string }; data: Columns }): Promise<unknown>;
    deleteMany(args: { where: { kind: VietnameseTextKind; rowId: string } }): Promise<unknown>;
  };
}

function db(): VietnameseTextDb {
  return prisma as unknown as VietnameseTextDb;
}

const reader = (kind: VietnameseTextKind, wanted: readonly string[]) =>
  db().catalogTextVi.findMany({
    where: { kind, rowId: { in: [...wanted] } },
    select: { rowId: true, name: true, nameFor: true, description: true, descriptionFor: true },
  });

// Remembered across requests in this server instance: a missing table is logged and retried
// about once a minute, not on every page. Any other failure is not remembered.
const readState = newVietnameseReadState();

/**
 * The shop's read: stored Vietnamese text for these rows, by id. Read on its own, apart from
 * the pages' own queries, which therefore never touch the new table: a database without
 * migration 0011 shows the built-in wording and English, and no page fails. Never throws.
 * Admin forms must not use this one (see loadVietnameseTextForAdmin).
 */
export function loadVietnameseText(
  kind: VietnameseTextKind,
  ids: ReadonlyArray<string | null | undefined>
): Promise<Map<string, StoredVietnamese>> {
  return readVietnameseText(kind, ids, reader, readState, (line) => console.error(line));
}

/**
 * Admin's read. It reports a failure instead of answering "nothing stored", and it is never
 * skipped, so an admin form is only ever drawn from what is really in the database.
 */
export async function loadVietnameseTextForAdmin(
  kind: VietnameseTextKind,
  ids: ReadonlyArray<string | null | undefined>
): Promise<StrictVietnameseRead> {
  const read = await strictVietnameseRead(kind, ids, reader);
  if (!read.ok && !read.missing) {
    console.error(`[catalog] Vietnamese catalog text could not be read for an admin page (error code ${read.code}).`);
  }
  return read;
}

/**
 * Stores the named fields of a row's Vietnamese text, each with the English it was written
 * for, and leaves the other field alone. Clearing a field of a row that has none is a no-op.
 * Throws on any failure (the caller says so); nothing is swallowed here.
 */
export async function saveVietnameseChange(
  kind: VietnameseTextKind,
  rowId: string,
  change: VietnameseChange
): Promise<void> {
  if (changeIsEmpty(change)) return;
  const columns = changeColumns(change);
  const storesText = Boolean(change.name?.text) || Boolean(change.description?.text);
  if (!storesText) {
    // Only clearing: never create a row to hold nothing.
    await db().catalogTextVi.updateMany({ where: { kind, rowId }, data: columns });
    return;
  }
  await db().catalogTextVi.upsert({
    where: { kind_rowId: { kind, rowId } },
    create: { kind, rowId, ...columns },
    update: columns,
  });
}

/**
 * Removes a row's Vietnamese text after the row itself was deleted in admin. The delete of
 * the row has already happened, so a failure here is logged with its code and reported as
 * false, and never undoes or hides the delete. A missing table means there was nothing to remove.
 */
export async function removeVietnameseText(kind: VietnameseTextKind, rowId: string): Promise<boolean> {
  try {
    await db().catalogTextVi.deleteMany({ where: { kind, rowId } });
    return true;
  } catch (error: unknown) {
    const failure = vietnameseFailure(error);
    if (failure.missing) return true;
    console.error(`[catalog] Vietnamese text of a deleted ${kind.toLowerCase()} could not be removed (error code ${failure.code}).`);
    return false;
  }
}
