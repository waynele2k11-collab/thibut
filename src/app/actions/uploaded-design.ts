"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { fitSentence, setUploadedDesignSizes } from "@/lib/catalog/uploadedDesign";
import { sizesDeps } from "@/lib/catalog/uploadedDesignStore";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * The sizes an uploaded design (kind ARTWORK) can be bought in. Admin only: every action
 * checks the administrator's session again. Nothing here touches prices, orders or payment.
 */

export type JudgeSizesResult =
  | { ok: true; sentences: string[]; switchedOn: number; total: number; width: number; height: number }
  | { ok: false; message: string };

/**
 * Called by the upload form after the print original has been stored: judges every size
 * against the stored file's real pixel size and switches on the sizes it can print.
 */
export async function judgeUploadedDesignSizesAction(designId: string): Promise<JudgeSizesResult> {
  const admin = await requireAdmin();
  let result: Awaited<ReturnType<typeof setUploadedDesignSizes>>;
  try {
    result = await setUploadedDesignSizes(sizesDeps, designId, admin.id);
  } catch (error: unknown) {
    console.error("[UploadedDesign] sizes failed:", error instanceof Error ? error.name : "UnknownError");
    return { ok: false, message: "The sizes could not be stored. Reload the page and use “Save sizes” on the design." };
  }
  if (!result.ok) return { ok: false, message: result.message };
  revalidatePath("/", "layout");
  return {
    ok: true,
    sentences: result.fits.map(fitSentence),
    switchedOn: result.offered.length,
    total: result.fits.length,
    width: result.source.width,
    height: result.source.height,
  };
}

/** The administrator's own choice of sizes ("Save sizes" on the design). */
export async function saveUploadedDesignSizesFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const path = adminPath("/catalog/designs");
  const finish = (kind: "notice" | "error", message: string): never => {
    revalidatePath("/", "layout");
    redirect(`${path}?${kind}=${encodeURIComponent(message)}`);
  };
  let result: Awaited<ReturnType<typeof setUploadedDesignSizes>>;
  try {
    result = await setUploadedDesignSizes(
      sizesDeps,
      String(formData.get("designId") ?? ""),
      admin.id,
      formData.getAll("variantIds").map(String)
    );
  } catch (error: unknown) {
    console.error("[UploadedDesign] sizes failed:", error instanceof Error ? error.name : "UnknownError");
    return finish("error", "The sizes could not be stored. Try again.");
  }
  if (!result.ok) return finish("error", result.message);
  const warned =
    result.forced.length > 0
      ? ` ${result.forced.length} of them ${result.forced.length === 1 ? "is" : "are"} switched on although the print file is too small or the wrong shape for it.`
      : "";
  return finish(
    "notice",
    `Sizes saved: ${result.offered.length} of ${result.fits.length} switched on.${warned}`
  );
}
