import { serveCatalogImageDeps } from "@/lib/catalog/catalogImageStore";
import { serveCatalogImage } from "@/lib/catalog/serveCatalogImage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sends a catalog image kept in private storage (a sample saved from the Admin Studio).
 *
 * The address carries an id only: /catalog-image/<id>.<ext>. The storage address is looked up
 * in the CatalogImage table and never comes from the caller. The public gets an image only
 * while a published design lists it; an administrator also sees drafts. Everything else,
 * including an unknown or malformed id, is the same plain "not found".
 */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  let result: Awaited<ReturnType<typeof serveCatalogImage>>;
  try {
    result = await serveCatalogImage(serveCatalogImageDeps, file);
  } catch (error: unknown) {
    console.error("[CatalogImage] lookup failed:", error instanceof Error ? error.name : "UnknownError");
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  if (!result.ok) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return new Response(result.bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": result.contentType,
      "Content-Length": String(result.bytes.byteLength),
      "Cache-Control": result.cacheControl,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
