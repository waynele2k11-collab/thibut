"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { deleteExpiredApplicationImages } from "@/lib/artists/applicationAdmin";
import { cleanUpSignInRows } from "@/lib/artists/studioAuth";
import { prismaStudioStore } from "@/lib/artists/studioStore";
import { DEPOSIT_PERCENT_MAX, DEPOSIT_PERCENT_MIN } from "@/lib/custom-orders/deposit";
import { ADMIN_LINK_COOKIE, ADMIN_LINK_COOKIE_TTL_MS } from "@/lib/custom-orders/admin-notice";
import { adminLinkKey, signAdminNotice, workflowDeps } from "@/lib/custom-orders/runtime";
import { depositStateText } from "@/lib/custom-orders/settings";
import { toMm, type SizeUnit } from "@/lib/custom-orders/size";
import { sealReceipt } from "@/lib/custom-orders/upload-ticket";
import {
  adminMove,
  deleteExpiredFiles,
  deleteRequestFilesNow,
  discardProof,
  grantPhotoSwap,
  issueNewLink,
  releaseHeldRequest,
  runUnpaidSweep,
  saveInternalNotes,
  saveQuote,
  saveSettings,
  sendDesign,
  sendQuote,
  updateBrief,
  withdrawQuote,
  type SendResult,
} from "@/lib/custom-orders/workflow";
import { DAILY_RUNS_MAX, DAILY_RUNS_MIN, isValidDailyRuns } from "@/lib/design-help/limits";
import { DAILY_AI_UPSCALES_MAX, DAILY_AI_UPSCALES_MIN, isValidDailyAiUpscales } from "@/lib/design-help/upscale";
import { GOOGLE_OFFERED_SIZES, PROVIDER_SETTINGS, PROVIDER_SETTING_LABELS, type ProviderSetting } from "@/lib/design-help/providers";
import {
  deleteConceptFilesOf,
  deleteExpiredConceptFiles,
  deleteExpiredTempImages,
  designHelp,
  discardConcept,
  pruneOldUpscaleNotes,
} from "@/lib/design-help/runtime.server";
import { requireAdmin } from "@/utils/admin/auth";
import { quoteLinesFromForm } from "./quote-input";

/**
 * Admin actions for Custom Orders (docs/CUSTOM_ORDER_PLAN.md, section 6). Every action checks
 * the admin session first. Results come back as a sentence in `?notice=` or `?error=` that
 * this server signed for that page (admin-notice.ts): a sentence anyone else puts in the
 * address is not shown. It never holds anything a customer typed, and never a link token.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUEUE_PATH = adminPath("/custom-orders");
const SETTINGS_PATH = adminPath("/custom-orders/settings");

function detailPath(id: string): string {
  return adminPath(`/custom-orders/${id}`);
}

function finish(path: string, kind: "notice" | "error", message: string): never {
  redirect(`${path}?${kind}=${encodeURIComponent(signAdminNotice(kind, path, message))}`);
}

/** The request id from the form, or back to the queue when it is not an id. */
function requestIdFrom(formData: FormData): string {
  const id = formData.get("requestId");
  if (typeof id !== "string" || !UUID.test(id)) finish(QUEUE_PATH, "error", "That request was not found.");
  return id;
}

/**
 * When no email can carry a new customer link, the admin passes it on by hand: it is shown
 * once on the request page, carried there in a sealed, short-lived cookie that only that page
 * receives, and forgotten as soon as it has been shown. It is never put in an address.
 */
async function rememberLink(id: string, requestNumber: string, result: Extract<SendResult, { ok: true }>) {
  if (!result.token) return;
  const key = adminLinkKey();
  if (!key) return;
  const cookieStore = await cookies();
  cookieStore.set(
    ADMIN_LINK_COOKIE,
    sealReceipt(
      { requestNumber, token: result.token, emailed: false, expiresAt: Date.now() + ADMIN_LINK_COOKIE_TTL_MS },
      key
    ),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: detailPath(id),
      maxAge: Math.floor(ADMIN_LINK_COOKIE_TTL_MS / 1000),
    }
  );
}

/** One sentence for what happened to the customer's link after a send. */
function linkSentence(what: string, result: Extract<SendResult, { ok: true }>, emailProblem: string | null): string {
  if (result.emailed) return `${what} sent. The customer was emailed a new private link, and the earlier link no longer works.`;
  if (result.emailFailed) {
    return `${what} sent, but the email to the customer was refused. Nothing was changed about their link: the earlier link still works and shows it. Check the address, or use "New private link" and pass the link on yourself.`;
  }
  return `${what} sent. No email went out${emailProblem ? ` (${emailProblem.replace(/\.$/, "")})` : ""}: copy the new private link below and send it to the customer.`;
}

