/**
 * The print original of a saved catalog picture: the highest-resolution render the Admin
 * Studio can make, kept lossless (PNG) in private storage for the administrator to download.
 * It is never sent by the public image route (another folder, another record kind).
 *
 * A full-resolution PNG is larger than one request to the host may carry (4.5 MB), so the
 * Studio sends it in pieces. Each piece is stored privately and recorded; "complete" joins
 * them, checks that the result really is a PNG of a sane size and of the saved picture's
 * shape, writes it again from its decoded pixels, and stores that. The server's checks are
 * the authority: nothing the browser says about the file is trusted.
 *
 * No framework, database or storage imports: the routes supply the ports, tests supply fakes.
 */
export const ORIGINAL_PART_MAX_BYTES = 3_500_000;
export const ORIGINAL_MAX_PARTS = 16;
export const ORIGINAL_MAX_BYTES = 48 * 1024 * 1024;
/** The Studio exports at most 12 megapixels; a little room for rounding. */
export const ORIGINAL_MAX_PIXELS = 12_500_000;
export const ORIGINAL_MAX_SIDE = 5000;
export const ORIGINAL_MIN_DPI = 30;
export const ORIGINAL_MAX_DPI = 1200;
/** A download is fetched in pieces of this size, so each answer stays under the host's limit. */
export const DOWNLOAD_PART_BYTES = 4_000_000;
/** How far the original's shape may differ from the saved picture's (rounding of each side). */
export const ORIGINAL_SHAPE_TOLERANCE = 0.02;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export interface OriginalImageFacts {
  id: string;
  objectKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  designId: string | null;
  deletedAt: Date | null;
}

export interface OriginalPartRecord {
  part: number;
  objectKey: string;
  sizeBytes: number;
}

export interface StoredOriginalRecord {
  objectKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  dpi: number | null;
  lossless: boolean;
}

export interface EncodedOriginal {
  bytes: Uint8Array;
  width: number;
  height: number;
  sha256: string;
}

export interface PrintOriginalDeps {
  findImage(imageId: string): Promise<OriginalImageFacts | null>;
  /** Stores one piece privately and returns where. Null when storage is not available. */
  storePart(bytes: Uint8Array): Promise<{ objectKey: string; sha256: string } | null>;
  /** Records a piece, replacing any piece with the same number. Returns addresses no longer used. */
  recordPart(input: {
    imageId: string;
    uploadKey: string;
    part: number;
    objectKey: string;
    sizeBytes: number;
    sha256: string;
  }): Promise<string[]>;
  /** The recorded pieces of one upload, in order. */
  listParts(imageId: string, uploadKey: string): Promise<OriginalPartRecord[]>;
  readPart(objectKey: string): Promise<Uint8Array | null>;
  /** Forgets every recorded piece of this picture and returns their addresses. */
  clearParts(imageId: string): Promise<string[]>;
  /**
   * Decodes the PNG within the pixel limits and writes it again from its pixels (lossless),
   * with the print resolution in the file. Null when it is not a readable PNG within limits.
   */
  encodeOriginal(bytes: Uint8Array, dpi: number): Promise<EncodedOriginal | null>;
  storeOriginal(bytes: Uint8Array): Promise<{ objectKey: string } | null>;
  /** Records the original, replacing an earlier one. Returns addresses no longer used. */
  recordOriginal(input: {
    imageId: string;
    objectKey: string;
    width: number;
    height: number;
    sizeBytes: number;
    sha256: string;
    dpi: number;
  }): Promise<string[]>;
  findOriginal(imageId: string): Promise<StoredOriginalRecord | null>;
  removeObjects(objectKeys: readonly string[]): Promise<void>;
  /** Reads `length` bytes from `start` of a stored file. */
  readRange(objectKey: string, start: number, length: number): Promise<Uint8Array | null>;
  /** The web name of the design the picture belongs to, for the download's file name. */
  designSlug(designId: string): Promise<string | null>;
}

export type OriginalResult<T> = ({ ok: true } & T) | { ok: false; status: 400 | 404 | 409 | 413 | 422 | 503; message: string };

function refuse(status: 400 | 404 | 409 | 413 | 422 | 503, message: string): { ok: false; status: typeof status; message: string } {
  return { ok: false, status, message };
}

export function isPng(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PNG_MAGIC.length) return false;
  return PNG_MAGIC.every((value, index) => bytes[index] === value);
}

function wholeNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

/** How many pieces a file of `sizeBytes` is sent or fetched in. */
export function partCount(sizeBytes: number, partBytes: number): number {
  if (!(sizeBytes > 0) || !(partBytes > 0)) return 0;
  return Math.ceil(sizeBytes / partBytes);
}

