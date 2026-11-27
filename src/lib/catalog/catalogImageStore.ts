import "server-only";
/**
 * Database and storage behind stored catalog images (CatalogImage, migration 0006) and
 * "Save as sample". The delegates are typed by hand so the tables and columns this file
 * relies on are visible in one place; tests/studio-samples-schema.test.ts pins them against
 * prisma/schema.prisma and the 0006 migration.
 */
import prisma from "@/lib/prisma";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import { UploadService } from "@/lib/services/UploadService";
import { getAdminIdentity } from "@/lib/auth/admin-identity";
import { saveCatalogDesign } from "@/lib/catalog/saveCatalogDesign";
import type { ServeCatalogImageDeps } from "@/lib/catalog/serveCatalogImage";
import { CUSTOM_KEEPSAKE_PRODUCT_SLUG } from "@/lib/catalog/divisions";
import { sampleDivisionOptions, type SampleDivisionOptions } from "@/lib/studio/sample/catalog-options";
import {
  SAMPLE_IMAGE_MAX_BYTES,
  SAMPLE_IMAGE_MAX_DIMENSION,
  type SaveSampleDeps,
} from "@/lib/studio/sample/save-sample";

/** The private folder stored samples go to. */
const CATALOG_IMAGE_FOLDER = "catalog-images";

export const CATALOG_IMAGE_COLUMNS = [
  "id",
  "objectKey",
  "mimeType",
  "sha256",
  "width",
  "height",
  "sizeBytes",
  "designId",
  "deletedAt",
  "createdAt",
] as const;

interface CatalogImageRow {
  id: string;
  objectKey: string;
  mimeType: string;
  deletedAt: Date | null;
}

interface CatalogImagesDb {
  catalogImage: {
    findUnique(args: {
      where: { id: string };
      select: { id: true; objectKey: true; mimeType: true; deletedAt: true };
    }): Promise<CatalogImageRow | null>;
    create(args: {
      data: {
        objectKey: string;
        mimeType: string;
        sha256: string;
        width: number;
        height: number;
        sizeBytes: number;
      };
      select: { id: true };
    }): Promise<{ id: string }>;
    update(args: { where: { id: string }; data: { designId?: string; deletedAt?: Date } }): Promise<unknown>;
  };
}

function db(): CatalogImagesDb {
  return prisma as unknown as CatalogImagesDb;
}

export const serveCatalogImageDeps: ServeCatalogImageDeps = {
  findImage(id) {
    return db().catalogImage.findUnique({
      where: { id },
      select: { id: true, objectKey: true, mimeType: true, deletedAt: true },
    });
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
  readObject(objectKey) {
    return privateFileStore.read(objectKey);
  },
};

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
      return {
        ok: false,
        message:
          stored.statusCode === 400
            ? "The sample image could not be read."
            : "Image storage is not available right now. Nothing was saved.",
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
  recordImage(image) {
    return db().catalogImage.create({ data: image, select: { id: true } });
  },
  async attachImage(imageId, designId) {
    await db().catalogImage.update({ where: { id: imageId }, data: { designId } });
  },
  async discardImage(imageId) {
    await db().catalogImage.update({ where: { id: imageId }, data: { deletedAt: new Date() } });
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
