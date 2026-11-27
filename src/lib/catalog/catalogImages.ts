/**
 * Catalog images kept in private storage (samples saved from the Admin Studio). Pure.
 *
 * The storefront never sees a storage address. A design lists the image as a site path,
 * `/catalog-image/<id>.<ext>`, and the route of that name looks the id up in the CatalogImage
 * table. Nothing a caller sends is ever used as a storage path.
 */
export const CATALOG_IMAGE_ROUTE = "/catalog-image";

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function catalogImageExtension(mimeType: string): string | null {
  return Object.hasOwn(EXTENSION_BY_MIME, mimeType) ? EXTENSION_BY_MIME[mimeType] : null;
}

/** The site path a design stores for a stored image, or null for an unknown type or id. */
export function catalogImagePath(id: string, mimeType: string): string | null {
  const extension = catalogImageExtension(mimeType);
  if (!extension || !ID_PATTERN.test(id)) return null;
  return `${CATALOG_IMAGE_ROUTE}/${id}.${extension}`;
}

/** Reads `<id>.<ext>` (the last path segment). Null for anything else. */
export function parseCatalogImageFile(file: unknown): { id: string; extension: string } | null {
  if (typeof file !== "string" || file.length > 48) return null;
  const match = /^([0-9a-f-]{36})\.(jpg|png|webp)$/.exec(file);
  if (!match || !ID_PATTERN.test(match[1])) return null;
  return { id: match[1], extension: match[2] };
}

/** One year: the image behind an id never changes. */
export const PUBLIC_IMAGE_CACHE = "public, max-age=31536000, immutable";
export const PRIVATE_IMAGE_CACHE = "private, no-store";
