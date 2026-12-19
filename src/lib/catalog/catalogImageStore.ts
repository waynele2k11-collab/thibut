import "server-only";
/**
 * Database and storage behind stored catalog images (CatalogImage, migration 0006) and
 * "Save as sample". The delegates are typed by hand so the tables and columns this file
 * relies on are visible in one place; tests/studio-samples.test.ts pins them against
 * prisma/schema.prisma and the 0006 migration.
 */
import prisma from "@/lib/prisma";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import { artistPictureImageIds, artistPictureInUse, isShownArtistPicture } from "@/lib/artists/artistStore";
import { UploadService } from "@/lib/services/UploadService";
import { getAdminIdentity } from "@/lib/auth/admin-identity";
import crypto from "node:crypto";
import {
  CATALOG_DISPLAY_QUALITY,
  CATALOG_IMAGE_FOLDER,
  CATALOG_ORIGINAL_FOLDER,
  CATALOG_ORIGINAL_PART_FOLDER,
  CATALOG_PUBLIC_WIDTHS,
  CATALOG_THUMBNAIL_QUALITY,
  CATALOG_THUMBNAIL_WIDTH,
  CATALOG_VARIANT_MIME,
  catalogImagePath,
  catalogVariantKind,
  catalogVariantSize,
  isCatalogImageObjectKey,
  isCatalogOriginalObjectKey,
  isCatalogOriginalPartObjectKey,
  type CatalogPublicWidth,
} from "@/lib/catalog/catalogImages";
import { putPrivateObject, readPrivateObject } from "@/lib/catalog/catalogObjects";
import { pngOriginal, webpRendition } from "@/lib/catalog/imageRenditions";
import {
  ORIGINAL_MAX_BYTES,
  ORIGINAL_MAX_PIXELS,
  ORIGINAL_MAX_SIDE,
  ORIGINAL_PART_MAX_BYTES,
  type PrintOriginalDeps,
} from "@/lib/catalog/printOriginal";
import { createSingleFlight } from "@/lib/catalog/singleFlight";
import { checkSampleDesignInputs, saveCatalogDesign } from "@/lib/catalog/saveCatalogDesign";
import type {
  CatalogImageRecord,
  CatalogVariantRecord,
  ServeCatalogImageDeps,
} from "@/lib/catalog/serveCatalogImage";
import { CUSTOM_KEEPSAKE_PRODUCT_SLUG } from "@/lib/catalog/divisions";
import { sampleDivisionOptions, type SampleDivisionOptions } from "@/lib/studio/sample/catalog-options";
import {
  SAMPLE_IMAGE_MAX_BYTES,
  SAMPLE_IMAGE_MAX_DIMENSION,
  SaveKeyTakenError,
  type SaveSampleDeps,
} from "@/lib/studio/sample/save-sample";

/** A stored image with no design after this long was left by a save that never finished. */
export const ORPHAN_IMAGE_AGE_MS = 60 * 60_000;
export const ORPHAN_SWEEP_BATCH = 10;

export const CATALOG_IMAGE_COLUMNS = [
  "id",
  "objectKey",
  "mimeType",
  "sha256",
  "width",
  "height",
  "sizeBytes",
  "designId",
  "saveKey",
  "deletedAt",
  "createdAt",
] as const;

interface CatalogImageRow {
  id: string;
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  deletedAt: Date | null;
}

const IMAGE_SELECT = {
  id: true,
  objectKey: true,
  mimeType: true,
  sha256: true,
  width: true,
  height: true,
  deletedAt: true,
} as const;

interface CatalogImagesDb {
  catalogImage: {
    findUnique(args: {
      where: { id: string } | { saveKey: string };
      select: typeof IMAGE_SELECT | { id: true };
    }): Promise<CatalogImageRow | { id: string } | null>;
    findMany(args: {
      where: { designId: null; deletedAt: null; createdAt: { lt: Date }; id?: { notIn: string[] } };
      select: { id: true; objectKey: true };
      orderBy: { createdAt: "asc" };
      take: number;
    }): Promise<{ id: string; objectKey: string }[]>;
    create(args: {
      data: {
        objectKey: string;
        mimeType: string;
        sha256: string;
        width: number;
        height: number;
        sizeBytes: number;
        saveKey: string;
      };
      select: { id: true };
    }): Promise<{ id: string }>;
    update(args: {
      where: { id: string };
      data: { designId?: string; deletedAt?: Date; saveKey?: null };
    }): Promise<unknown>;
    updateMany(args: {
      where: { id: string; designId: null; deletedAt: null };
      data: { deletedAt: Date };
    }): Promise<{ count: number }>;
  };
}

