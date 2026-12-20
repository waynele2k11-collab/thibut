import { cache } from "react";
import { ARTWORK_IMAGE_KIND, sizeIsOffered, uploadedDesignIsShown, type ShopSizeNote } from "@/lib/catalog/uploadedDesign";
import { loadOfferedSizes, loadShopUploads } from "@/lib/catalog/uploadedDesignRecords";
import prisma from "@/lib/prisma";
import { formatMinor } from "@/lib/money";
import { resolveSideSurchargeMinor } from "@/lib/pricing/quote";
import { type DivisionSlug, isDivisionSlug } from "./divisions";
import { LISTED_CATEGORY_WHERE, categoryIsListed } from "./listedDesigns";
import type { Locale } from "@/i18n/locale";
import { dimensionsText, sizeLabel } from "./sizeLabel";
import { localizedSizeName } from "./sizeNames";
import { lowestPriceLabel } from "./startingPrice";
import { loadVariantDimensions } from "./variantDimensions";
import { CATEGORY_REFERENCE, DESIGN_REFERENCE, PRODUCT_REFERENCE } from "./vietnameseReference";
import {
  localizedName,
  localizedText,
  type StoredVietnamese,
  type VietnameseTextKind,
} from "./vietnameseText";
import { loadVietnameseText } from "./vietnameseTextStore";
import { artistName, type DesignByline } from "@/lib/artists/artist";
import { artListName } from "@/lib/artists/artLists";
import { loadDesignBylines } from "@/lib/artists/artistStore";

/**
 * Read model for the made-to-order storefront (BRD v1.0 Milestone 1).
 * Everything returned is plain, serialisable data: BigInt prices are pre-formatted to
 * display strings on the server so pages and client components never do money arithmetic.
 *
 * Every reader takes the page's language (English when left out). The queries themselves are
 * the same in both languages; on a Vietnamese page the names and descriptions are then
 * replaced by their Vietnamese wording where there is one (vietnameseText.ts), read apart
 * from the main query so that a database without migration 0011 still shows every page.
 */

const NO_TEXT: ReadonlyMap<string, StoredVietnamese> = new Map();

function storedVietnamese(
  locale: Locale,
  kind: VietnameseTextKind,
  ids: ReadonlyArray<string | null | undefined>
): Promise<ReadonlyMap<string, StoredVietnamese>> {
  return locale === "vi" ? loadVietnameseText(kind, ids) : Promise.resolve(NO_TEXT);
}

/** "ARTWORK": the picture is the uploaded artwork itself (uploadedDesign.ts). */
export type ImageKind = "CONCEPT_RENDER" | "PRODUCT_PHOTO" | "ARTWORK";

export interface CatalogSizeOption {
  variantId: string;
  /** The size's name: "Small". */
  size: string;
  /** Its real size, "4 × 4 in (10 × 10 cm)", or null while none is stored. */
  dimensions: string | null;
  /** Name and real size together: "Small · 4 × 4 in (10 × 10 cm)", or just the name. */
  label: string;
  singleLabel: string;
  doubleLabel: string;
  /**
   * Only on a design made from an uploaded image, and only when the artwork's shape differs
   * from this size: "trimmed" (it fills the piece and its edges are cut) or "margin" (the
   * whole artwork, with a margin around it).
   */
  fitNote?: ShopSizeNote | null;
}

export interface CatalogProductOption {
  productId: string;
  name: string;
  description: string | null;
  /** "ACTIVE" products can be bought now; "QUOTE_ONLY" products are quoted by email. */
  status: "ACTIVE" | "QUOTE_ONLY";
  sizes: CatalogSizeOption[];
  /**
   * The lowest single-sided price among `sizes`, "$49.00", or null when no size has a price
   * (src/lib/catalog/startingPrice.ts). For the "From …" line of a made-to-order design.
   */
  fromLabel: string | null;
}

export interface CatalogDesignSummary {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  imageUrl: string;
  imageKind: ImageKind;
  categoryName: string | null;
  fromLabel: string | null;
  /**
   * Who made the design, when it belongs to an artist the shop shows (step 2a-2 of
   * docs/PHASE2_PLAN.md). Null for the shop's own designs and for a hidden artist's.
   */
  artist: CatalogDesignArtist | null;
}

/** The artist line of a card or a design page: the name is in the page's language. */
export interface CatalogDesignArtist {
  id: string;
  slug: string;
  name: string;
  /** True when the design is recorded as hand-made artwork: the mark is shown. */
  handMade: boolean;
  /** The work's styles and specialties, named in the page's language (migration 0023). */
  styles: string[];
  specialties: string[];
}

