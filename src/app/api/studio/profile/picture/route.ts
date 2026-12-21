import { NextResponse } from "next/server";
import { ARTIST_PICTURE_MAX_BYTES } from "@/lib/artists/artist";
import { proposeProfilePicture, type StudioProfileWords } from "@/lib/artists/profileChange";
import type { StudioPictureRefusal } from "@/lib/artists/studioForms";
import { profileChangeDeps } from "@/lib/artists/studioRuntime";
import { ArtistAuthError, assertArtistApi, sentFromThisSite } from "@/lib/artists/studioSession";
import { readFormDataCapped } from "@/lib/custom-orders/read-body";
import { RateLimitError, enforceDistributedRateLimit } from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function refuse(status: number, code: StudioPictureRefusal): NextResponse {
  return NextResponse.json({ ok: false, code }, { status, headers: { "Cache-Control": "no-store" } });
}

/** The use case answers with these; the page says each in its own language. */
const CODES: StudioProfileWords = {
  errName: "not-saved",
  errNameVi: "not-saved",
  errBio: "not-saved",
  errStyle: "not-saved",
  errPlace: "not-saved",
  errWebsite: "not-saved",
  errLink: "not-saved",
  errNotSaved: "not-saved",
  errPictureTooLarge: "too-large",
  errPictureNotImage: "not-image",
  errPictureStorage: "storage",
};

const REFUSALS: readonly StudioPictureRefusal[] = ["too-large", "not-image", "storage", "not-saved"];

/**
 * A signed-in artist proposes a new picture or seal for their OWN profile (the studio's
 * Profile page). Whose profile it is comes from the studio session and from nowhere else:
 * the request names no artist. The picture is checked, written again and stored privately on
 * the artist's waiting change set; the public picture is unchanged until the administrator
 * approves it. A route handler, not a server action, because an action's body is limited to
 * 1 MB. Nothing here is sent to an AI service.
 */
export async function POST(request: Request) {
  let artist: Awaited<ReturnType<typeof assertArtistApi>>;
  try {
    artist = await assertArtistApi();
  } catch (error: unknown) {
    if (error instanceof ArtistAuthError) return new NextResponse("Not found", { status: 404 });
    throw error;
  }
  if (!sentFromThisSite(request.headers)) return new NextResponse("Not found", { status: 404 });
  try {
    await enforceDistributedRateLimit({ bucket: "studio-picture-artist", key: artist.creatorId, limit: 12, windowMs: 60 * 60_000 });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) return refuse(429, "not-saved");
    throw error;
  }

  // Counted while it is read: reading stops at the cap, whatever Content-Length claims.
  const read = await readFormDataCapped(request, ARTIST_PICTURE_MAX_BYTES + 64 * 1024);
  if (!read.ok) return read.reason === "too-large" ? refuse(413, "too-large") : refuse(400, "not-saved");
  const file = read.form.get("image");
  if (!(file instanceof Blob) || file.size === 0) return refuse(400, "not-image");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let result: Awaited<ReturnType<typeof proposeProfilePicture>>;
  try {
    result = await proposeProfilePicture(profileChangeDeps(), artist.creatorId, bytes, CODES);
  } catch (error: unknown) {
    console.error("[Studio] picture not stored:", error instanceof Error ? error.name : "UnknownError");
    return refuse(503, "not-saved");
  }
  if (!result.ok) {
    const code = (REFUSALS as readonly string[]).includes(result.message) ? (result.message as StudioPictureRefusal) : "not-saved";
    return refuse(result.status ?? 400, code);
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