function db(): CatalogImagesDb {
  return prisma as unknown as CatalogImagesDb;
}

/** The columns of CatalogImageVariant (migration 0007) this file relies on. */
export const CATALOG_IMAGE_VARIANT_COLUMNS = [
  "id",
  "imageId",
  "kind",
  "bucket",
  "objectKey",
  "mimeType",
  "sha256",
  "width",
  "height",
  "sizeBytes",
  "lossless",
  "dpi",
  "uploadKey",
  "partsTotal",
  "totalBytes",
  "createdAt",
] as const;

interface VariantRow {
  id: string;
  imageId: string;
  kind: string;
  bucket: number;
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
  lossless: boolean;
  dpi: number | null;
  uploadKey: string | null;
  partsTotal: number | null;
  totalBytes: number | null;
}

const VARIANT_SELECT = {
  id: true,
  imageId: true,
  kind: true,
  bucket: true,
  objectKey: true,
  mimeType: true,
  sha256: true,
  width: true,
  height: true,
  sizeBytes: true,
  lossless: true,
  dpi: true,
  uploadKey: true,
  partsTotal: true,
  totalBytes: true,
} as const;

interface VariantWhere {
  imageId?: string;
  kind?: string;
  bucket?: number;
  uploadKey?: string | { in: string[] };
  createdAt?: { lt: Date } | { gte: Date };
}

interface VariantCreateData {
  imageId: string;
  kind: string;
  bucket: number;
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
  lossless?: boolean;
  dpi?: number;
  uploadKey?: string;
  partsTotal?: number;
  totalBytes?: number;
}

interface CatalogVariantsDb {
  catalogImageVariant: {
    findUnique(args: {
      where: { imageId_kind_bucket: { imageId: string; kind: string; bucket: number } };
      select: typeof VARIANT_SELECT;
    }): Promise<VariantRow | null>;
    findMany(args: {
      where: VariantWhere;
      select: typeof VARIANT_SELECT;
      orderBy?: { bucket: "asc" } | { createdAt: "asc" };
      take?: number;
    }): Promise<VariantRow[]>;
    create(args: { data: VariantCreateData; select: typeof VARIANT_SELECT }): Promise<VariantRow>;
    deleteMany(args: { where: VariantWhere | { id: { in: string[] } } }): Promise<{ count: number }>;
  };
  /** Array form: every statement happens, or none does. */
  $transaction(statements: unknown[]): Promise<unknown[]>;
  catalogImage: {
    findUnique(args: {
      where: { id: string };
      select: typeof ORIGINAL_IMAGE_SELECT;
    }): Promise<OriginalImageRow | null>;
  };
}

const ORIGINAL_IMAGE_SELECT = {
  id: true,
  objectKey: true,
  mimeType: true,
  sha256: true,
  width: true,
  height: true,
  sizeBytes: true,
  designId: true,
  deletedAt: true,
  saveKey: true,
  createdAt: true,
} as const;

interface OriginalImageRow {
  id: string;
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
  designId: string | null;
  deletedAt: Date | null;
  saveKey: string | null;
  createdAt: Date;
}

function variantDb(): CatalogVariantsDb {
  return prisma as unknown as CatalogVariantsDb;
}

/** A stored sample is at most 4096 pixels a side (see save-sample). */
const DISPLAY_SOURCE_MAX_PIXELS = SAMPLE_IMAGE_MAX_DIMENSION * SAMPLE_IMAGE_MAX_DIMENSION;

async function findVariantRow(imageId: string, width: CatalogPublicWidth): Promise<CatalogVariantRecord | null> {
  return variantDb().catalogImageVariant.findUnique({
    where: { imageId_kind_bucket: { imageId, kind: catalogVariantKind(width), bucket: width } },
    select: VARIANT_SELECT,
  });
}

const variantFlight = createSingleFlight<CatalogVariantRecord | null>();

