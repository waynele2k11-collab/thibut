/**
 * Multi-facet shop filtering, canonical URL builder, and hide-under-2-options rule
 * (Wave 2 / Step 2a-3 of docs/PHASE2_PLAN.md and TB-MIGRATION-PLAN-2026-12).
 * Pure: no database, no framework.
 */
import type { Locale } from "@/i18n/locale";
import type { CatalogDesignSummary } from "./keepsakeCatalog";
import {
  artworkColorLabel,
  artworkShapeLabel,
  isArtworkColorCode,
  isArtworkShape,
  type ArtworkColorCode,
  type ArtworkShape,
} from "./artworkColors";
import { foldVietnameseSearchText, matchesSearchQuery, sanitiseSearchQuery } from "./shopSearch";

const SLUG_TOKEN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SIZE_TOKEN = /^[a-z0-9-]+$/;

export interface ShopFilterState {
  q?: string;
  collection?: string;
  style?: string;
  artist?: string;
  shape?: ArtworkShape;
  color?: ArtworkColorCode;
  size?: string;
}

export interface ShopFacetOption {
  value: string;
  label: string;
  count: number;
}

export interface ShopFilterableDesign {
  design: CatalogDesignSummary;
  divisionSlug: string | null;
  divisionName: string | null;
  categorySlug: string | null;
  productSlugs?: readonly string[];
  styleSlugs: Array<{ slug: string; label: string }>;
  artistSlug: string | null;
  artistLabel: string | null;
  shape: ArtworkShape | null;
  colors: ArtworkColorCode[];
  sizes: Array<{ slug: string; label: string }>;
  /** Pre-folded EN + VI search text (title, description, artist, styles, category). */
  searchText: string;
}

export type ShopFormatKind = "wall-art" | "counter-display";

const WALL_ART_SUBCATEGORIES = new Set([
  "wall-art",
  "feng-shui",
  "nature-landscape",
  "botanical",
  "poetry-calligraphy",
  "abstract-seasonal",
  "commercial-interiors",
  "faith-blessings",
  "memorial-portraits",
]);

const COUNTER_DISPLAY_SUBCATEGORIES = new Set([
  "tabletops",
  "business-signage",
  "grand-opening",
  "awards-trophies",
  "real-estate-closing",
  "corporate-gifts",
  "employee-recognition",
  "company-anniversary",
  "sports-awards",
  "professional-appreciation",
  "wedding-engagement",
  "anniversary",
  "parents-family",
  "birthday-friendship",
  "graduation",
  "memorial",
  "new-baby",
  "religious-spiritual",
]);

const WALL_ART_KEYWORDS = ["wall-art", "wall", "tranh", "poster", "framed", "scroll", "calligraphy-scroll"];
const COUNTER_DISPLAY_KEYWORDS = ["counter", "signage", "qr", "stand", "tabletop", "desk", "keepsake", "trophy", "award"];

function stripDivisionPrefix(categorySlug: string | null, divisionSlug: string | null): string {
  const cat = (categorySlug ?? "").trim().toLowerCase();
  const div = (divisionSlug ?? "").trim().toLowerCase();
  if (!cat) return "";
  if (div && cat.startsWith(`${div}-`)) return cat.slice(div.length + 1);
  return cat;
}

/**
 * Classifies whether a published design belongs on `/shop/wall-art` or `/shop/counter-display`
 * without dumping whole divisions (e.g. altar accessories, trays, or incense burners stay out
 * of Wall Art; tabletops and personal tabletop keepsakes land in Counter Display — audit W2-M3).
 */
export function matchesShopFormat(
  format: ShopFormatKind,
  item: Pick<ShopFilterableDesign, "categorySlug" | "divisionSlug" | "productSlugs">
): boolean {
  const sub = stripDivisionPrefix(item.categorySlug, item.divisionSlug);
  const products = (item.productSlugs ?? []).map((p) => p.toLowerCase());
  if (format === "wall-art") {
    if (sub && WALL_ART_SUBCATEGORIES.has(sub)) return true;
    if (sub && COUNTER_DISPLAY_SUBCATEGORIES.has(sub)) return false;
    if (sub && WALL_ART_KEYWORDS.some((kw) => sub.includes(kw))) return true;
    return products.some((p) => WALL_ART_KEYWORDS.some((kw) => p.includes(kw)));
  }
  if (sub && COUNTER_DISPLAY_SUBCATEGORIES.has(sub)) return true;
  if (sub && WALL_ART_SUBCATEGORIES.has(sub)) return false;
  if (sub && COUNTER_DISPLAY_KEYWORDS.some((kw) => sub.includes(kw))) return true;
  return products.some((p) => COUNTER_DISPLAY_KEYWORDS.some((kw) => p.includes(kw)));
}

function firstParam(raw: string | string[] | undefined): string {
  if (Array.isArray(raw)) return typeof raw[0] === "string" ? raw[0] : "";
  return typeof raw === "string" ? raw : "";
}

function validSlug(raw: string, maxLen = 80): string | undefined {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > maxLen || !SLUG_TOKEN.test(trimmed)) return undefined;
  return trimmed;
}

export function sizeSlugOf(sizeName: string): string {
  return foldVietnameseSearchText(sizeName).replace(/\s+/g, "-").slice(0, 40);
}