async function requestNumberOf(id: string): Promise<string> {
  const detail = await workflowDeps().store.getRequest(id);
  return detail?.requestNumber ?? "";
}

export async function saveQuoteAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const deps = workflowDeps();
  const detail = await deps.store.getRequest(id);
  if (!detail) finish(QUEUE_PATH, "error", "That request was not found.");
  const parsed = quoteLinesFromForm(formData, {
    requestId: id,
    sides: detail.sides,
    doubleSidedMultiplierBps: detail.doubleSidedMultiplierBps,
  });
  if (!parsed.ok) finish(detailPath(id), "error", parsed.message);
  const saved = await saveQuote(deps, id, parsed.lines);
  if (!saved.ok) finish(detailPath(id), "error", saved.message);
  finish(detailPath(id), "notice", `Quote version ${saved.version} saved. It is not sent yet.`);
}

export async function sendQuoteAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const deps = workflowDeps();
  const result = await sendQuote(deps, id);
  if (!result.ok) finish(detailPath(id), "error", result.message);
  await rememberLink(id, await requestNumberOf(id), result);
  finish(detailPath(id), result.emailFailed ? "error" : "notice", linkSentence("Quote", result, deps.emailProblem ?? null));
}

export async function withdrawQuoteAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const result = await withdrawQuote(workflowDeps(), id);
  if (!result.ok) finish(detailPath(id), "error", result.message);
  finish(detailPath(id), "notice", "Quote withdrawn.");
}

export async function sendDesignAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const deps = workflowDeps();
  const result = await sendDesign(deps, id);
  if (!result.ok) finish(detailPath(id), "error", result.message);
  await rememberLink(id, await requestNumberOf(id), result);
  finish(detailPath(id), result.emailFailed ? "error" : "notice", linkSentence("Design", result, deps.emailProblem ?? null));
}

export async function releaseHeldAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const deps = workflowDeps();
  const result = await releaseHeldRequest(deps, id);
  if (!result.ok) finish(detailPath(id), "error", result.message);
  await rememberLink(id, await requestNumberOf(id), result);
  finish(
    detailPath(id),
    "notice",
    result.emailed
      ? "Released. The customer was emailed their private link."
      : "Released. No email went out: copy the private link below and send it to the customer."
  );
}

/** Personalized: one more photo change on top of the order's cap. Written to the activity. */
export async function grantPhotoSwapAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const result = await grantPhotoSwap(workflowDeps(), id);
  if (!result.ok) finish(detailPath(id), "error", result.message);
  finish(detailPath(id), "notice", "One more photo change was added to this order.");
}

export async function discardProofAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const proofId = formData.get("proofId");
  if (typeof proofId !== "string" || !UUID.test(proofId)) finish(detailPath(id), "error", "That image was not found.");
  const result = await discardProof(workflowDeps(), id, proofId);
  if (!result.ok) finish(detailPath(id), "error", result.message);
  finish(detailPath(id), "notice", "Design image removed.");
}

export async function newLinkAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const result = await issueNewLink(workflowDeps(), id);
  if (!result.ok) finish(detailPath(id), "error", result.message);
  await rememberLink(id, await requestNumberOf(id), result);
  finish(detailPath(id), "notice", "New private link made. The earlier link no longer works. Copy it below.");
}

export async function updateBriefAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  const result = await updateBrief(workflowDeps(), id, {
    sizeChoice: text("sizeChoice"),
    otherWidth: text("otherWidth"),
    otherHeight: text("otherHeight"),
    otherUnit: text("otherUnit"),
    sides: text("sides"),
    names: text("names"),
    eventDate: text("eventDate"),
    verseText: text("verseText"),
  });
  if (!result.ok) finish(detailPath(id), "error", result.message);
  finish(
    detailPath(id),
    "notice",
    "Brief updated. If a quote was already sent or accepted, it is now marked for review: check the price and send a revised quote if it changed."
  );
}

export async function saveNotesAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const result = await saveInternalNotes(workflowDeps(), id, formData.get("internalNotes"));
  if (!result.ok) finish(detailPath(id), "error", result.message);
  finish(detailPath(id), "notice", "Private notes saved.");
}

export async function moveRequestAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const move = formData.get("move");
  if (move !== "decline" && move !== "cancel" && move !== "reopen") {
    finish(detailPath(id), "error", "Choose what to do with the request.");
  }
  if (move !== "reopen" && formData.get("confirm") !== "on") {
    finish(detailPath(id), "error", "Tick the box to confirm.");
  }
  const result = await adminMove(workflowDeps(), id, move, formData.get("reason"));
  if (!result.ok) finish(detailPath(id), "error", result.message);
  finish(
    detailPath(id),
    "notice",
    move === "reopen" ? "Reopened: the request is in design again and the approval was cleared." : "Request closed."
  );
}

