import { serveArtistPicture, type ServeArtistPictureDeps } from "@/lib/artists/artistPicture";
import { loadArtistPictureRecord } from "@/lib/artists/artistStore";
import { serveCatalogImageDeps } from "@/lib/catalog/catalogImageStore";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import {
  RateLimitError,
  enforceDistributedRateLimit,
  getClientIpFromHeaders,
} from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Generous: the artists page shows one picture an artist, and each is asked for again every five minutes. */
const REQUESTS_PER_TEN_MINUTES = 600;

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

const deps: ServeArtistPictureDeps = {
  find: (path) => loadArtistPictureRecord(path),
  // The same "is this a signed-in administrator" as the catalog picture route.
  isAdmin: () => serveCatalogImageDeps.isAdmin(),
  read: (objectKey) => privateFileStore.read(objectKey),
};

/**
 * Sends an artist's profile picture or seal, kept in private storage.
 *
 * The address is /artist-picture/<id>, where the id was made when the picture was stored and
 * says nothing about where the file is kept: that is looked up in the artist's record and
 * never comes from the caller. The public gets the picture only while the artist is shown
 * on the site; an administrator also sees a hidden artist's picture. Everything else,
 * including an unknown or malformed id, is the same plain "not found". The rules are in
 * src/lib/artists/artistPicture.ts.
 *
 * A shown artist's picture may be kept by a browser for five minutes, then it must ask
 * again; "is the artist still shown" is checked on every request, also before "not
 * modified". The answer does not depend on any request header, so no `Vary` is sent.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    await enforceDistributedRateLimit({
      bucket: "artist-picture-ip",
      key: getClientIpFromHeaders(request.headers),
      limit: REQUESTS_PER_TEN_MINUTES,
      windowMs: 10 * 60_000,
    });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) {
      return new Response("Too many requests", {
        status: 429,
        headers: { "Cache-Control": "no-store", "Retry-After": "60" },
      });
    }
    throw error;
  }

  let result: Awaited<ReturnType<typeof serveArtistPicture>>;
  try {
    result = await serveArtistPicture(deps, id, request.headers.get("if-none-match"));
  } catch (error: unknown) {
    console.error("[ArtistPicture] lookup failed:", error instanceof Error ? error.name : "UnknownError");
    return notFound();
  }
  if (!result.ok) return notFound();
  if (result.notModified) {
    return new Response(null, {
      status: 304,
      headers: { "Cache-Control": result.cacheControl, ETag: result.etag },
    });
  }
  return new Response(result.bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": result.contentType,
      "Content-Length": String(result.bytes.byteLength),
      "Cache-Control": result.cacheControl,
      ETag: result.etag,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
