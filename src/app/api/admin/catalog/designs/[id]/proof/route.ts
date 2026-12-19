import { NextResponse } from "next/server";
import { ARTIST_PROOF_MAX_BYTES, ARTIST_PROOF_MAX_LABEL } from "@/lib/artists/artist";
import { readDesignProof, saveDesignProofUpload } from "@/lib/artists/artistAdmin";
import { readFormDataCapped } from "@/lib/custom-orders/read-body";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_FOUND = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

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

function refuse(status: number, message: string): NextResponse {
  return NextResponse.json({ ok: false, message }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Admin only: a design's private proof picture (a photo of the original or of the work in
 * progress, which the artist sends with the artwork). It is the shop's own record that the
 * work was made by hand. It has no public address: this route is the only way to read it,
 * and it answers "not found" to anyone who is not the signed-in administrator.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  const { id } = await context.params;
  const proof = await readDesignProof(id);
  if (!proof) return NOT_FOUND();
  return new NextResponse(Buffer.from(proof.bytes), {
    status: 200,
    headers: {
      "Content-Type": proof.mimeType,
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

/** Admin only: stores (or replaces) the proof picture of one design. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  if (!sameOrigin(request)) return NOT_FOUND();
  const { id } = await context.params;

  const read = await readFormDataCapped(request, ARTIST_PROOF_MAX_BYTES + 64 * 1024);
  if (!read.ok) {
    return read.reason === "too-large"
      ? refuse(413, `The picture is larger than ${ARTIST_PROOF_MAX_LABEL}.`)
      : refuse(400, "The upload could not be read. Try again.");
  }
  const file = read.form.get("image");
  if (!(file instanceof Blob) || file.size === 0) return refuse(400, "The picture is missing.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let result: Awaited<ReturnType<typeof saveDesignProofUpload>>;
  try {
    result = await saveDesignProofUpload(id, bytes);
  } catch (error: unknown) {
    console.error("[Artists] proof not saved:", error instanceof Error ? error.name : "UnknownError");
    return refuse(503, "The proof could not be saved. Try again.");
  }
  if (!result.ok) return refuse(result.status, result.message);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
