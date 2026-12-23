/**
 * Every customer shopping address, in one place. Pure: no React, no Next, no database.
 *
 * Founder's decision, 19 December 2026 (docs/PHASE2_PLAN.md): everything a customer shops in
 * lives under /shop. Collections, categories, design pages, the cart and checkout moved
 * there; the Verse Library moved to /verses. Every old address redirects permanently to its
 * new one, in both languages and with its query string (next.config.ts lists the rules; a
 * test checks that list against LEGACY_SHOP_REDIRECTS below).
 *
 * These are English addresses. The Vietnamese one is the same with /vi in front
 * (src/i18n/locale.ts); address words stay English in both languages.
 *
 * NOT here, and never to move: the customer's private order link (/r/<token>), the custom
 * request path (/custom...), /orders, and the information pages.
 */

export const SHOP_PATH = "/shop";
export const SHOP_WALL_ART_PATH = `${SHOP_PATH}/wall-art`;
export const SHOP_COUNTER_DISPLAY_PATH = `${SHOP_PATH}/counter-display`;
export const VERSES_PATH = "/verses";

/** The shop page for one art style: /shop/style/<slug>. */
export function shopStylePath(styleSlug: string): string {
  return `${SHOP_PATH}/style/${styleSlug}`;
}
export const CART_PATH = `${SHOP_PATH}/cart`;
export const CHECKOUT_PATH = `${SHOP_PATH}/checkout`;
export const CHECKOUT_SUCCESS_PATH = `${CHECKOUT_PATH}/success`;
export const ARTISTS_PATH = "/artists";
/** The Partners page keeps its present address until the Partners area is built. */
export const PARTNERS_PATH = "/business-partners";

/**
 * An artist's profile (step 2a-2 of docs/PHASE2_PLAN.md). The header and footer always
 * offer "Artists" (founder's decision, 20 December 2026): with no artist to show yet, the
 * page invites artists to apply.
 */
export function artistProfilePath(artistSlug: string): string {
  return `${ARTISTS_PATH}/${artistSlug}`;
}

/**
 * Pages directly under /artists that are not an artist's profile (stage A1 of the artist
 * area). No artist's address word can be one of these (RESERVED_ARTIST_SLUGS in
 * src/lib/artists/artist.ts).
 */
export const ARTISTS_APPLY_PATH = `${ARTISTS_PATH}/apply`;
export const ARTISTS_APPLY_RECEIVED_PATH = `${ARTISTS_APPLY_PATH}/received`;

/** The Artists page for one style: /artists/style/<word>. */
export function artistsStylePath(word: string): string {
  return `${ARTISTS_PATH}/style/${word}`;
}

/** The Artists page for one specialty: /artists/specialty/<word>. */
export function artistsSpecialtyPath(word: string): string {
  return `${ARTISTS_PATH}/specialty/${word}`;
}

/**
 * Words directly under /shop that are not collections. "design", "cart" and "checkout" are
 * pages today; "style" is kept for /shop/style/<style>. A collection can never take one of
 * these names, and a category can never take one either (src/lib/catalog/categoryRules.ts).
 */
export const SHOP_RESERVED_SEGMENTS = ["design", "cart", "checkout", "style"] as const;

/** The collections the shop has today. /shop/<anything else> is not a page. */
export const SHOP_COLLECTION_SLUGS = ["personal", "business", "living"] as const;

export function divisionPath(divisionSlug: string): string {
  return `${SHOP_PATH}/${divisionSlug}`;
}

export function categoryPath(divisionSlug: string, categorySegment: string): string {
  return `${SHOP_PATH}/${divisionSlug}/${categorySegment}`;
}

export function designPath(designSlug: string): string {
  return `${SHOP_PATH}/design/${designSlug}`;
}

export function designPersonalizePath(designSlug: string): string {
  return `${designPath(designSlug)}/personalize`;
}

export function designPersonalizeReceivedPath(designSlug: string): string {
  return `${designPersonalizePath(designSlug)}/received`;
}

/** True for a first segment under /shop that is a collection page today. */
export function isShopCollectionSlug(value: string): boolean {
  return (SHOP_COLLECTION_SLUGS as readonly string[]).includes(value);
}

export interface LegacyRedirect {
  /** The old address, in next.config's pattern syntax. */
  source: string;
  /** Where it lives now. */
  destination: string;
}

/**
 * The addresses that moved on 19 December 2026. Each is permanent (308) and keeps the query
 * string; next.config.ts adds the /vi twin of each. The three collections are written out:
 * "/:division" would swallow every other one-word page.
 */
export const LEGACY_SHOP_REDIRECTS: readonly LegacyRedirect[] = [
  ...SHOP_COLLECTION_SLUGS.flatMap((slug) => [
    { source: `/${slug}`, destination: `${SHOP_PATH}/${slug}` },
    { source: `/${slug}/:category`, destination: `${SHOP_PATH}/${slug}/:category` },
  ]),
  { source: "/design/:path*", destination: `${SHOP_PATH}/design/:path*` },
  { source: "/cart", destination: CART_PATH },
  { source: "/checkout", destination: CHECKOUT_PATH },
  { source: "/checkout/:path*", destination: `${CHECKOUT_PATH}/:path*` },
  { source: "/verse-library", destination: VERSES_PATH },
];

/**
 * Where an old address lives now, or null when it did not move. `path` is an English path
 * without its query. Used by tests and by anything that must turn a stored old link into
 * the current one; the live redirect itself is next.config.ts.
 */
export function movedShopPath(path: string): string | null {
  const clean = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  const segments = clean.split("/").filter(Boolean);
  const [first, second, ...rest] = segments;
  if (!first) return null;
  if (isShopCollectionSlug(first)) {
    if (segments.length === 1) return divisionPath(first);
    if (segments.length === 2 && second) return categoryPath(first, second);
    return null;
  }
  if (first === "design" && second) return `${SHOP_PATH}/design/${[second, ...rest].join("/")}`;
  if (first === "cart" && segments.length === 1) return CART_PATH;
  if (first === "checkout") return segments.length === 1 ? CHECKOUT_PATH : `${CHECKOUT_PATH}/${[second, ...rest].join("/")}`;
  if (first === "verse-library" && segments.length === 1) return VERSES_PATH;
  return null;
}
