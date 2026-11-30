import { NextResponse } from "next/server";
import { adminPath } from "@/lib/admin-path";
import { signAdminNotice, workflowDeps } from "@/lib/custom-orders/runtime";
import { readFormDataCapped } from "@/lib/custom-orders/read-body";
import {
  MAX_UPLOAD_BODY_BYTES,
  MAX_UPLOAD_FILE_BYTES,
  MAX_UPLOAD_FILE_LABEL,
} from "@/lib/custom-orders/upload-rules";
import { addProofImage, proofRefusalStatus } from "@/lib/custom-orders/workflow";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * True when the form was posted from this site. Browsers send Origin with every form POST; a
 * request without it, or from another site, is refused. (The admin cookie is also
 * SameSite=Strict, so another site's form would arrive signed out anyway.)
 */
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

/** The Admin Studio's "Attach proof to this request" asks for JSON; the request page posts a form. */
function wantsJson(request: Request): boolean {
  return (request.headers.get("accept") ?? "").split(",").some((part) => part.trim().startsWith("application/json"));
}

function back(
  request: Request,
  id: string,
  kind: "notice" | "error",
  message: string,
  /** JSON answers only: 400 bad input, 409 wrong status, 413 too large, 503 storage down. */
  errorStatus: 400 | 404 | 409 | 413 | 503 = 400
): NextResponse {
  if (wantsJson(request)) {
    // The same sentence the page would show, answered to the tool that sent the image.
    return NextResponse.json(
      { ok: kind === "notice", message },
      { status: kind === "notice" ? 200 : errorStatus, headers: { "Cache-Control": "no-store" } }
    );
  }
  const path = adminPath(`/custom-orders/${id}`);
  const url = new URL(path, request.url);
  // Signed for this page, so only a sentence this server wrote is ever shown there.
  url.searchParams.set(kind, signAdminNotice(kind, path, message));
  // 303: the browser follows with a GET, so a reload does not upload the file again.
  return NextResponse.redirect(url, 303);
}

/**
 * Admin only: attaches one proof image (front or back) to a request in design. The image goes
 * through the same checks as a customer photo (first bytes, size, decoded and re-written) and
 * is stored privately. A server action is not used here because Next.js limits an action's
 * body to 1 MB.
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

  const declared = Number.parseInt(request.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BODY_BYTES) {
    return back(request, id, "error", `That image is larger than ${MAX_UPLOAD_FILE_LABEL}. Export a smaller one.`, 413);
  }
  // The body is counted while it is read; reading stops at the cap whatever was declared.
  const read = await readFormDataCapped(request, MAX_UPLOAD_BODY_BYTES);
  if (!read.ok) {
    return back(
      request,
      id,
      "error",
      read.reason === "too-large" ? `That image is larger than ${MAX_UPLOAD_FILE_LABEL}. Export a smaller one.` : "The upload could not be read. Try again.",
      read.reason === "too-large" ? 413 : 400
    );
  }
  const form = read.form;
  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0) {
    return back(request, id, "error", "Choose an image to attach.");
  }
  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    return back(request, id, "error", `That image is larger than ${MAX_UPLOAD_FILE_LABEL}. Export a smaller one.`, 413);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await addProofImage(workflowDeps(), id, bytes, form.get("side"));
  if (!result.ok) return back(request, id, "error", result.message, proofRefusalStatus(result.message));
  return back(request, id, "notice", `Design image attached to version ${result.version}. It is not sent yet.`);
}
