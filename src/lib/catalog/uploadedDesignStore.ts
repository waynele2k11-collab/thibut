import "server-only";
/**
 * Database and storage behind saving "New Buy Now design from an image" (migration 0017):
 * the ports of src/lib/catalog/uploadedDesign.ts. The records themselves are read in
 * uploadedDesignRecords.ts. Nothing here runs inside a transaction with other work.
 */
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { printOriginalDeps, saveSampleDeps } from "@/lib/catalog/catalogImageStore";
import { catalogImageIdOf } from "@/lib/catalog/catalogImages";
import { PLATFORM_CREATOR_SLUG } from "@/lib/catalog/divisions";
import { saveCatalogDesign } from "@/lib/catalog/saveCatalogDesign";
import { loadVariantDimensions } from "@/lib/catalog/variantDimensions";
import { SaveKeyTakenError } from "@/lib/studio/sample/save-sample";
import { noteUploadReadFailure, uploadDb, uploadsReady } from "@/lib/catalog/uploadedDesignRecords";
import {
  ARTWORK_IMAGE_KIND,
  UploadSaveKeyTakenError,
  type SizeToJudge,
  type SizesDeps,
  type UploadDesignDeps,
  type UploadedDesignFacts,
} from "@/lib/catalog/uploadedDesign";

async function findUploadedDesign(designId: string): Promise<UploadedDesignFacts | null> {
  const row = await prisma.design.findUnique({
    where: { id: designId },
    select: { id: true, slug: true, title: true, imageKind: true, catalogImageUrls: true, creator: { select: { slug: true } } },
  });
  if (!row || row.creator.slug !== PLATFORM_CREATOR_SLUG) return null;
  return { id: row.id, slug: row.slug, title: row.title, imageKind: row.imageKind, images: row.catalogImageUrls };
}

/** The switched-on sizes of the in-house products a design is offered on, with their real dimensions. */
export async function sizesOfDesign(designId: string): Promise<SizeToJudge[]> {
  const links = await prisma.designProduct.findMany({
    where: { designId, active: true },
    select: {
      catalogProduct: {
        select: {
          status: true,
          fulfillmentMode: true,
          variants: { where: { active: true }, orderBy: { baseRetailMinor: "asc" }, select: { id: true, size: true } },
        },
      },
    },
  });
  const variants = links
    .filter((link) => link.catalogProduct.status === "ACTIVE" && link.catalogProduct.fulfillmentMode === "IN_HOUSE")
    .flatMap((link) => link.catalogProduct.variants);
  const dimensions = await loadVariantDimensions(variants.map((variant) => variant.id));
  return variants.map((variant) => ({
    variantId: variant.id,
    name: variant.size ?? "One size",
    widthMm: dimensions.get(variant.id)?.widthMm ?? null,
    heightMm: dimensions.get(variant.id)?.heightMm ?? null,
  }));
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
  async replaceCover(designId, imagePath) {
    const row = await prisma.design.findUnique({ where: { id: designId }, select: { catalogImageUrls: true } });
    if (!row) throw new Error("Design not found");
    await prisma.design.update({
      where: { id: designId },
      data: { catalogImageUrls: [imagePath, ...row.catalogImageUrls.slice(1)] },
    });
  },
  async recordUpload(input) {
    const now = new Date();
    const state = {
      imageId: input.imageId,
      rightsBy: input.adminId,
      rightsText: input.rightsText,
      rightsAt: now,
      // Every size is off until the print original has arrived and been judged.
      offeredVariantIds: [],
      forcedVariantIds: [],
      sizesChosen: false,
      sourceWidth: null,
      sourceHeight: null,
      updatedAt: now,
    };
    await uploadDb().designUpload.upsert({
      where: { designId: input.designId },
      create: { designId: input.designId, ...state },
      update: state,
    });
    await uploadDb()
      .designUploadEvent.create({
        data: {
          id: crypto.randomUUID(),
          designId: input.designId,
          kind: input.replaced ? "REPLACED" : "CREATED",
          adminId: input.adminId,
          imageId: input.imageId,
          rightsText: input.rightsText,
        },
      })
      .catch((error: unknown) => noteUploadReadFailure(error));
  },
};

export const sizesDeps: SizesDeps = {
  uploadsReady,
  findUploadedDesign,
  async printOriginalSize(imagePath) {
    const imageId = catalogImageIdOf(imagePath);
    if (!imageId) return null;
    const original = await printOriginalDeps.findOriginal(imageId);
    return original && original.width > 0 && original.height > 0 ? { width: original.width, height: original.height } : null;
  },
  sizesOfDesign,
  async saveSizes(input) {
    await uploadDb().designUpload.update({
      where: { designId: input.designId },
      data: {
        offeredVariantIds: input.offered,
        forcedVariantIds: input.forced,
        sizesChosen: input.chosen,
        sourceWidth: input.source.width,
        sourceHeight: input.source.height,
        updatedAt: new Date(),
      },
    });
    await uploadDb()
      .designUploadEvent.create({
        data: {
          id: crypto.randomUUID(),
          designId: input.designId,
          kind: "SIZES",
          adminId: input.adminId,
          detail: `${input.chosen ? "chosen" : "judged"}; on: ${input.offered.length}; forced: ${input.forced.length}; print file ${input.source.width} x ${input.source.height}`,
        },
      })
      .catch((error: unknown) => noteUploadReadFailure(error));
  },
};