/** True when two pictures have the same shape, allowing for the rounding of each side. */
export function sameShape(a: { width: number; height: number }, b: { width: number; height: number }): boolean {
  if (!(a.width > 0) || !(a.height > 0) || !(b.width > 0) || !(b.height > 0)) return false;
  const ratioA = a.width / a.height;
  const ratioB = b.width / b.height;
  return Math.abs(ratioA - ratioB) / ratioB <= ORIGINAL_SHAPE_TOLERANCE;
}

/** Takes one piece of an original being uploaded. */
export async function acceptOriginalPart(
  deps: PrintOriginalDeps,
  input: { imageId: unknown; uploadKey: unknown; part: unknown; of: unknown; bytes: Uint8Array }
): Promise<OriginalResult<{ received: number }>> {
  const { imageId, uploadKey, part, of, bytes } = input;
  if (typeof imageId !== "string" || !UUID.test(imageId)) return refuse(404, "Not found");
  if (typeof uploadKey !== "string" || !UUID.test(uploadKey)) return refuse(400, "The upload could not be read.");
  if (!wholeNumber(of, 1, ORIGINAL_MAX_PARTS) || !wholeNumber(part, 0, of - 1)) {
    return refuse(400, "The upload could not be read.");
  }
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return refuse(400, "The upload was empty.");
  if (bytes.byteLength > ORIGINAL_PART_MAX_BYTES) return refuse(413, "A piece of the print file is too large.");
  // Every piece but the last must be full, so the pieces cannot add up to more than the cap
  // without a full-sized piece being refused first.
  if (part < of - 1 && bytes.byteLength !== ORIGINAL_PART_MAX_BYTES) {
    return refuse(400, "The upload could not be read.");
  }
  if (part === 0 && !isPng(bytes)) return refuse(422, "The print file is not a PNG image.");

  const image = await deps.findImage(imageId);
  if (!image || image.deletedAt) return refuse(404, "Not found");

  const stored = await deps.storePart(bytes);
  if (!stored) return refuse(503, "Image storage is not available right now.");
  let unused: string[];
  try {
    unused = await deps.recordPart({
      imageId,
      uploadKey,
      part,
      objectKey: stored.objectKey,
      sizeBytes: bytes.byteLength,
      sha256: stored.sha256,
    });
  } catch {
    await deps.removeObjects([stored.objectKey]).catch(() => undefined);
    return refuse(503, "The print file could not be saved. Try again.");
  }
  await deps.removeObjects(unused).catch(() => undefined);
  return { ok: true, received: part };
}

/** Joins the pieces, checks the result and stores it as the picture's print original. */
export async function completeOriginal(
  deps: PrintOriginalDeps,
  input: { imageId: unknown; uploadKey: unknown; parts: unknown; dpi: unknown }
): Promise<OriginalResult<{ width: number; height: number; sizeBytes: number; dpi: number }>> {
  const { imageId, uploadKey, parts, dpi } = input;
  if (typeof imageId !== "string" || !UUID.test(imageId)) return refuse(404, "Not found");
  if (typeof uploadKey !== "string" || !UUID.test(uploadKey)) return refuse(400, "The upload could not be read.");
  if (!wholeNumber(parts, 1, ORIGINAL_MAX_PARTS)) return refuse(400, "The upload could not be read.");
  if (!wholeNumber(dpi, ORIGINAL_MIN_DPI, ORIGINAL_MAX_DPI)) return refuse(400, "The upload could not be read.");

  const image = await deps.findImage(imageId);
  if (!image || image.deletedAt) return refuse(404, "Not found");

  const recorded = await deps.listParts(imageId, uploadKey);
  const complete =
    recorded.length === parts && recorded.every((row, index) => row.part === index && row.sizeBytes > 0);
  if (!complete) return refuse(409, "Part of the print file did not arrive. Save the sample again.");
  const total = recorded.reduce((sum, row) => sum + row.sizeBytes, 0);
  if (total > ORIGINAL_MAX_BYTES) {
    await discardParts(deps, imageId);
    return refuse(413, "The print file is too large.");
  }

  const joined = new Uint8Array(total);
  let offset = 0;
  for (const row of recorded) {
    const piece = await deps.readPart(row.objectKey);
    if (!piece || piece.byteLength !== row.sizeBytes) {
      return refuse(503, "The print file could not be read back. Try again.");
    }
    joined.set(piece, offset);
    offset += piece.byteLength;
  }
  if (!isPng(joined)) {
    await discardParts(deps, imageId);
    return refuse(422, "The print file is not a PNG image.");
  }

  const encoded = await deps.encodeOriginal(joined, dpi).catch(() => null);
  if (
    !encoded ||
    !wholeNumber(encoded.width, 1, ORIGINAL_MAX_SIDE) ||
    !wholeNumber(encoded.height, 1, ORIGINAL_MAX_SIDE) ||
    encoded.width * encoded.height > ORIGINAL_MAX_PIXELS ||
    encoded.bytes.byteLength === 0 ||
    encoded.bytes.byteLength > ORIGINAL_MAX_BYTES
  ) {
    await discardParts(deps, imageId);
    return refuse(422, "The print file could not be read as an image. Nothing was kept.");
  }
  // The original must be the same picture as the saved one, only larger.
  if (!sameShape(encoded, image)) {
    await discardParts(deps, imageId);
    return refuse(422, "The print file does not match the saved sample. Nothing was kept.");
  }

  const stored = await deps.storeOriginal(encoded.bytes);
  if (!stored) return refuse(503, "Image storage is not available right now.");
  let unused: string[];
  try {
    unused = await deps.recordOriginal({
      imageId,
      objectKey: stored.objectKey,
      width: encoded.width,
      height: encoded.height,
      sizeBytes: encoded.bytes.byteLength,
      sha256: encoded.sha256,
      dpi,
    });
  } catch {
    await deps.removeObjects([stored.objectKey]).catch(() => undefined);
    return refuse(503, "The print file could not be saved. Try again.");
  }
  await deps.removeObjects(unused).catch(() => undefined);
  await discardParts(deps, imageId);
  return { ok: true, width: encoded.width, height: encoded.height, sizeBytes: encoded.bytes.byteLength, dpi };
}

