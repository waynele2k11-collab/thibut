import { designPath } from "@/lib/shop-paths";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { adminPath } from "@/lib/admin-path";
import { ensureCatalogImageVariants, saveSampleDeps } from "@/lib/catalog/catalogImageStore";
import { catalogImageIdOf } from "@/lib/catalog/catalogImages";
import { readFormDataCapped } from "@/lib/custom-orders/read-body";
import { checkUploadCandidate } from "@/lib/custom-orders/upload-rules";
import {
  SAMPLE_BODY_MAX_BYTES,
  SAMPLE_IMAGE_MAX_BYTES,
  SAMPLE_IMAGE_MAX_LABEL,
  saveStudioSample,
} from "@/lib/studio/sample/save-sample";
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
 * Admin only: "Save as sample" from the Admin Studio. One request carries the composed image
 * and the sample's details. The image is checked by its first bytes, decoded and re-written,
 * stored privately, and a catalog design is created as a concept render through the same
 * service the catalog admin form uses. A route handler, not a server action, because an
 * action's body is limited to 1 MB.
 */
export async function POST(request: Request) {
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return new NextResponse("Not found", { status: 404 });
    throw error;
  }
  if (!sameOrigin(request)) return new NextResponse("Not found", { status: 404 });

  // Counted while it is read: reading stops at the cap, whatever Content-Length claims.
  const read = await readFormDataCapped(request, SAMPLE_BODY_MAX_BYTES);
  if (!read.ok) {
    return read.reason === "too-large"
      ? refuse(413, `The sample image is larger than ${SAMPLE_IMAGE_MAX_LABEL}.`)
      : refuse(400, "The upload could not be read. Try again.");
  }
  const file = read.form.get("image");
  if (!(file instanceof Blob) || file.size === 0) return refuse(400, "The sample image is missing.");
  if (file.size > SAMPLE_IMAGE_MAX_BYTES) {
    return refuse(413, `The sample image is larger than ${SAMPLE_IMAGE_MAX_LABEL}.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const candidate = checkUploadCandidate(bytes);
  if (!candidate.ok) return refuse(400, candidate.message);

  let details: unknown;
  try {
    details = JSON.parse(String(read.form.get("details") ?? ""));
  } catch {
    return refuse(400, "The sample details could not be read.");
  }

  let result: Awaited<ReturnType<typeof saveStudioSample>>;
  try {
    result = await saveStudioSample(saveSampleDeps, details, bytes);
  } catch (error: unknown) {
    console.error("[StudioSample] save failed:", error instanceof Error ? error.name : "UnknownError");
    return refuse(503, "The sample could not be saved. Try again.");
  }
  if (!result.ok) return refuse(result.status, result.message);

  // The small files the shop shows (a thumbnail and three display widths) are made now, so the
  // first visitor does not wait for them. If one cannot be made it is made on first request.
  const imageId = catalogImageIdOf(result.imagePath);
  if (imageId) await ensureCatalogImageVariants(imageId);

  // The storefront lists come from the database; show the new design without a redeploy.
  revalidatePath("/", "layout");
  return NextResponse.json(
    {
      ok: true,
      title: result.title,
      published: result.published,
      imagePath: result.imagePath,
      // The Studio sends the print original for this picture next (see catalog-images/[id]/original).
      imageId,
      adminUrl: adminPath("/catalog/designs"),
      storefrontUrl: result.published ? designPath(result.slug) : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
