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
