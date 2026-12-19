/**
 * Seeds the Business Requirements v1.0 keepsake catalog: divisions, subcategories,
 * the in-house keepsake products with size variants, and the first catalog designs.
 *
 * Safe to re-run: existing rows are matched by slug / sku and administrator edits
 * to prices, status and multiplier are never overwritten.
 *
 *   npm run db:seed:keepsakes
 */
import { PrismaClient } from "@prisma/client";
import {
  CUSTOM_KEEPSAKE_PRODUCT_SLUG,
  CUSTOM_KEEPSAKE_VARIANT_SKU,
  DEFAULT_DOUBLE_SIDED_MULTIPLIER_BPS,
  DIVISIONS,
  PLATFORM_CREATOR_SLUG,
  PLATFORM_CREATOR_USER_EMAIL,
  RESIN_KEEPSAKE_PRODUCT_SLUG,
  RESIN_TABLETOP_PRODUCT_SLUG,
  categorySlug,
} from "../src/lib/catalog/divisions";
import {
  SEED_INSTALLED_ACTION,
  referenceSeedDecision,
} from "../src/lib/catalog/referenceSeed";
import { STANDARD_KEEPSAKE_SIZES } from "../src/lib/catalog/sizeLabel";
import { type MaterialFinish } from "../src/lib/catalog/materialFinish";
import {
  PRODUCT_REWORDINGS,
  shouldRewordEnglish,
  shouldRewordVietnamese,
} from "../src/lib/catalog/productRewording";
import { fillCatalogVietnamese } from "../src/lib/catalog/vietnameseFill";
import { vietnameseFailure } from "../src/lib/catalog/vietnameseText";
import { vietnameseFillDb } from "./vietnamese-fill-db";

const prisma = new PrismaClient();

// BRD §09 marks these prices illustrative. Outside production they seed as ACTIVE so the
// storefront can be exercised; in production they seed as DRAFT until an administrator
// publishes them after manufacturing validation (BRD §15 governance).
const INITIAL_PRODUCT_STATUS =
  process.env.NODE_ENV === "production" ? "DRAFT" : "ACTIVE";

const SIZE_PRICES_MINOR: Record<string, bigint> = {
  small: 4900n,
  medium: 9900n,
  large: 14900n,
  "extra-large": 24900n,
};

// Names and real dimensions come from the shop's one list of standard sizes.
const SIZE_VARIANTS = STANDARD_KEEPSAKE_SIZES.map((standard) => ({
  key: standard.key,
  size: standard.name,
  baseRetailMinor: SIZE_PRICES_MINOR[standard.key],
  widthMm: standard.widthMm,
  heightMm: standard.heightMm,
}));

/**
 * The dimension columns (migration 0009), named by hand so this script type-checks against a
 * database client generated before that migration.
 */
interface VariantDimensionsDb {
  catalogVariant: {
    updateMany(args: {
      where: { sku: string; widthMm: null; heightMm: null };
      data: { widthMm: number; heightMm: number };
    }): Promise<{ count: number }>;
  };
}

