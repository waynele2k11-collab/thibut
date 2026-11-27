import "server-only";
/**
 * Creates or updates a catalog design (artwork shown in a storefront division). One authority
 * for the rules, used by the catalog admin form and by "Save as sample" in the Admin Studio.
 * Callers have already checked that the user is an administrator.
 */
import { z } from "zod";
import { isValidSlug, parseCatalogImagePaths, slugify } from "@/lib/catalog/adminInput";
import { PLATFORM_CREATOR_SLUG, isDivisionSlug } from "@/lib/catalog/divisions";
import prisma from "@/lib/prisma";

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
  const imageKind = z.enum(["CONCEPT_RENDER", "PRODUCT_PHOTO"]).safeParse(input.imageKind);
  const images = parseCatalogImagePaths(input.images);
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
  if (designId && (!existing || existing.creatorId !== creator.id)) {
    return refuse("Design not found.");
  }

  let slug = existing?.slug ?? slugify(input.slug || title);
  if (!isValidSlug(slug)) return refuse("Enter a valid URL name.");
  if (!existing) {
    const clash = await prisma.design.findUnique({ where: { slug } });
    if (clash) slug = `${slug}-${Date.now().toString(36)}`.slice(0, 80);
  }

  const saved = await prisma.$transaction(async (tx) => {
    const data = {
      title,
      description: description || null,
      categoryId: category.id,
      imageKind: imageKind.data,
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

  return { ok: true, designId: saved.id, slug: saved.slug, title, published };
}
