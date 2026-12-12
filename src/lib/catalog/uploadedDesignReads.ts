/**
 * Reading the records of uploaded designs (migration 0017) for the shop, the cart, checkout
 * and the admin page. No database import: the caller hands in the database (the real one in
 * uploadedDesignRecords.ts, a stand-in in tests), so every answer here can be run in a test.
 *
 * The rule for a failed read: a missing table means migration 0017 is not applied, so there
 * is no uploaded design to limit and everything else works as before. Any other failure
 * never sells an uploaded design on a guess, and never stops a cart that holds none.
 */
import {
  ARTWORK_IMAGE_KIND,
  SIZE_CHECK_FAILED_MESSAGE,
  SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE,
  SIZE_NOT_OFFERED_MESSAGE,
  checkoutSizeDecision,
  readChoices,
  shopSizeNotes,
  sizeIsOffered,
  type CheckoutLine,
  type PixelSize,
  type ShopSizeNote,
  type SizeChoice,
} from "./uploadedDesign";

export const DESIGN_UPLOAD_COLUMNS = [
  "designId",
  "imageId",
  "rightsBy",
  "rightsText",
  "rightsAt",
  "offeredVariantIds",
  "sizes",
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
  /** The stored judgement: one entry per size (see `SizeChoice`). */
  sizes: unknown;
  sourceWidth: number | null;
  sourceHeight: number | null;
}