/** After a sized file could not be made, it is not tried again for this long. */
export const VARIANT_RETRY_MS = 5 * 60_000;
/** At most this many pictures are being resized at once in one server process. */
export const VARIANT_MAX_CONCURRENT = 2;
const VARIANT_FAILURES_KEPT = 500;
/** picture:width -> the time it may be tried again. In this process only (see singleFlight). */
const variantRetryAt = new Map<string, number>();
let variantsBeingMade = 0;

function rememberVariantFailure(key: string, now: number): void {
  for (const [k, at] of variantRetryAt) {
    if (at <= now) variantRetryAt.delete(k);
  }
  while (variantRetryAt.size >= VARIANT_FAILURES_KEPT) {
    const oldest = variantRetryAt.keys().next().value;
    if (oldest === undefined) break;
    variantRetryAt.delete(oldest);
  }
  variantRetryAt.set(key, now + VARIANT_RETRY_MS);
}

function recordedVariantIsUsable(row: CatalogVariantRecord, width: CatalogPublicWidth): boolean {
  return row.kind === catalogVariantKind(width) && row.bucket === width && isCatalogImageObjectKey(row.objectKey);
}

/**
 * Makes the file for one fixed width from the stored picture, stores it and records it. One
 * at a time per picture and width in this process; the unique index on (picture, kind, width)
 * settles two processes doing it at once (the loser removes its file and uses the winner's).
 * A failure is remembered for a few minutes, so a picture that cannot be resized is not read
 * and decoded again on every request; and only a couple are resized at once.
 */
async function makeVariantRow(image: CatalogImageRecord, width: CatalogPublicWidth): Promise<CatalogVariantRecord | null> {
  const key = `${image.id}:${width}`;
  const now = Date.now();
  const retryAt = variantRetryAt.get(key);
  if (retryAt !== undefined && retryAt > now) return null;
  return variantFlight(key, async () => {
    const existing = await findVariantRow(image.id, width);
    if (existing && recordedVariantIsUsable(existing, width)) return existing;
    if (image.deletedAt || !isCatalogImageObjectKey(image.objectKey)) return null;
    // Busy: answer "not now" without remembering a failure; the next request tries again.
    if (variantsBeingMade >= VARIANT_MAX_CONCURRENT) return null;
    variantsBeingMade += 1;
    try {
      const made = await makeAndRecordVariant(image, width, existing !== null);
      if (made) variantRetryAt.delete(key);
      else rememberVariantFailure(key, Date.now());
      return made;
    } catch (error: unknown) {
      rememberVariantFailure(key, Date.now());
      throw error;
    } finally {
      variantsBeingMade -= 1;
    }
  });
}

async function makeAndRecordVariant(
  image: CatalogImageRecord,
  width: CatalogPublicWidth,
  replaceUnusableRow: boolean
): Promise<CatalogVariantRecord | null> {
  const target = catalogVariantSize(image, width);
  if (!target) return null;
  const source = await privateFileStore.read(image.objectKey);
  if (!source) return null;
  const rendition = await webpRendition(
    source,
    target.width,
    width === CATALOG_THUMBNAIL_WIDTH ? CATALOG_THUMBNAIL_QUALITY : CATALOG_DISPLAY_QUALITY,
    DISPLAY_SOURCE_MAX_PIXELS
  );
  if (!rendition) return null;
  const objectKey = await putPrivateObject(rendition.bytes, CATALOG_IMAGE_FOLDER, "webp", CATALOG_VARIANT_MIME);
  if (!objectKey) return null;
  const kind = catalogVariantKind(width);
  const create = {
    data: {
      imageId: image.id,
      kind,
      bucket: width,
      objectKey,
      mimeType: CATALOG_VARIANT_MIME,
      sha256: rendition.sha256,
      width: rendition.width,
      height: rendition.height,
      sizeBytes: rendition.bytes.byteLength,
    },
    select: VARIANT_SELECT,
  };
  try {
    if (replaceUnusableRow) {
      // A row was there but pointed nowhere usable: replace it in one step.
      const results = await variantDb().$transaction([
        variantDb().catalogImageVariant.deleteMany({ where: { imageId: image.id, kind, bucket: width } }),
        variantDb().catalogImageVariant.create(create),
      ]);
      return results[1] as VariantRow;
    }
    return await variantDb().catalogImageVariant.create(create);
  } catch (error: unknown) {
    await privateFileStore.remove(objectKey).catch(() => undefined);
    if (isUniqueViolation(error)) return findVariantRow(image.id, width);
    throw error;
  }
}

