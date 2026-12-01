import { NextResponse } from "next/server";
import { printOriginalDeps, sweepStaleOriginalParts } from "@/lib/catalog/catalogImageStore";
import { completeOriginal } from "@/lib/catalog/printOriginal";
import { readBodyCapped } from "@/lib/custom-orders/read-body";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Joining, decoding and re-writing up to 12 megapixels takes a few seconds. */
export const maxDuration = 60;

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

function notFound(): Response {
  return new Response("Not found", { status: 404, headers: PRIVATE_HEADERS });
}

/** True when the request was sent by a page of this site. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Admin only: joins the uploaded pieces of a print original, checks that the result is a PNG
 * within the pixel limits and of the saved picture's shape, writes it again from its pixels
 * and stores it privately. Nothing the browser says about the file is trusted.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return notFound();
    throw error;
  }
  if (!sameOrigin(request)) return notFound();
  const { id } = await params;

  const read = await readBodyCapped(request.body, 2048);
  if (!read.ok) {
    return NextResponse.json({ ok: false, message: "The upload could not be read." }, { status: 400, headers: PRIVATE_HEADERS });
  }
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(read.bytes));
  } catch {
    return NextResponse.json({ ok: false, message: "The upload could not be read." }, { status: 400, headers: PRIVATE_HEADERS });
  }
  const record = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const get = (key: string): unknown => (Object.hasOwn(record, key) ? record[key] : undefined);
  const uploadKey = get("upload");

  let result: Awaited<ReturnType<typeof completeOriginal>>;
  try {
    result = await completeOriginal(printOriginalDeps, {
      imageId: id,
      uploadKey: typeof uploadKey === "string" ? uploadKey.toLowerCase() : uploadKey,
      parts: get("parts"),
      dpi: get("dpi"),
      grant: { saveKey: get("save"), replace: get("replace") === true },
    });
  } catch (error: unknown) {
    console.error("[CatalogOriginal] complete failed:", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ ok: false, message: "The print file could not be saved. Try again." }, { status: 503, headers: PRIVATE_HEADERS });
  }
  // Pieces of uploads that never finished are cleared here too, not only when the Studio opens.
  await sweepStaleOriginalParts();
  if (!result.ok) {
    if (result.status === 404) return notFound();
    return NextResponse.json({ ok: false, message: result.message }, { status: result.status, headers: PRIVATE_HEADERS });
  }
  return NextResponse.json(
    { ok: true, width: result.width, height: result.height, sizeBytes: result.sizeBytes, dpi: result.dpi },
    { headers: PRIVATE_HEADERS }
  );
}
