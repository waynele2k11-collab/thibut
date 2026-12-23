import "server-only";
/**
 * Server data loader for Wave 2 discovery attributes, multi-facet `/shop` filtering,
 * `/shop/style/[style]`, `/shop/wall-art`, `/shop/counter-display`, and deterministic
 * pixel-math color suggestions (migration 0027).
 *
 * Security & rights guarantee:
 *  - Every discovery read starts from `listShopDesigns(locale)`, which ALREADY enforces
 *    `status = "PUBLISHED"`, `visibility = "PUBLIC"`, visible categories, valid upload sizes,
 *    and visible artist bylines (`handMadeAgreedAt !== null`). Drafts, hidden designs, and
 *    unconfirmed/withdrawn artists can NEVER appear in search or filtered views.
 *  - Missing migration 0027 or 0023 degrades cleanly without throwing (shape inferred from
 *    stored catalog image dimensions; search folded live from current EN + VI text; styles
 *    loaded through tolerant `loadDesignChoicesForShop`).
 *  - ZERO AI calls anywhere in this module.
 */
import { cache } from "react";
import sharp from "sharp";
import prisma from "@/lib/prisma";
import type { Locale } from "@/i18n/locale";
import { loadDesignChoicesForShop } from "@/lib/artists/artListStore";
import { artListName } from "@/lib/artists/artLists";
import {
  artworkColorsOf,
  extractDominantArtworkColorsFromRgba,
  inferShapeFromDimensions,
  isArtworkShape,
  type ArtworkColorCode,
  type ArtworkShape,
} from "./artworkColors";
import { storedCatalogImage } from "./catalogImages";
import { inLocale, loadCategoryTree } from "./categoryTreeLoader";
import { listShopDesigns, type CatalogDesignSummary } from "./keepsakeCatalog";
import { localizedSizeName } from "./sizeNames";
import {
  matchesShopFormat,
  sizeSlugOf,
  type ShopFilterableDesign,
  type ShopFormatKind,
} from "./shopFilters";
import { buildNormalizedSearchText } from "./shopSearch";
import { ARTWORK_IMAGE_KIND, sizeIsOffered } from "./uploadedDesign";
import { loadOfferedSizes } from "./uploadedDesignRecords";
import { DESIGN_REFERENCE } from "./vietnameseReference";
import { localizedText } from "./vietnameseText";
import { loadVietnameseText } from "./vietnameseTextStore";

export type { ShopFormatKind };

const MISSING_TABLE_BACKOFF_MS = 60_000;
let designAttributeSkipUntil = 0;

export class DesignAttributeSchemaMissingError extends Error {
  constructor() {
    super("DesignAttribute model is not available in this database client");
    this.name = "DesignAttributeSchemaMissingError";
  }
}

export function isDesignAttributeSchemaMissing(error: unknown): boolean {
  if (error instanceof DesignAttributeSchemaMissingError) return true;
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : null;
  return code === "P2021" || code === "P2022";
}

export interface StoredDesignAttribute {
  designId: string;
  shape: ArtworkShape | null;
  artworkColors: ArtworkColorCode[];
  searchTextNormalized: string;
}

/**
 * Tolerantly reads DesignAttribute rows (migration 0027).
 * Holds back retries for 60s when migration 0027 is absent (audit W2-M4), and logs
 * unexpected database error names (never raw objects or PII).
 */
