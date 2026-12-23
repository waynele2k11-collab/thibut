import "server-only";
/**
 * Catalog publishing bridge for approved artist work submissions (Wave 1 / Stage B).
 *
 * Lives under `src/lib/catalog/` so `src/lib/artists/` never touches `CatalogImage`,
 * `CatalogImageVariant`, or `DesignPolicyVersion` directly (enforced by tests/artists.test.ts
 * and tests/artist-work-no-ai.test.ts).
 *
 * Security & rights invariants:
 *  - Original submission files in `artist-work-originals/` are NEVER overwritten (INV-001);
 *    publishing creates a web-safe display copy (`<= 2000 px`) in `catalog-images/`, a
 *    lossless PNG print copy in `catalog-originals/`, and a proof copy in `artist-proofs/`.
 *  - `publishApprovedWork` ALWAYS leaves the Design `PAUSED` / `PRIVATE`; only `markApproved`
 *    flips it to `PUBLISHED` / `PUBLIC` inside its optimistic-lock transaction (W1-H1).
 *  - `rollbackCreatedDesign` deletes all PostgreSQL `ON DELETE RESTRICT` child rows and
 *    side tables in FK-safe order before removing `Design` and all private copies (W1-H1).
 */
import crypto from "node:crypto";
import sharp from "sharp";
import prisma from "@/lib/prisma";
import {
  CATALOG_IMAGE_FOLDER,
  CATALOG_ORIGINAL_FOLDER,
  catalogImageExtension,
  catalogImagePath,
  objectKeyInFolder,
} from "@/lib/catalog/catalogImages";
import { ensureCatalogImageVariants } from "@/lib/catalog/catalogImageStore";
import { putPrivateObject, readPrivateObject } from "@/lib/catalog/catalogObjects";
import { CUSTOM_KEEPSAKE_PRODUCT_SLUG, isDivisionSlug } from "@/lib/catalog/divisions";
import { saveCatalogDesign } from "@/lib/catalog/saveCatalogDesign";
import {
  ARTWORK_IMAGE_KIND,
  UPLOAD_DISPLAY_LONG_SIDE,
  UPLOAD_RIGHTS_SENTENCE,
  printFits,
  type SizeChoice,
} from "@/lib/catalog/uploadedDesign";
import { eventRow, sizesOfProducts, uploadDb } from "@/lib/catalog/uploadedDesignRecords";
import { saveVietnameseChange } from "@/lib/catalog/vietnameseTextStore";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import { errorSummary } from "@/lib/security/log-safe";
import {
  ARTIST_PROOF_FOLDER,
  DEFAULT_HAND_MADE_KIND,
  isArtStyle,
  type ArtStyle,
} from "@/lib/artists/artist";
import { loadArtistForAdmin } from "@/lib/artists/artistStore";
import {
  WORK_ARTWORK_FOLDER,
  WORK_ARTWORK_MAX_BYTES,
  WORK_ARTWORK_MAX_DIMENSION,
  WORK_PROOF_FOLDER,
  WORK_PROOF_MAX_BYTES,
  type EncodedWorkImage,
  type PublishApprovedWorkInput,
  type PublishApprovedWorkResult,
  type WorkPublishPort,
} from "@/lib/artists/workSubmission";
import { prismaWorkSubmissionStore, submissionFileMeta } from "@/lib/artists/workSubmissionStore";

const ALLOWED_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