/** Parses and sanitizes query parameters from `/shop?...` into a clean filter state. */
export function parseShopFilters(
  rawParams: Readonly<Record<string, string | string[] | undefined>>
): ShopFilterState {
  const q = sanitiseSearchQuery(firstParam(rawParams.q));
  const collection = validSlug(firstParam(rawParams.collection), 40);
  const style = validSlug(firstParam(rawParams.style), 60);
  const artist = validSlug(firstParam(rawParams.artist), 60);

  const rawShape = firstParam(rawParams.shape).trim().toUpperCase();
  const shape = isArtworkShape(rawShape) ? rawShape : undefined;

  // Support both ?color= and ?artwork-color= (Plan TB-MIGRATION-PLAN-2026-12 §5 Wave 2).
  const rawColor = (firstParam(rawParams.color) || firstParam(rawParams["artwork-color"])).trim().toLowerCase();
  const color = isArtworkColorCode(rawColor) ? rawColor : undefined;

  const rawSize = firstParam(rawParams.size).trim().toLowerCase();
  const size = rawSize && rawSize.length <= 40 && SIZE_TOKEN.test(rawSize) ? rawSize : undefined;

  const out: ShopFilterState = {};
  if (q) out.q = q;
  if (collection) out.collection = collection;
  if (style) out.style = style;
  if (artist) out.artist = artist;
  if (shape) out.shape = shape;
  if (color) out.color = color;
  if (size) out.size = size;
  return out;
}

export function hasActiveShopFilters(filters: ShopFilterState): boolean {
  return Boolean(
    filters.q ||
      filters.collection ||
      filters.style ||
      filters.artist ||
      filters.shape ||
      filters.color ||
      filters.size
  );
}

/**
 * Builds a deterministic `/shop?...` URL applying a partial patch over current filters.
 * Passing `undefined` or `""` for a key clears that filter cleanly.
 */
export function buildShopFilterHref(
  basePath: string,
  current: ShopFilterState,
  patch: Partial<Record<keyof ShopFilterState, string | undefined>> = {}
): string {
  const merged: Record<keyof ShopFilterState, string | undefined> = {
    q: current.q,
    collection: current.collection,
    style: current.style,
    artist: current.artist,
    shape: current.shape,
    color: current.color,
    size: current.size,
    ...patch,
  };
  const params = new URLSearchParams();
  for (const key of ["q", "collection", "style", "artist", "shape", "color", "size"] as const) {
    const val = merged[key]?.trim();
    if (val) params.set(key, key === "shape" ? val.toLowerCase() : val);
  }
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/**
 * Hide-filters-with-<2-options rule (docs/PHASE2_PLAN.md & Wave 2 spec):
 * a facet group is hidden unless it offers at least 2 distinct options, OR the shopper
 * currently has an active filter in that group (so they can always see and clear it).
 */
export function visibleFacetOptions(
  options: readonly ShopFacetOption[],
  activeValue?: string
): ShopFacetOption[] {
  if (options.length >= 2) return [...options];
  if (activeValue && options.length >= 1) return [...options];
  return [];
}

/** Filters an already-published, rights-valid catalog list by all active facets + search query. */
export function filterShopDesigns(
  items: readonly ShopFilterableDesign[],
  filters: ShopFilterState
): ShopFilterableDesign[] {
  return items.filter((item) => {
    if (filters.collection && item.divisionSlug !== filters.collection) return false;
    if (filters.style && !item.styleSlugs.some((s) => s.slug === filters.style)) return false;
    if (filters.artist && item.artistSlug !== filters.artist) return false;
    if (filters.shape && item.shape !== filters.shape) return false;
    if (filters.color && !item.colors.includes(filters.color)) return false;
    if (filters.size && !item.sizes.some((s) => s.slug === filters.size)) return false;
    if (filters.q && !matchesSearchQuery(item.searchText, filters.q)) return false;
    return true;
  });
}

export interface ShopComputedFacets {
  collections: ShopFacetOption[];
  styles: ShopFacetOption[];
  artists: ShopFacetOption[];
  shapes: ShopFacetOption[];
  colors: ShopFacetOption[];
  sizes: ShopFacetOption[];
}

function tally(entries: Array<{ value: string; label: string }>): ShopFacetOption[] {
  const map = new Map<string, ShopFacetOption>();
  for (const entry of entries) {
    const existing = map.get(entry.value);
    if (existing) existing.count += 1;
    else map.set(entry.value, { value: entry.value, label: entry.label, count: 1 });
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Computes available options for each facet across the published catalog (applying the <2 hide rule). */
export function computeShopFacets(
  allItems: readonly ShopFilterableDesign[],
  active: ShopFilterState,
  locale: Locale
): ShopComputedFacets {
  const collections = tally(
    allItems
      .filter((i) => i.divisionSlug && i.divisionName)
      .map((i) => ({ value: i.divisionSlug!, label: i.divisionName! }))
  );
  const styles = tally(
    allItems.flatMap((i) => i.styleSlugs.map((s) => ({ value: s.slug, label: s.label })))
  );
  const artists = tally(
    allItems
      .filter((i) => i.artistSlug && i.artistLabel)
      .map((i) => ({ value: i.artistSlug!, label: i.artistLabel! }))
  );
  const shapes = tally(
    allItems
      .filter((i) => i.shape !== null)
      .map((i) => ({ value: i.shape!, label: artworkShapeLabel(i.shape!, locale) }))
  );
  const colors = tally(
    allItems.flatMap((i) => i.colors.map((c) => ({ value: c, label: artworkColorLabel(c, locale) })))
  );
  const sizes = tally(
    allItems.flatMap((i) => i.sizes.map((s) => ({ value: s.slug, label: s.label })))
  );

  return {
    collections: visibleFacetOptions(collections, active.collection),
    styles: visibleFacetOptions(styles, active.style),
    artists: visibleFacetOptions(artists, active.artist),
    shapes: visibleFacetOptions(shapes, active.shape),
    colors: visibleFacetOptions(colors, active.color),
    sizes: visibleFacetOptions(sizes, active.size),
  };
}