/**
 * Makes every sized file of a picture that is not there yet. Called right after a sample is
 * saved, so the shop never waits for one. Never throws: a file that could not be made now is
 * made on its first request.
 */
export async function ensureCatalogImageVariants(imageId: string): Promise<number> {
  let made = 0;
  try {
    const image = (await db().catalogImage.findUnique({ where: { id: imageId }, select: IMAGE_SELECT })) as CatalogImageRow | null;
    if (!image || image.deletedAt) return 0;
    for (const width of CATALOG_PUBLIC_WIDTHS) {
      if (await makeVariantRow(image, width)) made += 1;
    }
  } catch (error: unknown) {
    console.error("[CatalogImage] sized files failed:", error instanceof Error ? error.name : "UnknownError");
  }
  return made;
}

/** True for an address in one of the three catalog folders; nothing else is ever removed here. */
function isAnyCatalogObjectKey(objectKey: string): boolean {
  return (
    isCatalogImageObjectKey(objectKey) ||
    isCatalogOriginalObjectKey(objectKey) ||
    isCatalogOriginalPartObjectKey(objectKey)
  );
}

async function removeCatalogObjects(objectKeys: readonly string[]): Promise<void> {
  for (const objectKey of objectKeys) {
    if (isAnyCatalogObjectKey(objectKey)) await privateFileStore.remove(objectKey).catch(() => undefined);
  }
}

/** Forgets and removes every file kept for a picture besides the stored picture itself. */
async function removeVariantsOf(imageId: string): Promise<void> {
  const rows = await variantDb().catalogImageVariant.findMany({ where: { imageId }, select: VARIANT_SELECT });
  if (rows.length === 0) return;
  await variantDb().catalogImageVariant.deleteMany({ where: { imageId } });
  await removeCatalogObjects(rows.map((row) => row.objectKey));
}

const ORIGINAL_KIND = "ORIGINAL";
const PART_KIND = "ORIGINAL_PART";