export async function deleteRequestFilesAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  if (formData.get("confirm") !== "on") finish(detailPath(id), "error", "Tick the box to confirm.");
  const result = await deleteRequestFilesNow(workflowDeps(), id);
  if (!result.ok) finish(detailPath(id), "error", result.message);
  // The request is closed (checked above): its generated background concepts go too.
  const concepts = await deleteConceptFilesOf(id);
  result.result.files += concepts.deleted;
  result.result.failed += concepts.failed;
  finish(
    detailPath(id),
    result.result.failed > 0 ? "error" : "notice",
    `${result.result.files} stored files deleted${result.result.kept > 0 ? "; the approved design is kept until the retention date" : ""}${result.result.failed > 0 ? `; ${result.result.failed} could not be deleted, try again` : ""}.`
  );
}

export async function closeExpiredAction() {
  await requireAdmin();
  const result = await runUnpaidSweep(workflowDeps());
  finish(
    QUEUE_PATH,
    "notice",
    result.waitingOnUs > 0
      ? `Nothing was closed or reminded: ${result.waitingOnUs} requests are waiting for a deposit that customers cannot pay yet (paying is not built). Switch deposits off to let them continue.`
      : `${result.closed} unanswered requests closed, ${result.reminded} reminders sent${result.remindersSkipped > 0 ? `, ${result.remindersSkipped} reminders not sent (email is not set up, or was refused)` : ""}.`
  );
}

export async function deleteExpiredFilesAction() {
  await requireAdmin();
  const result = await deleteExpiredFiles(workflowDeps());
  // Generated background concepts of requests past their retention date, by the same rule.
  const concepts = await deleteExpiredConceptFiles();
  result.files += concepts.deleted;
  result.failed += concepts.failed;
  if (concepts.remaining) result.remaining += 1;
  // Temporary generated backgrounds (no request, no customer) older than a day.
  const temp = await deleteExpiredTempImages();
  result.files += temp.deleted;
  result.failed += temp.failed;
  if (temp.remaining) result.remaining += 1;
  // Sample pictures of artist applications decided more than 30 days ago (review of stage
  // A1, L5). Never throws.
  const samples = await deleteExpiredApplicationImages();
  result.failed += samples.failed;
  result.remaining += samples.remaining;
  // Notes of upscales older than 90 days (ids and sizes only; no file).
  await pruneOldUpscaleNotes();
  // Old studio sign-in rows (requests and tries past two days, codes and ended sessions past
  // thirty), a bounded batch per press. Keyed hashes only; no file. Never throws.
  await cleanUpSignInRows({ store: prismaStudioStore, now: () => new Date() }, 1000);
  finish(
    QUEUE_PATH,
    result.failed > 0 ? "error" : "notice",
    `${result.files} files of ${result.requests} closed requests deleted, and ${result.orphans} images from forms that were never sent${
      samples.deleted > 0 ? `; ${samples.deleted} sample pictures of artist applications decided more than 30 days ago removed` : ""
    }${result.failed > 0 ? `; ${result.failed} could not be deleted and will be tried again` : ""}. Remaining: ${result.remaining}${result.remaining > 0 ? ". Press again to continue" : ""}.`
  );
}

/** Custom Orders, Settings: how many background generation runs a day (0 switches it off). */
export async function saveDesignHelpSettingsAction(formData: FormData) {
  await requireAdmin();
  const raw = formData.get("dailyRuns");
  const value = typeof raw === "string" && /^\d{1,3}$/.test(raw.trim()) ? Number.parseInt(raw.trim(), 10) : Number.NaN;
  if (!isValidDailyRuns(value)) {
    finish(SETTINGS_PATH, "error", `The daily limit must be a whole number from ${DAILY_RUNS_MIN} to ${DAILY_RUNS_MAX}.`);
  }
  const saved = await designHelp.saveDailyRuns(value);
  if (!saved) {
    finish(SETTINGS_PATH, "error", "The daily limit could not be saved. Database migration 0013 (design help) may not be applied yet.");
  }
  finish(SETTINGS_PATH, "notice", `Background generation: ${value} run${value === 1 ? "" : "s"} a day.`);
}

