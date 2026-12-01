/**
 * Catalog images kept in private storage (samples saved from the Admin Studio). Pure.
 *
 * The storefront never sees a storage address. A design lists the image as a site path,
 * `/catalog-image/<id>-<hash>-<width>x<height>.<ext>`, and the route of that name looks the id
 * up in the CatalogImage table. Nothing a caller sends is ever used as a storage path. The
 * hash and the size in the name must match the stored row, so an address always means one
 * exact picture, and a page can reserve the right space without asking the database.
 */
export const CATALOG_IMAGE_ROUTE = "/catalog-image";

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const FILE_PATTERN = /^([0-9a-f-]{36})-([0-9a-f]{8})-([1-9][0-9]{0,4})x([1-9][0-9]{0,4})\.(jpg|png|webp)$/;
/** Longest file name the route reads: id, hash, "12345x12345", extension. */
const FILE_MAX_LENGTH = 64;
export const CATALOG_IMAGE_MAX_SIDE = 8192;
/** Characters of the stored SHA-256 carried in the address. */
export const CATALOG_IMAGE_VERSION_LENGTH = 8;

export interface CatalogImageFacts {
  id: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
}

export interface CatalogImageFile {
  id: string;
  version: string;
  width: number;
  height: number;
  extension: string;
}

export function catalogImageExtension(mimeType: string): string | null {
  return Object.hasOwn(EXTENSION_BY_MIME, mimeType) ? EXTENSION_BY_MIME[mimeType] : null;
}

function validSide(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= CATALOG_IMAGE_MAX_SIDE;
}

/** The site path a design stores for a stored image, or null when any fact is not usable. */
export function catalogImagePath(image: CatalogImageFacts): string | null {
  const extension = catalogImageExtension(image.mimeType);
  if (!extension || !ID_PATTERN.test(image.id) || !SHA256_PATTERN.test(image.sha256)) return null;
  if (!validSide(image.width) || !validSide(image.height)) return null;
  const version = image.sha256.slice(0, CATALOG_IMAGE_VERSION_LENGTH);
  return `${CATALOG_IMAGE_ROUTE}/${image.id}-${version}-${image.width}x${image.height}.${extension}`;
}

/** Reads the last path segment of a stored image address. Null for anything else. */
export function parseCatalogImageFile(file: unknown): CatalogImageFile | null {
  if (typeof file !== "string" || file.length > FILE_MAX_LENGTH) return null;
  const match = FILE_PATTERN.exec(file);
  if (!match || !ID_PATTERN.test(match[1])) return null;
  const width = Number(match[3]);
  const height = Number(match[4]);
  if (!validSide(width) || !validSide(height)) return null;
  return { id: match[1], version: match[2], width, height, extension: match[5] };
}

/**
 * What a page may know about an image address without the database: whether it is a stored
 * catalog image and, if so, its pixel size. Old `/keepsakes/name.webp` paths give null.
 */
export function storedCatalogImage(src: unknown): { width: number; height: number } | null {
  if (typeof src !== "string" || !src.startsWith(`${CATALOG_IMAGE_ROUTE}/`)) return null;
  // An address may carry `?w=<width>` (see catalogImageVariantUrl); the size in the name is
  // always the stored picture's, which is what a page reserves space from.
  const parsed = parseCatalogImageFile(src.slice(CATALOG_IMAGE_ROUTE.length + 1).split("?")[0]);
  return parsed ? { width: parsed.width, height: parsed.height } : null;
}

/** True for any address under the stored-image route, well formed or not. */
export function isStoredCatalogImage(src: unknown): boolean {
  return typeof src === "string" && src.startsWith(`${CATALOG_IMAGE_ROUTE}/`);
}

/** The shop's catalog boxes are 3:2 landscape; a picture this close to it may fill the box. */
export function fillsLandscapeBox(size: { width: number; height: number }): boolean {
  if (!(size.width > 0) || !(size.height > 0)) return false;
  const ratio = size.width / size.height;
  return Math.abs(ratio - 3 / 2) <= 0.03;
}

/** The entity tag for a stored image: its content hash, so it changes only if the bytes do. */
export function catalogImageEtag(sha256: string): string {
  return `"${sha256.slice(0, 32)}"`;
}