/** Storage and database behind the print original (see printOriginal.ts). */
export const printOriginalDeps: PrintOriginalDeps = {
  async findImage(imageId) {
    return variantDb().catalogImage.findUnique({ where: { id: imageId }, select: ORIGINAL_IMAGE_SELECT });
  },
  async storePart(bytes) {
    const objectKey = await putPrivateObject(bytes, CATALOG_ORIGINAL_PART_FOLDER, "part", "application/octet-stream");
    if (!objectKey) return null;
    return { objectKey, sha256: crypto.createHash("sha256").update(bytes).digest("hex") };
  },
  async recordPart(input) {
    const unused: string[] = [];
    const existing = await variantDb().catalogImageVariant.findMany({
      where: { imageId: input.imageId, kind: PART_KIND },
      select: VARIANT_SELECT,
    });
    // Pieces of an earlier upload of this picture, or an earlier copy of this piece, go.
    // Forgetting them and recording the new piece happen together, or not at all.
    const stale = existing.filter((row) => row.uploadKey !== input.uploadKey || row.bucket === input.part);
    await variantDb().$transaction([
      variantDb().catalogImageVariant.deleteMany({ where: { id: { in: stale.map((row) => row.id) } } }),
      variantDb().catalogImageVariant.create({
        data: {
          imageId: input.imageId,
          kind: PART_KIND,
          bucket: input.part,
          objectKey: input.objectKey,
          mimeType: "application/octet-stream",
          sha256: input.sha256,
          width: 0,
          height: 0,
          sizeBytes: input.sizeBytes,
          uploadKey: input.uploadKey,
          partsTotal: input.partsTotal,
          totalBytes: input.totalBytes,
        },
        select: VARIANT_SELECT,
      }),
    ]);
    unused.push(...stale.map((row) => row.objectKey));
    return unused;
  },
  async listParts(imageId, uploadKey) {
    const rows = await variantDb().catalogImageVariant.findMany({
      where: { imageId, kind: PART_KIND, uploadKey },
      select: VARIANT_SELECT,
      orderBy: { bucket: "asc" },
    });
    return rows.map((row) => ({
      part: row.bucket,
      objectKey: row.objectKey,
      sizeBytes: row.sizeBytes,
      partsTotal: row.partsTotal,
      totalBytes: row.totalBytes,
    }));
  },
  async readPart(objectKey) {
    if (!isCatalogOriginalPartObjectKey(objectKey)) return null;
    return readPrivateObject(objectKey, ORIGINAL_PART_MAX_BYTES);
  },
  async clearParts(imageId) {
    const rows = await variantDb().catalogImageVariant.findMany({
      where: { imageId, kind: PART_KIND },
      select: VARIANT_SELECT,
    });
    if (rows.length > 0) await variantDb().catalogImageVariant.deleteMany({ where: { imageId, kind: PART_KIND } });
    return rows.map((row) => row.objectKey);
  },
  async encodeOriginal(bytes, dpi) {
    return pngOriginal(bytes, dpi, { maxPixels: ORIGINAL_MAX_PIXELS, maxSide: ORIGINAL_MAX_SIDE });
  },
  async storeOriginal(bytes) {
    const objectKey = await putPrivateObject(bytes, CATALOG_ORIGINAL_FOLDER, "png", "image/png");
    return objectKey ? { objectKey } : null;
  },
  async recordOriginal(input) {
    const earlier = await variantDb().catalogImageVariant.findMany({
      where: { imageId: input.imageId, kind: ORIGINAL_KIND },
      select: VARIANT_SELECT,
    });
    // One step: the earlier record goes and the new one is written, or nothing changes. The
    // earlier file's address is returned only after that, so it is never lost without a row.
    await variantDb().$transaction([
      variantDb().catalogImageVariant.deleteMany({ where: { imageId: input.imageId, kind: ORIGINAL_KIND } }),
      variantDb().catalogImageVariant.create({
        data: {
          imageId: input.imageId,
          kind: ORIGINAL_KIND,
          bucket: 0,
          objectKey: input.objectKey,
          mimeType: "image/png",
          sha256: input.sha256,
          width: input.width,
          height: input.height,
          sizeBytes: input.sizeBytes,
          lossless: true,
          dpi: input.dpi,
          uploadKey: input.uploadKey,
        },
        select: VARIANT_SELECT,
      }),
    ]);
    return earlier.map((row) => row.objectKey);
  },
  async findOriginal(imageId) {
    const row = await variantDb().catalogImageVariant.findUnique({
      where: { imageId_kind_bucket: { imageId, kind: ORIGINAL_KIND, bucket: 0 } },
      select: VARIANT_SELECT,
    });
    // Only a file in the print-original folder is ever given out as an original.
    if (!row || !isCatalogOriginalObjectKey(row.objectKey)) return null;
    return {
      objectKey: row.objectKey,
      mimeType: row.mimeType,
      width: row.width,
      height: row.height,
      sizeBytes: row.sizeBytes,
      dpi: row.dpi,
      lossless: row.lossless,
      uploadKey: row.uploadKey,
    };
  },
  removeObjects: removeCatalogObjects,
  noteReplaced(imageId) {
    // The picture's id only: no storage address and nothing the admin typed.
    console.info(`[CatalogOriginal] print original replaced for picture ${imageId.slice(0, 8)}`);
  },
  now: () => new Date(),
  async readRange(objectKey, start, length) {
    // The original, or (for a sample saved before originals) the stored display picture.
    if (!isCatalogOriginalObjectKey(objectKey) && !isCatalogImageObjectKey(objectKey)) return null;
    return readPrivateObject(objectKey, ORIGINAL_MAX_BYTES, { start, length });
  },
  async designSlug(designId) {
    const design = await prisma.design.findUnique({ where: { id: designId }, select: { slug: true } });
    return design?.slug ?? null;
  },
};

/** Pieces of a print original whose upload never finished are removed after this long. */
export const STALE_ORIGINAL_PART_AGE_MS = 60 * 60_000;

/**
 * Removes pieces of print originals that were never joined. A piece is left alone while its
 * upload is still receiving pieces. Small batches; never throws. Runs when the Admin Studio
 * opens and after every print original is completed.
 */