async function discardParts(deps: PrintOriginalDeps, imageId: string): Promise<void> {
  try {
    const keys = await deps.clearParts(imageId);
    await deps.removeObjects(keys);
  } catch {
    // Left-over pieces are removed by the sweep.
  }
}

export interface OriginalDownload {
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  dpi: number | null;
  /** True for a stored PNG original; false for the display picture of an older sample. */
  printQuality: boolean;
  fileName: string;
  parts: number;
}

export const LEGACY_ORIGINAL_NOTE =
  "Saved before print-quality export; re-save from the Studio for full resolution.";

function extensionFor(mimeType: string): string {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  return "jpg";
}

/** A safe file name: letters, digits and dashes only, whatever the design is called. */
export function printFileName(
  slug: string | null,
  imageId: string,
  size: { width: number; height: number },
  mimeType: string
): string {
  const cleaned = (slug ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  const name = cleaned || `sample-${imageId.replace(/[^0-9a-f]/g, "").slice(0, 8)}`;
  return `thibut-${name}-print-${size.width}x${size.height}.${extensionFor(mimeType)}`;
}

/**
 * What "Download for print" gives: the stored original, or, for a sample saved before
 * originals existed, the picture that was stored then (the best there is).
 */
export async function originalDownload(
  deps: PrintOriginalDeps,
  imageId: unknown
): Promise<OriginalResult<{ download: OriginalDownload }>> {
  if (typeof imageId !== "string" || !UUID.test(imageId)) return refuse(404, "Not found");
  const image = await deps.findImage(imageId);
  if (!image || image.deletedAt) return refuse(404, "Not found");
  const slug = image.designId ? await deps.designSlug(image.designId).catch(() => null) : null;
  const original = await deps.findOriginal(imageId);
  const source = original
    ? { ...original, printQuality: original.lossless }
    : {
        objectKey: image.objectKey,
        mimeType: image.mimeType,
        width: image.width,
        height: image.height,
        sizeBytes: image.sizeBytes,
        dpi: null,
        printQuality: false,
      };
  if (!(source.sizeBytes > 0) || source.sizeBytes > ORIGINAL_MAX_BYTES) return refuse(404, "Not found");
  return {
    ok: true,
    download: {
      objectKey: source.objectKey,
      mimeType: source.mimeType,
      sizeBytes: source.sizeBytes,
      width: source.width,
      height: source.height,
      dpi: source.dpi,
      printQuality: source.printQuality,
      fileName: printFileName(slug, imageId, source, source.mimeType),
      parts: partCount(source.sizeBytes, DOWNLOAD_PART_BYTES),
    },
  };
}

/** One piece of the download. */
export async function originalDownloadPart(
  deps: PrintOriginalDeps,
  imageId: unknown,
  part: unknown
): Promise<OriginalResult<{ bytes: Uint8Array; download: OriginalDownload }>> {
  const found = await originalDownload(deps, imageId);
  if (!found.ok) return found;
  const { download } = found;
  if (!wholeNumber(part, 0, download.parts - 1)) return refuse(404, "Not found");
  const start = part * DOWNLOAD_PART_BYTES;
  const length = Math.min(DOWNLOAD_PART_BYTES, download.sizeBytes - start);
  const bytes = await deps.readRange(download.objectKey, start, length);
  if (!bytes || bytes.byteLength !== length) return refuse(503, "The file could not be read. Try again.");
  return { ok: true, bytes, download };
}