/** True when an If-None-Match header names this tag (weak or strong) or is "*". */
export function etagMatches(ifNoneMatch: string | null | undefined, etag: string): boolean {
  if (!ifNoneMatch || ifNoneMatch.length > 1024) return false;
  return ifNoneMatch
    .split(",")
    .map((part) => part.trim().replace(/^W\//, ""))
    .some((part) => part === "*" || part === etag);
}

/**
 * Five minutes, then the browser must ask again. Every request passes the "is it still
 * published" check, so an unpublished sample stops being shown within minutes. Pages draw
 * these images without the image optimizer, which would otherwise keep its own copy.
 */
export const PUBLIC_IMAGE_MAX_AGE_SECONDS = 300;
export const PUBLIC_IMAGE_CACHE = `public, max-age=${PUBLIC_IMAGE_MAX_AGE_SECONDS}, must-revalidate`;
export const PRIVATE_IMAGE_CACHE = "private, no-store";
/** The private folder stored samples go to. A row naming any other place is never read. */
export const CATALOG_IMAGE_FOLDER = "catalog-images";

const LOCAL_PRIVATE_PREFIX = "local-private://";
/** The host every private Blob store address ends with; a public store's host is refused. */
const PRIVATE_STORE_HOST_SUFFIX = ".blob.vercel-storage.com";
const PUBLIC_STORE_HOST_SUFFIX = ".public.blob.vercel-storage.com";

/**
 * True when a storage address is one of ours and sits inside `folder`. The folder is read from
 * the address itself: for a private Blob store URL its path, for a local key what follows the
 * prefix. A URL on any other host is refused whatever its path says.
 */
export function objectKeyInFolder(objectKey: unknown, folder: string): boolean {
  if (typeof objectKey !== "string" || objectKey.length === 0 || objectKey.length > 2048) return false;
  if (objectKey.includes("..") || objectKey.includes("\\")) return false;
  let path: string;
  if (objectKey.startsWith(LOCAL_PRIVATE_PREFIX)) {
    path = objectKey.slice(LOCAL_PRIVATE_PREFIX.length);
  } else {
    let url: URL;
    try {
      url = new URL(objectKey);
    } catch {
      return false;
    }
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password) return false;
    if (!host.endsWith(PRIVATE_STORE_HOST_SUFFIX) || host.endsWith(PUBLIC_STORE_HOST_SUFFIX)) return false;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return false;
    }
    if (path.includes("..") || path.includes("\\")) return false;
  }
  // Directly inside the folder, and a file name follows.
  const inside = path.replace(/^\/+/, "");
  return inside.startsWith(`${folder}/`) && inside.length > folder.length + 1;
}

/** True when a storage address is inside the catalog-image folder (private store URL or local key). */
export function isCatalogImageObjectKey(objectKey: unknown): boolean {
  return objectKeyInFolder(objectKey, CATALOG_IMAGE_FOLDER);
}

// ---------------------------------------------------------------------------------------
// Sizes. One saved picture is kept as several files:
//   - display files for the web, WebP, at a few fixed widths;
//   - a small thumbnail for cart rows, lists and search;
//   - the print original, which is never sent by the public route.
// A page asks for a width with `?w=`; only the widths below are accepted.
// ---------------------------------------------------------------------------------------

/** The thumbnail's width in pixels. */
export const CATALOG_THUMBNAIL_WIDTH = 240;
/** The display widths in pixels, smallest first. */
export const CATALOG_DISPLAY_WIDTHS = [480, 960, 1600] as const;
/** Every width the public route will send, smallest first. */
export const CATALOG_PUBLIC_WIDTHS = [CATALOG_THUMBNAIL_WIDTH, ...CATALOG_DISPLAY_WIDTHS] as const;
export type CatalogPublicWidth = (typeof CATALOG_PUBLIC_WIDTHS)[number];
/** What an address with no `?w=` gets: the largest display file, never the stored picture itself. */
export const CATALOG_DEFAULT_WIDTH: CatalogPublicWidth = 1600;
export const CATALOG_DISPLAY_QUALITY = 80;
export const CATALOG_THUMBNAIL_QUALITY = 72;
export const CATALOG_VARIANT_MIME = "image/webp";

export type CatalogVariantKind = "ORIGINAL" | "ORIGINAL_PART" | "DISPLAY" | "THUMBNAIL";

/**
 * Reads the `w` query value. Absent means the default width. Anything that is not exactly one
 * of the fixed widths (another number, a decimal, spaces, a list) is refused: the route offers
 * no free resizing.
 */
export function parseCatalogWidth(raw: string | null | undefined): CatalogPublicWidth | null {
  if (raw === null || raw === undefined) return CATALOG_DEFAULT_WIDTH;
  for (const width of CATALOG_PUBLIC_WIDTHS) {
    if (raw === String(width)) return width;
  }
  return null;
}

/** The smallest fixed width that covers `wanted` pixels; the largest when none does. */
export function catalogWidthFor(wanted: number): CatalogPublicWidth {
  if (Number.isFinite(wanted)) {
    for (const width of CATALOG_PUBLIC_WIDTHS) {
      if (wanted <= width) return width;
    }
  }
  return CATALOG_PUBLIC_WIDTHS[CATALOG_PUBLIC_WIDTHS.length - 1];
}

