import "server-only";
/**
 * The records of uploaded designs (migration 0017) on the real database: the readers of
 * uploadedDesignReads.ts bound to it, and the writes of the judgement. Kept apart from the
 * saving code (uploadedDesignStore.ts) so the catalog design service can use it without a
 * circular import. The two tables are typed by hand so this file type-checks against a
 * database client generated before them; tests/uploaded-design.test.ts pins the names
 * against prisma/schema.prisma and the migration.
 *
 * A transaction here holds only this feature's own change (the record and its history row,
 * and for "Replace image" the design's cover): a step that is only ever taken by an upload
 * action, which needs migration 0017 anyway. No other feature's write waits on these tables.
 */
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { loadVariantDimensions } from "@/lib/catalog/variantDimensions";
import {
  ARTWORK_IMAGE_KIND,
  judgeSizes,
  offeredVariantIds,
  toChoices,
  type PixelSize,
  type SizeChoice,
  type SizeToJudge,
  type UploadRecord,
} from "@/lib/catalog/uploadedDesign";
import { uploadReads, type DesignUploadRow, type UploadReadDb } from "@/lib/catalog/uploadedDesignReads";

export {
  DESIGN_UPLOAD_COLUMNS,
  DESIGN_UPLOAD_EVENT_COLUMNS,
  isUploadSchemaMissing,
  type AdminUpload,
  type DesignUploadRow,
} from "@/lib/catalog/uploadedDesignReads";

/** The kinds of history row. "RIGHTS": one row per tick of the rights sentence, never changed. */
export type UploadEventKind = "RIGHTS" | "REPLACED" | "SIZES";

interface UploadTables {
  designUpload: UploadReadDb["designUpload"] & {
    findUnique(args: { where: { designId: string } }): Promise<DesignUploadRow | null>;
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
    upsert(args: { where: { designId: string }; create: Record<string, unknown>; update: Record<string, unknown> }): Promise<unknown>;
    update(args: { where: { designId: string }; data: Record<string, unknown> }): Promise<unknown>;
  };
  designUploadEvent: {
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
    findFirst(args: { where: { designId: string; imageId: string; kind: UploadEventKind }; select: { id: true } }): Promise<{ id: string } | null>;
  };
  design: UploadReadDb["design"] & {
    findUnique(args: { where: { id: string }; select: { catalogImageUrls: true } }): Promise<{ catalogImageUrls: string[] } | null>;
    update(args: { where: { id: string }; data: { catalogImageUrls: string[] } }): Promise<unknown>;
  };
}

export interface UploadDb extends UploadTables {
  $transaction<T>(run: (tx: UploadTables) => Promise<T>): Promise<T>;
}

export function uploadDb(): UploadDb {
  return prisma as unknown as UploadDb;
}

const reads = uploadReads(uploadDb);
export const uploadsReady = reads.uploadsReady;
export const loadShopUploads = reads.loadShopUploads;
export const loadOfferedSizes = reads.loadOfferedSizes;
export const cartSizeRefusal = reads.cartSizeRefusal;
export const checkoutSizeRefusal = reads.checkoutSizeRefusal;
export const loadUploadsForAdmin = reads.loadUploadsForAdmin;
export const noteUploadReadFailure = reads.note;

export function eventRow(input: {
  designId: string | null;
  kind: UploadEventKind;
  adminId: string;
  imageId?: string | null;
  rightsText?: string | null;
  detail?: string | null;
}): Record<string, unknown> {
  return {
    id: crypto.randomUUID(),
    designId: input.designId,
    kind: input.kind,
    adminId: input.adminId,
    imageId: input.imageId ?? null,
    rightsText: input.rightsText ?? null,
    detail: input.detail ?? null,
  };
}

/** The switched-on sizes of these products (active, made in-house), with their real dimensions. */
export async function sizesOfProducts(productIds: readonly string[]): Promise<SizeToJudge[]> {
  if (productIds.length === 0) return [];
  const products = await prisma.catalogProduct.findMany({
    where: { id: { in: [...productIds] }, status: "ACTIVE", fulfillmentMode: "IN_HOUSE" },
    orderBy: { createdAt: "asc" },
    select: { variants: { where: { active: true }, orderBy: { baseRetailMinor: "asc" }, select: { id: true, size: true } } },
  });
  const variants = products.flatMap((product) => product.variants);
  const dimensions = await loadVariantDimensions(variants.map((variant) => variant.id));
  return variants.map((variant) => ({
    variantId: variant.id,
    name: variant.size ?? "One size",
    widthMm: dimensions.get(variant.id)?.widthMm ?? null,
    heightMm: dimensions.get(variant.id)?.heightMm ?? null,
  }));
}

