/**
 * Decides whether a stored catalog image may be sent, and to whom. No framework or database
 * imports: the route supplies the ports, tests supply fakes.
 *
 * Public: only an image that a published, public design lists. Admin: any stored image, so a
 * draft sample can be previewed. Everyone else gets the same "not found", whether the id is
 * unknown, deleted, or belongs to a draft. The publication check runs on every request, also
 * before a "not modified" answer, so a browser's cached copy stops being confirmed as soon as
 * the sample is unpublished.
 */
import {
  PRIVATE_IMAGE_CACHE,
  PUBLIC_IMAGE_CACHE,
  CATALOG_IMAGE_VERSION_LENGTH,
  catalogImageEtag,
  catalogImageExtension,
  catalogImagePath,
  etagMatches,
  isCatalogImageObjectKey,
  parseCatalogImageFile,
} from "./catalogImages";

export interface CatalogImageRecord {
  id: string;
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  deletedAt: Date | null;
}

export interface ServeCatalogImageDeps {
  findImage(id: string): Promise<CatalogImageRecord | null>;
  /** True when a design with status PUBLISHED and visibility PUBLIC lists exactly this path. */
  isListedByPublishedDesign(path: string): Promise<boolean>;
  /** Asked only when the image is not public. */
  isAdmin(): Promise<boolean>;
  readObject(objectKey: string): Promise<Uint8Array | null>;
}

export type ServeCatalogImageResult =
  | { ok: true; notModified: false; bytes: Uint8Array; contentType: string; cacheControl: string; etag: string }
  | { ok: true; notModified: true; cacheControl: string; etag: string }
  | { ok: false };

export async function serveCatalogImage(
  deps: ServeCatalogImageDeps,
  fileParam: unknown,
  ifNoneMatch?: string | null
): Promise<ServeCatalogImageResult> {
  const parsed = parseCatalogImageFile(fileParam);
  if (!parsed) return { ok: false };
  const image = await deps.findImage(parsed.id);
  if (!image || image.deletedAt) return { ok: false };
  // The address must name the image's real type, content and size:
  // /catalog-image/<id>-....png for a JPEG, or with another picture's hash, is not found.
  if (catalogImageExtension(image.mimeType) !== parsed.extension) return { ok: false };
  if (image.sha256.slice(0, CATALOG_IMAGE_VERSION_LENGTH) !== parsed.version) return { ok: false };
  if (image.width !== parsed.width || image.height !== parsed.height) return { ok: false };
  // Only a file in the catalog-image folder is ever read, whatever a row may hold.
  if (!isCatalogImageObjectKey(image.objectKey)) return { ok: false };
  const path = catalogImagePath(image);
  if (!path) return { ok: false };

  const isPublic = await deps.isListedByPublishedDesign(path);
  if (!isPublic && !(await deps.isAdmin())) return { ok: false };

  const etag = catalogImageEtag(image.sha256);
  const cacheControl = isPublic ? PUBLIC_IMAGE_CACHE : PRIVATE_IMAGE_CACHE;
  // An administrator's draft preview is never cached, so it is never answered "not modified".
  if (isPublic && etagMatches(ifNoneMatch, etag)) {
    return { ok: true, notModified: true, cacheControl, etag };
  }

  const bytes = await deps.readObject(image.objectKey);
  if (!bytes || bytes.byteLength === 0) return { ok: false };
  return { ok: true, notModified: false, bytes, contentType: image.mimeType, cacheControl, etag };
}
