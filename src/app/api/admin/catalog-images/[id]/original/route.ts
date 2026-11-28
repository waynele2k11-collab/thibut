import { NextResponse } from "next/server";
import { printOriginalDeps } from "@/lib/catalog/catalogImageStore";
import {
  LEGACY_ORIGINAL_NOTE,
  ORIGINAL_PART_MAX_BYTES,
  acceptOriginalPart,
  originalDownload,
  originalDownloadPart,
} from "@/lib/catalog/printOriginal";
import { readBodyCapped } from "@/lib/custom-orders/read-body";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

function wholeNumber(raw: string | null): number | null {
  return raw !== null && /^(0|[1-9][0-9]{0,2})$/.test(raw) ? Number(raw) : null;
}

/**
 * Admin only: "Download for print". The print original of a saved catalog picture (or, for a
 * sample saved before originals existed, the picture stored then).
 *
 *   ?info=1   what the file is: name, size, how many pieces, print quality or not
 *   ?part=N   piece N of the file (at most 4 MB, so each answer stays under the host's limit)
 *   neither   the whole file as an attachment (for small files and local use)
 *
 * The public image route cannot reach this file: it is in another folder and is recorded as
 * another kind.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return notFound();
    throw error;
  }
  const { id } = await params;
  const query = new URL(request.url).searchParams;

  if (query.get("info") === "1") {
    const found = await originalDownload(printOriginalDeps, id);
    if (!found.ok) return notFound();
    const { download } = found;
    return NextResponse.json(
      {
        ok: true,
        fileName: download.fileName,
        mimeType: download.mimeType,
        sizeBytes: download.sizeBytes,
        width: download.width,
        height: download.height,
        dpi: download.dpi,
        parts: download.parts,
        printQuality: download.printQuality,
        note: download.printQuality ? null : LEGACY_ORIGINAL_NOTE,
      },
      { headers: PRIVATE_HEADERS }
    );
  }

  const partParam = query.get("part");
  if (partParam !== null) {
    const part = wholeNumber(partParam);
    if (part === null) return notFound();
    const piece = await originalDownloadPart(printOriginalDeps, id, part);
    if (!piece.ok) return notFound();
    return new Response(piece.bytes as BodyInit, {
      status: 200,
      headers: {
        ...PRIVATE_HEADERS,
        "Content-Type": "application/octet-stream",
        "Content-Length": String(piece.bytes.byteLength),
      },
    });
  }

  const found = await originalDownload(printOriginalDeps, id);
  if (!found.ok) return notFound();
  const { download } = found;
  const whole = await printOriginalDeps.readRange(download.objectKey, 0, download.sizeBytes);
  if (!whole || whole.byteLength !== download.sizeBytes) return notFound();
  return new Response(whole as BodyInit, {
    status: 200,
    headers: {
      ...PRIVATE_HEADERS,
      "Content-Type": download.mimeType,
      "Content-Length": String(whole.byteLength),
      // The name is made of letters, digits and dashes only (see printFileName).
      "Content-Disposition": `attachment; filename="${download.fileName}"`,
    },
  });
}

/**
 * Admin only: one piece of a print original being uploaded from the Admin Studio
 * (?upload=<key>&part=N&of=M, raw bytes in the body). The body is counted while it is read
 * and refused past the cap. "complete" then joins and checks the pieces.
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
  const query = new URL(request.url).searchParams;
  const part = wholeNumber(query.get("part"));
  const of = wholeNumber(query.get("of"));
  const uploadKey = query.get("upload");
  if (part === null || of === null || !uploadKey) {
    return NextResponse.json({ ok: false, message: "The upload could not be read." }, { status: 400, headers: PRIVATE_HEADERS });
  }
  const read = await readBodyCapped(request.body, ORIGINAL_PART_MAX_BYTES);
  if (!read.ok) {
    return NextResponse.json(
      { ok: false, message: read.reason === "too-large" ? "A piece of the print file is too large." : "The upload could not be read." },
      { status: read.reason === "too-large" ? 413 : 400, headers: PRIVATE_HEADERS }
    );
  }
  let result: Awaited<ReturnType<typeof acceptOriginalPart>>;
  try {
    result = await acceptOriginalPart(printOriginalDeps, {
      imageId: id,
      uploadKey: uploadKey.toLowerCase(),
      part,
      of,
      bytes: read.bytes,
    });
  } catch (error: unknown) {
    console.error("[CatalogOriginal] part failed:", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ ok: false, message: "The print file could not be saved. Try again." }, { status: 503, headers: PRIVATE_HEADERS });
  }
  if (!result.ok) {
    if (result.status === 404) return notFound();
    return NextResponse.json({ ok: false, message: result.message }, { status: result.status, headers: PRIVATE_HEADERS });
  }
  return NextResponse.json({ ok: true, received: result.received }, { headers: PRIVATE_HEADERS });
}
