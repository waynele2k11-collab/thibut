import "server-only";
/**
 * Wires the studio's profile-change use cases (profileChange.ts) to the real database and
 * the private file store. Pages, actions and routes import from here.
 *
 * A proposed picture is encoded and stored exactly as the administrator's own upload of an
 * artist's picture is (artistPictureDeps in artistAdmin.ts): one WebP file in the private
 * artist-picture folder. It has no public address until the administrator approves it.
 */
import { objectKeyInFolder } from "../catalog/catalogImages";
import { ARTIST_PICTURE_FOLDER } from "./artist";
import { artistPictureDeps } from "./artistAdmin";
import { isWebp } from "./artistPicture";
import type { ProfileChangeDeps } from "./profileChange";
import { prismaProfileChangeStore } from "./studioStore";

export function profileChangeDeps(): ProfileChangeDeps {
  return {
    store: prismaProfileChangeStore,
    files: {
      encode: artistPictureDeps.encode,
      store: artistPictureDeps.store,
      remove: artistPictureDeps.remove,
      newId: artistPictureDeps.newId,
    },
    now: () => new Date(),
  };
}

/**
 * The picture a WAITING change set proposes, for the administrator's review page. The caller
 * (an admin route) has checked the administrator's session. Null unless the change set still
 * waits, its file is in the artist-picture folder, and the file is a WebP picture.
 */
export async function readPendingProfilePicture(changeId: string): Promise<Uint8Array | null> {
  let key: string | null;
  try {
    const change = await prismaProfileChangeStore.loadById(changeId);
    key = change && change.status === "PENDING" ? change.pictureObjectKey : null;
  } catch {
    return null;
  }
  if (!key || !objectKeyInFolder(key, ARTIST_PICTURE_FOLDER)) return null;
  // Loaded only when there is a file to read.
  const { privateFileStore } = await import("@/lib/custom-orders/private-files");
  const bytes = await privateFileStore.read(key).catch(() => null);
  return bytes && isWebp(bytes) ? bytes : null;
}