export async function sweepStaleOriginalParts(now: Date = new Date(), batch = 40): Promise<number> {
  try {
    const cutoff = new Date(now.getTime() - STALE_ORIGINAL_PART_AGE_MS);
    const old = await variantDb().catalogImageVariant.findMany({
      where: { kind: PART_KIND, createdAt: { lt: cutoff } },
      select: VARIANT_SELECT,
      orderBy: { createdAt: "asc" },
      take: Math.max(1, Math.min(100, batch)),
    });
    if (old.length === 0) return 0;
    const uploadKeys = [...new Set(old.map((row) => row.uploadKey).filter((key): key is string => key !== null))];
    const running = new Set<string>();
    if (uploadKeys.length > 0) {
      const recent = await variantDb().catalogImageVariant.findMany({
        where: { kind: PART_KIND, uploadKey: { in: uploadKeys }, createdAt: { gte: cutoff } },
        select: VARIANT_SELECT,
        take: 200,
      });
      for (const row of recent) if (row.uploadKey) running.add(row.uploadKey);
    }
    const rows = old.filter((row) => !row.uploadKey || !running.has(row.uploadKey));
    if (rows.length === 0) return 0;
    await variantDb().catalogImageVariant.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
    await removeCatalogObjects(rows.map((row) => row.objectKey));
    return rows.length;
  } catch (error: unknown) {
    console.error("[CatalogImage] part sweep failed:", error instanceof Error ? error.name : "UnknownError");
    return 0;
  }
}

let variantStoreDownLoggedAt = 0;

export const serveCatalogImageDeps: ServeCatalogImageDeps = {
  async findImage(id) {
    const row = await db().catalogImage.findUnique({ where: { id }, select: IMAGE_SELECT });
    return row as CatalogImageRow | null;
  },
  async isListedByPublishedDesign(path) {
    const design = await prisma.design.findFirst({
      where: { status: "PUBLISHED", visibility: "PUBLIC", catalogImageUrls: { has: path } },
      select: { id: true },
    });
    if (design !== null) return true;
    // The one other public picture: the profile picture of an artist the shop shows
    // (migration 0021). A hidden artist's picture is not public; any failure is "no".
    return isShownArtistPicture(path);
  },
  async isAdmin() {
    const identity = await getAdminIdentity();
    if (identity.status !== "signed-in") return false;
    const user = await prisma.user.findUnique({
      where: { id: identity.userId },
      select: { status: true, roles: { select: { role: { select: { code: true } } } } },
    });
    return user?.status === "ACTIVE" && user.roles.some((r) => r.role.code === "ADMIN");
  },
  async readObject(objectKey) {
    // Only the catalog-image folder is ever read here, whatever a row may hold. The print
    // originals are in another folder, so this function cannot read one.
    if (!isCatalogImageObjectKey(objectKey)) return null;
    return privateFileStore.read(objectKey);
  },
  findVariant: findVariantRow,
  makeVariant: makeVariantRow,
  reportVariantStoreDown() {
    // One fixed sentence, at most once a minute per process.
    const now = Date.now();
    if (now - variantStoreDownLoggedAt < 60_000) return;
    variantStoreDownLoggedAt = now;
    console.error(
      "[CatalogImage] The record of sized picture files could not be read; sending stored pictures instead. Apply migration 0007 and regenerate the database client."
    );
  },
};

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

