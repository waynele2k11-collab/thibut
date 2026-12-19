import "server-only";
/**
 * Creates or updates a catalog design (artwork shown in a storefront division). One authority
 * for the rules, used by the catalog admin form and by "Save as sample" in the Admin Studio.
 * Callers have already checked that the user is an administrator.
 */
import crypto from "node:crypto";
import { z } from "zod";
import { isValidSlug, parseCatalogImagePaths, slugify } from "@/lib/catalog/adminInput";
import { CUSTOM_KEEPSAKE_PRODUCT_SLUG, PLATFORM_CREATOR_SLUG, isDivisionSlug } from "@/lib/catalog/divisions";
import { PUBLISH_FACTS_UNREADABLE, artistPublishRefusal } from "@/lib/artists/artist";
import { isManagedArtist, loadPublishFacts } from "@/lib/artists/artistStore";
import { SAMPLE_SLUG_ATTEMPTS, sampleSlugBase, sampleSlugCandidate } from "@/lib/catalog/sampleSlug";
import prisma from "@/lib/prisma";
import { HIDDEN_DESIGN_DATA } from "@/lib/catalog/buyNow";
import { ARTWORK_IMAGE_KIND } from "@/lib/catalog/uploadedDesign";
import { planUploadedRejudge, type RejudgePlan } from "@/lib/catalog/uploadedDesignRecords";

const Uuid = z.string().uuid();

export interface SaveCatalogDesignInput {
  /** Empty for a new design. */
  designId: string;
  title: string;
  description: string;
  categoryId: unknown;
  imageKind: unknown;
  /** Site paths, one per line. */
  images: string;
  productIds: string[];
  published: boolean;
  /** Optional URL name for a new design; made from the title when empty. */
  slug: string;
  /**
   * Admin Studio samples only: the URL name is always made on the server from the title, a
   * clash gets a short random suffix, and the caller is never asked for a URL name. The
   * catalog form does not set this and behaves as before.
   */
  autoSlug?: boolean;
  /**
   * "New Buy Now design from an image" only: the design's kind may be ARTWORK (its picture is
   * the uploaded artwork). The catalog form cannot create that kind or move a design to it.
   */
  allowArtwork?: boolean;
  /** Who saved, for the history row when an uploaded design's sizes are checked again. */
  adminId?: string;
}

/** True for the database's "this value must be unique" error on a design's URL name. */
function isSlugClash(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const record = error as { code?: unknown; meta?: { target?: unknown } };
  if (record.code !== "P2002") return false;
  const target = record.meta?.target;
  if (target === undefined) return true;
  return Array.isArray(target) ? target.includes("slug") : String(target).includes("slug");
}

/**
 * Checked before a sample's image is stored, so a save that cannot succeed uploads nothing:
 * every chosen product is made in-house, switched on and not the per-order custom keepsake,
 * and the platform creator exists.
 */
export async function checkSampleDesignInputs(productIds: readonly string[]): Promise<
  { ok: true } | { ok: false; message: string }
> {
  const ids = z.array(Uuid).max(20).safeParse([...productIds]);
  if (!ids.success) return { ok: false, message: "Choose valid products." };
  if (ids.data.length > 0) {
    const products = await prisma.catalogProduct.findMany({
      where: {
        id: { in: ids.data },
        fulfillmentMode: "IN_HOUSE",
        status: "ACTIVE",
        slug: { not: CUSTOM_KEEPSAKE_PRODUCT_SLUG },
      },
      select: { id: true },
    });
    if (products.length !== new Set(ids.data).size) {
      return { ok: false, message: "One of the selected products is not available. Reload the page and choose again." };
    }
  }
  const creator = await prisma.creatorProfile.findUnique({
    where: { slug: PLATFORM_CREATOR_SLUG },
    select: { id: true },
  });
  if (!creator) return { ok: false, message: "Platform creator missing. Run the keepsake seed first." };
  return { ok: true };
}

export type SaveCatalogDesignResult =
  | { ok: true; designId: string; slug: string; title: string; published: boolean }
  | { ok: false; message: string };

function refuse(message: string): SaveCatalogDesignResult {
  return { ok: false, message };
}

