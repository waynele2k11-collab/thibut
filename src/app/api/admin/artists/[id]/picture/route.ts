import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { ARTIST_PICTURE_MAX_BYTES, ARTIST_PICTURE_MAX_LABEL } from "@/lib/artists/artist";
import { saveArtistPicture } from "@/lib/artists/artistAdmin";
import { readFormDataCapped } from "@/lib/custom-orders/read-body";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
 * Admin only: stores an artist's profile picture or seal (Admin, Artists). One request
 * carries one picture. A route handler, not a server action, because an action's body is
 * limited to 1 MB. The checks and the storing are in src/lib/artists/artistAdmin.ts.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return new NextResponse("Not found", { status: 404 });
    throw error;
  }
  if (!sameOrigin(request)) return new NextResponse("Not found", { status: 404 });
  const { id } = await context.params;

  // Counted while it is read: reading stops at the cap, whatever Content-Length claims.
  const read = await readFormDataCapped(request, ARTIST_PICTURE_MAX_BYTES + 64 * 1024);
  if (!read.ok) {
    return read.reason === "too-large"
      ? refuse(413, `The picture is larger than ${ARTIST_PICTURE_MAX_LABEL}.`)
      : refuse(400, "The upload could not be read. Try again.");
  }
  const file = read.form.get("image");
  if (!(file instanceof Blob) || file.size === 0) return refuse(400, "The picture is missing.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let result: Awaited<ReturnType<typeof saveArtistPicture>>;
  try {
    result = await saveArtistPicture(id, bytes);
  } catch (error: unknown) {
    console.error("[Artists] picture not saved:", error instanceof Error ? error.name : "UnknownError");
    return refuse(503, "The picture could not be saved. Try again.");
  }
  if (!result.ok) return refuse(result.status, result.message);
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
