"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { loadArtistForAdmin } from "@/lib/artists/artistStore";
import { sendWorkSubmissionDecision } from "@/lib/artists/studioEmails";
import { prismaStudioStore } from "@/lib/artists/studioStore";
import {
  WORK_MIGRATION_TEXT,
  WORK_VERSION_FIELD,
  approveWorkSubmission,
  declineWorkSubmission,
  isWorkSubmissionSchemaMissing,
  requestWorkChanges,
} from "@/lib/artists/workSubmission";
import { workSubmissionDeps } from "@/lib/artists/workSubmissionRuntime";
import { errorSummary } from "@/lib/security/log-safe";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * Admin, Artists → Submitted works (Wave 1 / Stage B): revision-locked Approve,
 * Request Changes and Decline actions. Every action starts with `requireAdmin()` before
 * reading form data or touching the database. Nothing here sends artwork or proofs to AI.
 */

const WORKS = "/artists/works";

function back(path: string, kind: "notice" | "error", message: string): never {
  revalidatePath("/", "layout");
  redirect(`${adminPath(path)}?${kind}=${encodeURIComponent(message)}`);
}

function fieldsOf(formData: FormData): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") fields[key] = value;
  }
  return fields;
}

function problemText(error: unknown, fallback: string): string {
  return isWorkSubmissionSchemaMissing(error) ? WORK_MIGRATION_TEXT : fallback;
}

async function notifyArtist(params: {
  creatorId: string;
  title: string;
  titleVi: string | null;
  decision: "approved" | "changes-requested" | "declined";
  note: string | null;
}): Promise<boolean> {
  try {
    const access = await prismaStudioStore.findAccessByCreator(params.creatorId);
    if (!access) return false;
    const artist = await loadArtistForAdmin(params.creatorId);
    const name = artist ? (access.locale === "vi" && artist.displayNameVi) || artist.displayName : null;
    const title = (access.locale === "vi" && params.titleVi) || params.title;
    return await sendWorkSubmissionDecision({
      to: access.email,
      locale: access.locale,
      name,
      title,
      decision: params.decision,
      note: params.note,
    });
  } catch {
    return false;
  }
}

export async function approveWorkSubmissionFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const submissionId = String(formData.get("submissionId") ?? "").trim();
  const here = `${WORKS}/${encodeURIComponent(submissionId)}`;
  const productIds = formData
    .getAll("productId")
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  const categoryId = String(formData.get("categoryId") ?? "").trim();
  const publishNow = formData.get("publishNow") === "on";

  let result: Awaited<ReturnType<typeof approveWorkSubmission>>;
  try {
    result = await approveWorkSubmission(workSubmissionDeps(), {
      submissionId,
      adminId: admin.id,
      reviewed: formData.get(WORK_VERSION_FIELD),
      fields: fieldsOf(formData),
      categoryId,
      productIds,
      publishNow,
    });
  } catch (error: unknown) {
    console.error("[AdminWorks] approve failed:", errorSummary(error));
    back(here, "error", problemText(error, "The work could not be approved. Nothing was published. Try again."));
  }
  if (!result.ok) back(here, "error", result.message);

  const told = await notifyArtist({
    creatorId: result.submission.creatorId,
    title: result.submission.title,
    titleVi: result.submission.titleVi,
    decision: "approved",
    note: null,
  });
  back(WORKS, "notice", `${result.message} ${told ? "The artist was emailed." : "The email to the artist could not be sent."}`);
}

export async function requestWorkChangesFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const submissionId = String(formData.get("submissionId") ?? "").trim();
  const here = `${WORKS}/${encodeURIComponent(submissionId)}`;

  let result: Awaited<ReturnType<typeof requestWorkChanges>>;
  try {
    result = await requestWorkChanges(workSubmissionDeps(), {
      submissionId,
      adminId: admin.id,
      note: formData.get("note"),
      reviewed: formData.get(WORK_VERSION_FIELD),
    });
  } catch (error: unknown) {
    console.error("[AdminWorks] request changes failed:", errorSummary(error));
    back(here, "error", problemText(error, "Could not request changes. Nothing was changed. Try again."));
  }
  if (!result.ok) back(here, "error", result.message);

  const told = await notifyArtist({
    creatorId: result.submission.creatorId,
    title: result.submission.title,
    titleVi: result.submission.titleVi,
    decision: "changes-requested",
    note: result.note ?? null,
  });
  back(WORKS, "notice", `${result.message} ${told ? "The artist was emailed." : "The email to the artist could not be sent."}`);
}

export async function declineWorkSubmissionFormAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const submissionId = String(formData.get("submissionId") ?? "").trim();
  const here = `${WORKS}/${encodeURIComponent(submissionId)}`;

  let result: Awaited<ReturnType<typeof declineWorkSubmission>>;
  try {
    result = await declineWorkSubmission(workSubmissionDeps(), {
      submissionId,
      adminId: admin.id,
      note: formData.get("note"),
      reviewed: formData.get(WORK_VERSION_FIELD),
    });
  } catch (error: unknown) {
    console.error("[AdminWorks] decline failed:", errorSummary(error));
    back(here, "error", problemText(error, "Could not decline the submission. Nothing was changed. Try again."));
  }
  if (!result.ok) back(here, "error", result.message);

  const told = await notifyArtist({
    creatorId: result.submission.creatorId,
    title: result.submission.title,
    titleVi: result.submission.titleVi,
    decision: "declined",
    note: result.note ?? null,
  });
  back(WORKS, "notice", `${result.message} ${told ? "The artist was emailed." : "The email to the artist could not be sent."}`);
}
