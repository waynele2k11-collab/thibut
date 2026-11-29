import { NextResponse } from "next/server";
import { adminPath } from "@/lib/admin-path";
import { readFormDataCapped } from "@/lib/custom-orders/read-body";
import { signAdminNotice, templateDeps } from "@/lib/custom-orders/runtime";
import { addTemplateLayer } from "@/lib/custom-orders/templates";
import {
  MAX_UPLOAD_BODY_BYTES,
  MAX_UPLOAD_FILE_BYTES,
  MAX_UPLOAD_FILE_LABEL,
} from "@/lib/custom-orders/upload-rules";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when the form was posted from this site (see the proof upload route). */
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

function back(request: Request, designId: string, kind: "notice" | "error", message: string): NextResponse {
  const path = adminPath(`/catalog/templates/${designId}`);
  const url = new URL(path, request.url);
  url.searchParams.set(kind, signAdminNotice(kind, path, message));
  // 303: the browser follows with a GET, so a reload does not upload the file again.
  return NextResponse.redirect(url, 303);
}

/**
 * Admin only: uploads one fixed layer picture of a design's Personalized template. The image
 * goes through the same checks as a customer photo (first bytes, size, decoded and
 * re-written) and is stored privately. A server action is not used because Next.js limits
 * an action's body to 1 MB.
 */
export async function POST(request: Request, { params }: { params: Promise<{ designId: string }> }) {
  // The guard is the first statement: nothing of the request is read before it. `params` is
  // a Promise in this Next.js (node_modules/next/dist/docs, route handlers) and is awaited after.
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return new NextResponse("Not found", { status: 404 });
    throw error;
  }
  const { designId } = await params;
  if (!UUID.test(designId) || !sameOrigin(request)) return new NextResponse("Not found", { status: 404 });

  const tooLarge = `That image is larger than ${MAX_UPLOAD_FILE_LABEL}. Export a smaller one.`;
  const declared = Number.parseInt(request.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BODY_BYTES) return back(request, designId, "error", tooLarge);
  const read = await readFormDataCapped(request, MAX_UPLOAD_BODY_BYTES);
  if (!read.ok) {
    return back(request, designId, "error", read.reason === "too-large" ? tooLarge : "The upload could not be read. Try again.");
  }
  const file = read.form.get("file");
  if (!(file instanceof Blob) || file.size === 0) return back(request, designId, "error", "Choose a picture to upload.");
  if (file.size > MAX_UPLOAD_FILE_BYTES) return back(request, designId, "error", tooLarge);

  // The layer's name: the one chosen from the project's list, else the file's own name.
  const chosen = read.form.get("fileName");
  const ownName = file instanceof File ? file.name : "";
  const fileName = typeof chosen === "string" && chosen.length > 0 ? chosen : ownName;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await addTemplateLayer(templateDeps(), designId, fileName, bytes);
  if (!result.ok) return back(request, designId, "error", result.message);
  return back(request, designId, "notice", "Layer picture uploaded.");
}