/** The sizes of the products a design is offered on. */
export async function sizesOfDesign(designId: string): Promise<SizeToJudge[]> {
  const links = await prisma.designProduct.findMany({
    where: { designId, active: true },
    select: { catalogProductId: true },
  });
  return sizesOfProducts(links.map((link) => link.catalogProductId));
}

export async function findUploadRecord(designId: string): Promise<UploadRecord | null> {
  const loaded = await reads.loadUploadsForAdmin([designId]);
  if (!loaded.ok) throw new Error("The upload record could not be read");
  const found = loaded.rows.get(designId);
  return found ? { imageId: found.row.imageId, source: found.source, choices: found.choices } : null;
}

/** The judgement and its history row, written together or not at all. */
export async function saveJudgement(input: {
  designId: string;
  adminId: string;
  choices: SizeChoice[];
  offered: string[];
  source: PixelSize;
  reason: string;
}): Promise<void> {
  const now = new Date();
  await uploadDb().$transaction(async (tx) => {
    await tx.designUploadEvent.create({
      data: eventRow({
        designId: input.designId,
        kind: "SIZES",
        adminId: input.adminId,
        detail: `${input.reason}; on: ${input.offered.length} of ${input.choices.length}; fill and trim: ${
          input.choices.filter((choice) => choice.on && choice.mode === "fill").length
        }; print file ${input.source.width} x ${input.source.height}`,
      }),
    });
    await tx.designUpload.update({
      where: { designId: input.designId },
      data: {
        offeredVariantIds: input.offered,
        sizes: input.choices,
        sourceWidth: input.source.width,
        sourceHeight: input.source.height,
        updatedAt: now,
      },
    });
  });
}

export type RejudgePlan =
  | { ok: true; onCount: number; changed: boolean; save(adminId: string): Promise<void> }
  | { ok: false; reason: "no-record" | "no-print-file" | "unreadable" };

/**
 * Checks an uploaded design's sizes again for a set of products (the ones it is offered on
 * now, or is about to be): a size whose dimensions are as they were keeps its state, a new
 * or changed size starts from the default. Nothing is written until `save` is called.
 */
export async function planUploadedRejudge(designId: string, productIds: readonly string[]): Promise<RejudgePlan> {
  let record: UploadRecord | null;
  try {
    record = await findUploadRecord(designId);
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  if (!record) return { ok: false, reason: "no-record" };
  const source = record.source;
  if (!source) return { ok: false, reason: "no-print-file" };
  const sizes = judgeSizes(source, await sizesOfProducts(productIds), { previous: record.choices });
  const choices = toChoices(sizes);
  const offered = offeredVariantIds(sizes);
  return {
    ok: true,
    onCount: offered.length,
    changed: JSON.stringify(choices) !== JSON.stringify(record.choices),
    save: (adminId) => saveJudgement({ designId, adminId, choices, offered, source, reason: "rechecked" }),
  };
}

/**
 * After a size of a product was saved (its dimensions or whether it is switched on may have
 * changed): checks again every uploaded design offered on that product. Returns how many
 * were changed and how many could not be checked. Never throws.
 */
export async function rejudgeUploadedDesignsOfProduct(
  productId: string,
  adminId: string
): Promise<{ changed: number; failed: number }> {
  let changed = 0;
  let failed = 0;
  try {
    const designs = await prisma.design.findMany({
      where: { imageKind: ARTWORK_IMAGE_KIND, products: { some: { catalogProductId: productId, active: true } } },
      select: { id: true, products: { where: { active: true }, select: { catalogProductId: true } } },
    });
    for (const design of designs) {
      try {
        const plan = await planUploadedRejudge(design.id, design.products.map((link) => link.catalogProductId));
        if (!plan.ok) {
          // No record or no print file: the design is not sold in any size as it is.
          if (plan.reason === "unreadable") failed += 1;
          continue;
        }
        if (!plan.changed) continue;
        await plan.save(adminId);
        changed += 1;
      } catch {
        failed += 1;
      }
    }
  } catch (error: unknown) {
    noteUploadReadFailure(error);
    failed += 1;
  }
  return { changed, failed };
}

/** A draft is "old" after this long without ever being published. */
export const OLD_DRAFT_AGE_MS = 30 * 24 * 60 * 60_000;

/**
 * Uploaded designs that were never published and are older than 30 days, for the founder to
 * look at. Nothing is removed: no code in this site deletes a design. Never throws.
 */
export async function listOldUploadedDrafts(
  now: Date = new Date()
): Promise<{ id: string; title: string; createdAt: Date }[]> {
  try {
    return await prisma.design.findMany({
      where: {
        imageKind: ARTWORK_IMAGE_KIND,
        publishedAt: null,
        createdAt: { lt: new Date(now.getTime() - OLD_DRAFT_AGE_MS) },
      },
      orderBy: { createdAt: "asc" },
      take: 50,
      select: { id: true, title: true, createdAt: true },
    });
  } catch {
    return [];
  }
}