// `material` is how the design is made (src/lib/catalog/materialFinish.ts), where that is
// evident from the design: the brush-calligraphy blessings are engraved acrylic, the pieces
// that carry a photo or a QR code are UV-printed acrylic. The first two designs have none:
// their pages say the material and finish are confirmed before making.
const DESIGNS = [
  {
    slug: "wedding-tram-nam-hanh-phuc",
    title: "Trăm Năm Hạnh Phúc — Wedding Blessing",
    description:
      "A wedding couple in red áo dài with a blessing verse, apricot blossom, lotus and a double-happiness seal. The second image shows a matching reverse-side composition for double-sided pieces.",
    division: "personal",
    subcategory: "wedding-engagement",
    images: ["/keepsakes/wedding-blessing.webp", "/keepsakes/wedding-reverse.webp"],
  },
  {
    slug: "parents-nghia-me-cong-cha",
    title: "Nghĩa Mẹ · Công Cha — Parents Tribute",
    description:
      "Matching mother and father portraits with the folk verse honouring a mother's devotion and a father's labour, framed in orchid and blossom. Sold per piece; the image shows two.",
    division: "personal",
    subcategory: "parents-family",
    images: ["/keepsakes/parents-pair.webp"],
  },
  // Added on 16 December 2026: Buy Now calligraphy blessings (the founder's concept pictures).
  {
    slug: "tan-gia-dai-cat-blessing",
    material: "ACRYLIC_ENGRAVED",
    title: "Tân Gia Đại Cát — New Home Blessing",
    description:
      "The four-word blessing Tân Gia Đại Cát, great fortune in your new home, in brush calligraphy with a small lotus beneath. A housewarming gift that needs no photo. The picture is a concept image: the gold finish and the lit base are shown for illustration, and we confirm the finish with you before your piece is made.",
    division: "living",
    subcategory: "poetry-calligraphy",
    images: ["/keepsakes/tan-gia-dai-cat-gold.webp"],
  },
  {
    slug: "khai-truong-tan-phat-blessing",
    material: "ACRYLIC_ENGRAVED",
    title: "Khai Trương Tấn Phát — Grand Opening Blessing",
    description:
      "Khai Trương Tấn Phát, a wish for a prosperous opening, in brush calligraphy with a small lotus beneath. A gift for a new shop, salon or office. The picture is a concept image: the gold finish and the lit base are shown for illustration, and we confirm the finish with you before your piece is made.",
    division: "business",
    subcategory: "grand-opening",
    images: ["/keepsakes/khai-truong-tan-phat-gold.webp"],
  },
  {
    slug: "khai-truong-hong-phat-horse",
    material: "ACRYLIC_ENGRAVED",
    title: "Khai Trương Hồng Phát — Galloping Horse",
    description:
      "Khai Trương Hồng Phát, a wish for a flourishing opening, in brush calligraphy beside a galloping horse, the traditional sign of swift success, with a small lotus beneath. A gift for a new shop, salon or office. The picture is a concept image: the gold finish and the lit base are shown for illustration, and we confirm the finish with you before your piece is made.",
    division: "business",
    subcategory: "grand-opening",
    images: ["/keepsakes/khai-truong-hong-phat-horse-gold.webp"],
  },
  {
    slug: "phuc-loc-tho-blessing",
    material: "ACRYLIC_ENGRAVED",
    title: "Phúc Lộc Thọ — Blessing, Prosperity, Longevity",
    description:
      "Phúc Lộc Thọ, the three traditional wishes of blessing, prosperity and long life, in expressive brush calligraphy with a small lotus beneath. The picture is a concept image: the gold finish and the lit base are shown for illustration, and we confirm the finish with you before your piece is made.",
    division: "living",
    subcategory: "feng-shui",
    images: ["/keepsakes/phuc-loc-tho-gold.webp"],
  },
  {
    // Added on 15 December 2026 (Bàn Thờ group). A Personalized sample: the customer's own
    // photo goes in, so it must never be sold as shown. See seedPersonalizedDesign below.
    slug: "di-anh-memorial-portrait",
    material: "ACRYLIC_UV_PRINT",
    title: "Memorial Portrait — Clear Keepsake",
    description:
      "A memorial portrait made from your family's own photo, with the name and dates added if you wish. The portrait in the picture is an example. The altar, flowers, candles and incense burner are shown for illustration and are not included.",
    division: "living",
    subcategory: "memorial-portraits",
    images: ["/keepsakes/altar-memorial-portrait.webp"],
    personalized: true,
  },
  {
    // Added on 16 December 2026. Personalized samples, like the memorial portrait above.
    slug: "mother-child-photo-keepsake",
    material: "ACRYLIC_UV_PRINT",
    title: "Mother & Child — Photo Keepsake",
    description:
      "A keepsake made from your own photo of a mother and child, with a name, date or short message added if you wish. The photo in the picture is an example; yours takes its place. The lit base and the glowing background are shown for illustration.",
    division: "personal",
    subcategory: "parents-family",
    images: ["/keepsakes/mother-daughter-photo-keepsake.webp"],
    personalized: true,
  },
  {
    // Added on 16 December 2026. Personalized samples, like the memorial portrait above.
    slug: "family-photo-keepsake",
    material: "ACRYLIC_UV_PRINT",
    title: "Family Portrait — Photo Keepsake",
    description:
      "A keepsake made from your own family photo, with names, a date or a short message added if you wish. The photo in the picture is an example; yours takes its place. The lit base and the glowing background are shown for illustration.",
    division: "personal",
    subcategory: "parents-family",
    images: ["/keepsakes/family-photo-keepsake.webp"],
    personalized: true,
  },
  {
    // Added on 16 December 2026: a Personalized sample for salons (name and QR code are the customer's).
    slug: "salon-qr-counter-sign",
    material: "ACRYLIC_UV_PRINT",
    title: "Salon Counter Sign with QR Code",
    description:
      "A counter sign made for your salon: your name, your own picture or colours, and a QR code that opens your booking page, service menu, reviews or payment link. The name, photo and QR code in the picture are examples, and that code does not open anything. We test your code before your piece is made. The lit base is shown for illustration.",
    division: "business",
    subcategory: "business-signage",
    images: ["/keepsakes/salon-qr-counter-sign.webp"],
    personalized: true,
  },
] as const;