function sha256Hex(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

/** Creates a web-safe display image (<= 2000 px long side, <= 4 MB) for CatalogImage (W1-H3). */
async function encodeCatalogDisplayImage(
  artBytes: Uint8Array,
  mimeType: string
): Promise<EncodedWorkImage | null> {
  try {
    const base = () =>
      sharp(Buffer.from(artBytes), { limitInputPixels: WORK_ARTWORK_MAX_DIMENSION * WORK_ARTWORK_MAX_DIMENSION, failOn: "error" })
        .rotate()
        .resize({ width: UPLOAD_DISPLAY_LONG_SIDE, height: UPLOAD_DISPLAY_LONG_SIDE, fit: "inside", withoutEnlargement: true });

    const outMime: EncodedWorkImage["mimeType"] =
      mimeType === "image/png" ? "image/png" : mimeType === "image/jpeg" ? "image/jpeg" : "image/webp";

    const primary =
      outMime === "image/png"
        ? await base().png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
        : outMime === "image/jpeg"
          ? await base().jpeg({ quality: 88, mozjpeg: true }).toBuffer({ resolveWithObject: true })
          : await base().webp({ quality: 86 }).toBuffer({ resolveWithObject: true });

    if (primary.data.byteLength > 0 && primary.data.byteLength <= WORK_ARTWORK_MAX_BYTES) {
      const out = new Uint8Array(primary.data.buffer, primary.data.byteOffset, primary.data.byteLength);
      return { bytes: out, mimeType: outMime, width: primary.info.width, height: primary.info.height, sha256: sha256Hex(out) };
    }

    const fallback = await base().webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    if (fallback.data.byteLength > 0 && fallback.data.byteLength <= WORK_ARTWORK_MAX_BYTES) {
      const out = new Uint8Array(fallback.data.buffer, fallback.data.byteOffset, fallback.data.byteLength);
      return { bytes: out, mimeType: "image/webp", width: fallback.info.width, height: fallback.info.height, sha256: sha256Hex(out) };
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveLegacyArtStyle(styleIds: readonly string[]): Promise<ArtStyle> {
  if (styleIds.length === 0) return "ART";
  try {
    const first = await prisma.artStyleOption.findFirst({
      where: { id: { in: [...styleIds] } },
      select: { slug: true },
    });
    const slug = first?.slug?.toUpperCase() ?? "";
    if (isArtStyle(slug)) return slug;
    if (slug.includes("CALLIGRAPHY") || slug.includes("THU-PHAP")) return "CALLIGRAPHY";
    if (slug.includes("ILLUSTRATION")) return "ILLUSTRATION";
  } catch {
    // Fallback to ART when artStyleOption cannot be read.
  }
  return "ART";
}

async function publishApprovedWork(input: PublishApprovedWorkInput): Promise<PublishApprovedWorkResult> {
  const { submission, fields, categoryId, productIds, publishNow, adminId } = input;
  const artist = await loadArtistForAdmin(submission.creatorId);
  if (!artist) return { ok: false, message: "Artist profile not found." };
  if (!artist.handMadeAgreedAt) {
    return {
      ok: false,
      message: "This artist does not have an active hand-made confirmation yet. Confirm it on their artist page before approving.",
    };
  }
  if (await prismaWorkSubmissionStore.isConfirmationWithdrawn(submission.creatorId)) {
    return {
      ok: false,
      message: "This artist’s hand-made confirmation was withdrawn. Restore it in admin before approving works.",
    };
  }

  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    include: { parent: true },
  });
  if (!category?.parent || !isDivisionSlug(category.parent.slug)) {
    return { ok: false, message: "Choose a subcategory inside Personal, Business or Living." };
  }

  const uniqueProductIds = [...new Set(productIds.filter((id) => typeof id === "string" && id.trim().length > 0))];
  if (uniqueProductIds.length === 0) {
    return { ok: false, message: "Choose at least one active in-house product." };
  }
  const products = await prisma.catalogProduct.findMany({
    where: {
      id: { in: uniqueProductIds },
      fulfillmentMode: "IN_HOUSE",
      status: "ACTIVE",
      slug: { not: CUSTOM_KEEPSAKE_PRODUCT_SLUG },
    },
    select: { id: true },
  });
  if (products.length !== uniqueProductIds.length) {
    return { ok: false, message: "One of the selected products is not an active in-house product." };
  }

  const artMeta = submissionFileMeta(submission, "artwork");
  const proofMeta = submissionFileMeta(submission, "proof");
  if (!artMeta || !objectKeyInFolder(artMeta.objectKey, WORK_ARTWORK_FOLDER) || !ALLOWED_MIMES.has(artMeta.mimeType)) {
    return { ok: false, message: "The submission’s private artwork file is missing or invalid." };
  }
  if (!proofMeta || !objectKeyInFolder(proofMeta.objectKey, WORK_PROOF_FOLDER) || !ALLOWED_MIMES.has(proofMeta.mimeType)) {
    return { ok: false, message: "The submission’s private proof file is missing or invalid." };
  }

  const [artBytes, proofBytes] = await Promise.all([
    readPrivateObject(artMeta.objectKey, WORK_ARTWORK_MAX_BYTES),
    readPrivateObject(proofMeta.objectKey, WORK_PROOF_MAX_BYTES),
  ]);
  if (!artBytes || artBytes.byteLength === 0) {
    return { ok: false, message: "Could not read the artist’s private artwork file." };
  }
  if (!proofBytes || proofBytes.byteLength === 0) {
    return { ok: false, message: "Could not read the artist’s private proof file." };
  }
  if (artMeta.sha256 && sha256Hex(artBytes) !== artMeta.sha256) {
    return { ok: false, message: "Artwork file checksum mismatch. Refusing to publish." };
  }
  if (proofMeta.sha256 && sha256Hex(proofBytes) !== proofMeta.sha256) {
    return { ok: false, message: "Proof file checksum mismatch. Refusing to publish." };
  }

  const width = submission.artworkWidth ?? 0;
  const height = submission.artworkHeight ?? 0;
  if (width <= 0 || height <= 0) {
    return { ok: false, message: "Artwork pixel dimensions are missing." };
  }

  // Build web-safe display image (<= 2000 px) for CatalogImage so /shop rendering always works (W1-H3).
  const displayImg = await encodeCatalogDisplayImage(artBytes, artMeta.mimeType);
  if (!displayImg) {
    return { ok: false, message: "Could not prepare the display image from the artist’s artwork." };
  }
  const displayExt = catalogImageExtension(displayImg.mimeType);
  const proofExt = catalogImageExtension(proofMeta.mimeType);
  if (!displayExt || !proofExt) return { ok: false, message: "Unsupported image format." };

  // Also prepare lossless PNG print original for CatalogImageVariant(kind="ORIGINAL", bucket=0) (W1-H3).
  const printOrig = await sharp(Buffer.from(artBytes), {
    limitInputPixels: WORK_ARTWORK_MAX_DIMENSION * WORK_ARTWORK_MAX_DIMENSION,
    failOn: "error",
  })
    .rotate()
    .png({ compressionLevel: 9 })
    .toBuffer({ resolveWithObject: true })
    .then(({ data, info }) =>
      data.byteLength > 0 && info.width > 0 && info.height > 0
        ? { bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height }
        : null
    )
    .catch(() => null);

  // Judge active product variants using tolerant sizesOfProducts (W1-M4).
  const sizesToJudge = await sizesOfProducts(uniqueProductIds);
  const fits = printFits({ width, height }, sizesToJudge);
  const judgedChoices: SizeChoice[] = fits.map((fit) => ({
    variantId: fit.variantId,
    widthMm: fit.widthMm,
    heightMm: fit.heightMm,
    on: fit.defaultOn,
    mode: "fit",
  }));
  const offeredVariantIds = judgedChoices.filter((c) => c.on).map((c) => c.variantId);
  if (publishNow && offeredVariantIds.length === 0) {
    return {
      ok: false,
      message:
        "None of the chosen product sizes match this artwork’s aspect ratio and minimum 150 PPI automatically. Uncheck “Publish to shop immediately” to approve it as a draft, then switch on sizes under Catalog → Buy Now.",
    };
  }

  const catalogObjectKey = await putPrivateObject(displayImg.bytes, CATALOG_IMAGE_FOLDER, displayExt, displayImg.mimeType);
  if (!catalogObjectKey || !objectKeyInFolder(catalogObjectKey, CATALOG_IMAGE_FOLDER)) {
    return { ok: false, message: "Catalog image storage is unavailable right now. Nothing was published." };
  }
  const designProofKey = await putPrivateObject(proofBytes, ARTIST_PROOF_FOLDER, proofExt, proofMeta.mimeType);
  if (!designProofKey || !objectKeyInFolder(designProofKey, ARTIST_PROOF_FOLDER)) {
    await privateFileStore.remove(catalogObjectKey).catch(() => undefined);
    return { ok: false, message: "Proof storage is unavailable right now. Nothing was published." };
  }
  const originalObjectKey = printOrig
    ? await putPrivateObject(printOrig.bytes, CATALOG_ORIGINAL_FOLDER, "png", "image/png")
    : null;

  const cleanupCopies = async () => {
    await privateFileStore.remove(catalogObjectKey).catch(() => undefined);
    await privateFileStore.remove(designProofKey).catch(() => undefined);
    if (originalObjectKey && objectKeyInFolder(originalObjectKey, CATALOG_ORIGINAL_FOLDER)) {
      await privateFileStore.remove(originalObjectKey).catch(() => undefined);
    }
  };

  const proofSha = sha256Hex(proofBytes);
  const saveKey = `artist-work:${submission.id}:r${submission.revision}:${crypto.randomBytes(4).toString("hex")}`;
  const catalogImage = await prisma.catalogImage.create({
    data: {
      objectKey: catalogObjectKey,
      mimeType: displayImg.mimeType,
      sha256: displayImg.sha256,
      width: displayImg.width,
      height: displayImg.height,
      sizeBytes: displayImg.bytes.byteLength,
      saveKey,
    },
    select: { id: true },
  });

  if (originalObjectKey && printOrig && objectKeyInFolder(originalObjectKey, CATALOG_ORIGINAL_FOLDER)) {
    await prisma.catalogImageVariant
      .create({
        data: {
          imageId: catalogImage.id,
          kind: "ORIGINAL",
          bucket: 0,
          objectKey: originalObjectKey,
          mimeType: "image/png",
          sha256: sha256Hex(printOrig.bytes),
          width: printOrig.width,
          height: printOrig.height,
          sizeBytes: printOrig.bytes.byteLength,
          lossless: true,
        },
      })
      .catch((error: unknown) => {
        console.error("[AdminWorks] original variant record failed:", errorSummary(error));
      });
  }

  const publicImagePath = catalogImagePath({
    id: catalogImage.id,
    mimeType: displayImg.mimeType,
    sha256: displayImg.sha256,
    width: displayImg.width,
    height: displayImg.height,
  });
  if (!publicImagePath) {
    await prisma.catalogImage.delete({ where: { id: catalogImage.id } }).catch(() => undefined);
    await cleanupCopies();
    return { ok: false, message: "Could not build catalog image path." };
  }

  const artStyle = await resolveLegacyArtStyle(fields.styleIds);

  // Create the Design + DesignVersion + conservative DesignPolicyVersion + LicenseOffer +
  // DesignProduct through saveCatalogDesign as a DRAFT (PAUSED/PRIVATE). Only markApproved's
  // atomic transaction may flip it to PUBLISHED/PUBLIC after winning the revision lock (W1-H1).
  const savedDesign = await saveCatalogDesign({
    designId: "",
    title: fields.title,
    description: fields.description ?? "",
    categoryId: category.id,
    imageKind: ARTWORK_IMAGE_KIND,
    images: publicImagePath,
    productIds: uniqueProductIds,
    published: false,
    slug: "",
    autoSlug: true,
    allowArtwork: true,
    adminId,
  });
  if (!savedDesign.ok) {
    await prisma.catalogImage.delete({ where: { id: catalogImage.id } }).catch(() => undefined);
    await cleanupCopies();
    return { ok: false, message: savedDesign.message };
  }
  const createdDesign = { id: savedDesign.designId, slug: savedDesign.slug };

  try {
    await prisma.$transaction(async (tx) => {
      // Assign ownership to the verified artist on this brand-new draft Design.
      await tx.design.update({
        where: { id: createdDesign.id },
        data: { creatorId: submission.creatorId },
      });

      await tx.catalogImage.update({
        where: { id: catalogImage.id },
        data: { designId: createdDesign.id },
      });

      await tx.designProvenance.create({
        data: {
          designId: createdDesign.id,
          artStyle,
          handMadeKind: DEFAULT_HAND_MADE_KIND,
          proofObjectKey: designProofKey,
          proofMimeType: proofMeta.mimeType,
          proofSha256: proofSha,
          proofUploadedAt: new Date(),
        },
      });

      if (fields.styleIds.length > 0) {
        await tx.designStyle.createMany({
          data: fields.styleIds.map((styleId) => ({ designId: createdDesign.id, styleId })),
          skipDuplicates: true,
        });
      }
      if (fields.specialtyIds.length > 0) {
        await tx.designSpecialty.createMany({
          data: fields.specialtyIds.map((specialtyId) => ({ designId: createdDesign.id, specialtyId })),
          skipDuplicates: true,
        });
      }
    });
  } catch (error: unknown) {
    await rollbackCreatedDesign(createdDesign.id).catch(() => undefined);
    await prisma.catalogImage.delete({ where: { id: catalogImage.id } }).catch(() => undefined);
    await cleanupCopies();
    throw error;
  }

  try {
    const db = uploadDb();
    await db.designUpload.create({
      data: {
        designId: createdDesign.id,
        imageId: catalogImage.id,
        rightsBy: adminId,
        rightsText: `${UPLOAD_RIGHTS_SENTENCE} (Artist declaration: ${submission.declarationVersion ?? "recorded"})`,
        offeredVariantIds,
        sizes: judgedChoices,
        sourceWidth: width,
        sourceHeight: height,
      },
    });
    await db.designUploadEvent.create({
      data: eventRow({
        designId: createdDesign.id,
        kind: "RIGHTS",
        adminId,
        imageId: catalogImage.id,
        rightsText: UPLOAD_RIGHTS_SENTENCE,
      }),
    });
  } catch {
    await rollbackCreatedDesign(createdDesign.id).catch(() => undefined);
    return { ok: false, message: "Could not record the uploaded artwork’s size eligibility (check migration 0017)." };
  }

  if (fields.titleVi || fields.descriptionVi) {
    await saveVietnameseChange("DESIGN", createdDesign.id, {
      ...(fields.titleVi ? { name: { text: fields.titleVi, english: fields.title } } : {}),
      ...(fields.descriptionVi ? { description: { text: fields.descriptionVi, english: fields.description } } : {}),
    }).catch(() => undefined);
  }

  await ensureCatalogImageVariants(catalogImage.id).catch(() => undefined);

  return { ok: true, designId: createdDesign.id, slug: createdDesign.slug, published: false };
}

/**
 * FK-safe rollback of a newly created draft Design (W1-H1): deletes child rows restricted by
 * PostgreSQL `ON DELETE RESTRICT` (`DesignProduct`, `LicenseOffer`, `DesignPolicyVersion`,
 * `DesignVersion`) plus non-cascaded side tables before deleting `Design`, then removes all
 * copied private storage objects.
 */
export async function rollbackCreatedDesign(designId: string): Promise<void> {
  const [images, provenance] = await Promise.all([
    prisma.catalogImage.findMany({
      where: { designId },
      include: { variants: { select: { objectKey: true } } },
    }),
    prisma.designProvenance.findUnique({ where: { designId }, select: { proofObjectKey: true } }).catch(() => null),
  ]);
  const imageIds = images.map((img) => img.id);

  try {
    await prisma.$transaction(async (tx) => {
      await tx.catalogTextVi.deleteMany({ where: { kind: "DESIGN", rowId: designId } }).catch(() => undefined);
      await tx.designUploadEvent.deleteMany({ where: { designId } }).catch(() => undefined);
      await tx.designUpload.deleteMany({ where: { designId } }).catch(() => undefined);
      await tx.designProvenance.deleteMany({ where: { designId } }).catch(() => undefined);
      await tx.designStyle.deleteMany({ where: { designId } }).catch(() => undefined);
      await tx.designSpecialty.deleteMany({ where: { designId } }).catch(() => undefined);
      if (imageIds.length > 0) {
        await tx.catalogImageVariant.deleteMany({ where: { imageId: { in: imageIds } } }).catch(() => undefined);
        await tx.catalogImage.deleteMany({ where: { id: { in: imageIds } } }).catch(() => undefined);
      }
      await tx.designProduct.deleteMany({ where: { designId } });
      await tx.licenseOffer.deleteMany({ where: { designId } });
      await tx.designPolicyVersion.deleteMany({ where: { designId } });
      await tx.designVersion.deleteMany({ where: { designId } });
      await tx.design.deleteMany({ where: { id: designId } });
    });
  } catch (error: unknown) {
    console.error("[AdminWorks] rollbackCreatedDesign failed:", errorSummary(error));
    throw error;
  }

  for (const img of images) {
    for (const v of img.variants) {
      if (objectKeyInFolder(v.objectKey, CATALOG_IMAGE_FOLDER) || objectKeyInFolder(v.objectKey, CATALOG_ORIGINAL_FOLDER)) {
        await privateFileStore.remove(v.objectKey).catch(() => undefined);
      }
    }
    if (objectKeyInFolder(img.objectKey, CATALOG_IMAGE_FOLDER)) {
      await privateFileStore.remove(img.objectKey).catch(() => undefined);
    }
  }
  if (provenance?.proofObjectKey && objectKeyInFolder(provenance.proofObjectKey, ARTIST_PROOF_FOLDER)) {
    await privateFileStore.remove(provenance.proofObjectKey).catch(() => undefined);
  }
}

export const workPublishPort: WorkPublishPort = {
  publishSubmission: publishApprovedWork,
  rollbackCreatedDesign,
};
