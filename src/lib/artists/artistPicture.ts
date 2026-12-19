/**
 * An artist's profile picture or seal: storing one, and sending one. Pure: the database, the
 * private file store and the picture encoder are passed in, so the rules can be run in a test.
 *
 * Review M2 (19 December 2026). An artist's picture is NOT a catalog picture. It has no row in
 * the catalog's picture table (CatalogImage) and none in its table of sized files, so the
 * clean-up of unused catalog pictures cannot select it: not the clean-up in this code, and
 * not the one in any older code or older database client that shares the live database (that
 * clean-up reads those two tables and nothing else, and nothing in this site lists the file
 * store). The picture is one WebP file in its own private folder. ArtistDetail records where
 * it is kept (pictureObjectKey: read by the server only, never selected by a public read) and
 * the public address it is asked for by (picturePath: "/artist-picture/<id>").
 *
 * Sending: the public gets the file only while the artist is shown; an administrator also
 * sees a hidden artist's picture. Everything else is the same plain "not found".
 */
import { checkUploadCandidate } from "@/lib/custom-orders/upload-rules";
import { PRIVATE_IMAGE_CACHE, PUBLIC_IMAGE_CACHE, etagMatches, objectKeyInFolder } from "@/lib/catalog/catalogImages";
import {
  ARTIST_PICTURE_FOLDER,
  ARTIST_PICTURE_MAX_BYTES,
  ARTIST_PICTURE_MAX_LABEL,
  ARTIST_PICTURE_MIME,
  ARTISTS_MIGRATION_TEXT,
  artistPicturePath,
  isArtistSchemaMissing,
} from "./artist";

export type ArtistFileResult = { ok: true } | { ok: false; status: number; message: string };

function refuse(status: number, message: string): ArtistFileResult {
  return { ok: false, status, message };
}

export interface SaveArtistPictureDeps {
  /** True when the artist exists and is one the admin manages. Throws when that cannot be read. */
  artistExists(artistId: string): Promise<boolean>;
  /** The picture decoded and written again as one WebP file; null when it is not a picture. */
  encode(bytes: Uint8Array): Promise<Uint8Array | null>;
  /** Stores the file privately in the artist-picture folder; the storage address, or null. */
  store(bytes: Uint8Array): Promise<string | null>;
  remove(objectKey: string): Promise<void>;
  /** Records the picture on the artist and returns the storage address it replaced, if any. */
  record(artistId: string, picture: { path: string; objectKey: string }): Promise<string | null>;
  newId(): string;
}

/**
 * Stores an artist's picture: checked by its first bytes, decoded and written again (which
 * removes camera data), stored privately in its own folder, then recorded on the artist. The
 * file it replaces is removed. Nothing here writes to the catalog's picture table.
 */
export async function saveArtistPictureWith(
  deps: SaveArtistPictureDeps,
  artistId: string,
  bytes: Uint8Array
): Promise<ArtistFileResult> {
  if (bytes.byteLength > ARTIST_PICTURE_MAX_BYTES) return refuse(413, `The picture is larger than ${ARTIST_PICTURE_MAX_LABEL}.`);
  const candidate = checkUploadCandidate(bytes);
  if (!candidate.ok) return refuse(400, candidate.message);
  try {
    if (!(await deps.artistExists(artistId))) return refuse(404, "Artist not found.");
  } catch (error: unknown) {
    return refuse(503, isArtistSchemaMissing(error) ? ARTISTS_MIGRATION_TEXT : "The artist could not be read. Try again.");
  }
  const encoded = await deps.encode(bytes);
  if (!encoded || !isWebp(encoded)) return refuse(400, "That file could not be read as a picture.");
  const objectKey = await deps.store(encoded);
  if (!objectKey) return refuse(503, "Picture storage is not available right now. Nothing was saved.");
  // Only ever a file in the artist-picture folder is recorded, whatever the storage answered.
  const path = artistPicturePath(deps.newId());
  if (!objectKeyInFolder(objectKey, ARTIST_PICTURE_FOLDER) || !path) {
    await deps.remove(objectKey).catch(() => undefined);
    return refuse(500, "The picture could not be recorded. Try again.");
  }
  let replaced: string | null;
  try {
    replaced = await deps.record(artistId, { path, objectKey });
  } catch (error: unknown) {
    await deps.remove(objectKey).catch(() => undefined);
    return refuse(503, isArtistSchemaMissing(error) ? ARTISTS_MIGRATION_TEXT : "The picture could not be recorded. Try again.");
  }
  if (replaced && replaced !== objectKey && objectKeyInFolder(replaced, ARTIST_PICTURE_FOLDER)) {
    await deps.remove(replaced).catch(() => undefined);
  }
  return { ok: true };
}

