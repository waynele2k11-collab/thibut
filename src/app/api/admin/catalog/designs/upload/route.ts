import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { VI_DESCRIPTION_NEEDS_ENGLISH_NOTE, parseUploadVietnamese } from "@/lib/catalog/buyNow";
import { ensureCatalogImageVariants } from "@/lib/catalog/catalogImageStore";
import { MATERIAL_FINISH_FIELD, parseMaterialFinish } from "@/lib/catalog/materialFinish";
import { saveMaterialFinish } from "@/lib/catalog/materialFinishStore";
import {
  UPLOAD_BODY_MAX_BYTES,
  UPLOAD_DISPLAY_MAX_BYTES,
  UPLOAD_DISPLAY_MAX_LABEL,
  parseUploadDesignInput,
  saveUploadedDesign,
} from "@/lib/catalog/uploadedDesign";
import { changeIsEmpty, vietnameseFailure, vietnameseNotSavedNote } from "@/lib/catalog/vietnameseText";
import { saveVietnameseChange } from "@/lib/catalog/vietnameseTextStore";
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
 * Admin only: "New Buy Now design from an image" and "Replace image" in Catalog, Buy Now.
 * One request carries the picture the shop's files are made from and the details. The picture
 * is checked by its first bytes, decoded and re-written (which removes camera data) and
 * stored privately, and the tick of the rights sentence is recorded. For a new design a
 * hidden design of kind ARTWORK is created with every size off. For "Replace image" the
 * design is not touched here. Either way the next steps are the print original
 * (catalog-images/[id]/original) and then the judging (actions/uploaded-design.ts), which
 * for a replacement is also the one step that switches the design to the new picture.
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

  // How the new design is made (one of three ways, or not set). Checked before anything is
  // stored; a value that is not one of the three is refused, never guessed.
  const material = parseMaterialFinish(
    typeof details === "object" && details !== null
      ? (details as Record<string, unknown>)[MATERIAL_FINISH_FIELD]
      : undefined
  );
  if (!material.ok) return refuse(400, material.message);

  // The optional Vietnamese title and description of a new design (typed, or drafted with
  // "Translate to Vietnamese" and read by the administrator). Checked before anything is
  // stored, against the English exactly as the design is saved with.
  const english = parseUploadDesignInput(details);
  const isNew = english.ok && english.input.designId === null;
  const vietnamese = isNew
    ? parseUploadVietnamese(details, { title: english.input.title, description: english.input.description })
    : ({ ok: true, change: {}, descriptionDropped: false } as const);
  if (!vietnamese.ok) return refuse(400, vietnamese.message);

  let result: Awaited<ReturnType<typeof saveUploadedDesign>>;
  try {
    result = await saveUploadedDesign(uploadDesignDeps, details, bytes, adminId);
  } catch (error: unknown) {
    console.error("[UploadedDesign] save failed:", error instanceof Error ? error.name : "UnknownError");
    return refuse(503, "The design could not be saved. Try again.");
  }
  if (!result.ok) return refuse(result.status, result.message);

  // A new design only ("Replace image" keeps the design's own choice). Stored on its own
  // (table DesignMaterial, migration 0020): if it cannot be stored the design is still saved,
  // and the choice can be made in the design's form.
  let materialSaved = true;
  if (!result.pending && material.value !== null) {
    try {
      await saveMaterialFinish(result.designId, material.value);
    } catch {
      materialSaved = false;
      console.error("[UploadedDesign] Material and finish could not be saved (is migration 0020 applied?).");
    }
  }

  // Stored on its own (table CatalogTextVi, migration 0011), after the design itself: if it
  // cannot be stored the design is still saved, and the text can be typed in the design's form.
  let vietnameseNote: string | null = vietnamese.descriptionDropped ? VI_DESCRIPTION_NEEDS_ENGLISH_NOTE : null;
  if (!result.pending && !changeIsEmpty(vietnamese.change)) {
    try {
      await saveVietnameseChange("DESIGN", result.designId, vietnamese.change);
    } catch (error: unknown) {
      const failure = vietnameseFailure(error);
      console.error(`[UploadedDesign] Vietnamese text could not be saved (error code ${failure.code}).`);
      vietnameseNote = `The Vietnamese text was not stored. ${vietnameseNotSavedNote(failure)}`;
    }
  }

  // The small files the shop shows are made now; if one cannot be made it is made on first request.
  await ensureCatalogImageVariants(result.imageId);
  if (!result.pending) revalidatePath("/", "layout");
  return NextResponse.json(
    {
      ok: true,
      designId: result.designId,
      title: result.title,
      imageId: result.imageId,
      // True for "Replace image": the design still shows and sells its earlier image until
      // the print file is in and the sizes are judged (actions/uploaded-design.ts).
      pending: result.pending,
      // False when the choice of material and finish could not be stored with the new design.
      materialSaved,
      // One sentence when the Vietnamese title or description sent with a new design was not stored.
      vietnameseNote,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
