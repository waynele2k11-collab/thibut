"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { RETURN_TO_FIELD, catalogReturnPath } from "@/lib/catalog/buyNow";
import { setCatalogDesignPublished } from "@/lib/catalog/saveCatalogDesign";
import { completeUploadedDesign, fitSentence, setUploadedDesignSizes } from "@/lib/catalog/uploadedDesign";
import { completeDeps } from "@/lib/catalog/uploadedDesignStore";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * The sizes an uploaded design (kind ARTWORK) can be bought in, and the step that finishes
 * an upload. Admin only: every action checks the administrator's session again. Nothing here
 * touches prices, orders or payment.
 */

export type CompleteUploadResult =
  | {
      ok: true;
      replaced: boolean;
      sentences: string[];
      switchedOn: number;
      total: number;
      width: number;
      height: number;
      /** Set when the administrator's own choice of sizes was asked for and could not be stored. */
      sizesProblem: string | null;
      /** True when "Publish now" was asked for and the design is now shown in the shop. */
      published: boolean;
      /** Set when "Publish now" was asked for and the design stayed hidden. */
      publishProblem: string | null;
    }
  | { ok: false; message: string };

/** What the Buy Now tab's upload form asks for once the print file is in. */
export interface UploadChoice {
  /** The sizes ticked in the form, each the way the artwork sits on it. */
  sizes: Array<{ variantId: string; mode: "fit" | "fill" }>;
  /** "Publish now": show the design in the shop straight away. Hidden unless true. */
  publish: boolean;
}

/**
 * Called by the upload form after the print original has been stored. A new design: its
 * sizes are judged against the stored file and the ones whose shape matches are switched
 * on. "Replace image": the new file is judged and only then, in one step, the design is
 * switched to the new image; until then (and if this fails) customers see the earlier one.
 *
 * With `choice` (a new design from the Buy Now tab): after the judging, the sizes ticked in
 * the form are stored as the administrator's own choice. They are checked on the server:
 * each must be a size of the design's product with stored dimensions, and at least one must
 * be ticked. Only then, and only when "Publish now" was ticked, is the design published. If
 * the choice cannot be stored the design stays hidden with the sizes the judging gave it.
 */
export async function completeUploadedDesignAction(
  designId: string,
  imageId: string,
  choice?: UploadChoice
): Promise<CompleteUploadResult> {
  const admin = await requireAdmin();
  let result: Awaited<ReturnType<typeof completeUploadedDesign>>;
  try {
    result = await completeUploadedDesign(completeDeps, designId, imageId, admin.id);
  } catch (error: unknown) {
    console.error("[UploadedDesign] completing failed:", error instanceof Error ? error.name : "UnknownError");
    return { ok: false, message: "The sizes could not be stored." };
  }
  if (!result.ok) return { ok: false, message: result.message };

  let sizes = result.sizes;
  let offered = result.offered;
  let sizesProblem: string | null = null;
  let published = false;
  let publishProblem: string | null = null;
  // A replacement keeps the design's own state: its sizes are judged afresh and nothing is published here.
  if (choice && !result.replaced) {
    const wanted = (Array.isArray(choice.sizes) ? choice.sizes : [])
      .slice(0, 50)
      .map((entry) => ({ variantId: entry?.variantId, mode: entry?.mode === "fill" ? "fill" : "fit" }));
    try {
      const chosen = await setUploadedDesignSizes(completeDeps, designId, admin.id, wanted, { strict: true, requireOne: true });
      if (chosen.ok) {
        sizes = chosen.sizes;
        offered = chosen.offered;
      } else {
        sizesProblem = chosen.message;
      }
    } catch (error: unknown) {
      console.error("[UploadedDesign] chosen sizes failed:", error instanceof Error ? error.name : "UnknownError");
      sizesProblem = "The sizes you ticked could not be stored.";
    }
    if (choice.publish === true) {
      if (sizesProblem) {
        publishProblem = "The design was not published, because the sizes you ticked could not be stored.";
      } else {
        try {
          const shown = await setCatalogDesignPublished({ designId, published: true, adminId: admin.id });
          if (shown.ok) published = true;
          else publishProblem = shown.message;
        } catch (error: unknown) {
          console.error("[UploadedDesign] publishing failed:", error instanceof Error ? error.name : "UnknownError");
          publishProblem = "The design could not be published. It was saved hidden.";
        }
      }
    }
  }
  revalidatePath("/", "layout");
  return {
    ok: true,
    replaced: result.replaced,
    sentences: sizes.map(fitSentence),
    switchedOn: offered.length,
    total: sizes.length,
    width: result.source.width,
    height: result.source.height,
    sizesProblem,
    published,
    publishProblem,
  };
}

