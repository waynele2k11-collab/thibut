/**
 * Browser side of the print original: sending it to the server in pieces, and fetching it
 * back in pieces for "Download for print". Each request and each answer stays under the
 * host's 4.5 MB limit. Used by the Admin Studio and the admin catalog pages only.
 */
import { DOWNLOAD_PART_BYTES, ORIGINAL_MAX_BYTES, ORIGINAL_PART_MAX_BYTES, partCount } from "./printOriginal";

function originalUrl(imageId: string): string {
  return `/api/admin/catalog-images/${encodeURIComponent(imageId)}/original`;
}

async function messageOf(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
  return body && typeof body.message === "string" && body.message ? body.message : fallback;
}

/** The byte ranges a file of `size` is cut into for sending. Pure. */
export function uploadSlices(size: number, partBytes = ORIGINAL_PART_MAX_BYTES): { start: number; end: number }[] {
  const slices: { start: number; end: number }[] = [];
  for (let start = 0; start < size; start += partBytes) {
    slices.push({ start, end: Math.min(size, start + partBytes) });
  }
  return slices;
}

/** How the upload proves it may store the file: the save that made the picture, or a replacement. */
export type PrintOriginalGrant = { saveKey: string } | { replace: true };

/**
 * Sends a print original (a PNG) for a saved catalog picture. Throws with a message to show.
 * `grant`: the save key of the save that just created the picture, or `{ replace: true }`
 * from "Replace print original" after the administrator confirmed.
 */
export async function uploadPrintOriginal(
  imageId: string,
  png: Uint8Array,
  dpi: number,
  grant: PrintOriginalGrant
): Promise<{ width: number; height: number; sizeBytes: number }> {
  if (png.byteLength === 0) throw new Error("The print file is empty.");
  if (png.byteLength > ORIGINAL_MAX_BYTES) throw new Error("The print file is too large to store.");
  const slices = uploadSlices(png.byteLength);
  const uploadKey = crypto.randomUUID();
  const proof = "replace" in grant ? "&replace=1" : `&save=${encodeURIComponent(grant.saveKey)}`;
  for (let part = 0; part < slices.length; part += 1) {
    const { start, end } = slices[part];
    const response = await fetch(
      `${originalUrl(imageId)}?upload=${uploadKey}&part=${part}&of=${slices.length}&size=${png.byteLength}${proof}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: new Blob([png.subarray(start, end) as BlobPart]),
      }
    );
    if (!response.ok) throw new Error(await messageOf(response, "The print file could not be stored."));
  }
  const done = await fetch(`${originalUrl(imageId)}/complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      upload: uploadKey,
      parts: slices.length,
      dpi,
      ...("replace" in grant ? { replace: true } : { save: grant.saveKey }),
    }),
  });
  if (!done.ok) throw new Error(await messageOf(done, "The print file could not be stored."));
  const body = (await done.json().catch(() => null)) as
    | { ok?: boolean; width?: number; height?: number; sizeBytes?: number }
    | null;
  if (!body || body.ok !== true) throw new Error("The print file could not be stored.");
  return { width: Number(body.width), height: Number(body.height), sizeBytes: Number(body.sizeBytes) };
}

export interface PrintOriginalInfo {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  dpi: number | null;
  parts: number;
  printQuality: boolean;
  note: string | null;
}

/** Fetches the print original piece by piece and returns it as one file. */
export async function fetchPrintOriginal(imageId: string): Promise<{ info: PrintOriginalInfo; blob: Blob }> {
  const infoResponse = await fetch(`${originalUrl(imageId)}?info=1`, { cache: "no-store" });
  if (!infoResponse.ok) throw new Error("The print file was not found. Sign in again and retry.");
  const info = (await infoResponse.json()) as PrintOriginalInfo;
  const expected = partCount(info.sizeBytes, DOWNLOAD_PART_BYTES);
  if (!(info.sizeBytes > 0) || info.parts !== expected) throw new Error("The print file could not be read.");
  const pieces: BlobPart[] = [];
  let total = 0;
  for (let part = 0; part < info.parts; part += 1) {
    const response = await fetch(`${originalUrl(imageId)}?part=${part}`, { cache: "no-store" });
    if (!response.ok) throw new Error("The print file could not be read. Try again.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    total += bytes.byteLength;
    pieces.push(bytes as BlobPart);
  }
  if (total !== info.sizeBytes) throw new Error("The print file arrived incomplete. Try again.");
  return { info, blob: new Blob(pieces, { type: info.mimeType }) };
}