export const saveSampleDeps: SaveSampleDeps = {
  async storeImage(bytes) {
    const stored = await UploadService.uploadImage(bytes, "sample", CATALOG_IMAGE_FOLDER, {
      maxBytes: SAMPLE_IMAGE_MAX_BYTES,
      maxDimension: SAMPLE_IMAGE_MAX_DIMENSION,
    });
    if (
      !stored.success ||
      !stored.objectKey ||
      !stored.mimeType ||
      !stored.sha256 ||
      !stored.width ||
      !stored.height ||
      !stored.sizeBytes
    ) {
      return stored.statusCode === 400
        ? {
            ok: false,
            reason: "bad-image",
            message: "The sample image could not be read. Nothing was saved. Try saving again.",
          }
        : {
            ok: false,
            reason: "unavailable",
            message: "Image storage is not available right now. Nothing was saved.",
          };
    }
    return {
      ok: true,
      image: {
        objectKey: stored.objectKey,
        mimeType: stored.mimeType,
        sha256: stored.sha256,
        width: stored.width,
        height: stored.height,
        sizeBytes: stored.sizeBytes,
      },
    };
  },
  async removeStoredImage(objectKey) {
    await privateFileStore.remove(objectKey);
  },
  async findSubcategory(division, fullSlug) {
    const row = await prisma.category.findUnique({
      where: { slug: fullSlug },
      select: { id: true, active: true, parent: { select: { slug: true, active: true } } },
    });
    if (!row || row.parent?.slug !== division) return null;
    return { id: row.id, active: row.active, divisionActive: row.parent.active };
  },
  async saveKeyUsed(saveKey) {
    const row = await db().catalogImage.findUnique({ where: { saveKey }, select: { id: true } });
    // A discarded image gives its key back (see discardImage), so any row found is a real save.
    return row !== null;
  },
  checkDesignInputs(productIds) {
    return checkSampleDesignInputs(productIds);
  },
  async recordImage(image, saveKey) {
    try {
      return await db().catalogImage.create({ data: { ...image, saveKey }, select: { id: true } });
    } catch (error: unknown) {
      // The save key (or, in theory, the storage address) is already recorded.
      if (isUniqueViolation(error)) throw new SaveKeyTakenError();
      throw error;
    }
  },
  async attachImage(imageId, designId) {
    await db().catalogImage.update({ where: { id: imageId }, data: { designId } });
  },
  async discardImage(imageId) {
    // The save did not finish: give the save key back so the admin's next try is not refused
    // as a repeat.
    await db().catalogImage.update({ where: { id: imageId }, data: { deletedAt: new Date(), saveKey: null } });
  },
  async saveDesign(input) {
    const result = await saveCatalogDesign({
      designId: "",
      title: input.title,
      description: input.description,
      categoryId: input.categoryId,
      imageKind: input.imageKind,
      images: input.images,
      productIds: input.productIds,
      published: input.published,
      slug: "",
      // The Studio has no URL-name field: the name is made from the title on the server.
      autoSlug: true,
    });
    return result.ok ? { ok: true, designId: result.designId, slug: result.slug } : result;
  },
};

