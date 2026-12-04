/** Reading an image that the image service returned inside its answer. Pure. */

export interface DecodedImage {
  bytes: Uint8Array;
  mimeType: "image/jpeg" | "image/png";
}

/** The bytes of a `data:image/jpeg;base64,...` or `data:image/png;base64,...` address, or null. */
export function decodeImageDataUri(uri: string, maxBytes: number): DecodedImage | null {
  const match = /^data:(image\/jpeg|image\/png);base64,([A-Za-z0-9+/=]+)$/.exec(uri);
  if (!match) return null;
  // Four characters of base64 hold three bytes.
  if (match[2]!.length > Math.ceil(maxBytes / 3) * 4 + 4) return null;
  const bytes = new Uint8Array(Buffer.from(match[2]!, "base64"));
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) return null;
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (match[1] === "image/jpeg" ? !jpeg : !png) return null;
  return { bytes, mimeType: match[1] as DecodedImage["mimeType"] };
}

export type Base64Image = { ok: true; image: DecodedImage } | { ok: false; why: "too-large" | "unreadable" };

/** The bytes of a JPEG or PNG given as plain base64 (no "data:" prefix). */
export function decodeBase64Image(data: string, maxBytes: number): Base64Image {
  // Four characters of base64 hold three bytes.
  if (data.length > Math.ceil(maxBytes / 3) * 4 + 4) return { ok: false, why: "too-large" };
  if (data.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return { ok: false, why: "unreadable" };
  const bytes = new Uint8Array(Buffer.from(data, "base64"));
  if (bytes.byteLength === 0) return { ok: false, why: "unreadable" };
  if (bytes.byteLength > maxBytes) return { ok: false, why: "too-large" };
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (!jpeg && !png) return { ok: false, why: "unreadable" };
  return { ok: true, image: { bytes, mimeType: jpeg ? "image/jpeg" : "image/png" } };
}

/**
 * The pixel size written in a JPEG's or PNG's own header, or null when it cannot be found.
 * Reads a few bytes; the picture is not decoded.
 */
export function imagePixelSize(bytes: Uint8Array): { width: number; height: number } | null {
  const ok = (width: number, height: number) => (width > 0 && height > 0 && width <= 20_000 && height <= 20_000 ? { width, height } : null);
  // PNG: the first chunk is IHDR, with width and height as two 4-byte numbers.
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return ok(view.getUint32(16), view.getUint32(20));
  }
  // JPEG: walk the segments to the frame header (SOF0 to SOF15, without DHT, JPG and DAC).
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1]!;
      if (marker === 0xff) {
        at += 1;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) return null;
      const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
      if (length < 2) return null;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return ok((bytes[at + 7]! << 8) | bytes[at + 8]!, (bytes[at + 5]! << 8) | bytes[at + 6]!);
      }
      at += 2 + length;
    }
  }
  return null;
}