/**
 * A Personalized seeded design is created together with its template row, switched on, in
 * one transaction, so there is no moment at which the shop would sell it as shown. The
 * template has no project file and no sizes yet: until the founder adds them (admin,
 * Catalog, Designs, the design's template) its page shows the design as made to order (a
 * starting price, the sizes and a request button), and the cart and checkout refuse it.
 * Only on first create: a design that already exists is left as the administrator has it.
 * Answers false when the template table is not there (migration 0010 not applied); the
 * design is then not created at all.
 */
interface SeedTemplateTx {
  designTemplate: {
    create(args: { data: { designId: string; sides: string; active: boolean } }): Promise<unknown>;
  };
}

async function seedPersonalizedDesign(data: {
  creatorId: string;
  slug: string;
  title: string;
  description: string;
  categoryId: string | null;
  images: readonly string[];
}): Promise<boolean> {
  if (await prisma.design.findUnique({ where: { slug: data.slug }, select: { id: true } })) return true;
  try {
    await prisma.$transaction(async (tx) => {
      const design = await tx.design.create({
        data: {
          creatorId: data.creatorId,
          slug: data.slug,
          title: data.title,
          description: data.description,
          status: "PUBLISHED",
          visibility: "PUBLIC",
          categoryId: data.categoryId,
          imageKind: "CONCEPT_RENDER",
          catalogImageUrls: [...data.images],
          publishedAt: new Date(),
        },
      });
      await (tx as unknown as SeedTemplateTx).designTemplate.create({
        data: { designId: design.id, sides: "single", active: true },
      });
    });
    return true;
  } catch (error: unknown) {
    const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : null;
    const missing = error instanceof TypeError || code === "P2021" || code === "P2022";
    if (!missing) throw error;
    console.log(`Seed: ${data.slug} was not created: the template tables are missing (apply migration 0010, then run the seed again).`);
    return false;
  }
}

/**
 * Categories are managed in the admin (Catalog, Categories), so this step only fills
 * what is missing and never overwrites or resurrects anything:
 *  - a division row is created when absent;
 *  - the reference subcategories of a division are installed once per database. A
 *    CategoryChange marker row records it (see referenceSeed.ts), so a category the
 *    administrator deleted stays deleted and a division emptied on purpose stays empty;
 *  - a description is filled only where it was never set (null). A description the
 *    administrator cleared is stored as "" and is left alone.
 */
