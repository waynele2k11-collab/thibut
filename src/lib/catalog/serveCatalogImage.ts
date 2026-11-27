/**
 * Decides whether a stored catalog image may be sent, and to whom. No framework or database
 * imports: the route supplies the ports, tests supply fakes.
 *
 * Public: only an image that a published, public design lists. Admin: any stored image, so a
 * draft sample can be previewed. Everyone else gets the same "not found", whether the id is
 * unknown, deleted, or belongs to a draft.
 */
import {
  PRIVATE_IMAGE_CACHE,
  PUBLIC_IMAGE_CACHE,
  catalogImageExtension,
  catalogImagePath,
  parseCatalogImageFile,
} from "./catalogImages";

export interface CatalogImageRecord {
  id: string;
  objectKey: string;
  mimeType: string;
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
  | { ok: true; bytes: Uint8Array; contentType: string; cacheControl: string }
  | { ok: false };

export async function serveCatalogImage(
  deps: ServeCatalogImageDeps,
  fileParam: unknown
): Promise<ServeCatalogImageResult> {
  const parsed = parseCatalogImageFile(fileParam);
  if (!parsed) return { ok: false };
  const image = await deps.findImage(parsed.id);
  if (!image || image.deletedAt) return { ok: false };
  // The address must name the image's real type: /catalog-image/<id>.png for a JPEG is not found.
  if (catalogImageExtension(image.mimeType) !== parsed.extension) return { ok: false };
  const path = catalogImagePath(image.id, image.mimeType);
  if (!path) return { ok: false };

  const isPublic = await deps.isListedByPublishedDesign(path);
  if (!isPublic && !(await deps.isAdmin())) return { ok: false };

  const bytes = await deps.readObject(image.objectKey);
  if (!bytes || bytes.byteLength === 0) return { ok: false };
  return {
    ok: true,
    bytes,
    contentType: image.mimeType,
    cacheControl: isPublic ? PUBLIC_IMAGE_CACHE : PRIVATE_IMAGE_CACHE,
  };
}