function toDesignArtist(locale: Locale, byline: DesignByline | undefined): CatalogDesignArtist | null {
  if (!byline) return null;
  return {
    id: byline.artist.id,
    slug: byline.artist.slug,
    name: artistName(locale, byline.artist),
    handMade: byline.handMadeKind !== null,
    styles: byline.styles.map((value) => artListName(locale, value)),
    specialties: byline.specialties.map((value) => artListName(locale, value)),
  };
}

export interface CatalogDesignDetail extends CatalogDesignSummary {
  /** The title as stored, in English, whatever the page's language (for the studio's own use). */
  englishTitle: string;
  imageUrls: string[];
  division: { slug: DivisionSlug; name: string } | null;
  category: { slug: string; name: string } | null;
  products: CatalogProductOption[];
}

export interface CatalogCategory {
  id: string;
  /** URL segment within the division, e.g. "wedding-engagement". */
  slug: string;
  name: string;
  designCount: number;
}

export interface CatalogDivision {
  slug: DivisionSlug;
  name: string;
  categories: CatalogCategory[];
}

const PUBLIC_DESIGN_WHERE = {
  status: "PUBLISHED" as const,
  visibility: "PUBLIC" as const,
  catalogImageUrls: { isEmpty: false },
};

const DESIGN_SUMMARY_INCLUDE = {
  // Named columns only, all older than category management (migration 0008).
  category: { select: { id: true, slug: true, name: true } },
  products: {
    where: { active: true },
    select: {
      catalogProduct: {
        select: {
          status: true,
          variants: {
            where: { active: true },
            select: { id: true, baseRetailMinor: true },
          },
        },
      },
    },
  },
} as const;

/**
 * Variant columns the storefront reads, named one by one (all older than migration 0009).
 * The real dimensions are read separately and tolerantly (variantDimensions.ts).
 */
const VARIANT_SELECT = { id: true, size: true, active: true, baseRetailMinor: true } as const;