interface SeedCategoryDb {
  category: {
    updateMany(args: {
      where: { slug: string; description: null };
      data: { description: string };
    }): Promise<{ count: number }>;
  };
  categoryChange: {
    count(args: { where: { action: string; categorySlug: string } }): Promise<number>;
    create(args: {
      data: { categoryId: string; categorySlug: string; action: string; detail: string };
    }): Promise<unknown>;
  };
  categorySlugRedirect: {
    findUnique(args: {
      where: { fromSlug: string };
      select: { categoryId: true };
    }): Promise<{ categoryId: string } | null>;
  };
}

const seedDb = prisma as unknown as SeedCategoryDb;

async function seedCategories() {
  for (const [divisionIndex, division] of DIVISIONS.entries()) {
    const root = await prisma.category.upsert({
      where: { slug: division.slug },
      update: {},
      create: {
        slug: division.slug,
        name: division.name,
        sortOrder: divisionIndex,
        active: true,
      },
    });
    await seedDb.category.updateMany({
      where: { slug: division.slug, description: null },
      data: { description: division.tagline },
    });
    const decision = referenceSeedDecision({
      markerExists:
        (await seedDb.categoryChange.count({
          where: { action: SEED_INSTALLED_ACTION, categorySlug: division.slug },
        })) > 0,
      childCount: await prisma.category.count({ where: { parentId: root.id } }),
    });
    if (decision === "skip") continue;
    if (decision === "install") {
      for (const [subIndex, sub] of division.subcategories.entries()) {
        // Created with its description, so nothing has to be filled in afterwards. A slug
        // already in use elsewhere (a category moved here from another address) is skipped.
        await prisma.category.createMany({
          data: [
            {
              slug: categorySlug(division.slug, sub.slug),
              name: sub.name,
              parentId: root.id,
              sortOrder: subIndex,
              active: true,
              description: sub.inputs,
            } as never,
          ],
          skipDuplicates: true,
        });
      }
    }
    await seedDb.categoryChange.create({
      data: {
        categoryId: root.id,
        categorySlug: division.slug,
        action: SEED_INSTALLED_ACTION,
        detail:
          decision === "install"
            ? "Reference categories installed by the seed."
            : "Categories were already present; the seed installed nothing.",
      },
    });
  }
}

/**
 * Finds the category a seeded design belongs to. The administrator may have changed
 * its address or deleted it, so this looks at the current slug, then at the redirect
 * left by an address change, and answers null instead of throwing.
 */
async function findSeedCategoryId(slug: string): Promise<string | null> {
  const current = await prisma.category.findUnique({ where: { slug }, select: { id: true } });
  if (current) return current.id;
  const moved = await seedDb.categorySlugRedirect.findUnique({
    where: { fromSlug: slug },
    select: { categoryId: true },
  });
  return moved?.categoryId ?? null;
}

