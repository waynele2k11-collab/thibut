import "server-only";
/**
 * Private storage for catalog picture files that are not plain image uploads: the sized
 * display files, the print original and the pieces of an original being uploaded. Callers
 * have already decided the file may be written or read; this module only moves bytes. It
 * never returns a public address and never logs a storage address.
 *
 * The same two places the upload service uses: the private Blob store, or the local private
 * folder outside production.
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const LOCAL_PRIVATE_PREFIX = "local-private://";
const LOCAL_PRIVATE_ROOT = path.resolve(process.cwd(), ".local-private-uploads");

function blobToken(): string | null {
  return (
    process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
    process.env.VERCEL_BLOB_READ_WRITE_TOKEN?.trim() ||
    null
  );
}

function safeFolder(folder: string): string | null {
  return /^[a-z0-9-]{1,64}$/.test(folder) ? folder : null;
}

function safeExtension(extension: string): string | null {
  return /^[a-z0-9]{1,5}$/.test(extension) ? extension : null;
}

/** The address as a private Blob store URL, or null when it is anything else. */
function privateBlobUrl(objectKey: string): URL | null {
  let url: URL;
  try {
    url = new URL(objectKey);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || !host.endsWith(".blob.vercel-storage.com")) return null;
  if (host.endsWith(".public.blob.vercel-storage.com")) return null;
  return url;
}

function localPath(objectKey: string): string | null {
  if (!objectKey.startsWith(LOCAL_PRIVATE_PREFIX)) return null;
  const relative = objectKey.slice(LOCAL_PRIVATE_PREFIX.length);
  if (!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/.test(relative)) return null;
  const resolved = path.resolve(LOCAL_PRIVATE_ROOT, relative);
  return resolved.startsWith(LOCAL_PRIVATE_ROOT + path.sep) ? resolved : null;
}

/**
 * Stores bytes privately under a server-chosen name and returns the storage address, or null
 * when storage is not available. In production there is no local fallback.
 */
export async function putPrivateObject(
  bytes: Uint8Array,
  folder: string,
  extension: string,
  contentType: string
): Promise<string | null> {
  const folderName = safeFolder(folder);
  const ext = safeExtension(extension);
  if (!folderName || !ext || bytes.byteLength === 0) return null;
  const fileName = `${crypto.randomUUID()}.${ext}`;
  const token = blobToken();
  if (token) {
    try {
      const { put } = await import("@vercel/blob");
      const blob = await put(`${folderName}/${fileName}`, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
        access: "private",
        addRandomSuffix: true,
        contentType,
        token,
      });
      return blob.url;
    } catch (error: unknown) {
      console.error("[CatalogObjects] Private store write failed:", error instanceof Error ? error.name : "UnknownError");
      if (process.env.NODE_ENV === "production") return null;
    }
  } else if (process.env.NODE_ENV === "production") {
    return null;
  }
  try {
    const directory = path.resolve(LOCAL_PRIVATE_ROOT, folderName);
    if (!directory.startsWith(LOCAL_PRIVATE_ROOT + path.sep)) return null;
    await fs.mkdir(directory, { recursive: true });
    const target = path.resolve(directory, fileName);
    if (!target.startsWith(directory + path.sep)) return null;
    await fs.writeFile(target, bytes);
    return `${LOCAL_PRIVATE_PREFIX}${folderName}/${fileName}`;
  } catch {
    return null;
  }
}

/**
 * Stores bytes privately at exactly this address, replacing what is there. For a file whose
 * address is worked out from another file's (a proof's display copy), so it can be found
 * again without a database row. The address must be one of ours: a local private path, or a
 * path in the private Blob store this server writes to. False when it was not stored.
 */
export async function putPrivateObjectAt(objectKey: string, bytes: Uint8Array, contentType: string): Promise<boolean> {
  if (bytes.byteLength === 0) return false;
  const local = localPath(objectKey);
  if (local) {
    if (process.env.NODE_ENV === "production") return false;
    try {
      await fs.mkdir(path.dirname(local), { recursive: true });
      await fs.writeFile(local, bytes);
      return true;
    } catch {
      return false;
    }
  }
  const url = privateBlobUrl(objectKey);
  const token = blobToken();
  if (!url || !token) return false;
  const pathname = url.pathname.replace(/^\/+/, "");
  if (!/^[a-z0-9-]{1,64}\/[a-zA-Z0-9._-]{1,200}$/.test(pathname)) return false;
  try {
    const { put, del } = await import("@vercel/blob");
    const blob = await put(pathname, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType,
      token,
    });
    if (blob.url === url.toString()) return true;
    // The token writes to another store than the address names: the file would never be
    // found again at this address, so it is not kept.
    await del(blob.url, { token }).catch(() => undefined);
    return false;
  } catch (error: unknown) {
    console.error("[CatalogObjects] Private store write failed:", error instanceof Error ? error.name : "UnknownError");
    return false;
  }
}

/**
 * Reads `length` bytes from `start` of a privately stored file (the whole file when `length`
 * is null). Null when the file is missing, larger than `maxBytes`, or not one of ours.
 */
export async function readPrivateObject(
  objectKey: string,
  maxBytes: number,
  range: { start: number; length: number } | null = null
): Promise<Uint8Array | null> {
  if (range && (!Number.isInteger(range.start) || !Number.isInteger(range.length) || range.start < 0 || range.length < 1)) {
    return null;
  }
  const local = localPath(objectKey);
  if (local) {
    if (process.env.NODE_ENV === "production") return null;
    try {
      const stat = await fs.stat(local);
      if (!stat.isFile() || stat.size === 0 || stat.size > maxBytes) return null;
      if (!range) return new Uint8Array(await fs.readFile(local));
      if (range.start + range.length > stat.size) return null;
      const handle = await fs.open(local, "r");
      try {
        const buffer = Buffer.alloc(range.length);
        const { bytesRead } = await handle.read(buffer, 0, range.length, range.start);
        return bytesRead === range.length ? new Uint8Array(buffer) : null;
      } finally {
        await handle.close();
      }
    } catch {
      return null;
    }
  }
  const url = privateBlobUrl(objectKey);
  const token = blobToken();
  if (!url || !token) return null;
  try {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (range) headers.Range = `bytes=${range.start}-${range.start + range.length - 1}`;
    const upstream = await fetch(url.toString(), {
      headers,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (!upstream.ok) return null;
    const declared = Number(upstream.headers.get("content-length") ?? "0");
    if (declared > maxBytes) return null;
    const bytes = new Uint8Array(await upstream.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) return null;
    if (!range) return bytes;
    // 206: the store sent just the range. 200: it sent the whole file; cut the range out.
    if (upstream.status === 206) return bytes.byteLength === range.length ? bytes : null;
    if (range.start + range.length > bytes.byteLength) return null;
    return bytes.subarray(range.start, range.start + range.length);
  } catch (error: unknown) {
    console.error("[CatalogObjects] Private store read failed:", error instanceof Error ? error.name : "UnknownError");
    return null;
  }
}
