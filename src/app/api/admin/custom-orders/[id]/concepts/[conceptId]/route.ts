import { NextResponse } from "next/server";
import { sentFromThisSite } from "@/lib/design-help/routes";
import { discardConcept, readConcept } from "@/lib/design-help/runtime.server";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

function idsOf(id: string, conceptId: string): { id: string; conceptId: string } | null {
  return UUID.test(id) && UUID.test(conceptId) ? { id, conceptId } : null;
}

/**
 * Admin only: one generated background concept of a Custom request. Concepts have no public
 * address and no customer route reads them; anything that is not a live concept of that
 * request answers 404, the same as a signed-out visitor gets.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; conceptId: string }> }) {
  const { id, conceptId } = await params;
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  const ids = idsOf(id, conceptId);
  if (!ids) return NOT_FOUND();
  const file = await readConcept(ids.id, ids.conceptId);
  if (!file) return NOT_FOUND();
  const body = new Uint8Array(file.bytes.byteLength);
  body.set(file.bytes);
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": file.mimeType,
      "Content-Length": String(body.byteLength),
      "Content-Disposition": 'inline; filename="background-concept"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

/** Admin only: discards a concept. It is no longer listed and its stored file is deleted. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; conceptId: string }> }) {
  const { id, conceptId } = await params;
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  const ids = idsOf(id, conceptId);
  if (!ids || !sentFromThisSite(request.headers)) return NOT_FOUND();
  const done = await discardConcept(ids.id, ids.conceptId);
  if (!done) return NOT_FOUND();
  return NextResponse.json({ ok: true }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
}