export async function saveCatalogDesign(input: SaveCatalogDesignInput): Promise<SaveCatalogDesignResult> {
  const designId = input.designId ? Uuid.safeParse(input.designId) : null;
  const title = input.title.trim();
  const description = input.description.trim();
  const categoryId = Uuid.safeParse(input.categoryId);
  const imageKind = z.enum(["CONCEPT_RENDER", "PRODUCT_PHOTO", ARTWORK_IMAGE_KIND]).safeParse(input.imageKind);
  let images = parseCatalogImagePaths(input.images);
  const productIds = z.array(Uuid).max(20).safeParse(input.productIds);
  const published = input.published;

  if (designId && !designId.success) return refuse("Invalid design.");
  if (title.length < 3 || title.length > 140) {
    return refuse("Title must be 3 to 140 characters.");
  }
  if (description.length > 1000) {
    return refuse("Description must be 1,000 characters or fewer.");
  }
  if (!categoryId.success || !imageKind.success || !productIds.success) {
    return refuse("Choose a category, an image type and valid products.");
  }
  if (!images) {
    return refuse("List 1 to 8 image paths, one per line, such as /keepsakes/name.webp.");
  }
  if (published && productIds.data.length === 0) {
    return refuse("A published design needs at least one product.");
  }

  const category = await prisma.category.findUnique({
    where: { id: categoryId.data },
    include: { parent: true },
  });
  if (!category?.parent || !isDivisionSlug(category.parent.slug)) {
    return refuse("Choose a subcategory inside Personal, Business or Living.");
  }
  const products = await prisma.catalogProduct.findMany({
    where: { id: { in: productIds.data }, fulfillmentMode: "IN_HOUSE" },
    select: { id: true },
  });
  if (products.length !== productIds.data.length) {
    return refuse("One of the selected products is not available.");
  }

  const creator = await prisma.creatorProfile.findUnique({
    where: { slug: PLATFORM_CREATOR_SLUG },
  });
  if (!creator) {
    return refuse("Platform creator missing. Run the keepsake seed first.");
  }

  const existing = designId
    ? await prisma.design.findUnique({ where: { id: designId.data } })
    : null;
  // The catalog manages the shop's own designs and the designs of the artists added in
  // admin, Artists (migration 0021); any other creator's design is "not found" here.
  if (designId && (!existing || (existing.creatorId !== creator.id && !(await isManagedArtist(existing.creatorId))))) {
    return refuse("Design not found.");
  }
  // An artist's design is published only with the artist's hand-made confirmation, an art
  // style and a private proof picture (src/lib/artists/artist.ts). The shop's own designs
  // need none of this and read nothing. When the artist records cannot be read, the design
  // is not published.
  if (published && existing && existing.creatorId !== creator.id) {
    const read = await loadPublishFacts(existing.id, existing.creatorId, creator.id);
    const refusal = read.ok ? artistPublishRefusal(read.facts) : PUBLISH_FACTS_UNREADABLE;
    if (refusal) return refuse(refusal);
  }

  // An uploaded design (kind ARTWORK) is sold only in the sizes judged for its own picture.
  // So its kind and its pictures cannot be changed from the catalog form (only "Replace
  // image" changes the picture) and no other design can be turned into one. Its sizes are
  // checked again for the products chosen in this save (a product may have been changed),
  // and it is published only when that judgement leaves at least one size switched on.
  const wasArtwork = existing?.imageKind === ARTWORK_IMAGE_KIND;
  let kind: string = imageKind.data;
  let rejudge: RejudgePlan | null = null;
  if (wasArtwork) {
    kind = ARTWORK_IMAGE_KIND;
    images = existing.catalogImageUrls;
    rejudge = await planUploadedRejudge(existing.id, productIds.data);
    if (published && (!rejudge.ok || rejudge.onCount === 0)) {
      return refuse(
        rejudge.ok
          ? "This uploaded design has no size switched on for the chosen product. Save it unpublished, switch on at least one size under “Uploaded artwork: sizes”, then publish it."
          : "The sizes of this uploaded design could not be checked, so it cannot be published. Open it and use “Replace image”, or try again."
      );
    }
  } else if (kind === ARTWORK_IMAGE_KIND && !(input.allowArtwork === true && !existing)) {
    return refuse("Choose an image type.");
  }

  const autoSlug = input.autoSlug === true && !existing;
  let slug = autoSlug ? sampleSlugBase(title) : (existing?.slug ?? slugify(input.slug || title));
  if (!autoSlug) {
    if (!isValidSlug(slug)) return refuse("Enter a valid URL name.");
    if (!existing) {
      const clash = await prisma.design.findUnique({ where: { slug } });
      if (clash) slug = `${slug}-${Date.now().toString(36)}`.slice(0, 80);
    }
  }

  const write = (slug: string) => prisma.$transaction(async (tx) => {
    const data = {
      title,
      description: description || null,
      categoryId: category.id,
      imageKind: kind,
      catalogImageUrls: images,
      status: published ? ("PUBLISHED" as const) : ("PAUSED" as const),
      visibility: published ? ("PUBLIC" as const) : ("PRIVATE" as const),
    };
    const design = existing
      ? await tx.design.update({
          where: { id: existing.id },
          data: {
            ...data,
            publishedAt: published ? (existing.publishedAt ?? new Date()) : existing.publishedAt,
          },
        })
      : await tx.design.create({
          data: {
            ...data,
            creatorId: creator.id,
            slug,
            publishedAt: published ? new Date() : null,
          },
        });

    await tx.designVersion.upsert({
      where: { designId_versionNumber: { designId: design.id, versionNumber: 1 } },
      update: {},
      create: { designId: design.id, versionNumber: 1 },
    });
    await tx.designPolicyVersion.upsert({
      where: { designId_versionNumber: { designId: design.id, versionNumber: 1 } },
      update: {},
      create: {
        designId: design.id,
        versionNumber: 1,
        allowName: false,
        allowQuote: false,
        allowTranslation: false,
        allowCalligraphy: false,
        allowBackgroundRemoval: false,
      },
    });
    const licence = await tx.licenseOffer.findFirst({
      where: { designId: design.id, type: "PERSONAL_PRODUCT" },
    });
    if (!licence) {
      await tx.licenseOffer.create({
        data: {
          designId: design.id,
          type: "PERSONAL_PRODUCT",
          priceMinor: 0n,
          currency: "USD",
          active: true,
        },
      });
    }

    // Product compatibility: activate the chosen links, deactivate the rest.
    await tx.designProduct.updateMany({
      where: { designId: design.id, catalogProductId: { notIn: productIds.data } },
      data: { active: false },
    });
    for (const catalogProductId of productIds.data) {
      await tx.designProduct.upsert({
        where: {
          designId_catalogProductId: { designId: design.id, catalogProductId },
        },
        update: { active: true },
        create: {
          designId: design.id,
          catalogProductId,
          active: true,
          defaultPlacement: "front",
        },
      });
    }
    return design;
  });

  if (!autoSlug) {
    const saved = await write(slug);
    // The judgement made above is stored once the design itself is. If this fails the page
    // shows the sizes as out of date ("Check sizes again"), and the shop sells only sizes
    // that are both in the stored judgement and on the design's product.
    if (rejudge?.ok && rejudge.changed) {
      await rejudge.save(input.adminId ?? "catalog-form").catch((error: unknown) => {
        console.error("[UploadedDesign] sizes not re-checked after a save:", error instanceof Error ? error.name : "UnknownError");
      });
    }
    return { ok: true, designId: saved.id, slug: saved.slug, title, published };
  }

  // Studio samples: try the plain name, then the name with a fresh random suffix. A name taken
  // between the look-up and the write shows up as a unique error and simply gets the next try.
  const base = slug;
  for (let attempt = 0; attempt < SAMPLE_SLUG_ATTEMPTS; attempt++) {
    const candidate = sampleSlugCandidate(base, attempt, crypto.randomBytes(4).toString("hex"));
    const taken = await prisma.design.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (taken) continue;
    try {
      const saved = await write(candidate);
      return { ok: true, designId: saved.id, slug: saved.slug, title, published };
    } catch (error: unknown) {
      if (!isSlugClash(error)) throw error;
    }
  }
  return refuse("The sample could not be given a web address. Change the title a little and save again.");
}

