import "server-only";
/**
 * Writing a generated image to private storage exactly as it is (no re-encode): the private
 * Blob store, or outside production the same local private folder the upload service uses,
 * so `privateFileStore` reads and deletes it like any other private file. Never a public
 * address. The bytes were already checked to be a JPEG or PNG of a known pixel size.
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const LOCAL_PRIVATE_ROOT = path.resolve(process.cwd(), ".local-private-uploads");
const LOCAL_PRIVATE_PREFIX = "local-private://";

/** Stores the bytes; the storage key, or null when they could not be stored. */
export async function writePrivateImage(
  folder: "custom-request-concepts" | "design-help-temp",
  bytes: Uint8Array,
  mimeType: "image/jpeg" | "image/png",
  /** Read from the environment by the caller (runtime.server.ts), the one file that does. */
  site: { blobToken: string | null; production: boolean }
): Promise<string | null> {
  const fileName = `${crypto.randomUUID()}.${mimeType === "image/png" ? "png" : "jpg"}`;
  const token = site.blobToken;
  if (token) {
    try {
      const { put } = await import("@vercel/blob");
      const blob = await put(`${folder}/${fileName}`, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
        access: "private",
        addRandomSuffix: true,
        contentType: mimeType,
        token,
      });
      return blob.url;
    } catch (error: unknown) {
      console.error("[DesignHelp] Private image write failed:", error instanceof Error ? error.name : "UnknownError");
      if (site.production) return null;
    }
  } else if (site.production) {
    // Production never falls back to the local disk.
    return null;
  }
  try {
    const dir = path.resolve(LOCAL_PRIVATE_ROOT, folder);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.resolve(dir, fileName), bytes);
    return `${LOCAL_PRIVATE_PREFIX}${folder}/${fileName}`;
  } catch (error: unknown) {
    console.error("[DesignHelp] Private local write failed:", error instanceof Error ? error.name : "UnknownError");
    return null;
  }
}
