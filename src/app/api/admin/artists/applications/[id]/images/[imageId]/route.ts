import { NextResponse } from "next/server";
import { readApplicationImage } from "@/lib/artists/applicationAdmin";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_FOUND = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
const ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Admin only: one sample picture an artist sent with an application. It has no public
 * address: this route is the only way to read it, and it answers "not found" to anyone who
 * is not the signed-in administrator. Never cached, never listed by a search engine.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string; imageId: string }> }) {
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  const { id, imageId } = await context.params;
  if (!ID.test(id) || !ID.test(imageId)) return NOT_FOUND();
  const image = await readApplicationImage(id, imageId);
  if (!image) return NOT_FOUND();
  return new NextResponse(Buffer.from(image.bytes), {
    status: 200,
    headers: {
      "Content-Type": image.mimeType,
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
