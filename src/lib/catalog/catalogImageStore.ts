import "server-only";
/**
 * Database and storage behind stored catalog images (CatalogImage, migration 0006) and
 * "Save as sample". The delegates are typed by hand so the tables and columns this file
 * relies on are visible in one place; tests/studio-samples.test.ts pins them against
 * prisma/schema.prisma and the 0006 migration.
 */
import prisma from "@/lib/prisma";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import { UploadService } from "@/lib/services/UploadService";
import { getAdminIdentity } from "@/lib/auth/admin-identity";
import { CATALOG_IMAGE_FOLDER, catalogImagePath, isCatalogImageObjectKey } from "@/lib/catalog/catalogImages";
import { checkSampleDesignInputs, saveCatalogDesign } from "@/lib/catalog/saveCatalogDesign";
import type { ServeCatalogImageDeps } from "@/lib/catalog/serveCatalogImage";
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
      where: { designId: null; deletedAt: null; createdAt: { lt: Date } };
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
    return design !== null;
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
    // Only the catalog-image folder is ever read here, whatever a row may hold.
    if (!isCatalogImageObjectKey(objectKey)) return null;
    return privateFileStore.read(objectKey);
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
      select: { id: true, active: true, parent: { select: { slug: true } } },
    });
    if (!row || row.parent?.slug !== division) return null;
    return { id: row.id, active: row.active };
  },
  async createSubcategory(division, fullSlug, name, sortOrder) {
    const parent = await prisma.category.findUnique({ where: { slug: division }, select: { id: true } });
    if (!parent) return null;
    // upsert: two saves at once must not fail on the unique slug.
    const row = await prisma.category.upsert({
      where: { slug: fullSlug },
      update: {},
      create: { slug: fullSlug, name, parentId: parent.id, sortOrder, active: true },
      select: { id: true, active: true, parentId: true },
    });
    return row.parentId === parent.id ? { id: row.id, active: row.active } : null;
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
    const rows = await db().catalogImage.findMany({
      where: { designId: null, deletedAt: null, createdAt: { lt: new Date(now.getTime() - ORPHAN_IMAGE_AGE_MS) } },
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
      }
      const marked = await db().catalogImage.updateMany({
        where: { id: row.id, designId: null, deletedAt: null },
        data: { deletedAt: now },
      });
      if (marked.count !== 1) continue;
      if (isCatalogImageObjectKey(row.objectKey)) {
        await privateFileStore.remove(row.objectKey).catch(() => undefined);
      }
      removed += 1;
    }
  } catch (error: unknown) {
    console.error("[CatalogImage] orphan sweep failed:", error instanceof Error ? error.name : "UnknownError");
  }
  return removed;
}

async function pathForRow(id: string): Promise<string | null> {
  const row = (await db().catalogImage.findUnique({ where: { id }, select: IMAGE_SELECT })) as CatalogImageRow | null;
  if (!row) return null;
  return catalogImagePath(row);
}