async function seedProducts() {
  const keepsake = await prisma.catalogProduct.upsert({
    where: { slug: RESIN_KEEPSAKE_PRODUCT_SLUG },
    update: {},
    create: {
      slug: RESIN_KEEPSAKE_PRODUCT_SLUG,
      name: "Clear Keepsake — Rectangle",
      category: "keepsake",
      description:
        "A clear block that carries the artwork, in resin or acrylic depending on the design. Made to order.",
      status: INITIAL_PRODUCT_STATUS,
      fulfillmentMode: "IN_HOUSE",
      sidePricing: "MULTIPLIER",
      doubleSidedMultiplierBps: DEFAULT_DOUBLE_SIDED_MULTIPLIER_BPS,
    },
  });

  for (const variant of SIZE_VARIANTS) {
    const sku = `${RESIN_KEEPSAKE_PRODUCT_SLUG}-${variant.key}`;
    await prisma.catalogVariant.upsert({
      where: { sku },
      update: {},
      create: {
        productId: keepsake.id,
        sku,
        size: variant.size,
        baseRetailMinor: variant.baseRetailMinor,
        active: true,
      },
    });
    // Real dimensions are filled only while both are still empty, so a size an
    // administrator has measured and saved is never overwritten by a re-run.
    await (prisma as unknown as VariantDimensionsDb).catalogVariant.updateMany({
      where: { sku, widthMm: null, heightMm: null },
      data: { widthMm: variant.widthMm, heightMm: variant.heightMm },
    });
  }

  // BRD §16: tabletops stay quotation-only until structurally validated.
  await prisma.catalogProduct.upsert({
    where: { slug: RESIN_TABLETOP_PRODUCT_SLUG },
    update: {},
    create: {
      slug: RESIN_TABLETOP_PRODUCT_SLUG,
      name: "Tabletop",
      category: "tabletop",
      description: "Custom dimensions by quotation.",
      status: "QUOTE_ONLY",
      fulfillmentMode: "IN_HOUSE",
      sidePricing: "MULTIPLIER",
      doubleSidedMultiplierBps: DEFAULT_DOUBLE_SIDED_MULTIPLIER_BPS,
    },
  });

  // Custom orders (docs/CUSTOM_ORDER_PLAN.md, section 10): the product a custom-size order
  // item points at. It has no catalog designs, so it is never listed and cannot be added to a
  // cart. Its price is zero here because the amount charged comes from the accepted quote.
  const customKeepsake = await prisma.catalogProduct.upsert({
    where: { slug: CUSTOM_KEEPSAKE_PRODUCT_SLUG },
    update: {},
    create: {
      slug: CUSTOM_KEEPSAKE_PRODUCT_SLUG,
      name: "Custom Keepsake",
      category: "keepsake",
      description: "Made to a customer's own size and design. Priced by quotation.",
      status: INITIAL_PRODUCT_STATUS,
      fulfillmentMode: "IN_HOUSE",
      sidePricing: "MULTIPLIER",
      doubleSidedMultiplierBps: DEFAULT_DOUBLE_SIDED_MULTIPLIER_BPS,
    },
  });
  await prisma.catalogVariant.upsert({
    where: { sku: CUSTOM_KEEPSAKE_VARIANT_SKU },
    update: {},
    create: {
      productId: customKeepsake.id,
      sku: CUSTOM_KEEPSAKE_VARIANT_SKU,
      size: "Custom size",
      baseRetailMinor: 0n,
      active: true,
    },
  });

  return keepsake;
}

/**
 * Custom order settings: one row (id 1). Created with the defaults the migration declares
 * (deposits on at 10%, one free photo swap, 3 x 3 in to 8 x 10 in, three references, a
 * reminder at day 7 and closing at day 14). An existing row is left exactly as the admin set it.
 */
async function seedCustomOrderSettings() {
  // Typed by hand so this script does not depend on a freshly generated database client.
  const settings = (
    prisma as unknown as {
      customOrderSettings: {
        upsert(args: {
          where: { id: number };
          update: Record<string, never>;
          create: { id: number };
        }): Promise<unknown>;
      };
    }
  ).customOrderSettings;
  await settings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
}

async function ensurePlatformCreator() {
  const existing = await prisma.creatorProfile.findUnique({
    where: { slug: PLATFORM_CREATOR_SLUG },
  });
  if (existing) return existing;

  const user = await prisma.user.upsert({
    where: { email: PLATFORM_CREATOR_USER_EMAIL },
    update: {},
    create: {
      email: PLATFORM_CREATOR_USER_EMAIL,
      name: "Thi Bút Studio",
      status: "ACTIVE",
    },
  });
  return prisma.creatorProfile.create({
    data: {
      userId: user.id,
      slug: PLATFORM_CREATOR_SLUG,
      displayName: "Thi Bút Studio",
      status: "ACTIVE",
    },
  });
}

/**
 * The stored Vietnamese text of a product (table CatalogTextVi, migration 0011), named by
 * hand so this script type-checks against a database client generated before that migration.
 */