/**
 * Shows or hides one design, changing nothing else about it (the Buy Now tab's "Publish" and
 * "Hide", and "Publish now" at the end of an upload).
 *
 * Publishing goes through `saveCatalogDesign` with the design's own stored values, so every
 * rule of a save holds: an uploaded design is published only with at least one size switched
 * on, and a published design needs a category and a product.
 *
 * Hiding checks nothing (review L1). It writes the two fields a hidden design has and leaves
 * the rest alone, so a design can always be taken out of the shop, whatever else is wrong
 * with it (a category that was deleted, a product that is no longer sold). Hiding deletes
 * nothing: the design, its files, its sizes and its orders stay.
 */
export async function setCatalogDesignPublished(input: {
  designId: string;
  published: boolean;
  adminId: string;
}): Promise<SaveCatalogDesignResult> {
  const id = Uuid.safeParse(input.designId);
  if (!id.success) return refuse("Design not found.");
  const design = await prisma.design.findUnique({
    where: { id: id.data },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      categoryId: true,
      imageKind: true,
      catalogImageUrls: true,
      products: { where: { active: true }, select: { catalogProductId: true } },
    },
  });
  if (!design) return refuse("Design not found.");
  if (!input.published) {
    await prisma.design.update({ where: { id: design.id }, data: HIDDEN_DESIGN_DATA });
    return { ok: true, designId: design.id, slug: design.slug, title: design.title, published: false };
  }
  return saveCatalogDesign({
    designId: design.id,
    title: design.title,
    description: design.description ?? "",
    categoryId: design.categoryId,
    imageKind: design.imageKind,
    images: design.catalogImageUrls.join("\n"),
    productIds: design.products.map((link) => link.catalogProductId),
    published: true,
    slug: "",
    adminId: input.adminId,
  });
}
