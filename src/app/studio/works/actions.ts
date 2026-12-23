"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { actionLocale } from "@/i18n/actionLocale";
import { localePath } from "@/i18n/locale";
import { sectionLocale } from "@/i18n/release";
import { STUDIO_WORKS_PATH } from "@/lib/artists/studio";
import { actionSentFromThisSite, requireArtist } from "@/lib/artists/studioSession";
import {
  STUDIO_WORK_ERROR_CODES,
  createWorkDraft,
  isWorkErrorCode,
  isWorkSubmissionId,
  isWorkSubmissionSchemaMissing,
  submitWorkForReview,
  updateWorkDraft,
  withdrawWorkSubmission,
  type WorkErrorCode,
  type WorkNoticeCode,
} from "@/lib/artists/workSubmission";
import { workSubmissionDeps } from "@/lib/artists/workSubmissionRuntime";
import { errorSummary } from "@/lib/security/log-safe";

/**
 * Signed-in artist studio actions for `/studio/works` (Wave 1 / Stage B).
 * Every action checks `requireArtist()` and `actionSentFromThisSite()` first, uses
 * `sectionLocale("shopping", await actionLocale())` (W1-L1), scopes every read/write to
 * `artist.creatorId`, and redirects with closed-set notice/error codes only (W1-M6).
 */

function fieldsOf(formData: FormData): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") fields[key] = value;
  }
  return fields;
}

function toErrorCode(message: string): WorkErrorCode {
  return isWorkErrorCode(message) ? message : "not-saved";
}

function detailOrListPath(submissionId: string): string {
  return isWorkSubmissionId(submissionId) ? `${STUDIO_WORKS_PATH}/${submissionId}` : STUDIO_WORKS_PATH;
}

async function studioLocale() {
  return sectionLocale("shopping", await actionLocale());
}

async function goNotice(path: string, code: WorkNoticeCode): Promise<never> {
  const locale = await studioLocale();
  revalidatePath("/", "layout");
  redirect(`${localePath(locale, path)}?notice=${code}`);
}

async function goError(path: string, code: WorkErrorCode): Promise<never> {
  const locale = await studioLocale();
  revalidatePath("/", "layout");
  redirect(`${localePath(locale, path)}?error=${code}`);
}

export async function createWorkDraftAction(formData: FormData): Promise<void> {
  const artist = await requireArtist();
  if (!(await actionSentFromThisSite())) return goError(`${STUDIO_WORKS_PATH}/new`, "not-saved");

  let result: Awaited<ReturnType<typeof createWorkDraft>>;
  try {
    result = await createWorkDraft(workSubmissionDeps(), artist.creatorId, fieldsOf(formData), STUDIO_WORK_ERROR_CODES);
  } catch (error: unknown) {
    console.error("[StudioWorks] create draft failed:", errorSummary(error));
    return goError(`${STUDIO_WORKS_PATH}/new`, isWorkSubmissionSchemaMissing(error) ? "unavailable" : "not-saved");
  }
  if (!result.ok) return goError(`${STUDIO_WORKS_PATH}/new`, toErrorCode(result.message));
  return goNotice(`${STUDIO_WORKS_PATH}/${result.data.id}`, "draft-saved");
}

export async function updateWorkDraftAction(formData: FormData): Promise<void> {
  const artist = await requireArtist();
  if (!(await actionSentFromThisSite())) return goError(STUDIO_WORKS_PATH, "not-saved");
  const submissionId = String(formData.get("submissionId") ?? "").trim();
  const here = detailOrListPath(submissionId);

  let result: Awaited<ReturnType<typeof updateWorkDraft>>;
  try {
    result = await updateWorkDraft(workSubmissionDeps(), artist.creatorId, submissionId, fieldsOf(formData), STUDIO_WORK_ERROR_CODES);
  } catch (error: unknown) {
    console.error("[StudioWorks] update draft failed:", errorSummary(error));
    return goError(here, isWorkSubmissionSchemaMissing(error) ? "unavailable" : "not-saved");
  }
  if (!result.ok) return goError(here, toErrorCode(result.message));
  return goNotice(here, "draft-saved");
}

export async function submitWorkAction(formData: FormData): Promise<void> {
  const artist = await requireArtist();
  if (!(await actionSentFromThisSite())) return goError(STUDIO_WORKS_PATH, "not-saved");
  const submissionId = String(formData.get("submissionId") ?? "").trim();
  const here = detailOrListPath(submissionId);
  const locale = await studioLocale();

  const accepted = formData.get("declarationAccepted") === "on";
  const shownVersion = formData.get("declarationVersion");

  let result: Awaited<ReturnType<typeof submitWorkForReview>>;
  try {
    result = await submitWorkForReview(
      workSubmissionDeps(),
      artist.creatorId,
      submissionId,
      { acceptedDeclaration: accepted, locale, declarationVersionShown: shownVersion },
      STUDIO_WORK_ERROR_CODES
    );
  } catch (error: unknown) {
    console.error("[StudioWorks] submit failed:", errorSummary(error));
    return goError(here, isWorkSubmissionSchemaMissing(error) ? "unavailable" : "not-saved");
  }
  if (!result.ok) return goError(here, toErrorCode(result.message));
  return goNotice(here, "submitted");
}

export async function withdrawWorkAction(formData: FormData): Promise<void> {
  const artist = await requireArtist();
  if (!(await actionSentFromThisSite())) return goError(STUDIO_WORKS_PATH, "not-saved");
  const submissionId = String(formData.get("submissionId") ?? "").trim();
  const here = detailOrListPath(submissionId);

  let result: Awaited<ReturnType<typeof withdrawWorkSubmission>>;
  try {
    result = await withdrawWorkSubmission(workSubmissionDeps(), artist.creatorId, submissionId, STUDIO_WORK_ERROR_CODES);
  } catch (error: unknown) {
    console.error("[StudioWorks] withdraw failed:", errorSummary(error));
    return goError(here, isWorkSubmissionSchemaMissing(error) ? "unavailable" : "not-saved");
  }
  if (!result.ok) return goError(here, toErrorCode(result.message));
  return goNotice(here, "withdrawn");
}
