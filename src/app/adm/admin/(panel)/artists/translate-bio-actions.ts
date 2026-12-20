"use server";

import { translateDeps } from "@/lib/design-help/runtime.server";
import { TRANSLATE_FAILED_TEXT, translateBioText, type TranslateBioResult } from "@/lib/design-help/translate";
import { TRANSLATE_OWNER_MISSING, TRANSLATE_OWNER_UNREADABLE, parseTranslateOwner } from "@/lib/artists/artist";
import { translateOwnerKind } from "@/lib/artists/artistStore";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * "Translate to Vietnamese" for an artist's bio, on the admin's artist form (founder's
 * decision, 19 December 2026, evening: Thi Bút provides the translation for its artists).
 * Admin only. One press sends only the English bio typed in the form, and the answer goes
 * back to the form as a draft: nothing is stored here, and nothing reaches the site until
 * the administrator reads the draft and presses Save. The artist's name, pictures and proof
 * are never sent. The rules, limits and instruction are in src/lib/design-help/translate.ts.
 *
 * `owner` must say that this is the artist form and which artist it holds ("" for an artist
 * being added). Without it, or when the named artist cannot be found or read, nothing is
 * sent and the admin is told to reload. It is never passed on to the AI service.
 */
export async function translateArtistBioAction(input: { bio: string }, owner: unknown): Promise<TranslateBioResult> {
  const admin = await requireAdmin();
  const stated = parseTranslateOwner(owner);
  if (!stated || stated.form !== "artist-bio") return { ok: false, code: "refused", message: TRANSLATE_OWNER_MISSING };
  const kind = await translateOwnerKind(stated);
  if (kind !== "artist") return { ok: false, code: "refused", message: TRANSLATE_OWNER_UNREADABLE };
  // The usage log has no column for it, so the server log says the words were an artist's. Never the words.
  console.info("[CatalogTranslate] draft asked for an artist's bio");
  // Only the bio is passed on, whatever else the call carried.
  const fields = { bio: input?.bio };
  try {
    return await translateBioText(translateDeps(), admin.id, fields);
  } catch (error: unknown) {
    console.error("[CatalogTranslate] bio failed:", error instanceof Error ? error.name : "UnknownError");
    return { ok: false, code: "failed", message: TRANSLATE_FAILED_TEXT };
  }
}