export function catalogVariantKind(width: CatalogPublicWidth): "DISPLAY" | "THUMBNAIL" {
  return width === CATALOG_THUMBNAIL_WIDTH ? "THUMBNAIL" : "DISPLAY";
}

/**
 * The pixel size of the file made for a fixed width. A picture is never enlarged: when the
 * stored picture is narrower than the width asked for, the file keeps the stored size.
 */
export function catalogVariantSize(
  stored: { width: number; height: number },
  width: CatalogPublicWidth
): { width: number; height: number } | null {
  if (!validSide(stored.width) || !validSide(stored.height)) return null;
  const targetWidth = Math.min(width, stored.width);
  const targetHeight = Math.max(1, Math.round((stored.height * targetWidth) / stored.width));
  return { width: targetWidth, height: targetHeight };
}

/** The widest display file a stored picture gets: what a print original must at least match. */
export function largestDisplaySize(stored: { width: number; height: number }): { width: number; height: number } | null {
  return catalogVariantSize(stored, CATALOG_DISPLAY_WIDTHS[CATALOG_DISPLAY_WIDTHS.length - 1]);
}

/**
 * The address of one fixed-width file of a stored catalog image: the stored address plus
 * `?w=`. For anything that is not a stored catalog image the address is returned unchanged,
 * so the shop's own `/keepsakes/*.webp` pictures are never touched.
 */
export function catalogImageVariantUrl(src: string, wantedWidth: number): string {
  if (!storedCatalogImage(src)) return src;
  const plain = src.split("?")[0];
  return `${plain}?w=${catalogWidthFor(wantedWidth)}`;
}

/**
 * The loader `next/image` calls for a stored catalog image. Whatever width the browser's
 * layout asks for, the answer is one of the fixed widths, so no other size can be requested.
 */
export function catalogImageLoader({ src, width }: { src: string; width: number; quality?: number }): string {
  return catalogImageVariantUrl(src, width);
}

/**
 * The `srcset` for a stored catalog image, written so each entry says the width of the file
 * the route really sends. A picture is never enlarged, so a stored picture 1000 px wide has
 * no 1600 px file: its widest entry is `?w=1600 1000w`, and the widths above the first one
 * that reaches the stored size are left out (they would be the same file again). Null for
 * anything that is not a stored catalog image.
 */
export function catalogImageSrcSet(src: string): string | null {
  const stored = storedCatalogImage(src);
  if (!stored) return null;
  const plain = src.split("?")[0];
  const entries: string[] = [];
  for (const width of CATALOG_DISPLAY_WIDTHS) {
    entries.push(`${plain}?w=${width} ${Math.min(width, stored.width)}w`);
    if (stored.width <= width) break;
  }
  return entries.join(", ");
}

/**
 * The files for a small fixed slot (a cart row, a checkout line): the 240 px thumbnail, and
 * the 480 px file for a screen with two device pixels per CSS pixel. Null when `src` is not a
 * stored catalog image.
 */
export function catalogThumbSources(src: string): { src: string; srcSet: string } | null {
  const stored = storedCatalogImage(src);
  if (!stored) return null;
  const plain = src.split("?")[0];
  const small = `${plain}?w=${CATALOG_THUMBNAIL_WIDTH}`;
  // A stored picture no wider than the thumbnail has nothing sharper to offer.
  if (stored.width <= CATALOG_THUMBNAIL_WIDTH) return { src: small, srcSet: `${small} 1x` };
  return { src: small, srcSet: `${small} 1x, ${plain}?w=${CATALOG_DISPLAY_WIDTHS[0]} 2x` };
}

/** The id inside a stored catalog image address, or null. */
export function catalogImageIdOf(src: unknown): string | null {
  if (typeof src !== "string" || !src.startsWith(`${CATALOG_IMAGE_ROUTE}/`)) return null;
  const parsed = parseCatalogImageFile(src.slice(CATALOG_IMAGE_ROUTE.length + 1).split("?")[0]);
  return parsed ? parsed.id : null;
}

/** The private folder print originals go to. The public route never reads from it. */
export const CATALOG_ORIGINAL_FOLDER = "catalog-originals";
/** The private folder the pieces of an original wait in while it is being uploaded. */
export const CATALOG_ORIGINAL_PART_FOLDER = "catalog-original-parts";

/** True when a storage address is inside the print-original folder. */
export function isCatalogOriginalObjectKey(objectKey: unknown): boolean {
  return objectKeyInFolder(objectKey, CATALOG_ORIGINAL_FOLDER);
}

/** True when a storage address is inside the folder for pieces of an original being uploaded. */
export function isCatalogOriginalPartObjectKey(objectKey: unknown): boolean {
  return objectKeyInFolder(objectKey, CATALOG_ORIGINAL_PART_FOLDER);
}
