import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { ensureCatalogImageVariants } from "@/lib/catalog/catalogImageStore";
import {
  UPLOAD_BODY_MAX_BYTES,
  UPLOAD_DISPLAY_MAX_BYTES,
  UPLOAD_DISPLAY_MAX_LABEL,
  saveUploadedDesign,
} from "@/lib/catalog/uploadedDesign";
import { uploadDesignDeps } from "@/lib/catalog/uploadedDesignStore";
import { readFormDataCapped } from "@/lib/custom-orders/read-body";
import { checkUploadCandidate } from "@/lib/custom-orders/upload-rules";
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
 * Admin only: "New Buy Now design from an image" and "Replace image" in Catalog, Designs.
 * One request carries the picture the shop's files are made from and the details. The picture
 * is checked by its first bytes, decoded and re-written (which removes camera data), stored
 * privately, and a hidden design of kind ARTWORK is created (or the picture is put on an
 * existing uploaded design). Every size stays switched off until the print original has
 * arrived (catalog-images/[id]/original) and been judged (actions/uploaded-design.ts).
 * A route handler, not a server action, because an action's body is limited to 1 MB.
 */
export async function POST(request: Request) {
  let adminId: string;
  try {
    adminId = (await assertAdminApi()).id;
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return new NextResponse("Not found", { status: 404 });
    throw error;
  }
  if (!sameOrigin(request)) return new NextResponse("Not found", { status: 404 });

  // Counted while it is read: reading stops at the cap, whatever Content-Length claims.
  const read = await readFormDataCapped(request, UPLOAD_BODY_MAX_BYTES);
  if (!read.ok) {
    return read.reason === "too-large"
      ? refuse(413, `The picture is larger than ${UPLOAD_DISPLAY_MAX_LABEL}.`)
      : refuse(400, "The upload could not be read. Try again.");
  }
  const file = read.form.get("image");
  if (!(file instanceof Blob) || file.size === 0) return refuse(400, "The image is missing.");
  if (file.size > UPLOAD_DISPLAY_MAX_BYTES) {
    return refuse(413, `The picture is larger than ${UPLOAD_DISPLAY_MAX_LABEL}.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const candidate = checkUploadCandidate(bytes);
  if (!candidate.ok) return refuse(400, candidate.message);

  let details: unknown;
  try {
    details = JSON.parse(String(read.form.get("details") ?? ""));
  } catch {
    return refuse(400, "The details could not be read.");
  }

  let result: Awaited<ReturnType<typeof saveUploadedDesign>>;
  try {
    result = await saveUploadedDesign(uploadDesignDeps, details, bytes, adminId);
  } catch (error: unknown) {
    console.error("[UploadedDesign] save failed:", error instanceof Error ? error.name : "UnknownError");
    return refuse(503, "The design could not be saved. Try again.");
  }
  if (!result.ok) return refuse(result.status, result.message);

  // The small files the shop shows are made now; if one cannot be made it is made on first request.
  await ensureCatalogImageVariants(result.imageId);
  revalidatePath("/", "layout");
  return NextResponse.json(
    {
      ok: true,
      designId: result.designId,
      title: result.title,
      imageId: result.imageId,
      replaced: result.replaced,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