interface ProductTextDb {
  catalogTextVi: {
    findUnique(args: {
      where: { kind_rowId: { kind: "PRODUCT"; rowId: string } };
      select: { name: true; nameFor: true; description: true; descriptionFor: true };
    }): Promise<{ name: string | null; nameFor: string | null; description: string | null; descriptionFor: string | null } | null>;
    update(args: {
      where: { kind_rowId: { kind: "PRODUCT"; rowId: string } };
      data: { name?: string; nameFor?: string; description?: string; descriptionFor?: string };
    }): Promise<unknown>;
  };
}

/**
 * The seeded products used to be named as resin. A piece is now made in resin or in acrylic,
 * depending on the design (17 December 2026), so the names and the description a customer
 * reads are reworded: src/lib/catalog/productRewording.ts. Only a text that still reads
 * exactly as the seed first wrote it is replaced, with its stored Vietnamese when that is
 * still the reviewed wording, untouched. Anything changed by hand is left alone, and a
 * second run changes nothing. Addresses, SKUs and prices are never touched.
 */
async function rewordSeededProducts() {
  let english = 0;
  let vietnamese = 0;
  for (const rewording of PRODUCT_REWORDINGS) {
    const product = await prisma.catalogProduct.findUnique({
      where: { slug: rewording.slug },
      select: { id: true, name: true, description: true },
    });
    if (!product) continue;
    const current = rewording.field === "name" ? product.name : product.description;
    if (shouldRewordEnglish(current, rewording)) {
      await prisma.catalogProduct.update({
        where: { id: product.id },
        data: rewording.field === "name" ? { name: rewording.to.english } : { description: rewording.to.english },
      });
      english += 1;
    }
    try {
      const text = (prisma as unknown as ProductTextDb).catalogTextVi;
      const where = { kind_rowId: { kind: "PRODUCT" as const, rowId: product.id } };
      const stored = await text.findUnique({
        where,
        select: { name: true, nameFor: true, description: true, descriptionFor: true },
      });
      const field =
        rewording.field === "name"
          ? { text: stored?.name, writtenFor: stored?.nameFor }
          : { text: stored?.description, writtenFor: stored?.descriptionFor };
      if (stored && shouldRewordVietnamese(field, rewording)) {
        await text.update({
          where,
          data:
            rewording.field === "name"
              ? { name: rewording.to.vietnamese, nameFor: rewording.to.english }
              : { description: rewording.to.vietnamese, descriptionFor: rewording.to.english },
        });
        vietnamese += 1;
      }
    } catch (error: unknown) {
      const failure = vietnameseFailure(error);
      if (!failure.missing) throw error;
      // No CatalogTextVi table yet (migration 0011): the built-in wording is shown instead.
    }
  }
  if (english + vietnamese > 0) {
    console.log(`Product wording updated: ${english} English, ${vietnamese} Vietnamese (the products are no longer named as resin).`);
  }
}

/**
 * The DesignMaterial table (migration 0020), named by hand so this script type-checks against
 * a database client generated before that migration.
 */
interface DesignMaterialDb {
  designMaterial?: {
    findUnique(args: { where: { designId: string }; select: { designId: true } }): Promise<{ designId: string } | null>;
    create(args: { data: { designId: string; materialFinish: MaterialFinish } }): Promise<unknown>;
  };
}

/**
 * How each seeded design is made, where the list above says. Set only while the design has
 * no material and finish at all: a choice made in admin is never replaced.
 */
async function seedDesignMaterials() {
  let set = 0;
  try {
    const table = (prisma as unknown as DesignMaterialDb).designMaterial;
    if (!table) throw new TypeError("designMaterial is not available");
    for (const config of DESIGNS) {
      if (!("material" in config)) continue;
      const design = await prisma.design.findUnique({ where: { slug: config.slug }, select: { id: true } });
      if (!design) continue;
      if (await table.findUnique({ where: { designId: design.id }, select: { designId: true } })) continue;
      await table.create({ data: { designId: design.id, materialFinish: config.material } });
      set += 1;
    }
  } catch (error: unknown) {
    const failure = vietnameseFailure(error);
    if (!failure.missing) throw error;
    console.log(
      "Seed: material and finish were not stored: migration 0020 is not applied (or run `npx prisma generate`). Apply it, then run the seed again."
    );
    return;
  }
  console.log(`Material and finish: set on ${set} designs that had none.`);
}

