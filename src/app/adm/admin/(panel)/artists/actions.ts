"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { ASSIGNED_WITH_EARLIER_VIETNAMESE, artistShowRefusal, parseArtistInput, unconfirmedArtistNotice } from "@/lib/artists/artist";
import { assignDesignArtist } from "@/lib/artists/artistAdmin";
import { tickedArtListIds } from "@/lib/artists/artLists";
import { createArtist, loadArtistForAdmin, setArtistVisible, updateArtist } from "@/lib/artists/artistStore";
import { RETURN_TO_FIELD, catalogReturnPath } from "@/lib/catalog/buyNow";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * Admin, Artists (step 2a-2 of docs/PHASE2_PLAN.md). Admin only: every action checks the
 * administrator's session before it reads anything. Nothing here touches prices, orders or
 * payment, and nothing here sends an artist's words or files anywhere.
 */

const ARTISTS_ADMIN_PATH = "/artists";

function back(path: string, kind: "notice" | "error", message: string): never {
  revalidatePath("/", "layout");
  redirect(`${adminPath(path)}?${kind}=${encodeURIComponent(message)}`);
}

function fieldsOf(form: FormData): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") fields[key] = value;
  }
  return fields;
}

/** "Add artist": the artist starts hidden. */
export async function createArtistFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const parsed = parseArtistInput(fieldsOf(formData));
  if (!parsed.ok) back(ARTISTS_ADMIN_PATH, "error", parsed.message);
  let result: Awaited<ReturnType<typeof createArtist>>;
  try {
    result = await createArtist(parsed.input);
  } catch (error: unknown) {
    console.error("[Artists] create failed:", error instanceof Error ? error.name : "UnknownError");
    back(ARTISTS_ADMIN_PATH, "error", "The artist could not be added. Nothing was saved. Try again.");
  }
  if (!result.ok) back(ARTISTS_ADMIN_PATH, "error", result.message);
  back(
    `${ARTISTS_ADMIN_PATH}/${result.artistId}`,
    "notice",
    `${parsed.input.displayName} was added, hidden. Add a picture, then press “Show on the site” when the profile is ready.`
  );
}

/** "Save" on an artist's page. */
export async function updateArtistFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const artistId = String(formData.get("artistId") ?? "");
  const here = `${ARTISTS_ADMIN_PATH}/${encodeURIComponent(artistId)}`;
  const parsed = parseArtistInput(fieldsOf(formData));
  if (!parsed.ok) back(here, "error", parsed.message);
  let result: Awaited<ReturnType<typeof updateArtist>>;
  try {
    result = await updateArtist(artistId, parsed.input, new Date(), admin.id);
  } catch (error: unknown) {
    console.error("[Artists] save failed:", error instanceof Error ? error.name : "UnknownError");
    back(here, "error", "The artist could not be saved. Nothing was changed. Try again.");
  }
  if (!result.ok) back(here, "error", result.message);
  back(
    here,
    "notice",
    // Without the confirmation the save also took the artist's designs out of the shop: say how many.
    parsed.input.handMadeAgreed ? "Saved." : unconfirmedArtistNotice(result.hiddenDesigns)
  );
}

/** "Show on the site" and "Hide from the site". Showing needs the hand-made confirmation. */
export async function setArtistVisibleFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const artistId = String(formData.get("artistId") ?? "");
  const show = formData.get("show") === "1";
  const here = `${ARTISTS_ADMIN_PATH}/${encodeURIComponent(artistId)}`;
  let name = "The artist";
  try {
    const artist = await loadArtistForAdmin(artistId);
    if (!artist) back(ARTISTS_ADMIN_PATH, "error", "Artist not found.");
    name = artist.displayName;
    if (show) {
      const refusal = artistShowRefusal({ handMadeAgreed: artist.handMadeAgreedAt !== null });
      if (refusal) back(here, "error", refusal);
    }
    await setArtistVisible(artistId, show);
  } catch (error: unknown) {
    // redirect() works by throwing: let it through.
    if (typeof error === "object" && error !== null && "digest" in error) throw error;
    console.error("[Artists] show or hide failed:", error instanceof Error ? error.name : "UnknownError");
    back(here, "error", "The artist could not be changed. Nothing was changed. Try again.");
  }
  back(
    here,
    "notice",
    show
      ? `${name} is now shown on the site. Their published designs say who made them.`
      : `${name} is now hidden. Their page is gone from the site and their designs no longer name them. Nothing was deleted.`
  );
}

export type AssignArtistActionResult =
  | { ok: true; artistOwned: boolean; /** A reminder for the admin, or null. */ note: string | null }
  | { ok: false; message: string };

/**
 * Called by the Buy Now upload form once the new design is stored: says which artist made
 * it and its styles and specialties, before the form asks for it to be published.
 */
export async function assignDesignArtistAction(
  designId: string,
  artistId: string,
  styleIds: string[],
  specialtyIds: string[]
): Promise<AssignArtistActionResult> {
  await requireAdmin();
  try {
    const result = await assignDesignArtist({ designId: String(designId ?? ""), artistId: String(artistId ?? ""), styleIds, specialtyIds });
    if (!result.ok) return { ok: false, message: result.message };
    revalidatePath("/", "layout");
    return { ok: true, artistOwned: result.artistOwned, note: result.hadVietnamese ? ASSIGNED_WITH_EARLIER_VIETNAMESE : null };
  } catch (error: unknown) {
    console.error("[Artists] assign failed:", error instanceof Error ? error.name : "UnknownError");
    return { ok: false, message: "The artist could not be saved on the design. Try again." };
  }
}

/** "Save artist" on a design in Catalog (Buy Now and Designs). */
export async function assignDesignArtistFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const returnPath = catalogReturnPath(formData.get(RETURN_TO_FIELD));
  let result: Awaited<ReturnType<typeof assignDesignArtist>>;
  try {
    result = await assignDesignArtist({
      designId: String(formData.get("designId") ?? ""),
      artistId: String(formData.get("artistId") ?? ""),
      styleIds: tickedArtListIds(fieldsOf(formData), "style"),
      specialtyIds: tickedArtListIds(fieldsOf(formData), "specialty"),
    });
  } catch (error: unknown) {
    console.error("[Artists] assign failed:", error instanceof Error ? error.name : "UnknownError");
    back(returnPath, "error", "The artist could not be saved on the design. Nothing was changed. Try again.");
  }
  if (!result.ok) back(returnPath, "error", result.message);
  back(
    returnPath,
    "notice",
    result.artistOwned
      ? `${result.title}: the artist, styles and specialties were saved.${result.hadVietnamese ? ` ${ASSIGNED_WITH_EARLIER_VIETNAMESE}` : ""}`
      : `${result.title} is now one of the shop’s own designs.`
  );
}
