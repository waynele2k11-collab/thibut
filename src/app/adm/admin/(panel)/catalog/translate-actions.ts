"use server";

import { translateDeps } from "@/lib/design-help/runtime.server";
import { TRANSLATE_FAILED_TEXT, translateCatalogText, type TranslateResult } from "@/lib/design-help/translate";
import { ARTIST_WORK_AI_REFUSAL } from "@/lib/artists/artist";
import { formIsAboutArtistWork } from "@/lib/artists/artistStore";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * "Translate to Vietnamese" in the admin's catalog forms (Catalog, Buy Now and Designs): the
 * one case in which an AI service writes text, by the founder's decision of 17 December 2026.
 * Admin only. One press sends only the English title and description typed in the form, and
 * the answer goes back to the form as a draft: nothing is stored here, and nothing reaches a
 * customer until the administrator reads the draft and presses Save. The rules, the limits
 * and the instruction are in src/lib/design-help/translate.ts.
 *
 * `owner` says which form the button is on. It only ever makes the action refuse: an artist's
 * design gets no draft (src/lib/artists/artist.ts). It is never passed on to the AI service.
 */
export async function translateCatalogTextAction(
  input: { title: string; description: string },
  owner?: { designId?: string; artistId?: string }
): Promise<TranslateResult> {
  const admin = await requireAdmin();
  // Founder's rule, 19 December 2026: an artist's work and words are never sent to an AI
  // service. The draft is for the shop's own designs only; for a design that belongs to an
  // artist (or a new one being uploaded for an artist) nothing is sent and the answer says so.
  if (await formIsAboutArtistWork(owner)) return { ok: false, code: "refused", message: ARTIST_WORK_AI_REFUSAL };
  // Only the two fields are passed on, whatever else the call carried.
  const fields = { title: input?.title, description: input?.description };
  try {
    return await translateCatalogText(translateDeps(), admin.id, fields);
  } catch (error: unknown) {
    console.error("[CatalogTranslate] failed:", error instanceof Error ? error.name : "UnknownError");
    return { ok: false, code: "failed", message: TRANSLATE_FAILED_TEXT };
  }
}
