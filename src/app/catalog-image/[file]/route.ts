import { serveCatalogImageDeps } from "@/lib/catalog/catalogImageStore";
import { parseCatalogWidth } from "@/lib/catalog/catalogImages";
import { serveCatalogImage } from "@/lib/catalog/serveCatalogImage";
import {
  RateLimitError,
  enforceDistributedRateLimit,
  getClientIpFromHeaders,
} from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Generous: a division page shows a dozen pictures, and each is asked for again every five minutes. */
const REQUESTS_PER_TEN_MINUTES = 1200;

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

/**
 * Sends a catalog image kept in private storage (a sample saved from the Admin Studio).
 *
 * The address carries an id, a content hash and the pixel size:
 * /catalog-image/<id>-<hash>-<w>x<h>.<ext>. The storage address is looked up in the
 * CatalogImage table and never comes from the caller. The public gets an image only while a
 * published design lists it; an administrator also sees drafts. Everything else, including an
 * unknown or malformed name, is the same plain "not found".
 *
 * What is sent is a WebP file of one fixed width, chosen with `?w=` (240, 480, 960 or 1600;
 * 1600 when absent). Any other value is "not found": there is no free resizing. The stored
 * picture is never enlarged. The print original is not reachable here at all.
 *
 * A public image may be kept by a browser for five minutes, then it must ask again; the
 * "is it still published" check runs on every request, also before "not modified". The
 * answer does not depend on any request header, so no `Vary` is sent.
 */
export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const width = parseCatalogWidth(new URL(request.url).searchParams.get("w"));
  if (width === null) return notFound();
  try {
    await enforceDistributedRateLimit({
      bucket: "catalog-image-ip",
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

  let result: Awaited<ReturnType<typeof serveCatalogImage>>;
  try {
    result = await serveCatalogImage(
      serveCatalogImageDeps,
      file,
      request.headers.get("if-none-match"),
      width
    );
  } catch (error: unknown) {
    console.error("[CatalogImage] lookup failed:", error instanceof Error ? error.name : "UnknownError");
    return notFound();
  }
  if (!result.ok) {
    // The sized file could not be made just now: say so for a minute, so browsers and the
    // server do not repeat the work on every request.
    if (result.retrySoon) {
      return new Response("Not found", {
        status: 404,
        headers: { "Cache-Control": "public, max-age=60", "X-Content-Type-Options": "nosniff" },
      });
    }
    return notFound();
  }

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