/** What the readers need of the database. */
export interface UploadReadDb {
  designUpload: {
    findFirst(args: { select: { designId: true } }): Promise<{ designId: string } | null>;
    findMany(args: { where: { designId: { in: string[] } } }): Promise<DesignUploadRow[]>;
  };
  design: {
    findMany(args: {
      where: { id: { in: string[] } };
      select: { id: true; imageKind: true };
    }): Promise<{ id: string; imageKind: string }[]>;
  };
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

/** What the shop needs of one uploaded design. */
export interface ShopUpload {
  offered: string[];
  /** What to say beside a size: edges trimmed, or shown whole with a margin. */
  notes: Map<string, ShopSizeNote>;
}

/** The record of one uploaded design as the admin page and the use cases read it. */
export interface AdminUpload {
  row: DesignUploadRow;
  source: PixelSize | null;
  choices: SizeChoice[];
}

export function sourceOf(row: Pick<DesignUploadRow, "sourceWidth" | "sourceHeight">): PixelSize | null {
  return typeof row.sourceWidth === "number" && row.sourceWidth > 0 && typeof row.sourceHeight === "number" && row.sourceHeight > 0
    ? { width: row.sourceWidth, height: row.sourceHeight }
    : null;
}

function offeredOf(row: DesignUploadRow): string[] {
  return Array.isArray(row.offeredVariantIds) ? row.offeredVariantIds.filter((id): id is string => typeof id === "string") : [];
}

const ids = (values: ReadonlyArray<string | null | undefined>): string[] => [
  ...new Set(values.filter((id): id is string => typeof id === "string" && id.length > 0)),
];

export function uploadReads(db: () => UploadReadDb, log: (line: string) => void = (line) => console.error(line)) {
  let quietUntil = 0;
  const note = (error: unknown): void => {
    const now = Date.now();
    if (now < quietUntil) return;
    quietUntil = now + 60_000;
    log(
      isUploadSchemaMissing(error)
        ? "[UploadedDesign] The record of uploaded designs is not there (migration 0017). Uploaded designs cannot be bought until it is applied."
        : `[UploadedDesign] The record of uploaded designs could not be read (${errorCode(error)}).`
    );
  };

  const rowsOf = async (designIds: string[]): Promise<DesignUploadRow[]> => {
    const found = await db().designUpload.findMany({ where: { designId: { in: designIds } } });
    return Array.isArray(found) ? found : [];
  };

  /** False when migration 0017 has not been applied. Any other failure is thrown. */
  async function uploadsReady(): Promise<boolean> {
    try {
      await db().designUpload.findFirst({ select: { designId: true } });
      return true;
    } catch (error: unknown) {
      if (isUploadSchemaMissing(error)) return false;
      throw error;
    }
  }

  /**
   * For the shop: the switched-on sizes of each uploaded design, and what to say beside
   * them. A design with no record is left out, and so is every design when the record
   * cannot be read: a design of kind ARTWORK that is left out is not shown and cannot be
   * bought. Never throws.
   */
  async function loadShopUploads(designIds: ReadonlyArray<string | null | undefined>): Promise<Map<string, ShopUpload>> {
    const wanted = ids(designIds);
    const found = new Map<string, ShopUpload>();
    if (wanted.length === 0) return found;
    try {
      for (const row of await rowsOf(wanted)) {
        const offered = offeredOf(row);
        const on = new Set(offered);
        // Only a size that is really sold gets a note, whatever the stored judgement says.
        const choices = readChoices(row.sizes).filter((choice) => on.has(choice.variantId));
        found.set(row.designId, { offered, notes: shopSizeNotes(sourceOf(row), choices) });
      }
    } catch (error: unknown) {
      note(error);
      return new Map();
    }
    return found;
  }

  async function loadOfferedSizes(designIds: ReadonlyArray<string | null | undefined>): Promise<Map<string, string[]>> {
    return new Map([...(await loadShopUploads(designIds))].map(([id, upload]) => [id, upload.offered]));
  }

  /**
   * The cart: null when the design may be added in this size, else the sentence to show
   * (in English; the cart gives it in the page's language). Only a design of kind ARTWORK
   * is asked about; nothing is read for any other design.
   */
  async function cartSizeRefusal(design: { id: string; imageKind: string }, variantId: string): Promise<string | null> {
    if (design.imageKind !== ARTWORK_IMAGE_KIND) return null;
    const offered = (await loadOfferedSizes([design.id])).get(design.id) ?? null;
    return sizeIsOffered(design.imageKind, offered, variantId) ? null : SIZE_NOT_OFFERED_MESSAGE;
  }

  /**
   * Checkout, before any money moves: null when every line may be paid for, else the status
   * and sentence to answer. See `checkoutSizeDecision` for the rule. Never throws.
   */
  async function checkoutSizeRefusal(
    lines: readonly CheckoutLine[]
  ): Promise<{ status: 409 | 503; message: string } | null> {
    const designIds = ids(lines.map((line) => line.designId));
    if (designIds.length === 0) return null;
    let kinds: Map<string, string> | null = null;
    try {
      const rows = await db().design.findMany({ where: { id: { in: designIds } }, select: { id: true, imageKind: true } });
      kinds = new Map(
        (Array.isArray(rows) ? rows : [])
          .filter((row) => typeof row?.id === "string" && typeof row?.imageKind === "string")
          .map((row) => [row.id, row.imageKind])
      );
    } catch (error: unknown) {
      // The kinds are not known. A database that cannot answer this (a stand-in without the
      // call) has no uploaded designs to limit; a real failure is settled by the records below.
      if (!isUploadSchemaMissing(error)) note(error);
    }
    let records: Map<string, string[]> | "missing" | "failed";
    try {
      records = new Map((await rowsOf(designIds)).map((row) => [row.designId, offeredOf(row)]));
    } catch (error: unknown) {
      note(error);
      records = isUploadSchemaMissing(error) ? "missing" : "failed";
    }
    // With the table missing and the kinds unreadable there is nothing that says any line is
    // an uploaded design: the sale goes ahead as it did before this feature.
    const decision = checkoutSizeDecision(lines, kinds ?? (records === "missing" ? new Map() : null), records);
    if (decision === "size") return { status: 409, message: SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE };
    if (decision === "retry") return { status: 503, message: SIZE_CHECK_FAILED_MESSAGE };
    return null;
  }

  /** The upload records for the admin page, read strictly so a failure is shown, not hidden. */
  async function loadUploadsForAdmin(
    designIds: readonly string[]
  ): Promise<{ ok: true; rows: Map<string, AdminUpload> } | { ok: false; missing: boolean }> {
    try {
      const rows = designIds.length > 0 ? await rowsOf([...designIds]) : [];
      return {
        ok: true,
        rows: new Map(rows.map((row) => [row.designId, { row, source: sourceOf(row), choices: readChoices(row.sizes) }])),
      };
    } catch (error: unknown) {
      note(error);
      return { ok: false, missing: isUploadSchemaMissing(error) };
    }
  }

  return { uploadsReady, loadShopUploads, loadOfferedSizes, cartSizeRefusal, checkoutSizeRefusal, loadUploadsForAdmin, note };
}