/** Custom Orders, Settings: how many AI upscales a day (0 switches them off; free enlarging is not counted). */
export async function saveUpscaleSettingsAction(formData: FormData) {
  await requireAdmin();
  const raw = formData.get("dailyAiUpscales");
  const value = typeof raw === "string" && /^\d{1,3}$/.test(raw.trim()) ? Number.parseInt(raw.trim(), 10) : Number.NaN;
  if (!isValidDailyAiUpscales(value)) {
    finish(SETTINGS_PATH, "error", `The AI upscale limit must be a whole number from ${DAILY_AI_UPSCALES_MIN} to ${DAILY_AI_UPSCALES_MAX}.`);
  }
  const saved = await designHelp.saveDailyAiUpscales(value);
  if (!saved) {
    finish(SETTINGS_PATH, "error", "The AI upscale limit could not be saved. Database migration 0016 (design help upscale) may not be applied yet.");
  }
  finish(SETTINGS_PATH, "notice", `AI upscales: ${value} a day.`);
}

/** Custom Orders, Settings: which image service makes the backgrounds, and Google's image size. */
export async function saveImageServiceAction(formData: FormData) {
  await requireAdmin();
  const provider = formData.get("imageProvider");
  const imageSize = formData.get("imageSize");
  if (!(PROVIDER_SETTINGS as readonly unknown[]).includes(provider) || !(GOOGLE_OFFERED_SIZES as readonly unknown[]).includes(imageSize)) {
    finish(SETTINGS_PATH, "error", "Choose one of the listed image providers and sizes.");
  }
  const saved = await designHelp.saveImageSettings({ provider, imageSize });
  if (!saved) {
    finish(
      SETTINGS_PATH,
      "error",
      "The image provider could not be saved. Database migration 0014 (design help provider) may not be applied yet. Until it is, Automatic and 2K are used."
    );
  }
  finish(SETTINGS_PATH, "notice", `Image provider: ${PROVIDER_SETTING_LABELS[provider as ProviderSetting]}. Google image size: ${String(imageSize)}.`);
}

/** The request page's "Discard" on a generated background concept. */
export async function discardConceptAction(formData: FormData) {
  await requireAdmin();
  const id = requestIdFrom(formData);
  const conceptId = formData.get("conceptId");
  if (typeof conceptId !== "string" || !UUID.test(conceptId)) finish(detailPath(id), "error", "That concept was not found.");
  const done = await discardConcept(id, conceptId);
  finish(detailPath(id), done ? "notice" : "error", done ? "Concept discarded." : "That concept was not found.");
}

export async function saveSettingsAction(formData: FormData) {
  await requireAdmin();
  const whole = (name: string): number => {
    const raw = formData.get(name);
    return typeof raw === "string" && /^\d{1,5}$/.test(raw.trim()) ? Number.parseInt(raw.trim(), 10) : Number.NaN;
  };
  const unit: SizeUnit = formData.get("sizeUnit") === "in" ? "in" : "mm";
  const size = (name: string): number => {
    const raw = formData.get(name);
    if (typeof raw !== "string" || !/^\d{1,4}(\.\d{1,2})?$/.test(raw.trim())) return Number.NaN;
    return toMm(Number.parseFloat(raw.trim()), unit);
  };
  const percent = whole("depositPercent");
  if (!(percent >= DEPOSIT_PERCENT_MIN && percent <= DEPOSIT_PERCENT_MAX)) {
    finish(SETTINGS_PATH, "error", "The deposit must be a whole percent from 1 to 50.");
  }
  const deps = workflowDeps();
  const result = await saveSettings(deps, {
    depositsEnabled: formData.get("depositsEnabled") === "on",
    depositPercent: percent,
    freePhotoSwaps: whole("freePhotoSwaps"),
    maxPhotoSwapsPerOrder: whole("maxPhotoSwapsPerOrder"),
    minWidthMm: size("minWidth"),
    minHeightMm: size("minHeight"),
    maxWidthMm: size("maxWidth"),
    maxHeightMm: size("maxHeight"),
    maxReferences: whole("maxReferences"),
    unpaidReminderDays: whole("unpaidReminderDays"),
    unpaidCloseDays: whole("unpaidCloseDays"),
    notifyFounder: formData.get("notifyFounder") === "on",
    maxUploadsPerDay: whole("maxUploadsPerDay"),
    maxUploadMbPerDay: whole("maxUploadMbPerDay"),
    maxUploadSessionsPerHour: whole("maxUploadSessionsPerHour"),
    maxUploadsPerSession: whole("maxUploadsPerSession"),
    reviewHoldPerDay: whole("reviewHoldPerDay"),
    emergencyStopPerDay: whole("emergencyStopPerDay"),
  });
  if (!result.ok) finish(SETTINGS_PATH, "error", result.messages.join(" "));
  const saved = await deps.store.getSettings();
  finish(SETTINGS_PATH, "notice", `Settings saved. ${depositStateText(saved, deps.paymentsConfigured)}.`);
}
