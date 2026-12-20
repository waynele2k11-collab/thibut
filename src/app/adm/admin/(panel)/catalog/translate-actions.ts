"use server";

import { translateDeps } from "@/lib/design-help/runtime.server";
import { TRANSLATE_FAILED_TEXT, translateCatalogText, type TranslateResult } from "@/lib/design-help/translate";
import { TRANSLATE_OWNER_MISSING, TRANSLATE_OWNER_UNREADABLE, parseTranslateOwner } from "@/lib/artists/artist";
import { translateOwnerKind } from "@/lib/artists/artistStore";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * "Translate to Vietnamese" in the admin's catalog forms (Catalog, Buy Now and Designs): the
 * one case in which an AI service writes text, by the founder's decision of 17 December 2026.
 * Admin only. One press sends only the English title and description typed in the form, and
 * the answer goes back to the form as a draft: nothing is stored here, and nothing reaches a
 * customer until the administrator reads the draft and presses Save. The rules, the limits
 * and the instruction are in src/lib/design-help/translate.ts.
 *
 * An artist's design gets a draft too (founder's decision, 19 December 2026, evening: Thi
 * Bút provides the translation for its artists). Only the words typed in the form are sent:
 * the artwork and the proof picture are never sent to an AI service, and nothing here could
 * send them.
 *
 * `owner` says which form the button is on, and the form must say it: a press without it (a
 * page drawn before this rule, or a request made by hand) sends nothing and is told to
 * reload, and so does one whose design cannot be found or read. It is never passed on to
 * the AI service.
 */
export async function translateCatalogTextAction(
  input: { title: string; description: string },
  owner: unknown
): Promise<TranslateResult> {
  const admin = await requireAdmin();
  // Nothing is sent unless the form said what it is about and that was found: one of the
  // shop's own designs, or an artist's (the title and description only). Whenever it cannot
  // be told, the answer says so and nothing leaves this server.
  const stated = parseTranslateOwner(owner);
  if (!stated || stated.form === "artist-bio") return { ok: false, code: "refused", message: TRANSLATE_OWNER_MISSING };
  const kind = await translateOwnerKind(stated);
  if (kind === "unknown") return { ok: false, code: "refused", message: TRANSLATE_OWNER_UNREADABLE };
  // The usage log has no column for it, so the server log says when the words were an artist's. Never the words.
  if (kind === "artist") console.info("[CatalogTranslate] draft asked for an artist's design title and description");
  // Only the two fields are passed on, whatever else the call carried.
  const fields = { title: input?.title, description: input?.description };
  try {
    return await translateCatalogText(translateDeps(), admin.id, fields);
  } catch (error: unknown) {
    console.error("[CatalogTranslate] failed:", error instanceof Error ? error.name : "UnknownError");
    return { ok: false, code: "failed", message: TRANSLATE_FAILED_TEXT };
  }
}