/** What "Save as sample" offers: live subcategories and the in-house products a sample can sell on. */
export async function loadSampleCatalog(): Promise<{
  divisions: SampleDivisionOptions[];
  products: { id: string; name: string }[];
}> {
  const [categories, products] = await Promise.all([
    prisma.category.findMany({
      select: { slug: true, name: true, active: true, sortOrder: true, parent: { select: { slug: true } } },
    }),
    prisma.catalogProduct.findMany({
      // The custom keepsake is priced per order, so a sample cannot be sold on it.
      where: { fulfillmentMode: "IN_HOUSE", status: "ACTIVE", slug: { not: CUSTOM_KEEPSAKE_PRODUCT_SLUG } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return {
    divisions: sampleDivisionOptions(
      categories.map((row) => ({
        slug: row.slug,
        name: row.name,
        active: row.active,
        sortOrder: row.sortOrder,
        parentSlug: row.parent?.slug ?? null,
      }))
    ),
    products,
  };
}

/**
 * Removes stored images that never got a design: a save that crashed between storing the
 * picture and creating the design. Called when the Admin Studio opens; a small batch each
 * time, oldest first. Such an image was never public (no design lists it). Never throws.
 */
export async function sweepOrphanCatalogImages(
  now: Date = new Date(),
  batch: number = ORPHAN_SWEEP_BATCH
): Promise<number> {
  let removed = 0;
  try {
    // Artists' profile pictures belong to no design and are not orphans: they are left out
    // of the batch, so they can never crowd real orphans out of it (and each row is checked
    // once more below). When the artists cannot be read, nothing is swept this time.
    const artistPictures = await artistPictureImageIds();
    const rows = await db().catalogImage.findMany({
      where: {
        designId: null,
        deletedAt: null,
        createdAt: { lt: new Date(now.getTime() - ORPHAN_IMAGE_AGE_MS) },
        ...(artistPictures.length > 0 ? { id: { notIn: artistPictures } } : {}),
      },
      select: { id: true, objectKey: true },
      orderBy: { createdAt: "asc" },
      take: Math.max(1, Math.min(50, batch)),
    });
    for (const row of rows) {
      // A design may list the image even though the link back was never written: keep those.
      const path = await pathForRow(row.id);
      if (path) {
        const listed = await prisma.design.findFirst({
          where: { catalogImageUrls: { has: path } },
          select: { id: true },
        });
        if (listed) {
          await db().catalogImage.update({ where: { id: row.id }, data: { designId: listed.id } });
          continue;
        }
        // An artist's profile picture belongs to no design: it is kept while any artist
        // (shown or hidden) uses it, and also when that cannot be told.
        if ((await artistPictureInUse(path)) !== "no") continue;
      }
      const marked = await db().catalogImage.updateMany({
        where: { id: row.id, designId: null, deletedAt: null },
        data: { deletedAt: now },
      });
      if (marked.count !== 1) continue;
      if (isCatalogImageObjectKey(row.objectKey)) {
        await privateFileStore.remove(row.objectKey).catch(() => undefined);
      }
      // Its sized files, print original and any pieces go with it.
      await removeVariantsOf(row.id).catch(() => undefined);
      removed += 1;
    }
    removed += await sweepUnlistedCatalogImages(now);
    await sweepStaleOriginalParts(now);
  } catch (error: unknown) {
    console.error("[CatalogImage] orphan sweep failed:", error instanceof Error ? error.name : "UnknownError");
  }
  return removed;
}

/** A picture no design lists any more is kept this long before its files are removed. */
export const UNLISTED_IMAGE_AGE_MS = 24 * 60 * 60_000;
export const UNLISTED_SWEEP_BATCH = 10;
let unlistedSweepOffset = 0;

interface UnlistedImagesDb {
  catalogImage: {
    findMany(args: {
      where: { designId: { not: null }; deletedAt: null; createdAt: { lt: Date } };
      select: typeof IMAGE_SELECT;
      orderBy: { createdAt: "asc" };
      skip: number;
      take: number;
    }): Promise<CatalogImageRow[]>;
    updateMany(args: {
      where: { id: string; deletedAt: null };
      data: { deletedAt: Date };
    }): Promise<{ count: number }>;
  };
}

/**
 * Removes the files of pictures that were saved for a design but that no design lists any
 * more (the picture was taken off its design in the catalog form, or the design is gone).
 * Such a picture is not public (the public route needs a published design that lists it),
 * but its sized files and print original would otherwise be kept for good. Looks at a small
 * batch each time and moves on through the table from call to call.
 */
async function sweepUnlistedCatalogImages(now: Date, batch: number = UNLISTED_SWEEP_BATCH): Promise<number> {
  const take = Math.max(1, Math.min(25, batch));
  const rows = await (prisma as unknown as UnlistedImagesDb).catalogImage.findMany({
    where: { designId: { not: null }, deletedAt: null, createdAt: { lt: new Date(now.getTime() - UNLISTED_IMAGE_AGE_MS) } },
    select: IMAGE_SELECT,
    orderBy: { createdAt: "asc" },
    skip: unlistedSweepOffset,
    take,
  });
  unlistedSweepOffset = rows.length < take ? 0 : unlistedSweepOffset + take;
  let removed = 0;
  for (const row of rows) {
    const path = catalogImagePath(row);
    // Without a well-formed address nothing can be concluded: leave the picture alone.
    if (!path) continue;
    const listed = await prisma.design.findFirst({ where: { catalogImageUrls: { has: path } }, select: { id: true } });
    if (listed) continue;
    const marked = await (prisma as unknown as UnlistedImagesDb).catalogImage.updateMany({
      where: { id: row.id, deletedAt: null },
      data: { deletedAt: now },
    });
    if (marked.count !== 1) continue;
    if (isCatalogImageObjectKey(row.objectKey)) await privateFileStore.remove(row.objectKey).catch(() => undefined);
    await removeVariantsOf(row.id).catch(() => undefined);
    removed += 1;
    // A row was removed from the range being walked: step back so none is skipped.
    if (unlistedSweepOffset > 0) unlistedSweepOffset -= 1;
  }
  return removed;
}

/**
 * The address of a stored picture that has not been removed; null otherwise. For "Replace
 * image" on an uploaded design, where the picture waits unlisted until its print file is in.
 */
export async function liveCatalogImagePath(id: string): Promise<string | null> {
  const row = await (prisma as unknown as {
    catalogImage: { findUnique(args: { where: { id: string }; select: { deletedAt: true } }): Promise<{ deletedAt: Date | null } | null> };
  }).catalogImage.findUnique({ where: { id }, select: { deletedAt: true } });
  if (!row || row.deletedAt !== null) return null;
  return pathForRow(id);
}

async function pathForRow(id: string): Promise<string | null> {
  const row = (await db().catalogImage.findUnique({ where: { id }, select: IMAGE_SELECT })) as CatalogImageRow | null;
  if (!row) return null;
  return catalogImagePath(row);
}
