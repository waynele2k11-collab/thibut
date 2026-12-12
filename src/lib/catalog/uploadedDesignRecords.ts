import "server-only";
/**
 * The records of uploaded designs (migration 0017): reading which sizes a design can be
 * bought in, for the shop, the cart and checkout, and the hand-typed table shapes. Kept apart
 * from the saving code so the catalog design service can read it without a circular import.
 * The two tables are typed by hand so this file type-checks against a database client
 * generated before them; tests/uploaded-design.test.ts pins the names against
 * prisma/schema.prisma and the migration. Nothing here runs inside a transaction.
 */
import prisma from "@/lib/prisma";
import { anyLineNotOffered } from "@/lib/catalog/uploadedDesign";

export const DESIGN_UPLOAD_COLUMNS = [
  "designId",
  "imageId",
  "rightsBy",
  "rightsText",
  "rightsAt",
  "offeredVariantIds",
  "forcedVariantIds",
  "sizesChosen",
  "sourceWidth",
  "sourceHeight",
  "createdAt",
  "updatedAt",
] as const;

export const DESIGN_UPLOAD_EVENT_COLUMNS = [
  "id",
  "designId",
  "kind",
  "adminId",
  "imageId",
  "rightsText",
  "detail",
  "createdAt",
] as const;

export interface DesignUploadRow {
  designId: string;
  imageId: string;
  rightsBy: string;
  rightsText: string;
  rightsAt: Date;
  offeredVariantIds: string[];
  forcedVariantIds: string[];
  sizesChosen: boolean;
  sourceWidth: number | null;
  sourceHeight: number | null;
}

export interface UploadDb {
  designUpload: {
    findFirst(args: { select: { designId: true } }): Promise<{ designId: string } | null>;
    findMany(args: { where: { designId: { in: string[] } } }): Promise<DesignUploadRow[]>;
    upsert(args: {
      where: { designId: string };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    }): Promise<unknown>;
    update(args: { where: { designId: string }; data: Record<string, unknown> }): Promise<unknown>;
  };
  designUploadEvent: {
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
  };
}

export function uploadDb(): UploadDb {
  return prisma as unknown as UploadDb;
}

/** True for "the table (or the client's model) is not there": migration 0017 not applied. */
export function isUploadSchemaMissing(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : null;
  return code === "P2021" || code === "P2022";
}

function errorCode(error: unknown): string {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : null;
  return typeof code === "string" ? code : error instanceof Error ? error.name : "unknown";
}

let quietUntil = 0;
export function noteUploadReadFailure(error: unknown): void {
  const now = Date.now();
  if (now < quietUntil) return;
  quietUntil = now + 60_000;
  console.error(
    isUploadSchemaMissing(error)
      ? "[UploadedDesign] The record of uploaded designs is not there (migration 0017). Uploaded designs cannot be bought until it is applied."
      : `[UploadedDesign] The record of uploaded designs could not be read (${errorCode(error)}).`
  );
}

/** False when migration 0017 has not been applied. Any other failure is thrown. */
export async function uploadsReady(): Promise<boolean> {
  try {
    await uploadDb().designUpload.findFirst({ select: { designId: true } });
    return true;
  } catch (error: unknown) {
    if (isUploadSchemaMissing(error)) return false;
    throw error;
  }
}

/**
 * The sizes each uploaded design can be bought in, by design id. A design with no record is
 * left out, and so is every design when the record cannot be read: a design of kind ARTWORK
 * that is left out can be bought in no size. Never throws.
 */
export async function loadOfferedSizes(
  designIds: ReadonlyArray<string | null | undefined>
): Promise<Map<string, string[]>> {
  const wanted = [...new Set(designIds.filter((id): id is string => typeof id === "string" && id.length > 0))];
  const found = new Map<string, string[]>();
  if (wanted.length === 0) return found;
  try {
    for (const row of await uploadDb().designUpload.findMany({ where: { designId: { in: wanted } } })) {
      found.set(row.designId, Array.isArray(row.offeredVariantIds) ? row.offeredVariantIds : []);
    }
  } catch (error: unknown) {
    noteUploadReadFailure(error);
    return new Map();
  }
  return found;
}

/**
 * For checkout, which does not load the design itself: is any of these cart lines a design
 * with an upload record that is not offered in the line's size? A design with no record is
 * not an uploaded design and is not limited here. A read that fails for a reason other than
 * the missing table refuses (true), so nothing is sold on a guess. Never throws.
 */
export async function hasSizeNotOffered(
  lines: ReadonlyArray<{ designId: string | null | undefined; variantId: string | null | undefined }>
): Promise<boolean> {
  const designIds = [...new Set(lines.map((line) => line.designId).filter((id): id is string => typeof id === "string" && id.length > 0))];
  if (designIds.length === 0) return false;
  let rows: DesignUploadRow[];
  try {
    const found = await uploadDb().designUpload.findMany({ where: { designId: { in: designIds } } });
    rows = Array.isArray(found) ? found : [];
  } catch (error: unknown) {
    noteUploadReadFailure(error);
    return !isUploadSchemaMissing(error);
  }
  return anyLineNotOffered(
    lines,
    new Map(rows.map((row) => [row.designId, Array.isArray(row.offeredVariantIds) ? row.offeredVariantIds : []]))
  );
}

/** The upload records for the admin page, read strictly so a failure is shown, not hidden. */
export async function loadUploadsForAdmin(
  designIds: readonly string[]
): Promise<{ ok: true; rows: Map<string, DesignUploadRow> } | { ok: false; missing: boolean }> {
  try {
    const rows = designIds.length > 0 ? await uploadDb().designUpload.findMany({ where: { designId: { in: [...designIds] } } }) : [];
    return { ok: true, rows: new Map(rows.map((row) => [row.designId, row])) };
  } catch (error: unknown) {
    noteUploadReadFailure(error);
    return { ok: false, missing: isUploadSchemaMissing(error) };
  }
}
