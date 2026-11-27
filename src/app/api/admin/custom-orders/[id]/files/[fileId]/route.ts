import { NextResponse } from "next/server";
import { workflowDeps } from "@/lib/custom-orders/runtime";
import { adminFile } from "@/lib/custom-orders/workflow";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * Admin only: streams one stored photo, reference or proof of a request. There is no public
 * address for these files; this route is the only way to read them. Anything that is not a
 * live file of that request answers 404, the same as a signed-out visitor gets.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; fileId: string }> }
) {
  const { id, fileId } = await params;
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  if (!UUID.test(id) || !UUID.test(fileId)) return NOT_FOUND();
  const file = await adminFile(workflowDeps(), id, fileId);
  if (!file) return NOT_FOUND();

  const download = new URL(request.url).searchParams.get("download") === "1";
  const body = new Uint8Array(file.bytes.byteLength);
  body.set(file.bytes);
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": file.mimeType,
      "Content-Length": String(body.byteLength),
      // The name is built from the request number and fixed words only.
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${file.name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