/** Back to the tab the form was on (Designs, or Buy Now), with one sentence. */
function finish(returnTo: unknown, kind: "notice" | "error", message: string): never {
  revalidatePath("/", "layout");
  redirect(`${adminPath(catalogReturnPath(returnTo))}?${kind}=${encodeURIComponent(message)}`);
}

/**
 * The administrator's own choice ("Save sizes" on the design): which sizes are sold and, for
 * a size whose shape differs from the artwork's, how the artwork sits on it.
 */
export async function saveUploadedDesignSizesFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const returnTo = formData.get(RETURN_TO_FIELD);
  const wanted = formData
    .getAll("variantIds")
    .map(String)
    .map((variantId) => ({ variantId, mode: formData.get(`mode-${variantId}`) === "fill" ? "fill" : "fit" }));
  let result: Awaited<ReturnType<typeof setUploadedDesignSizes>>;
  try {
    // Every ticked size must be one of the design's product's sizes: checked before anything is stored.
    result = await setUploadedDesignSizes(completeDeps, String(formData.get("designId") ?? ""), admin.id, wanted, { strict: true });
  } catch (error: unknown) {
    console.error("[UploadedDesign] sizes failed:", error instanceof Error ? error.name : "UnknownError");
    finish(returnTo, "error", "The sizes could not be stored. Nothing was changed. Try again.");
  }
  if (!result.ok) finish(returnTo, "error", result.message);
  const on = result.sizes.filter((size) => size.on);
  const trimmed = on.filter((size) => size.trimmed).length;
  const soft = on.filter((size) => size.lowResolution).length;
  finish(
    returnTo,
    "notice",
    `Sizes saved: ${on.length} of ${result.sizes.length} switched on.` +
      (trimmed > 0 ? ` ${trimmed} trimmed at the edges (the shop says so beside the size).` : "") +
      (soft > 0 ? ` ${soft} switched on with fewer than 150 pixels per inch.` : "")
  );
}

/** "Check sizes again": after a size's dimensions or the design's product changed. */
export async function recheckUploadedDesignSizesFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const returnTo = formData.get(RETURN_TO_FIELD);
  let result: Awaited<ReturnType<typeof setUploadedDesignSizes>>;
  try {
    result = await setUploadedDesignSizes(completeDeps, String(formData.get("designId") ?? ""), admin.id);
  } catch (error: unknown) {
    console.error("[UploadedDesign] re-check failed:", error instanceof Error ? error.name : "UnknownError");
    finish(returnTo, "error", "The sizes could not be checked again. Nothing was changed. Try again.");
  }
  if (!result.ok) finish(returnTo, "error", result.message);
  finish(
    returnTo,
    "notice",
    `Sizes checked again: ${result.offered.length} of ${result.sizes.length} switched on. A size that is new or whose dimensions changed starts switched off unless the artwork's shape matches it.`
  );
}

/**
 * "Publish" and "Hide" on the Buy Now tab: shows or hides one design and changes nothing
 * else. Publishing follows every rule of a save (at least one size switched on, a product).
 * Hiding follows none: a design can always be taken out of the shop. Hiding never deletes
 * anything: the design, its files and its orders stay.
 */
export async function setUploadedDesignPublishedFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const returnTo = formData.get(RETURN_TO_FIELD);
  const publish = formData.get("publish") === "1";
  let result: Awaited<ReturnType<typeof setCatalogDesignPublished>>;
  try {
    result = await setCatalogDesignPublished({ designId: String(formData.get("designId") ?? ""), published: publish, adminId: admin.id });
  } catch (error: unknown) {
    console.error("[UploadedDesign] show or hide failed:", error instanceof Error ? error.name : "UnknownError");
    finish(returnTo, "error", "The design could not be changed. Nothing was changed. Try again.");
  }
  if (!result.ok) finish(returnTo, "error", result.message);
  finish(returnTo, "notice", publish ? `${result.title} is now shown in the shop.` : `${result.title} is now hidden from the shop.`);
}
