"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import {
  approveApplication,
  declineApplication,
  deleteApplicationImages,
  finishApproval,
  markApplicationSpam,
  type ApplicationActionResult,
} from "@/lib/artists/applicationAdmin";
import { APPLICATION_SWITCH_MIGRATION_TEXT } from "@/lib/artists/applicationSwitch";
import { applicationsEnvironment, applicationsSwitch } from "@/lib/artists/applicationSwitchRuntime";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * Admin, Artists, Applications (stage A1 of the artist area, docs/PHASE2_PLAN.md). Admin
 * only: every action checks the administrator's session before it reads anything. Approving
 * creates a HIDDEN artist and no sign-in; nothing here makes anything public, and nothing
 * here sends an applicant's words or pictures to an AI service.
 */

const LIST = "/artists/applications";

function back(path: string, kind: "notice" | "error", message: string): never {
  revalidatePath("/", "layout");
  redirect(`${adminPath(path)}?${kind}=${encodeURIComponent(message)}`);
}

function idOf(formData: FormData): string {
  const id = String(formData.get("applicationId") ?? "");
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) back(LIST, "error", "That application was not found. Reload the list.");
  return id;
}

async function run(id: string, what: string, act: () => Promise<ApplicationActionResult>): Promise<ApplicationActionResult & { ok: true }> {
  const here = `${LIST}/${encodeURIComponent(id)}`;
  let result: ApplicationActionResult;
  try {
    result = await act();
  } catch (error: unknown) {
    console.error(`[ArtistApplications] ${what} failed:`, error instanceof Error ? error.name : "UnknownError");
    back(here, "error", "That could not be done just now. Reload the page to see what was saved, then try again.");
  }
  if (!result.ok) back(here, "error", result.message);
  return result;
}

/** "Approve": the applicant becomes a HIDDEN artist with the application's details. */
export async function approveApplicationFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = idOf(formData);
  const result = await run(id, "approve", () => approveApplication(id));
  back(result.artistId ? `/artists/${encodeURIComponent(result.artistId)}` : `${LIST}/${encodeURIComponent(id)}`, "notice", result.message);
}

/** "Decline": the applicant is told by email, in their language, with the optional note. */
export async function declineApplicationFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = idOf(formData);
  const note = formData.get("note");
  const result = await run(id, "decline", () => declineApplication(id, note));
  back(`${LIST}/${encodeURIComponent(id)}`, "notice", result.message);
}

/** "Mark as spam": no email; the sample pictures are removed. */
export async function markApplicationSpamFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = idOf(formData);
  const result = await run(id, "spam", () => markApplicationSpam(id));
  back(`${LIST}/${encodeURIComponent(id)}`, "notice", result.message);
}

/** "Remove the sample pictures" of a decided application. */
export async function deleteApplicationImagesFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = idOf(formData);
  const result = await run(id, "remove pictures", () => deleteApplicationImages(id));
  back(`${LIST}/${encodeURIComponent(id)}`, "notice", result.message);
}

/**
 * "Finish approval": for an application that is approved but names no artist yet (the
 * approval stopped half way). Uses the artist if one was made, and makes one only if not.
 */
export async function finishApprovalFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = idOf(formData);
  const result = await run(id, "finish approval", () => finishApproval(id));
  back(result.artistId ? `/artists/${encodeURIComponent(result.artistId)}` : `${LIST}/${encodeURIComponent(id)}`, "notice", result.message);
}

/**
 * "Accept artist applications": on or off, for the environment this server is (each has its
 * own stored position; migration 0024). Off closes the public form at /artists/apply: the
 * page says applications are not open and the form's action refuses.
 */
export async function setApplicationsOpenFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const wanted = formData.get("open");
  if (wanted !== "yes" && wanted !== "no") back(LIST, "error", "Choose whether applications are accepted.");
  const open = wanted === "yes";
  const environment = applicationsEnvironment();
  const saved = await applicationsSwitch().save(environment, open, admin.id);
  if (!saved) back(LIST, "error", APPLICATION_SWITCH_MIGRATION_TEXT);
  back(
    LIST,
    "notice",
    open
      ? `Artist applications are accepted again in ${environment}.`
      : `Artist applications are no longer accepted in ${environment}. The form at /artists/apply says it is not open, and nothing sent to it is stored. Applications already received are untouched.`
  );
}
