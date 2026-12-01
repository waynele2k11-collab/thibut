/**
 * Decides whether a stored catalog image may be sent, and to whom. No framework or database
 * imports: the route supplies the ports, tests supply fakes.
 *
 * Public: only an image that a published, public design lists. Admin: any stored image, so a
 * draft sample can be previewed. Everyone else gets the same "not found", whether the id is
 * unknown, deleted, or belongs to a draft. The publication check runs on every request, also
 * before a "not modified" answer, so a browser's cached copy stops being confirmed as soon as
 * the sample is unpublished.
 *
 * What is sent is one of a few fixed-width files made from the stored picture (a thumbnail
 * and three display widths, WebP). The stored picture itself is sent only in two cases: the
 * record of sized files cannot be read at all, or the stored picture is no wider than the
 * largest display width. The print original is kept in another folder and is not reachable
 * from here: this module only ever reads a file that is recorded as a thumbnail or display
 * file, or the stored picture, AND that sits in the catalog-image folder.
 */
import {
  PRIVATE_IMAGE_CACHE,
  PUBLIC_IMAGE_CACHE,
  CATALOG_DEFAULT_WIDTH,
  CATALOG_IMAGE_VERSION_LENGTH,
  CATALOG_PUBLIC_WIDTHS,
  catalogImageEtag,
  catalogImageExtension,
  catalogImagePath,
  catalogVariantKind,
  etagMatches,
  isCatalogImageObjectKey,
  parseCatalogImageFile,
  type CatalogPublicWidth,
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

/** One fixed-width file made from a stored picture. */
export interface CatalogVariantRecord {
  kind: string;
  bucket: number;
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
}

export interface ServeCatalogImageDeps {
  findImage(id: string): Promise<CatalogImageRecord | null>;
  /** True when a design with status PUBLISHED and visibility PUBLIC lists exactly this path. */
  isListedByPublishedDesign(path: string): Promise<boolean>;
  /** Asked only when the image is not public. */
  isAdmin(): Promise<boolean>;
  readObject(objectKey: string): Promise<Uint8Array | null>;
  /** The recorded thumbnail or display file of this picture for one fixed width, if any. */
  findVariant(imageId: string, width: CatalogPublicWidth): Promise<CatalogVariantRecord | null>;
  /**
   * Makes, stores and records the file for one fixed width from the stored picture. Returns
   * null when it cannot be made. Called at most once at a time per picture and width.
   */
  makeVariant(image: CatalogImageRecord, width: CatalogPublicWidth): Promise<CatalogVariantRecord | null>;
  /** Told once when the record of sized files could not be read; logs one fixed sentence. */
  reportVariantStoreDown?(): void;
}

export type ServeCatalogImageResult =
  | { ok: true; notModified: false; bytes: Uint8Array; contentType: string; cacheControl: string; etag: string }
  | { ok: true; notModified: true; cacheControl: string; etag: string }
  /** `retrySoon`: a public picture whose sized file could not be made just now. */
  | { ok: false; retrySoon?: boolean };

/** True when a recorded file is one the public route may send for this width. */
function usableVariant(variant: CatalogVariantRecord | null, width: CatalogPublicWidth): variant is CatalogVariantRecord {
  if (!variant) return false;
  // Only a thumbnail or display file, of the width asked for, in the catalog-image folder.
  // A print original (another kind, another folder) can never pass.
  if (variant.kind !== catalogVariantKind(width) || variant.bucket !== width) return false;
  if (!isCatalogImageObjectKey(variant.objectKey)) return false;
  return catalogImageExtension(variant.mimeType) !== null && /^[0-9a-f]{64}$/.test(variant.sha256);
}

export async function serveCatalogImage(
  deps: ServeCatalogImageDeps,
  fileParam: unknown,
  ifNoneMatch?: string | null,
  width: CatalogPublicWidth | null = CATALOG_DEFAULT_WIDTH
): Promise<ServeCatalogImageResult> {
  // Only the fixed widths: there is no free resizing.
  if (width === null || !CATALOG_PUBLIC_WIDTHS.includes(width)) return { ok: false };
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

  const cacheControl = isPublic ? PUBLIC_IMAGE_CACHE : PRIVATE_IMAGE_CACHE;

  // The fixed-width file: the recorded one, or made now (a picture saved before sizes
  // existed, or one whose files were not made when it was saved).
  let variant: CatalogVariantRecord | null;
  try {
    variant = await deps.findVariant(image.id, width);
  } catch {
    // The record of sized files cannot be read at all (its table is not there yet, or the
    // database refused). A published picture must not disappear for that reason: send the
    // stored display picture, as was done before sized files existed.
    deps.reportVariantStoreDown?.();
    return sendStoredPicture(deps, image, isPublic, cacheControl, ifNoneMatch);
  }
  if (!usableVariant(variant, width)) {
    variant = await deps.makeVariant(image, width).catch(() => null);
  }
  const sized = await sendVariant(deps, variant, width, isPublic, cacheControl, ifNoneMatch);
  if (sized) return sized;

  // The sized file could not be made or read. What is sent instead is bounded: another
  // recorded file of this picture (never wider than the largest display width), nearest
  // width first; then the stored picture only if it is itself no wider than that; otherwise
  // "not found" for a short while, so the work is not repeated on every request.
  for (const other of fallbackWidths(width)) {
    const recorded = await deps.findVariant(image.id, other).catch(() => null);
    const sent = await sendVariant(deps, recorded, other, isPublic, cacheControl, ifNoneMatch);
    if (sent) return sent;
  }
  if (image.width <= CATALOG_MAX_PUBLIC_WIDTH) {
    return sendStoredPicture(deps, image, isPublic, cacheControl, ifNoneMatch);
  }
  return { ok: false, retrySoon: isPublic };
}

/** The widest file the public route ever sends. */
export const CATALOG_MAX_PUBLIC_WIDTH = CATALOG_PUBLIC_WIDTHS[CATALOG_PUBLIC_WIDTHS.length - 1];

/** The other fixed widths, nearest to the one asked for first; the thumbnail last. */
export function fallbackWidths(width: CatalogPublicWidth): CatalogPublicWidth[] {
  const thumbnail = CATALOG_PUBLIC_WIDTHS[0];
  const display = CATALOG_PUBLIC_WIDTHS.filter((w) => w !== width && w !== thumbnail);
  display.sort((a, b) => Math.abs(a - width) - Math.abs(b - width) || b - a);
  return width === thumbnail ? display : [...display, thumbnail];
}

async function sendVariant(
  deps: ServeCatalogImageDeps,
  variant: CatalogVariantRecord | null,
  width: CatalogPublicWidth,
  isPublic: boolean,
  cacheControl: string,
  ifNoneMatch: string | null | undefined
): Promise<ServeCatalogImageResult | null> {
  if (!usableVariant(variant, width)) return null;
  const etag = catalogImageEtag(variant.sha256);
  // An administrator's draft preview is never cached, so it is never answered "not modified".
  if (isPublic && etagMatches(ifNoneMatch, etag)) {
    return { ok: true, notModified: true, cacheControl, etag };
  }
  const bytes = await deps.readObject(variant.objectKey).catch(() => null);
  if (!bytes || bytes.byteLength === 0) return null;
  return { ok: true, notModified: false, bytes, contentType: variant.mimeType, cacheControl, etag };
}

/**
 * The stored display picture itself (up to 4096 pixels a side and 4 MB; never the print
 * original, which this record does not point to). Used only when the record of sized files
 * cannot be read, or when the stored picture is no wider than the largest display width.
 */
async function sendStoredPicture(
  deps: ServeCatalogImageDeps,
  image: CatalogImageRecord,
  isPublic: boolean,
  cacheControl: string,
  ifNoneMatch: string | null | undefined
): Promise<ServeCatalogImageResult> {
  const etag = catalogImageEtag(image.sha256);
  if (isPublic && etagMatches(ifNoneMatch, etag)) {
    return { ok: true, notModified: true, cacheControl, etag };
  }
  const bytes = await deps.readObject(image.objectKey);
  if (!bytes || bytes.byteLength === 0) return { ok: false };
  return { ok: true, notModified: false, bytes, contentType: image.mimeType, cacheControl, etag };
}
