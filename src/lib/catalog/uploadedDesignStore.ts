import "server-only";
/**
 * Database and storage behind "New Buy Now design from an image" and "Replace image"
 * (migration 0017): the ports of src/lib/catalog/uploadedDesign.ts. The records themselves
 * are read and their judgement written in uploadedDesignRecords.ts.
 */
import prisma from "@/lib/prisma";
import { liveCatalogImagePath, printOriginalDeps, saveSampleDeps } from "@/lib/catalog/catalogImageStore";
import { PLATFORM_CREATOR_SLUG } from "@/lib/catalog/divisions";
import { isManagedArtist } from "@/lib/artists/artistStore";
import { saveCatalogDesign } from "@/lib/catalog/saveCatalogDesign";
import { SaveKeyTakenError } from "@/lib/studio/sample/save-sample";
import {
  eventRow,
  findUploadRecord,
  saveJudgement,
  sizesOfDesign,
  uploadDb,
  uploadsReady,
} from "@/lib/catalog/uploadedDesignRecords";
import {
  ARTWORK_IMAGE_KIND,
  UploadSaveKeyTakenError,
  type CompleteDeps,
  type UploadDesignDeps,
  type UploadedDesignFacts,
} from "@/lib/catalog/uploadedDesign";

async function findUploadedDesign(designId: string): Promise<UploadedDesignFacts | null> {
  const row = await prisma.design.findUnique({
    where: { id: designId },
    select: {
      id: true,
      slug: true,
      title: true,
      imageKind: true,
      status: true,
      visibility: true,
      catalogImageUrls: true,
      creatorId: true,
      creator: { select: { slug: true } },
    },
  });
  if (!row) return null;
  // The shop's own designs, and those of the artists added in admin, Artists (migration 0021).
  if (row.creator.slug !== PLATFORM_CREATOR_SLUG && !(await isManagedArtist(row.creatorId))) return null;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    imageKind: row.imageKind,
    published: row.status === "PUBLISHED" && row.visibility === "PUBLIC",
    images: row.catalogImageUrls,
  };
}

export const uploadDesignDeps: UploadDesignDeps = {
  uploadsReady,
  async storeImage(bytes) {
    // The same private store, checks and re-writing as a Studio sample's picture.
    const stored = await saveSampleDeps.storeImage(bytes);
    if (stored.ok) return stored;
    return stored.reason === "bad-image"
      ? { ok: false, reason: "bad-image", message: "The image could not be read. Nothing was stored. Choose the file again." }
      : { ok: false, reason: "unavailable", message: "Image storage is not available right now. Nothing was stored." };
  },
  removeStoredImage: (objectKey) => saveSampleDeps.removeStoredImage(objectKey),
  saveKeyUsed: (saveKey) => saveSampleDeps.saveKeyUsed(saveKey),
  findSubcategory: (division, fullSlug) => saveSampleDeps.findSubcategory(division, fullSlug),
  checkDesignInputs: (productIds) => saveSampleDeps.checkDesignInputs(productIds),
  async recordImage(image, saveKey) {
    try {
      return await saveSampleDeps.recordImage(image, saveKey);
    } catch (error: unknown) {
      if (error instanceof SaveKeyTakenError) throw new UploadSaveKeyTakenError();
      throw error;
    }
  },
  attachImage: (imageId, designId) => saveSampleDeps.attachImage(imageId, designId),
  discardImage: (imageId) => saveSampleDeps.discardImage(imageId),
  async recordRights(input) {
    // One row per tick, only ever added. Not caught: when it cannot be written the save fails.
    await uploadDb().designUploadEvent.create({
      data: eventRow({
        designId: input.designId,
        kind: "RIGHTS",
        adminId: input.adminId,
        imageId: input.imageId,
        rightsText: input.rightsText,
      }),
    });
  },
  async createDesign(input) {
    const result = await saveCatalogDesign({
      designId: "",
      title: input.title,
      description: input.description,
      categoryId: input.categoryId,
      imageKind: ARTWORK_IMAGE_KIND,
      images: input.images,
      productIds: [input.productId],
      // Always a draft: the administrator looks at it, then publishes it himself.
      published: false,
      slug: "",
      autoSlug: true,
      allowArtwork: true,
    });
    return result.ok ? { ok: true, designId: result.designId, slug: result.slug } : result;
  },
  findUploadedDesign,
  async createRecord(input) {
    await uploadDb().designUpload.create({
      data: {
        designId: input.designId,
        imageId: input.imageId,
        rightsBy: input.adminId,
        rightsText: input.rightsText,
        // Every size is off until the print original has arrived and been judged.
        offeredVariantIds: [],
        sizes: [],
        sourceWidth: null,
        sourceHeight: null,
      },
    });
  },
};

export const completeDeps: CompleteDeps = {
  uploadsReady,
  findUploadedDesign,
  findRecord: findUploadRecord,
  async printOriginalSize(imageId) {
    const original = await printOriginalDeps.findOriginal(imageId);
    return original && original.width > 0 && original.height > 0 ? { width: original.width, height: original.height } : null;
  },
  sizesOfDesign,
  saveSizes: saveJudgement,
  async rightsRecorded(designId, imageId) {
    const row = await uploadDb().designUploadEvent.findFirst({
      where: { designId, imageId, kind: "RIGHTS" },
      select: { id: true },
    });
    return row !== null;
  },
  imagePath: liveCatalogImagePath,
  async switchImage(input) {
    const now = new Date();
    // One step: the cover, the record and the history row change together or not at all.
    await uploadDb().$transaction(async (tx) => {
      const design = await tx.design.findUnique({ where: { id: input.designId }, select: { catalogImageUrls: true } });
      if (!design) throw new Error("Design not found");
      await tx.designUploadEvent.create({
        data: eventRow({
          designId: input.designId,
          kind: "REPLACED",
          adminId: input.adminId,
          imageId: input.imageId,
          detail: `print file ${input.source.width} x ${input.source.height}; on: ${input.offered.length} of ${input.choices.length}`,
        }),
      });
      const state = {
        imageId: input.imageId,
        rightsBy: input.adminId,
        rightsText: await rightsTextOf(tx, input.designId, input.imageId),
        rightsAt: now,
        offeredVariantIds: input.offered,
        sizes: input.choices,
        sourceWidth: input.source.width,
        sourceHeight: input.source.height,
        updatedAt: now,
      };
      await tx.designUpload.upsert({
        where: { designId: input.designId },
        create: { designId: input.designId, ...state },
        update: state,
      });
      await tx.design.update({
        where: { id: input.designId },
        data: { catalogImageUrls: [input.imagePath, ...design.catalogImageUrls.slice(1)] },
      });
    });
  },
  attachImage: (imageId, designId) => saveSampleDeps.attachImage(imageId, designId),
};

/** The sentence that was ticked for this replacement, as it was recorded. */
async function rightsTextOf(
  tx: { designUploadEvent: { findFirst(args: never): Promise<unknown> } },
  designId: string,
  imageId: string
): Promise<string> {
  const row = (await (tx.designUploadEvent.findFirst as (args: unknown) => Promise<unknown>)({
    where: { designId, imageId, kind: "RIGHTS" },
    select: { rightsText: true },
  })) as { rightsText?: string | null } | null;
  if (!row || typeof row.rightsText !== "string") throw new Error("No rights record for this replacement");
  return row.rightsText;
}
