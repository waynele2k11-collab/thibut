import { NextResponse } from "next/server";
import { readPendingProfilePicture } from "@/lib/artists/studioRuntime";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_FOUND = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
const ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Admin only: the picture an artist proposed for their profile and that still waits for a
 * decision. It has no public address: this route is the only way to read it, and it answers
 * "not found" to anyone who is not the signed-in administrator (a signed-in artist included).
 * Never cached. Only a WebP file of the artist-picture folder is ever sent.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  const { id } = await context.params;
  if (!ID.test(id)) return NOT_FOUND();
  const bytes = await readPendingProfilePicture(id);
  if (!bytes) return NOT_FOUND();
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "image/webp",
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