async function seedDesigns(keepsakeProductId: string, creatorId: string) {
  for (const config of DESIGNS) {
    // Null when the administrator deleted the category: the design is then seeded
    // without one (it keeps its own page and can be assigned in admin).
    const categoryId = await findSeedCategoryId(
      categorySlug(config.division, config.subcategory),
    );
    if (!categoryId) {
      console.log(`Seed: category for ${config.slug} no longer exists; seeding it uncategorised.`);
    }

    if ("personalized" in config && config.personalized) {
      const ready = await seedPersonalizedDesign({
        creatorId,
        slug: config.slug,
        title: config.title,
        description: config.description,
        categoryId,
        images: config.images,
      });
      if (!ready) continue;
    }

    const design = await prisma.design.upsert({
      where: { slug: config.slug },
      update: {},
      create: {
        creatorId,
        slug: config.slug,
        title: config.title,
        description: config.description,
        status: "PUBLISHED",
        visibility: "PUBLIC",
        categoryId,
        imageKind: "CONCEPT_RENDER",
        catalogImageUrls: [...config.images],
        publishedAt: new Date(),
      },
    });

    await prisma.designVersion.upsert({
      where: {
        designId_versionNumber: { designId: design.id, versionNumber: 1 },
      },
      update: {},
      create: { designId: design.id, versionNumber: 1 },
    });

    // Buy Now sells catalog artwork unchanged, so every personalization permission is off.
    await prisma.designPolicyVersion.upsert({
      where: {
        designId_versionNumber: { designId: design.id, versionNumber: 1 },
      },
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

    // Platform-owned artwork: a zero-price licence so the listed price is the whole price.
    const licence = await prisma.licenseOffer.findFirst({
      where: { designId: design.id, type: "PERSONAL_PRODUCT" },
    });
    if (!licence) {
      await prisma.licenseOffer.create({
        data: {
          designId: design.id,
          type: "PERSONAL_PRODUCT",
          priceMinor: 0n,
          currency: "USD",
          active: true,
        },
      });
    }

    await prisma.designProduct.upsert({
      where: {
        designId_catalogProductId: {
          designId: design.id,
          catalogProductId: keepsakeProductId,
        },
      },
      update: {},
      create: {
        designId: design.id,
        catalogProductId: keepsakeProductId,
        active: true,
        defaultPlacement: "front",
      },
    });
  }
}

async function main() {
  await seedCategories();
  const keepsake = await seedProducts();
  await rewordSeededProducts();
  const creator = await ensurePlatformCreator();
  await seedDesigns(keepsake.id, creator.id);
  await seedDesignMaterials();
  await seedCustomOrderSettings();
  // Vietnamese names and descriptions for the rows above (table CatalogTextVi, migration
  // 0011). Fills empty fields only, never replaces a stored text, and is skipped with one
  // line when that table is not there yet: the shop then shows the same wording built in.
  try {
    const filled = await fillCatalogVietnamese(vietnameseFillDb(prisma), { apply: true });
    console.log(`Vietnamese catalog text: ${filled.length} rows filled or brought up to date.`);
  } catch (error: unknown) {
    const failure = vietnameseFailure(error);
    console.log(
      failure.missing
        ? "Vietnamese catalog text was not stored: migration 0011 is not applied. Run scripts/fill-vietnamese-text.ts after it."
        : `Vietnamese catalog text was not stored (error code ${failure.code}). Run scripts/fill-vietnamese-text.ts later.`
    );
  }
  console.log(
    `Keepsake catalog seeded: ${DIVISIONS.length} divisions, ${SIZE_VARIANTS.length} size variants, ${DESIGNS.length} designs (product status on first create: ${INITIAL_PRODUCT_STATUS}).`
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