export async function loadDesignAttributes(designIds: readonly string[]): Promise<Map<string, StoredDesignAttribute>> {
  const out = new Map<string, StoredDesignAttribute>();
  if (designIds.length === 0) return out;
  if (Date.now() < designAttributeSkipUntil) return out;
  const client = prisma as unknown as {
    designAttribute?: {
      findMany: (args: unknown) => Promise<
        Array<{ designId: string; shape: string | null; artworkColors: string[]; searchTextNormalized: string }>
      >;
    };
  };
  if (!client.designAttribute) {
    designAttributeSkipUntil = Date.now() + MISSING_TABLE_BACKOFF_MS;
    return out;
  }
  try {
    const rows = await client.designAttribute.findMany({
      where: { designId: { in: [...designIds] } },
      select: { designId: true, shape: true, artworkColors: true, searchTextNormalized: true },
    });
    for (const row of rows) {
      out.set(row.designId, {
        designId: row.designId,
        shape: isArtworkShape(row.shape) ? row.shape : null,
        artworkColors: artworkColorsOf(row.artworkColors),
        searchTextNormalized: row.searchTextNormalized ?? "",
      });
    }
  } catch (error: unknown) {
    if (isDesignAttributeSchemaMissing(error)) {
      designAttributeSkipUntil = Date.now() + MISSING_TABLE_BACKOFF_MS;
      return out;
    }
    console.error("[design-attributes] read failed:", error instanceof Error ? error.name : "UnknownError");
  }
  return out;
}

/**
 * Deterministic pixel-math color suggestion from image bytes (zero AI).
 * Downsamples to 64×64 RGBA via sharp and classifies pixels into curated editorial buckets.
 */
export async function suggestArtworkColorsFromImageBytes(bytes: Uint8Array): Promise<ArtworkColorCode[]> {
  try {
    const { data, info } = await sharp(Buffer.from(bytes), { limitInputPixels: 4096 * 4096, failOn: "error" })
      .resize({ width: 64, height: 64, fit: "inside", withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const rgba = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    return extractDominantArtworkColorsFromRgba(rgba, info.width, info.height);
  } catch {
    return [];
  }
}

async function buildShopDiscoveryCatalog(
  locale: Locale,
  designs: readonly CatalogDesignSummary[]
): Promise<ShopFilterableDesign[]> {
  if (designs.length === 0) return [];
  const ids = designs.map((d) => d.id);
  const uploadedIds = designs.filter((d) => d.imageKind === ARTWORK_IMAGE_KIND).map((d) => d.id);

  // Uses tolerant side-table readers (`loadDesignChoicesForShop`, `loadDesignAttributes`,
  // `loadVietnameseText`, `loadOfferedSizes`) so missing migrations 0011/0017/0023/0027 never
  // crash public discovery pages (audit W2-M2, W2-M4).
  const [attributes, designMeta, viTexts, designChoices, offeredSizes, englishTree] = await Promise.all([
    loadDesignAttributes(ids),
    prisma.design.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        title: true,
        description: true,
        category: { select: { slug: true, parent: { select: { slug: true, name: true } } } },
        products: {
          where: { active: true },
          select: {
            catalogProduct: {
              select: {
                slug: true,
                status: true,
                variants: { where: { active: true }, select: { id: true, size: true } },
              },
            },
          },
        },
      },
    }),
    loadVietnameseText("DESIGN", ids).catch(() => new Map()),
    loadDesignChoicesForShop(ids),
    uploadedIds.length > 0 ? loadOfferedSizes(uploadedIds) : Promise.resolve(new Map<string, string[]>()),
    loadCategoryTree(),
  ]);

  const localizedTree = await inLocale(englishTree, locale);
  const divisionNameBySlug = new Map<string, string>(localizedTree.divisions.map((div) => [div.slug, div.name]));
  const metaById = new Map(designMeta.map((m) => [m.id, m]));

  return designs.map((design) => {
    const meta = metaById.get(design.id);
    const attr = attributes.get(design.id);
    const storedVi = viTexts.get(design.id);
    const divisionSlug = meta?.category?.parent?.slug ?? null;
    const divisionName = divisionSlug
      ? (divisionNameBySlug.get(divisionSlug) ?? meta?.category?.parent?.name ?? null)
      : null;
    const categorySlug = meta?.category?.slug ?? null;

    // Visible non-hidden styles only (via tolerant loadDesignChoicesForShop).
    const styleEntries = designChoices.get(design.id)?.styles ?? [];
    const styleSlugs = styleEntries.map((s) => ({ slug: s.slug, label: artListName(locale, s) }));

    // Shape: prefer confirmed DesignAttribute.shape, else infer from stored catalog image dimensions.
    const storedDims = storedCatalogImage(design.imageUrl);
    const shape = attr?.shape ?? (storedDims ? inferShapeFromDimensions(storedDims.width, storedDims.height) : null);

    // Sizes: only purchasable ACTIVE product variants, respecting loadOfferedSizes for ARTWORK (audit W2-M2).
    const offeredForDesign = offeredSizes.get(design.id) ?? null;
    const sizeMap = new Map<string, string>();
    const productSlugs: string[] = [];
    for (const dp of meta?.products ?? []) {
      if (dp.catalogProduct.slug) productSlugs.push(dp.catalogProduct.slug);
      if (dp.catalogProduct.status !== "ACTIVE") continue;
      for (const v of dp.catalogProduct.variants) {
        if (!v.size) continue;
        if (!sizeIsOffered(design.imageKind, offeredForDesign, v.id)) continue;
        const slug = sizeSlugOf(v.size);
        if (slug && !sizeMap.has(slug)) sizeMap.set(slug, localizedSizeName(v.size, locale));
      }
    }
    const sizes = [...sizeMap.entries()].map(([slug, label]) => ({ slug, label }));

    // Current Vietnamese text (never stale CatalogTextVi; includes DESIGN_REFERENCE on English /shop — audit W2-M5).
    const currentVi = meta
      ? localizedText(
          "vi",
          { name: meta.title, description: meta.description },
          storedVi,
          DESIGN_REFERENCE.get(design.slug)
        )
      : null;

    // Bilingual diacritic-folded search text.
    const searchText = buildNormalizedSearchText([
      attr?.searchTextNormalized,
      meta?.title,
      meta?.description,
      design.title,
      design.description,
      currentVi?.name,
      currentVi?.description,
      design.categoryName,
      divisionName,
      design.artist?.name,
      ...styleEntries.flatMap((s) => [s.nameEn, s.nameVi, s.slug]),
    ]);

    return {
      design,
      divisionSlug,
      divisionName,
      categorySlug,
      productSlugs,
      styleSlugs,
      artistSlug: design.artist?.slug ?? null,
      artistLabel: design.artist?.name ?? null,
      shape,
      colors: attr?.artworkColors ?? [],
      sizes,
      searchText,
    };
  });
}

