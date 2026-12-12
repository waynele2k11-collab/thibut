"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { completeUploadedDesign, fitSentence, setUploadedDesignSizes } from "@/lib/catalog/uploadedDesign";
import { completeDeps } from "@/lib/catalog/uploadedDesignStore";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * The sizes an uploaded design (kind ARTWORK) can be bought in, and the step that finishes
 * an upload. Admin only: every action checks the administrator's session again. Nothing here
 * touches prices, orders or payment.
 */

export type CompleteUploadResult =
  | { ok: true; replaced: boolean; sentences: string[]; switchedOn: number; total: number; width: number; height: number }
  | { ok: false; message: string };

/**
 * Called by the upload form after the print original has been stored. A new design: its
 * sizes are judged against the stored file and the ones whose shape matches are switched
 * on. "Replace image": the new file is judged and only then, in one step, the design is
 * switched to the new image; until then (and if this fails) customers see the earlier one.
 */
export async function completeUploadedDesignAction(designId: string, imageId: string): Promise<CompleteUploadResult> {
  const admin = await requireAdmin();
  let result: Awaited<ReturnType<typeof completeUploadedDesign>>;
  try {
    result = await completeUploadedDesign(completeDeps, designId, imageId, admin.id);
  } catch (error: unknown) {
    console.error("[UploadedDesign] completing failed:", error instanceof Error ? error.name : "UnknownError");
    return { ok: false, message: "The sizes could not be stored." };
  }
  if (!result.ok) return { ok: false, message: result.message };
  revalidatePath("/", "layout");
  return {
    ok: true,
    replaced: result.replaced,
    sentences: result.sizes.map(fitSentence),
    switchedOn: result.offered.length,
    total: result.sizes.length,
    width: result.source.width,
    height: result.source.height,
  };
}

function finish(kind: "notice" | "error", message: string): never {
  revalidatePath("/", "layout");
  redirect(`${adminPath("/catalog/designs")}?${kind}=${encodeURIComponent(message)}`);
}

/**
 * The administrator's own choice ("Save sizes" on the design): which sizes are sold and, for
 * a size whose shape differs from the artwork's, how the artwork sits on it.
 */
export async function saveUploadedDesignSizesFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const wanted = formData
    .getAll("variantIds")
    .map(String)
    .map((variantId) => ({ variantId, mode: formData.get(`mode-${variantId}`) === "fill" ? "fill" : "fit" }));
  let result: Awaited<ReturnType<typeof setUploadedDesignSizes>>;
  try {
    result = await setUploadedDesignSizes(completeDeps, String(formData.get("designId") ?? ""), admin.id, wanted);
  } catch (error: unknown) {
    console.error("[UploadedDesign] sizes failed:", error instanceof Error ? error.name : "UnknownError");
    finish("error", "The sizes could not be stored. Nothing was changed. Try again.");
  }
  if (!result.ok) finish("error", result.message);
  const on = result.sizes.filter((size) => size.on);
  const trimmed = on.filter((size) => size.trimmed).length;
  const soft = on.filter((size) => size.lowResolution).length;
  finish(
    "notice",
    `Sizes saved: ${on.length} of ${result.sizes.length} switched on.` +
      (trimmed > 0 ? ` ${trimmed} trimmed at the edges (the shop says so beside the size).` : "") +
      (soft > 0 ? ` ${soft} switched on with fewer than 150 pixels per inch.` : "")
  );
}

/** "Check sizes again": after a size's dimensions or the design's product changed. */
export async function recheckUploadedDesignSizesFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  let result: Awaited<ReturnType<typeof setUploadedDesignSizes>>;
  try {
    result = await setUploadedDesignSizes(completeDeps, String(formData.get("designId") ?? ""), admin.id);
  } catch (error: unknown) {
    console.error("[UploadedDesign] re-check failed:", error instanceof Error ? error.name : "UnknownError");
    finish("error", "The sizes could not be checked again. Nothing was changed. Try again.");
  }
  if (!result.ok) finish("error", result.message);
  finish(
    "notice",
    `Sizes checked again: ${result.offered.length} of ${result.sizes.length} switched on. A size that is new or whose dimensions changed starts switched off unless the artwork's shape matches it.`
  );
}
