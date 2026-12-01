import { NextResponse } from "next/server";
import { adminPath } from "@/lib/admin-path";
import { ADMIN_LINK_COOKIE } from "@/lib/custom-orders/admin-notice";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
 * Admin only: forgets the customer link that was just shown on the request page. The page
 * calls this as soon as the link is on screen, so the link is read once: reloading the page,
 * or opening it again within the cookie's five minutes, shows nothing.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return new NextResponse("Not found", { status: 404 });
    throw error;
  }
  if (!UUID.test(id) || !sameOrigin(request)) return new NextResponse("Not found", { status: 404 });
  const response = new NextResponse(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
  response.cookies.set(ADMIN_LINK_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: adminPath(`/custom-orders/${id}`),
    maxAge: 0,
  });
  return response;
}
