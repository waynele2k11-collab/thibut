import "server-only";
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { ensureCatalogImageVariants, saveSampleDeps } from "@/lib/catalog/catalogImageStore";
import { catalogImagePath, objectKeyInFolder } from "@/lib/catalog/catalogImages";
import { PLATFORM_CREATOR_SLUG } from "@/lib/catalog/divisions";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import { checkUploadCandidate } from "@/lib/custom-orders/upload-rules";
import { UploadService } from "@/lib/services/UploadService";
import {
  ARTIST_PICTURE_MAX_BYTES,
  ARTIST_PICTURE_MAX_LABEL,
  ARTIST_PROOF_FOLDER,
  ARTIST_PROOF_MAX_BYTES,
  ARTIST_PROOF_MAX_DIMENSION,
  ARTIST_PROOF_MAX_LABEL,
  ARTISTS_MIGRATION_TEXT,
  artistPublishRefusal,
  isArtStyle,
  isArtistSchemaMissing,
} from "./artist";
import {
  isManagedArtist,
  loadArtistForAdmin,
  loadDesignProofFile,
  loadPublishFacts,
  saveDesignArtStyle,
  saveDesignProof,
  setArtistPicture,
} from "./artistStore";

/**
 * What the admin does with artists' files and with a design's artist. Server only; every
 * caller (an action or a route) has checked the administrator's session first.
 *
 * Nothing here sends a file or a word to an AI service, and nothing here gives a proof
 * picture a public address: a proof is stored in its own private folder and read only by
 * readDesignProof below, which the admin route calls.
 */

export type AdminFileResult = { ok: true } | { ok: false; status: number; message: string };

function refuse(status: number, message: string): AdminFileResult {
  return { ok: false, status, message };
}

/**
 * Stores an artist's profile picture or seal: checked by its first bytes, decoded and
 * re-written (which removes camera data), stored privately like every catalog picture, and
 * recorded on the artist. The public picture route sends it only while the artist is shown.
 */
export async function saveArtistPicture(artistId: string, bytes: Uint8Array): Promise<AdminFileResult> {
  if (bytes.byteLength > ARTIST_PICTURE_MAX_BYTES) return refuse(413, `The picture is larger than ${ARTIST_PICTURE_MAX_LABEL}.`);
  const candidate = checkUploadCandidate(bytes);
  if (!candidate.ok) return refuse(400, candidate.message);
  let artist: Awaited<ReturnType<typeof loadArtistForAdmin>>;
  try {
    artist = await loadArtistForAdmin(artistId);
  } catch (error: unknown) {
    return refuse(503, isArtistSchemaMissing(error) ? ARTISTS_MIGRATION_TEXT : "The artist could not be read. Try again.");
  }
  if (!artist) return refuse(404, "Artist not found.");
  const stored = await saveSampleDeps.storeImage(bytes);
  if (!stored.ok) {
    return refuse(stored.reason === "bad-image" ? 400 : 503, stored.reason === "bad-image" ? "That file could not be read as a picture." : "Picture storage is not available right now. Nothing was saved.");
  }
  const record = await saveSampleDeps.recordImage(stored.image, crypto.randomUUID());
  const path = catalogImagePath({ id: record.id, ...stored.image });
  if (!path) {
    await saveSampleDeps.discardImage(record.id).catch(() => undefined);
    return refuse(500, "The picture could not be recorded. Try again.");
  }
  // The earlier picture, if any, is no longer used by anyone: the clean-up of unused
  // pictures removes its files later.
  await setArtistPicture(artistId, path);
  await ensureCatalogImageVariants(record.id);
  return { ok: true };
}

/**
 * Stores a design's private proof picture (a photo of the original or of the work in
 * progress). The design must be one the admin manages. The earlier proof file is removed.
 */
