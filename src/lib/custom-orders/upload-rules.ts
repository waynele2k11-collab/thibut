/**
 * What a customer may upload with a custom order (docs/CUSTOM_ORDER_PLAN.md, section 9). Pure.
 *
 * This is the first gate: size and file signature, read from the bytes, never from the file
 * name or the type the browser claims. The second gate is the storage service, which decodes
 * the pixels and writes a fresh image (dropping EXIF, GPS and anything hidden after the image
 * data). A file must pass both.
 */

export const UPLOAD_PURPOSES = ["PHOTO", "REFERENCE"] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

export function isUploadPurpose(value: unknown): value is UploadPurpose {
  return typeof value === "string" && (UPLOAD_PURPOSES as readonly string[]).includes(value);
}

/**
 * One image per request, and the hosting platform refuses a request body over 4.5 MB before
 * our code runs. 4 MB leaves room for the form wrapping around the file. The browser makes
 * larger photos smaller before sending (see CustomRequestForm); this is still the authority.
 */
export const MAX_UPLOAD_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_UPLOAD_FILE_LABEL = "4 MB";
/** The whole upload request (the file plus the form wrapping) may be at most this large. */
export const MAX_UPLOAD_BODY_BYTES = MAX_UPLOAD_FILE_BYTES + 64 * 1024;
/**
 * The most the admin can set for images per visit to the form. The working number is the
 * setting `maxUploadsPerSession` (default 8: five photos and three references).
 */
export const MAX_UPLOADS_PER_SESSION = 16;
export const MAX_PHOTOS = 5;
export const MAX_REFERENCE_UPLOADS = 3;
/**
 * An uploaded image that no request claimed may be deleted after this long. A visit to the
 * form is good for two hours, so three hours is safely past the last moment it could be sent.
 */
export const ORPHAN_UPLOAD_HOURS = 3;
export const MAX_UPLOAD_TOTAL_BYTES = 30 * 1024 * 1024;
/**
 * The second gate decodes the pixels. An image over about 40 megapixels (6400 x 6400) is
 * refused before it is decoded, and the re-written image may be at most 8 MB.
 */
export const MAX_UPLOAD_DIMENSION = 6400;
export const MAX_STORED_IMAGE_BYTES = 8 * 1024 * 1024;
/** One fixed sentence for every cap, so nothing about the site's load is given away. */
export const UPLOAD_REFUSED_MESSAGE =
  "We cannot take more images right now. Please try again later, or email your photos to us.";

export type SniffedUpload = "jpeg" | "png" | "webp" | "heic" | "gif" | "svg" | "pdf" | "unknown";

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let out = "";
  for (let i = start; i < start + length && i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/** Names the format from the leading bytes. */
export function sniffUpload(bytes: Uint8Array): SniffedUpload {
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === "PNG" &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return "webp";
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4);
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1", "avif"].includes(brand)) {
      return "heic";
    }
  }
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")) {
    return "gif";
  }
  if (bytes.length >= 5 && ascii(bytes, 0, 5) === "%PDF-") return "pdf";
  const head = ascii(bytes, 0, 256).toLowerCase();
  if (head.includes("<svg") || head.trimStart().startsWith("<?xml")) return "svg";
  return "unknown";
}

export type UploadCheck =
  | { ok: true; format: "jpeg" | "png" | "webp" }
  | { ok: false; message: string };

export const UPLOAD_UNAVAILABLE_MESSAGE = "Photo upload is not available right now";

/** The first gate. The message is safe to show the customer; it never repeats the file name. */
export function checkUploadCandidate(bytes: Uint8Array): UploadCheck {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    return { ok: false, message: "That file is empty." };
  }
  if (bytes.length > MAX_UPLOAD_FILE_BYTES) {
    return { ok: false, message: `Each image must be ${MAX_UPLOAD_FILE_LABEL} or smaller.` };
  }
  const format = sniffUpload(bytes);
  if (format === "jpeg" || format === "png" || format === "webp") return { ok: true, format };
  if (format === "heic") {
    return {
      ok: false,
      message:
        "HEIC and AVIF photos are not accepted yet. Send a JPEG instead: on an iPhone, share the photo by email or set Camera, Formats to Most Compatible.",
    };
  }
  return { ok: false, message: "Only JPEG, PNG and WebP images are accepted." };
}

/** True when an upload that was never attached to a request is old enough to delete. */
export function orphanUploadExpired(
  createdAt: Date,
  claimedAt: Date | null | undefined,
  now: Date
): boolean {
  if (claimedAt) return false;
  return now.getTime() >= createdAt.getTime() + ORPHAN_UPLOAD_HOURS * 60 * 60 * 1000;
}

/** A name safe to show an admin: no path, no control characters, at most 60 characters. */
export function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== "string") return "image";
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = base
    .normalize("NFC")
    .replace(/[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿]/g, "")
    .replace(/[<>:"|?*]/g, "")
    .trim()
    .slice(0, 60);
  return clean || "image";
}
