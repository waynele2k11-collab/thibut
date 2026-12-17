import "server-only";
import prisma from "@/lib/prisma";
import {
  newMaterialFinishReadState,
  readMaterialFinish,
  strictMaterialFinishRead,
  type MaterialFinish,
  type MaterialFinishRow,
  type StrictMaterialFinishRead,
} from "./materialFinish";

/**
 * The DesignMaterial table (migration 0020), named by hand so this file type-checks against a
 * database client generated before the table existed. tests/material-finish.test.ts checks
 * the names against prisma/schema.prisma.
 */
interface MaterialFinishDb {
  designMaterial?: {
    findMany(args: {
      where: { designId: { in: string[] } };
      select: { designId: true; materialFinish: true };
    }): Promise<MaterialFinishRow[]>;
    upsert(args: {
      where: { designId: string };
      create: { designId: string; materialFinish: MaterialFinish };
      update: { materialFinish: MaterialFinish };
    }): Promise<unknown>;
    deleteMany(args: { where: { designId: string } }): Promise<unknown>;
  };
}

function table(): NonNullable<MaterialFinishDb["designMaterial"]> {
  const found = (prisma as unknown as MaterialFinishDb).designMaterial;
  // A client generated before the model existed: the same as "the table is not there".
  if (!found) throw new TypeError("designMaterial is not available");
  return found;
}

const reader = async (designIds: readonly string[]): Promise<MaterialFinishRow[]> =>
  table().findMany({
    where: { designId: { in: [...designIds] } },
    select: { designId: true, materialFinish: true },
  });

const readState = newMaterialFinishReadState();

/**
 * The shop's read, by design id. Read separately from the pages' own queries so that those
 * keep working on a database without migration 0020: such a page shows the "not set" line.
 */
export function loadMaterialFinish(
  designIds: ReadonlyArray<string | null | undefined>
): Promise<Map<string, MaterialFinish>> {
  return readMaterialFinish(designIds, reader, readState, (line) => console.error(line));
}

/** Admin's read: says when it failed, so a failure is never drawn (and saved) as "Not set". */
export function loadMaterialFinishForAdmin(
  designIds: ReadonlyArray<string | null | undefined>
): Promise<StrictMaterialFinishRead> {
  return strictMaterialFinishRead(designIds, reader);
}

/** Stores a design's material and finish, or clears it with null. Throws when the table is missing. */
export async function saveMaterialFinish(designId: string, value: MaterialFinish | null): Promise<void> {
  if (value === null) {
    await table().deleteMany({ where: { designId } });
    return;
  }
  await table().upsert({
    where: { designId },
    create: { designId, materialFinish: value },
    update: { materialFinish: value },
  });
}
