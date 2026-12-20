import "server-only";
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { objectKeyInFolder } from "@/lib/catalog/catalogImages";
import { putPrivateObject } from "@/lib/catalog/catalogObjects";
import { PLATFORM_CREATOR_SLUG } from "@/lib/catalog/divisions";
import { webpRendition } from "@/lib/catalog/imageRenditions";
import { ARTWORK_IMAGE_KIND } from "@/lib/catalog/uploadedDesign";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import { checkUploadCandidate } from "@/lib/custom-orders/upload-rules";
import { UploadService } from "@/lib/services/UploadService";
import {
  ARTIST_PICTURE_FOLDER,
  ARTIST_PICTURE_MAX_INPUT_PIXELS,
  ARTIST_PICTURE_MIME,
  ARTIST_PICTURE_QUALITY,
  ARTIST_PICTURE_WIDTH,
  ARTIST_PROOF_FOLDER,
  ARTIST_PROOF_MAX_BYTES,
  ARTIST_PROOF_MAX_DIMENSION,
  ARTIST_PROOF_MAX_LABEL,
  ARTISTS_MIGRATION_TEXT,
  ASSIGN_NEEDS_UPLOADED_ARTWORK,
  artistPublishRefusal,
  isArtistSchemaMissing,
} from "./artist";
import { artListIdsOf } from "./artLists";
import { saveArtistPictureWith, type SaveArtistPictureDeps } from "./artistPicture";
import {
  designHasVietnameseText,
  isManagedArtist,
  loadArtistForAdmin,
  loadDesignProofFile,
  loadPublishFacts,
  missingMigrationText,
  saveDesignLists,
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
 * How an artist's picture is stored here: written again as one WebP file, kept in the
 * artist-picture folder of the private store, recorded on the artist. Never the catalog's
 * picture table: see src/lib/artists/artistPicture.ts for why (review M2).
 */
export const artistPictureDeps: SaveArtistPictureDeps = {
  async artistExists(artistId) {
    return (await loadArtistForAdmin(artistId)) !== null;
  },
  async encode(bytes) {
    const made = await webpRendition(bytes, ARTIST_PICTURE_WIDTH, ARTIST_PICTURE_QUALITY, ARTIST_PICTURE_MAX_INPUT_PIXELS);
    return made ? made.bytes : null;
  },
  store: (bytes) => putPrivateObject(bytes, ARTIST_PICTURE_FOLDER, "webp", ARTIST_PICTURE_MIME),
  async remove(objectKey) {
    // Only ever a file in the artist-picture folder is removed here.
    if (objectKeyInFolder(objectKey, ARTIST_PICTURE_FOLDER)) await privateFileStore.remove(objectKey);
  },
  record: (artistId, picture) => setArtistPicture(artistId, picture),
  newId: () => crypto.randomUUID(),
};

/**
 * Stores an artist's profile picture or seal: checked by its first bytes, decoded and
 * re-written (which removes camera data), stored privately in its own folder, and recorded
 * on the artist. The public route /artist-picture/<id> sends it only while the artist is
 * shown.
 */
export function saveArtistPicture(artistId: string, bytes: Uint8Array): Promise<AdminFileResult> {
  return saveArtistPictureWith(artistPictureDeps, artistId, bytes);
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

export type AssignArtistResult =
  | {
      ok: true;
      title: string;
      artistOwned: boolean;
      /**
       * True when the design was the shop's own, already had Vietnamese text, and is now an
       * artist's: that text may be an AI draft made before the artist was chosen.
       */
      hadVietnamese: boolean;
    }
  | { ok: false; message: string };

/**
 * Says who made a design: one of the admin's artists (with the work's styles, at least one,
 * and its specialties, from the two admin lists), or the shop itself (`artistId` empty). Changes the design's owner and nothing else about it.
 *
 * Only artwork uploaded in Catalog, Buy Now can be given to an artist (review L2): a Studio
 * sample or a seeded design is the shop's own and may be AI-made, so it can never carry an
 * artist's name and the hand-made statement.
 *
 * A published design can be given to an artist only when everything publishing asks for is
 * already there (the artist's hand-made confirmation and the design's proof); otherwise it
 * must be hidden first, so the shop never shows an artist's work without them.
 */
export async function assignDesignArtist(input: {
  designId: string;
  artistId: string;
  /** Ids from the style list (at least one must be a value of it) and the specialty list. */
  styleIds: unknown;
  specialtyIds: unknown;
}): Promise<AssignArtistResult> {
  const platform = await prisma.creatorProfile.findUnique({ where: { slug: PLATFORM_CREATOR_SLUG }, select: { id: true } });
  if (!platform) return { ok: false, message: "Platform creator missing. Run the keepsake seed first." };
  const design = await prisma.design.findUnique({
    where: { id: input.designId },
    select: { id: true, title: true, creatorId: true, status: true, visibility: true, imageKind: true },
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
    return { ok: true, title: design.title, artistOwned: false, hadVietnamese: false };
  }
  if (design.imageKind !== ARTWORK_IMAGE_KIND) return { ok: false, message: ASSIGN_NEEDS_UPLOADED_ARTWORK };
  if (!(await isManagedArtist(input.artistId))) return { ok: false, message: "Choose an artist from the list." };
  const lists = { styleIds: artListIdsOf(input.styleIds), specialtyIds: artListIdsOf(input.specialtyIds) };
  if (lists.styleIds.length === 0) return { ok: false, message: "Tick at least one style for this work." };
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
    const saved = await saveDesignLists(design.id, lists);
    if (!saved.ok) return { ok: false, message: saved.message };
  } catch (error: unknown) {
    return { ok: false, message: missingMigrationText(error) ?? "The styles could not be saved. Nothing was changed. Try again." };
  }
  // Asked before the owner changes: only a design that was the shop's own can have a draft
  // made by "Translate to Vietnamese".
  const hadVietnamese = design.creatorId === platform.id && (await designHasVietnameseText(design.id));
  if (design.creatorId !== input.artistId) {
    await prisma.design.update({ where: { id: design.id }, data: { creatorId: input.artistId } });
  }
  return { ok: true, title: design.title, artistOwned: true, hadVietnamese };
}
