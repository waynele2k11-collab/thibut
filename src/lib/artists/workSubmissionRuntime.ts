import "server-only";
/**
 * Runtime wiring for artist work submissions (Wave 1 / Stage B): sharp image re-encoding,
 * private object storage, private file reading for owning artist or admin, and wiring the
 * catalog publishing bridge (`@/lib/catalog/publishArtistWork`).
 *
 * Security & rights invariants:
 *  - Every uploaded file is decoded and re-encoded via sharp (per-kind pixel cap, EXIF
 *    stripped, output byte size bounded <= 4 MB) before private storage.
 *  - ZERO catalog table writes or AI calls in this file (`tests/artists.test.ts` and
 *    `tests/artist-work-no-ai.test.ts`).
 */
import crypto from "node:crypto";
import sharp from "sharp";
import { objectKeyInFolder } from "@/lib/catalog/catalogImages";
import { putPrivateObject, readPrivateObject } from "@/lib/catalog/catalogObjects";
import { workPublishPort } from "@/lib/catalog/publishArtistWork";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import {
  WORK_ARTWORK_FOLDER,
  WORK_ARTWORK_MAX_BYTES,
  WORK_ARTWORK_MAX_DIMENSION,
  WORK_PROOF_FOLDER,
  WORK_PROOF_MAX_BYTES,
  WORK_PROOF_MAX_DIMENSION,
  type EncodedWorkImage,
  type WorkFileKind,
  type WorkFilePort,
  type WorkSubmissionDeps,
} from "./workSubmission";
import { prismaWorkSubmissionStore, submissionFileMeta } from "./workSubmissionStore";

const ALLOWED_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);
const ALLOWED_FORMATS = new Set(["png", "jpeg", "webp"]);

function extForMime(mimeType: EncodedWorkImage["mimeType"]): string {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/jpeg") return "jpg";
  return "webp";
}

function sha256Hex(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

/**
 * Decodes and re-encodes an uploaded image through sharp, normalizing orientation, stripping
 * EXIF/camera metadata, enforcing per-kind pixel caps, and guaranteeing the output fits
 * within `maxBytes` so private reads never fail (W1-H3).
 */
async function encodeWorkImage(bytes: Uint8Array, kind: WorkFileKind): Promise<EncodedWorkImage | null> {
  try {
    const maxDim = kind === "artwork" ? WORK_ARTWORK_MAX_DIMENSION : WORK_PROOF_MAX_DIMENSION;
    const maxBytes = kind === "artwork" ? WORK_ARTWORK_MAX_BYTES : WORK_PROOF_MAX_BYTES;
    const limitInputPixels = maxDim * maxDim;

    const meta = await sharp(Buffer.from(bytes), { limitInputPixels, failOn: "error" }).metadata();
    if (!meta.format || !ALLOWED_FORMATS.has(meta.format) || !meta.width || !meta.height) return null;

    const buildBase = () =>
      sharp(Buffer.from(bytes), { limitInputPixels, failOn: "error" })
        .rotate()
        .resize({ width: maxDim, height: maxDim, fit: "inside", withoutEnlargement: true });

    const attempts: Array<() => Promise<{ data: Buffer; info: sharp.OutputInfo; mimeType: EncodedWorkImage["mimeType"] }>> = [];
    if (kind === "artwork" && meta.format === "png") {
      attempts.push(async () => ({ ...(await buildBase().png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })), mimeType: "image/png" }));
    } else if (meta.format === "jpeg") {
      attempts.push(async () => ({
        ...(await buildBase().jpeg({ quality: kind === "artwork" ? 90 : 84, mozjpeg: true }).toBuffer({ resolveWithObject: true })),
        mimeType: "image/jpeg",
      }));
    }
    attempts.push(async () => ({
      ...(await buildBase().webp({ quality: kind === "artwork" ? 88 : 82 }).toBuffer({ resolveWithObject: true })),
      mimeType: "image/webp",
    }));
    attempts.push(async () => ({
      ...(await buildBase().webp({ quality: 76 }).toBuffer({ resolveWithObject: true })),
      mimeType: "image/webp",
    }));

    for (const run of attempts) {
      const { data, info, mimeType } = await run();
      if (info.width > 0 && info.height > 0 && data.byteLength > 0 && data.byteLength <= maxBytes) {
        const out = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        return {
          bytes: out,
          mimeType,
          width: info.width,
          height: info.height,
          sha256: sha256Hex(out),
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export const workFilePort: WorkFilePort = {
  encode: encodeWorkImage,
  async store(encoded, kind) {
    const folder = kind === "artwork" ? WORK_ARTWORK_FOLDER : WORK_PROOF_FOLDER;
    return putPrivateObject(encoded.bytes, folder, extForMime(encoded.mimeType), encoded.mimeType);
  },
  async remove(objectKey) {
    if (objectKeyInFolder(objectKey, WORK_ARTWORK_FOLDER) || objectKeyInFolder(objectKey, WORK_PROOF_FOLDER)) {
      await privateFileStore.remove(objectKey);
    }
  },
};

export function workSubmissionDeps(): WorkSubmissionDeps {
  return {
    store: prismaWorkSubmissionStore,
    files: workFilePort,
    publish: workPublishPort,
    now: () => new Date(),
  };
}

/** Reads a private submission file for the OWNING artist only. Returns null for any other artist. */
export async function readArtistWorkFile(
  creatorId: string,
  submissionId: string,
  kind: WorkFileKind
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  let submission;
  try {
    submission = await prismaWorkSubmissionStore.loadForCreator(submissionId, creatorId);
  } catch {
    return null;
  }
  if (!submission) return null;
  return readSubmissionFileFromRow(submission, kind);
}

/** Reads a private submission file for the signed-in administrator. */
export async function readAdminWorkFile(
  submissionId: string,
  kind: WorkFileKind
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  let submission;
  try {
    submission = await prismaWorkSubmissionStore.loadById(submissionId);
  } catch {
    return null;
  }
  if (!submission) return null;
  return readSubmissionFileFromRow(submission, kind);
}

async function readSubmissionFileFromRow(
  submission: Awaited<ReturnType<typeof prismaWorkSubmissionStore.loadById>>,
  kind: WorkFileKind
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  if (!submission) return null;
  const meta = submissionFileMeta(submission, kind);
  if (!meta) return null;
  const folder = kind === "artwork" ? WORK_ARTWORK_FOLDER : WORK_PROOF_FOLDER;
  if (!objectKeyInFolder(meta.objectKey, folder) || !ALLOWED_MIMES.has(meta.mimeType)) return null;
  const maxBytes = kind === "artwork" ? WORK_ARTWORK_MAX_BYTES : WORK_PROOF_MAX_BYTES;
  const bytes = await readPrivateObject(meta.objectKey, maxBytes);
  if (!bytes || bytes.byteLength === 0) return null;
  return { bytes, mimeType: meta.mimeType };
}
