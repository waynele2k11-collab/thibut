"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { loadArtistForAdmin } from "@/lib/artists/artistStore";
import { CHANGE_VERSION_FIELD, approveProfileChange, declineProfileChange } from "@/lib/artists/profileChange";
import { STUDIO_MIGRATION_TEXT, isStudioSchemaMissing, studioLocaleOr } from "@/lib/artists/studio";
import { clearStudioSignInLock, inviteArtistToStudio, suspendStudioAccess, type StudioAdminDeps } from "@/lib/artists/studioAuth";
import { sendProfileChangeDecision, sendStudioInvitation, studioEmailConfigured } from "@/lib/artists/studioEmails";
import { profileChangeDeps } from "@/lib/artists/studioRuntime";
import { studioAuthDeps } from "@/lib/artists/studioSession";
import { prismaStudioStore } from "@/lib/artists/studioStore";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * Admin, Artists: the studio switches and the "Profile changes" queue (stage A2 of the
 * artist area, docs/PHASE2_PLAN.md). Admin only: every action checks the administrator's
 * session before it reads anything. Nothing here sends an artist's words or pictures to an
 * AI service, and no sign-in code is ever shown or logged here.
 */

const ARTISTS = "/artists";
const CHANGES = "/artists/profile-changes";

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

function adminDeps(): StudioAdminDeps {
  return {
    ...studioAuthDeps(),
    store: prismaStudioStore,
    emailConfigured: studioEmailConfigured(),
    sendInvitation: (notice) => sendStudioInvitation(notice),
  };
}

function problemText(error: unknown, fallback: string): string {
  return isStudioSchemaMissing(error) ? STUDIO_MIGRATION_TEXT : fallback;
}

/** "Invite to the studio" and "Resend invitation" (the same act: access on, invitation emailed). */
export async function inviteArtistToStudioFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const artistId = String(formData.get("artistId") ?? "");
  const here = `${ARTISTS}/${encodeURIComponent(artistId)}`;
  let result: Awaited<ReturnType<typeof inviteArtistToStudio>>;
  try {
    result = await inviteArtistToStudio(adminDeps(), {
      artistId,
      email: formData.get("email"),
      locale: studioLocaleOr(formData.get("locale")),
      adminId: admin.id,
    });
  } catch (error: unknown) {
    console.error("[Studio] invitation failed:", error instanceof Error ? error.name : "UnknownError");
    back(here, "error", problemText(error, "The invitation could not be saved. Nothing was changed. Try again."));
  }
  back(here, result.ok ? "notice" : "error", result.message);
}

/** "Suspend studio access": at once; every session of the artist ends. */
export async function suspendStudioAccessFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const artistId = String(formData.get("artistId") ?? "");
  const here = `${ARTISTS}/${encodeURIComponent(artistId)}`;
  let result: Awaited<ReturnType<typeof suspendStudioAccess>>;
  try {
    result = await suspendStudioAccess(adminDeps(), artistId);
  } catch (error: unknown) {
    console.error("[Studio] suspend failed:", error instanceof Error ? error.name : "UnknownError");
    back(here, "error", problemText(error, "Studio access could not be suspended. Try again, and check the artist’s page afterwards."));
  }
  back(here, result.ok ? "notice" : "error", result.message);
}

/** "Clear lock": ends the pause that three used-up sign-in codes put on an artist's sign-in. */
export async function clearStudioSignInLockFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const artistId = String(formData.get("artistId") ?? "");
  const here = `${ARTISTS}/${encodeURIComponent(artistId)}`;
  let result: Awaited<ReturnType<typeof clearStudioSignInLock>>;
  try {
    result = await clearStudioSignInLock(adminDeps(), artistId);
  } catch (error: unknown) {
    console.error("[Studio] clearing the pause failed:", error instanceof Error ? error.name : "UnknownError");
    back(here, "error", problemText(error, "The pause could not be cleared. Try again."));
  }
  back(here, result.ok ? "notice" : "error", result.message);
}

/** Emails the artist the decision, when they still have an address on file. Never throws. */
async function tellArtist(creatorId: string, approved: boolean, note: string | null): Promise<boolean> {
  try {
    const access = await prismaStudioStore.findAccessByCreator(creatorId);
    if (!access) return false;
    const artist = await loadArtistForAdmin(creatorId);
    const name = artist ? (access.locale === "vi" && artist.displayNameVi) || artist.displayName : null;
    return await sendProfileChangeDecision({ to: access.email, locale: access.locale, name, approved, note });
  } catch {
    return false;
  }
}

/** "Approve" on a profile change: the form's fields (the proposal, as corrected) go on the profile. */
export async function approveProfileChangeFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const changeId = String(formData.get("changeId") ?? "");
  const here = `${CHANGES}/${encodeURIComponent(changeId)}`;
  let result: Awaited<ReturnType<typeof approveProfileChange>>;
  try {
    result = await approveProfileChange(profileChangeDeps(), {
      changeId,
      fields: fieldsOf(formData),
      adminId: admin.id,
      // What this page was showing when it was drawn: a proposal replaced since is not decided.
      reviewed: formData.get(CHANGE_VERSION_FIELD),
    });
  } catch (error: unknown) {
    console.error("[Studio] approve failed:", error instanceof Error ? error.name : "UnknownError");
    back(here, "error", problemText(error, "The change could not be approved. Nothing was changed. Try again."));
  }
  if (!result.ok) back(here, "error", result.message);
  const told = await tellArtist(result.creatorId, true, null);
  back(CHANGES, "notice", `${result.message} ${told ? "The artist was emailed." : "The email to the artist could not be sent."}`);
}

/** "Decline" on a profile change, with an optional note that is emailed to the artist. */
export async function declineProfileChangeFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const changeId = String(formData.get("changeId") ?? "");
  const here = `${CHANGES}/${encodeURIComponent(changeId)}`;
  let result: Awaited<ReturnType<typeof declineProfileChange>>;
  try {
    result = await declineProfileChange(profileChangeDeps(), {
      changeId,
      note: formData.get("note"),
      adminId: admin.id,
      reviewed: formData.get(CHANGE_VERSION_FIELD),
    });
  } catch (error: unknown) {
    console.error("[Studio] decline failed:", error instanceof Error ? error.name : "UnknownError");
    back(here, "error", problemText(error, "The change could not be declined. Nothing was changed. Try again."));
  }
  if (!result.ok) back(here, "error", result.message);
  const told = await tellArtist(result.creatorId, false, result.note ?? null);
  back(CHANGES, "notice", `${result.message} ${told ? "The artist was emailed." : "The email to the artist could not be sent."}`);
}
