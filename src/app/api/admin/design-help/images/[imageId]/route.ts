import { NextResponse } from "next/server";
import { sentFromThisSite } from "@/lib/design-help/routes";
import { discardTempImage, readTempImage } from "@/lib/design-help/runtime.server";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * Admin only: one temporary generated background (a run that belongs to no Custom request).
 * It is served only to the admin who made it; anyone else, a deleted image or a signed-out
 * visitor gets the same 404. It has no public address and nothing about a customer.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ imageId: string }> }) {
  const { imageId } = await params;
  let admin: { id: string };
  try {
    admin = await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  if (!UUID.test(imageId)) return NOT_FOUND();
  const file = await readTempImage(admin.id, imageId);
  if (!file) return NOT_FOUND();
  const body = new Uint8Array(file.bytes.byteLength);
  body.set(file.bytes);
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": file.mimeType,
      "Content-Length": String(body.byteLength),
      "Content-Disposition": 'inline; filename="background"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

/** Admin only: discards a temporary image of his own. Its stored file is deleted. */
export async function DELETE(request: Request, { params }: { params: Promise<{ imageId: string }> }) {
  const { imageId } = await params;
  let admin: { id: string };
  try {
    admin = await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  if (!UUID.test(imageId) || !sentFromThisSite(request.headers)) return NOT_FOUND();
  const done = await discardTempImage(admin.id, imageId);
  if (!done) return NOT_FOUND();
  return NextResponse.json({ ok: true }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
}