/** True for the leading bytes of a WebP file: the only kind this module stores and sends. */
export function isWebp(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  const text = (start: number) => String.fromCharCode(bytes[start]!, bytes[start + 1]!, bytes[start + 2]!, bytes[start + 3]!);
  return text(0) === "RIFF" && text(8) === "WEBP";
}

export interface ArtistPictureRecord {
  /** Where the file is kept. Never sent to anyone. */
  objectKey: string | null;
  /** True when the artist is shown on the site (shown, with the hand-made confirmation). */
  shown: boolean;
}

export interface ServeArtistPictureDeps {
  /** The artist record that uses this public address, or null. Throws when unreadable. */
  find(path: string): Promise<ArtistPictureRecord | null>;
  isAdmin(): Promise<boolean>;
  read(objectKey: string): Promise<Uint8Array | null>;
}

export type ServedArtistPicture =
  | { ok: false }
  | { ok: true; notModified: true; etag: string; cacheControl: string }
  | { ok: true; notModified: false; etag: string; cacheControl: string; contentType: string; bytes: Uint8Array };

/** A shown artist's picture may be kept by a browser for five minutes, then it asks again. */
export const ARTIST_PICTURE_PUBLIC_CACHE = PUBLIC_IMAGE_CACHE;
/** A hidden artist's picture, sent to an administrator only, is never kept. */
export const ARTIST_PICTURE_ADMIN_CACHE = PRIVATE_IMAGE_CACHE;

/**
 * Decides what the public picture route sends for "/artist-picture/<id>". "Is the artist
 * still shown" is asked on every request, also before "not modified". Any failure, an
 * unknown id, a hidden artist (for anyone but an administrator), a file outside the
 * artist-picture folder and a file that is not a WebP picture are all the same `ok: false`.
 */
export async function serveArtistPicture(
  deps: ServeArtistPictureDeps,
  id: string,
  ifNoneMatch: string | null
): Promise<ServedArtistPicture> {
  const path = artistPicturePath(id);
  if (!path) return { ok: false };
  let record: ArtistPictureRecord | null;
  try {
    record = await deps.find(path);
  } catch {
    return { ok: false };
  }
  if (!record || !record.objectKey) return { ok: false };
  let adminOnly = false;
  if (!record.shown) {
    let admin = false;
    try {
      admin = await deps.isAdmin();
    } catch {
      admin = false;
    }
    if (!admin) return { ok: false };
    adminOnly = true;
  }
  if (!objectKeyInFolder(record.objectKey, ARTIST_PICTURE_FOLDER)) return { ok: false };
  const etag = `"ap-${id}"`;
  const cacheControl = adminOnly ? ARTIST_PICTURE_ADMIN_CACHE : ARTIST_PICTURE_PUBLIC_CACHE;
  // A new picture gets a new id, so the file behind one id never changes.
  if (!adminOnly && etagMatches(ifNoneMatch, etag)) {
    return { ok: true, notModified: true, etag, cacheControl };
  }
  const bytes = await deps.read(record.objectKey).catch(() => null);
  if (!bytes || !isWebp(bytes)) return { ok: false };
  return { ok: true, notModified: false, etag, cacheControl, contentType: ARTIST_PICTURE_MIME, bytes };
}
