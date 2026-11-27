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
  const parsed = parseCatalogImageFile(src.slice(CATALOG_IMAGE_ROUTE.length + 1));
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

/** True when a storage address is inside the catalog-image folder (blob URL or local key). */
export function isCatalogImageObjectKey(objectKey: unknown): boolean {
  if (typeof objectKey !== "string" || objectKey.length === 0 || objectKey.length > 2048) return false;
  if (objectKey.includes("..") || objectKey.includes("\\")) return false;
  let path = objectKey;
  if (objectKey.startsWith(LOCAL_PRIVATE_PREFIX)) {
    path = objectKey.slice(LOCAL_PRIVATE_PREFIX.length);
  } else if (/^https?:\/\//i.test(objectKey)) {
    try {
      path = decodeURIComponent(new URL(objectKey).pathname);
    } catch {
      return false;
    }
    if (path.includes("..")) return false;
  }
  return path.replace(/^\/+/, "").startsWith(`${CATALOG_IMAGE_FOLDER}/`);
}
