import "server-only";
/**
 * Reading and deleting privately stored custom order files (photos, references, proofs).
 * Callers have already decided the reader may see the file; this module only fetches bytes.
 * It never returns or logs a storage address, and only accepts addresses of the two kinds
 * the upload service writes: the private Blob store, or the local private folder used
 * outside production.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { UploadService } from "@/lib/services/UploadService";
import { proofDisplayKey } from "@/lib/catalog/proofDisplayCopy";
import type { PrivateFileStore } from "./workflow-ports";

const LOCAL_PRIVATE_PREFIX = "local-private://";
const LOCAL_PRIVATE_ROOT = path.resolve(process.cwd(), ".local-private-uploads");
/** Proof and photo images are at most a few megabytes; anything larger is not ours. */
const MAX_READ_BYTES = 12 * 1024 * 1024;

function blobToken(): string | null {
  return (
    process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
    process.env.VERCEL_BLOB_READ_WRITE_TOKEN?.trim() ||
    null
  );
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
  // A public store's files have public addresses: custom order files are never kept there.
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

export const privateFileStore: PrivateFileStore = {
  async read(objectKey) {
    if (objectKey.startsWith(LOCAL_PRIVATE_PREFIX)) {
      if (process.env.NODE_ENV === "production") return null;
      const local = await UploadService.readPrivateLocalObject(objectKey);
      return local ? new Uint8Array(local) : null;
    }
    const url = privateBlobUrl(objectKey);
    const token = blobToken();
    if (!url || !token) return null;
    try {
      const upstream = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!upstream.ok) return null;
      const bytes = new Uint8Array(await upstream.arrayBuffer());
      return bytes.byteLength > 0 && bytes.byteLength <= MAX_READ_BYTES ? bytes : null;
    } catch (error: unknown) {
      console.error(
        "[CustomOrders] Private file read failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return null;
    }
  },

  async remove(objectKey) {
    // A proof file has a display-size copy stored beside it (see catalog/proofDisplayCopy):
    // it goes first, so a copy never outlives its proof. If that fails the proof file is
    // kept and the caller's clean-up tries both again.
    const displayKey = proofDisplayKey(objectKey);
    if (displayKey && !(await removeOne(displayKey))) return false;
    return removeOne(objectKey);
  },
};

async function removeOne(objectKey: string): Promise<boolean> {
  {
    const local = localPath(objectKey);
    if (local) {
      if (process.env.NODE_ENV === "production") return false;
      try {
        await fs.rm(local, { force: true });
        return true;
      } catch {
        return false;
      }
    }
    const url = privateBlobUrl(objectKey);
    const token = blobToken();
    if (!url || !token) return false;
    try {
      const { del } = await import("@vercel/blob");
      await del(url.toString(), { token });
      return true;
    } catch (error: unknown) {
      console.error(
        "[CustomOrders] Private file delete failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return false;
    }
  }
}