const loadCachedShopDiscoveryCatalog = cache(async (locale: Locale): Promise<ShopFilterableDesign[]> => {
  const designs = await listShopDesigns(locale);
  return buildShopDiscoveryCatalog(locale, designs);
});

/**
 * Loads all published, rights-valid, visible shop designs enriched with discovery facets.
 * Per-request memoized via React `cache()` when `preloadedDesigns` is omitted (audit W2-L4).
 */
export async function loadShopDiscoveryCatalog(
  locale: Locale,
  preloadedDesigns?: readonly CatalogDesignSummary[]
): Promise<ShopFilterableDesign[]> {
  if (preloadedDesigns) return buildShopDiscoveryCatalog(locale, preloadedDesigns);
  return loadCachedShopDiscoveryCatalog(locale);
}

/** Published designs for `/shop/wall-art` or `/shop/counter-display` landing pages. */
export async function loadShopFormatDesigns(
  format: ShopFormatKind,
  locale: Locale,
  preloadedDesigns?: readonly CatalogDesignSummary[]
): Promise<ShopFilterableDesign[]> {
  const catalog = await loadShopDiscoveryCatalog(locale, preloadedDesigns);
  return catalog.filter((item) => matchesShopFormat(format, item));
}

/** Distinct visible style slugs that currently have at least one published visible design (for sitemap). */
export async function loadActiveShopStyleSlugs(
  preloadedDesigns?: readonly CatalogDesignSummary[]
): Promise<string[]> {
  const catalog = await loadShopDiscoveryCatalog("en", preloadedDesigns).catch(() => []);
  return [...new Set(catalog.flatMap((item) => item.styleSlugs.map((s) => s.slug)))].sort();
}