export async function saveDesignProofUpload(designId: string, bytes: Uint8Array): Promise<AdminFileResult> {
  if (bytes.byteLength > ARTIST_PROOF_MAX_BYTES) return refuse(413, `The picture is larger than ${ARTIST_PROOF_MAX_LABEL}.`);
  const candidate = checkUploadCandidate(bytes);
  if (!candidate.ok) return refuse(400, candidate.message);
  const design = await prisma.design.findUnique({
    where: { id: designId },
    select: { id: true, creatorId: true, creator: { select: { slug: true } } },
  });
  if (!design) return refuse(404, "Design not found.");
  if (design.creator.slug !== PLATFORM_CREATOR_SLUG && !(await isManagedArtist(design.creatorId))) {
    return refuse(404, "Design not found.");
  }
  const stored = await UploadService.uploadImage(bytes, "proof", ARTIST_PROOF_FOLDER, {
    maxBytes: ARTIST_PROOF_MAX_BYTES,
    maxDimension: ARTIST_PROOF_MAX_DIMENSION,
  });
  if (!stored.success || !stored.objectKey || !stored.mimeType || !stored.sha256) {
    return refuse(stored.statusCode === 400 ? 400 : 503, stored.statusCode === 400 ? "That file could not be read as a picture." : "Picture storage is not available right now. Nothing was saved.");
  }
  // Only ever a file in the proof folder is recorded, whatever the storage answered.
  if (!objectKeyInFolder(stored.objectKey, ARTIST_PROOF_FOLDER)) {
    await privateFileStore.remove(stored.objectKey).catch(() => undefined);
    return refuse(500, "The picture could not be recorded. Try again.");
  }
  try {
    const replaced = await saveDesignProof(designId, {
      objectKey: stored.objectKey,
      mimeType: stored.mimeType,
      sha256: stored.sha256,
    });
    if (replaced && objectKeyInFolder(replaced, ARTIST_PROOF_FOLDER)) {
      await privateFileStore.remove(replaced).catch(() => undefined);
    }
  } catch (error: unknown) {
    await privateFileStore.remove(stored.objectKey).catch(() => undefined);
    return refuse(503, isArtistSchemaMissing(error) ? ARTISTS_MIGRATION_TEXT : "The proof could not be recorded. Try again.");
  }
  return { ok: true };
}

/** The proof file of a design, for the admin route. Null when there is none or it cannot be read. */
export async function readDesignProof(designId: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  let file: Awaited<ReturnType<typeof loadDesignProofFile>>;
  try {
    file = await loadDesignProofFile(designId);
  } catch {
    return null;
  }
  // Only the proof folder is ever read here, whatever a row may hold.
  if (!file || !objectKeyInFolder(file.objectKey, ARTIST_PROOF_FOLDER)) return null;
  if (file.mimeType !== "image/png" && file.mimeType !== "image/webp" && file.mimeType !== "image/jpeg") return null;
  const bytes = await privateFileStore.read(file.objectKey);
  return bytes ? { bytes, mimeType: file.mimeType } : null;
}

export type AssignArtistResult = { ok: true; title: string; artistOwned: boolean } | { ok: false; message: string };

/**
 * Says who made a design: one of the admin's artists (with the design's art style), or the
 * shop itself (`artistId` empty). Changes the design's owner and nothing else about it.
 *
 * A published design can be given to an artist only when everything publishing asks for is
 * already there (the artist's hand-made confirmation and the design's proof); otherwise it
 * must be hidden first, so the shop never shows an artist's work without them.
 */
export async function assignDesignArtist(input: {
  designId: string;
  artistId: string;
  artStyle: string;
}): Promise<AssignArtistResult> {
  const platform = await prisma.creatorProfile.findUnique({ where: { slug: PLATFORM_CREATOR_SLUG }, select: { id: true } });
  if (!platform) return { ok: false, message: "Platform creator missing. Run the keepsake seed first." };
  const design = await prisma.design.findUnique({
    where: { id: input.designId },
    select: { id: true, title: true, creatorId: true, status: true, visibility: true },
  });
  if (!design) return { ok: false, message: "Design not found." };
  if (design.creatorId !== platform.id && !(await isManagedArtist(design.creatorId))) {
    return { ok: false, message: "Design not found." };
  }
  const toShop = input.artistId.trim() === "";
  if (toShop) {
    if (design.creatorId !== platform.id) {
      await prisma.design.update({ where: { id: design.id }, data: { creatorId: platform.id } });
    }
    return { ok: true, title: design.title, artistOwned: false };
  }
  if (!(await isManagedArtist(input.artistId))) return { ok: false, message: "Choose an artist from the list." };
  if (!isArtStyle(input.artStyle)) return { ok: false, message: "Choose the design’s art style." };
  const published = design.status === "PUBLISHED" && design.visibility === "PUBLIC";
  if (published) {
    const read = await loadPublishFacts(design.id, input.artistId, platform.id);
    const refusal = read.ok
      ? artistPublishRefusal({ ...read.facts, hasArtStyle: true })
      : "The artist records could not be read just now. Nothing was changed. Try again.";
    if (refusal) {
      return { ok: false, message: `${refusal} This design is shown in the shop: hide it first, or complete this, then choose the artist again.` };
    }
  }
  try {
    await saveDesignArtStyle(design.id, input.artStyle);
  } catch (error: unknown) {
    return { ok: false, message: isArtistSchemaMissing(error) ? ARTISTS_MIGRATION_TEXT : "The art style could not be saved. Nothing was changed. Try again." };
  }
  if (design.creatorId !== input.artistId) {
    await prisma.design.update({ where: { id: design.id }, data: { creatorId: input.artistId } });
  }
  return { ok: true, title: design.title, artistOwned: true };
}