/** 16000 -> "1.6×", 20000 -> "2×". Integer arithmetic only. */
export function formatMultiplierBps(bps: number): string {
  const whole = Math.trunc(bps / 10000);
  const fraction = String(bps % 10000).padStart(4, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}×` : `${whole}×`;
}

function toImageKind(value: string): ImageKind {
  if (value === ARTWORK_IMAGE_KIND) return "ARTWORK";
  return value === "PRODUCT_PHOTO" ? "PRODUCT_PHOTO" : "CONCEPT_RENDER";
}

function subSlug(division: string, categorySlug: string): string {
  return categorySlug.startsWith(`${division}-`)
    ? categorySlug.slice(division.length + 1)
    : categorySlug;
}

type SummaryRow = {
  id: string;
  creatorId: string;
  slug: string;
  title: string;
  description: string | null;
  imageKind: string;
  catalogImageUrls: string[];
  category: { id: string; slug: string; name: string } | null;
  products: {
    catalogProduct: {
      status: string;
      variants: { id: string; baseRetailMinor: bigint }[];
    };
  }[];
};

interface SummaryText {
  locale: Locale;
  designs: ReadonlyMap<string, StoredVietnamese>;
  categories: ReadonlyMap<string, StoredVietnamese>;
  /** By design id, for uploaded designs only: the sizes each can be bought in. */
  offered: ReadonlyMap<string, readonly string[]>;
  /** By design id, for designs of a shown artist only. Read apart, tolerantly (migration 0021). */
  bylines: ReadonlyMap<string, DesignByline>;
}

async function summaryText(locale: Locale, rows: readonly SummaryRow[]): Promise<SummaryText> {
  // Read only when the list holds an uploaded design; every other design is not limited.
  const uploaded = rows.filter((row) => row.imageKind === ARTWORK_IMAGE_KIND).map((row) => row.id);
  const [designs, categories, offered, bylines] = await Promise.all([
    storedVietnamese(locale, "DESIGN", rows.map((row) => row.id)),
    storedVietnamese(locale, "CATEGORY", rows.map((row) => row.category?.id)),
    uploaded.length > 0 ? loadOfferedSizes(uploaded) : Promise.resolve(new Map<string, string[]>()),
    loadDesignBylines(rows.map((row) => ({ id: row.id, creatorId: row.creatorId }))),
  ]);
  return { locale, designs, categories, offered, bylines };
}

function toSummary(row: SummaryRow, text: SummaryText): CatalogDesignSummary {
  const design = localizedText(
    text.locale,
    { name: row.title, description: row.description },
    text.designs.get(row.id),
    DESIGN_REFERENCE.get(row.slug)
  );
  const categoryName = row.category
    ? localizedName(
        text.locale,
        row.category.name,
        text.categories.get(row.category.id),
        CATEGORY_REFERENCE.get(row.category.slug)
      )
    : null;
  const prices = row.products
    .filter((link) => link.catalogProduct.status === "ACTIVE")
    .flatMap((link) => link.catalogProduct.variants)
    // An uploaded design is priced from the sizes it can really be bought in.
    .filter((v) => sizeIsOffered(row.imageKind, text.offered.get(row.id) ?? null, v.id))
    .map((v) => v.baseRetailMinor);
  const lowest = prices.reduce<bigint | null>(
    (min, price) => (min === null || price < min ? price : min),
    null
  );
  return {
    id: row.id,
    slug: row.slug,
    title: design.name,
    description: design.description,
    imageUrl: row.catalogImageUrls[0],
    imageKind: toImageKind(row.imageKind),
    categoryName,
    fromLabel: lowest === null ? null : formatMinor(lowest),
    artist: toDesignArtist(text.locale, text.bylines.get(row.id)),
  };
}

export async function getCatalogDivision(
  divisionSlug: string,
  locale: Locale = "en"
): Promise<CatalogDivision | null> {
  return divisionOnce(divisionSlug, locale);
}

// One read per request and language: a page and its generateMetadata ask for the same
// division, and the second answer comes from the first (React cache; no cross-request cache).
const divisionOnce = cache(readCatalogDivision);

async function readCatalogDivision(
  divisionSlug: string,
  locale: Locale
): Promise<CatalogDivision | null> {
  if (!isDivisionSlug(divisionSlug)) return null;
  // Named columns only, all of them older than category management (migration 0008), so
  // this page does not depend on whether that migration has been applied yet.
  const root = await prisma.category.findUnique({
    where: { slug: divisionSlug },
    select: {
      id: true,
      name: true,
      active: true,
      parentId: true,
      children: {
        where: { active: true },
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          slug: true,
          name: true,
          _count: { select: { designs: { where: PUBLIC_DESIGN_WHERE } } },
        },
      },
    },
  });
  if (!root || !root.active || root.parentId !== null) return null;
  const stored = await storedVietnamese(locale, "CATEGORY", [
    root.id,
    ...root.children.map((child) => child.id),
  ]);
  const nameOf = (row: { id: string; slug: string; name: string }) =>
    localizedName(locale, row.name, stored.get(row.id), CATEGORY_REFERENCE.get(row.slug));
  return {
    slug: divisionSlug,
    name: nameOf({ id: root.id, slug: divisionSlug, name: root.name }),
    categories: root.children.map((child) => ({
      id: child.id,
      slug: subSlug(divisionSlug, child.slug),
      name: nameOf(child),
      designCount: child._count.designs,
    })),
  };
}

export async function listDivisionDesigns(
  divisionSlug: string,
  categorySubSlug?: string,
  locale: Locale = "en"
): Promise<CatalogDesignSummary[]> {
  if (!isDivisionSlug(divisionSlug)) return [];
  const rows = await prisma.design.findMany({
    where: {
      ...PUBLIC_DESIGN_WHERE,
      // Listed only while both the category and its collection are shown.
      category: {
        active: true,
        parent: { slug: divisionSlug, active: true },
        ...(categorySubSlug ? { slug: `${divisionSlug}-${categorySubSlug}` } : {}),
      },
    },
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    include: DESIGN_SUMMARY_INCLUDE,
  });
  const text = await summaryText(locale, rows);
  return shownSummaries(rows, text);
}

/**
 * The cards of a list. A design made from an uploaded image is left out while it has no
 * size switched on: there is nothing to buy, so it is treated as not published.
 */
function shownSummaries(rows: readonly SummaryRow[], text: SummaryText): CatalogDesignSummary[] {
  return rows
    .map((row) => ({ row, summary: toSummary(row, text) }))
    .filter(({ row, summary }) => uploadedDesignIsShown(row.imageKind, summary.fromLabel === null ? 0 : 1))
    .map(({ summary }) => summary);
}

export async function listFeaturedDesigns(
  limit = 6,
  locale: Locale = "en"
): Promise<CatalogDesignSummary[]> {
  const rows = await prisma.design.findMany({
    // A design in a hidden category or collection is not featured (see listedDesigns.ts).
    where: { ...PUBLIC_DESIGN_WHERE, ...LISTED_CATEGORY_WHERE },
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    take: limit,
    include: DESIGN_SUMMARY_INCLUDE,
  });
  const text = await summaryText(locale, rows);
  return shownSummaries(rows, text);
}

/**
 * The designs of one artist a shopper can open, newest first: the same rule as the shop's
 * own list, for one owner. Used by the artist's profile and by "More from this artist".
 */
export async function listArtistDesigns(
  artistId: string,
  locale: Locale = "en",
  limit = SHOP_LIST_LIMIT
): Promise<CatalogDesignSummary[]> {
  const rows = await prisma.design.findMany({
    where: { ...PUBLIC_DESIGN_WHERE, ...LISTED_CATEGORY_WHERE, creatorId: artistId },
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    take: limit,
    include: DESIGN_SUMMARY_INCLUDE,
  });
  const text = await summaryText(locale, rows);
  return shownSummaries(rows, text);
}

/** The most designs the shop's "all designs" page lists; filters and paging come later. */
export const SHOP_LIST_LIMIT = 200;

/**
 * Every design a shopper can open from a list, newest first: published, public, in a shown
 * category of a shown collection, and (for an uploaded design) with a size to buy. The same
 * rule as the home page's featured designs, without the short limit. Used by /shop and by
 * the sitemap, so a hidden design is in neither.
 */
export async function listShopDesigns(
  locale: Locale = "en",
  limit = SHOP_LIST_LIMIT
): Promise<CatalogDesignSummary[]> {
  return listFeaturedDesigns(limit, locale);
}

export async function getCatalogDesign(
  slug: string,
  locale: Locale = "en"
): Promise<CatalogDesignDetail | null> {
  return designOnce(slug, locale);
}

// One read per request and language, shared by the page and its generateMetadata.
const designOnce = cache(readCatalogDesign);

async function readCatalogDesign(
  slug: string,
  locale: Locale
): Promise<CatalogDesignDetail | null> {
  const row = await prisma.design.findFirst({
    where: { slug, ...PUBLIC_DESIGN_WHERE },
    include: {
      // Named columns only (all older than migration 0008).
      category: {
        select: {
          id: true,
          slug: true,
          name: true,
          active: true,
          parent: { select: { id: true, slug: true, name: true, active: true } },
        },
      },
      products: {
        where: { active: true },
        include: {
          catalogProduct: {
            include: {
              variants: {
                where: { active: true },
                orderBy: { baseRetailMinor: "asc" },
                select: VARIANT_SELECT,
              },
            },
          },
        },
      },
    },
  });
  if (!row) return null;

  // An uploaded design shows only the sizes switched on for it, and says beside a size when
  // the artwork is trimmed or has a margin there. With no record it has no size.
  const shopUpload = row.imageKind === ARTWORK_IMAGE_KIND ? ((await loadShopUploads([row.id])).get(row.id) ?? null) : null;
  const offeredSizes = row.imageKind === ARTWORK_IMAGE_KIND ? (shopUpload?.offered ?? []) : null;
  const [dimensions, designText, categoryText, productText] = await Promise.all([
    loadVariantDimensions(
      row.products.flatMap((link) => link.catalogProduct.variants.map((variant) => variant.id))
    ),
    storedVietnamese(locale, "DESIGN", [row.id]),
    storedVietnamese(locale, "CATEGORY", [row.category?.id, row.category?.parent?.id]),
    storedVietnamese(locale, "PRODUCT", row.products.map((link) => link.catalogProduct.id)),
  ]);
  const categoryName = (category: { id: string; slug: string; name: string }) =>
    localizedName(
      locale,
      category.name,
      categoryText.get(category.id),
      CATEGORY_REFERENCE.get(category.slug)
    );
  const products: CatalogProductOption[] = [];
  for (const link of row.products) {
    const product = link.catalogProduct;
    if (product.status !== "ACTIVE" && product.status !== "QUOTE_ONLY") continue;
    const sizes: CatalogSizeOption[] =
      product.status === "ACTIVE"
        ? product.variants
            .filter((variant) => sizeIsOffered(row.imageKind, offeredSizes, variant.id))
            .map((variant) => {
            const quoteVariant = {
              id: variant.id,
              active: variant.active,
              baseRetailMinor: variant.baseRetailMinor,
              product,
            };
            const single = variant.baseRetailMinor;
            const double =
              single +
              resolveSideSurchargeMinor(quoteVariant, "both", single);
            const name = localizedSizeName(variant.size ?? "One size", locale);
            return {
              variantId: variant.id,
              size: name,
              dimensions: dimensionsText(dimensions.get(variant.id)),
              label: sizeLabel(name, dimensions.get(variant.id)),
              singleLabel: formatMinor(single),
              doubleLabel: formatMinor(double),
              fitNote: shopUpload?.notes.get(variant.id) ?? null,
            };
          })
        : [];
    if (product.status === "ACTIVE" && sizes.length === 0) continue;
    const shownIds = new Set(sizes.map((size) => size.variantId));
    products.push({
      productId: product.id,
      ...localizedText(
        locale,
        { name: product.name, description: product.description },
        productText.get(product.id),
        PRODUCT_REFERENCE.get(product.slug)
      ),
      status: product.status,
      sizes,
      // From the sizes shown above only, so the line never names a price the page does not list.
      fromLabel: lowestPriceLabel(
        product.variants.filter((variant) => shownIds.has(variant.id)).map((variant) => variant.baseRetailMinor)
      ),
    });
  }

  // An uploaded design with no size to buy is treated as not published: its page is "not
  // found", never a page that offers a quote. (A published one always has a size on; this
  // covers a record that is missing or cannot be read, and a product that lost its sizes.)
  const sizesToBuy = products.reduce((count, product) => count + (product.status === "ACTIVE" ? product.sizes.length : 0), 0);
  if (!uploadedDesignIsShown(row.imageKind, sizesToBuy)) return null;

  // The design's own page stays open while its category or collection is hidden, and it can
  // still be bought. It then names no category and its back link goes to the home page, so
  // nothing on the page leads to an address that is "not found".
  const listed = categoryIsListed(row.category);
  const parent = listed ? (row.category?.parent ?? null) : null;
  const division =
    parent && isDivisionSlug(parent.slug)
      ? { slug: parent.slug, name: categoryName(parent) }
      : null;
  const design = localizedText(
    locale,
    { name: row.title, description: row.description },
    designText.get(row.id),
    DESIGN_REFERENCE.get(row.slug)
  );
  const ownCategoryName = listed && row.category ? categoryName(row.category) : null;

  const firstActive = products.find((p) => p.status === "ACTIVE");
  // Who made it, when the owner is an artist the shop shows (read apart, tolerantly).
  const byline = (await loadDesignBylines([{ id: row.id, creatorId: row.creatorId }])).get(row.id);
  return {
    id: row.id,
    slug: row.slug,
    title: design.name,
    englishTitle: row.title,
    artist: toDesignArtist(locale, byline),
    description: design.description,
    imageUrl: row.catalogImageUrls[0],
    imageUrls: row.catalogImageUrls,
    imageKind: toImageKind(row.imageKind),
    categoryName: ownCategoryName,
    fromLabel: firstActive?.sizes[0]?.singleLabel ?? null,
    division,
    category:
      listed && row.category && division && ownCategoryName
        ? { slug: subSlug(division.slug, row.category.slug), name: ownCategoryName }
        : null,
    products,
  };
}

/** Price table for the default keepsake product, shown on the Custom Design page. */
export async function getKeepsakePriceTable(
  productSlug: string,
  locale: Locale = "en"
): Promise<{ multiplierLabel: string; sizes: CatalogSizeOption[] } | null> {
  const product = await prisma.catalogProduct.findUnique({
    where: { slug: productSlug },
    include: {
      variants: {
        where: { active: true },
        orderBy: { baseRetailMinor: "asc" },
        select: VARIANT_SELECT,
      },
    },
  });
  if (!product || product.status !== "ACTIVE" || product.variants.length === 0) {
    return null;
  }
  const dimensions = await loadVariantDimensions(product.variants.map((variant) => variant.id));
  const bps = product.doubleSidedMultiplierBps ?? 10000;
  return {
    multiplierLabel: formatMultiplierBps(bps),
    sizes: product.variants.map((variant) => {
      const single = variant.baseRetailMinor;
      const double =
        single +
        resolveSideSurchargeMinor(
          { id: variant.id, active: true, baseRetailMinor: single, product },
          "both",
          single
        );
      const name = localizedSizeName(variant.size ?? "One size", locale);
      return {
        variantId: variant.id,
        size: name,
        dimensions: dimensionsText(dimensions.get(variant.id)),
        label: sizeLabel(name, dimensions.get(variant.id)),
        singleLabel: formatMinor(single),
        doubleLabel: formatMinor(double),
      };
    }),
  };
}
