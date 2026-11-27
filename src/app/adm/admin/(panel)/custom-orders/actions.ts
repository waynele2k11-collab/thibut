"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { DEPOSIT_PERCENT_MAX, DEPOSIT_PERCENT_MIN } from "@/lib/custom-orders/deposit";
import { paymentsConfigured, receiptKey, workflowDeps } from "@/lib/custom-orders/runtime";
import { toMm, type SizeUnit } from "@/lib/custom-orders/size";
import { sealReceipt } from "@/lib/custom-orders/upload-ticket";
import {
  adminMove,
  deleteExpiredFiles,
  deleteRequestFilesNow,
  discardProof,
  issueNewLink,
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
import { requireAdmin } from "@/utils/admin/auth";
import { quoteLinesFromForm } from "./quote-input";

/**
 * Admin actions for Custom Orders (docs/CUSTOM_ORDER_PLAN.md, section 6). Every action checks
 * the admin session first. Results come back as a fixed sentence in `?notice=` or `?error=`:
 * never anything a customer typed, and never a link token.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUEUE_PATH = adminPath("/custom-orders");
const SETTINGS_PATH = adminPath("/custom-orders/settings");
/** Holds a fresh customer link for the admin to copy when no email could be sent. */
const LINK_COOKIE = "tb_admin_request_link";
const LINK_COOKIE_TTL_MS = 5 * 60 * 1000;

function detailPath(id: string): string {
  return adminPath(`/custom-orders/${id}`);
}

function finish(path: string, kind: "notice" | "error", message: string): never {
  redirect(`${path}?${kind}=${encodeURIComponent(message)}`);
}

/** The request id from the form, or back to the queue when it is not an id. */
function requestIdFrom(formData: FormData): string {
  const id = formData.get("requestId");
  if (typeof id !== "string" || !UUID.test(id)) finish(QUEUE_PATH, "error", "That request was not found.");
  return id;
}

/**
 * After a quote or design is sent the customer has a new link. When no email went out, the
 * admin has to pass it on by hand: it is shown once on the request page, carried there in a
 * sealed, short-lived cookie that only that page receives. It is never put in an address.
 */
async function rememberLink(id: string, requestNumber: string, result: Extract<SendResult, { ok: true }>) {
  if (result.emailed) return;
  const key = receiptKey();
  if (!key) return;
  const cookieStore = await cookies();
  cookieStore.set(
    LINK_COOKIE,
    sealReceipt(
      { requestNumber, token: result.token, emailed: false, expiresAt: Date.now() + LINK_COOKIE_TTL_MS },
      key
    ),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: detailPath(id),
      maxAge: Math.floor(LINK_COOKIE_TTL_MS / 1000),
    }
  );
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
  const result = await sendQuote(workflowDeps(), id);
  if (!result.ok) finish(detailPath(id), "error", result.message);
  await rememberLink(id, await requestNumberOf(id), result);
  finish(
    detailPath(id),
    "notice",
    result.emailed
      ? "Quote sent. The customer was emailed a new private link."
      : "Quote sent. No email went out: copy the new private link below and send it to the customer."
  );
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
  const result = await sendDesign(workflowDeps(), id);
  if (!result.ok) finish(detailPath(id), "error", result.message);
  await rememberLink(id, await requestNumberOf(id), result);
  finish(
    detailPath(id),
    "notice",
    result.emailed
      ? "Design sent. The customer was emailed a new private link."
      : "Design sent. No email went out: copy the new private link below and send it to the customer."
  );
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
  finish(detailPath(id), "notice", "Brief updated. If the size or sides changed, save the quote again.");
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
  finish(
    detailPath(id),
    result.result.failed > 0 ? "error" : "notice",
    `${result.result.files} stored files deleted${result.result.failed > 0 ? `; ${result.result.failed} could not be deleted, try again` : ""}.`
  );
}

export async function closeExpiredAction() {
  await requireAdmin();
  const result = await runUnpaidSweep(workflowDeps());
  finish(
    QUEUE_PATH,
    "notice",
    `${result.closed} unanswered requests closed, ${result.reminded} reminders sent${result.remindersSkipped > 0 ? `, ${result.remindersSkipped} reminders not sent (email is not set up)` : ""}.`
  );
}

export async function deleteExpiredFilesAction() {
  await requireAdmin();
  const result = await deleteExpiredFiles(workflowDeps());
  finish(
    QUEUE_PATH,
    result.failed > 0 ? "error" : "notice",
    `${result.files} files of ${result.requests} closed requests deleted, and ${result.orphans} images from forms that were never sent${result.failed > 0 ? `; ${result.failed} could not be deleted, try again` : ""}. Press again if more remain.`
  );
}

export async function saveSettingsAction(formData: FormData) {
  await requireAdmin();
  const whole = (name: string): number => {
    const raw = formData.get(name);
    return typeof raw === "string" && /^\d{1,4}$/.test(raw.trim()) ? Number.parseInt(raw.trim(), 10) : Number.NaN;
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
  const result = await saveSettings(workflowDeps(), {
    depositsEnabled: formData.get("depositsEnabled") === "on",
    depositPercent: percent,
    freePhotoSwaps: whole("freePhotoSwaps"),
    minWidthMm: size("minWidth"),
    minHeightMm: size("minHeight"),
    maxWidthMm: size("maxWidth"),
    maxHeightMm: size("maxHeight"),
    maxReferences: whole("maxReferences"),
    unpaidReminderDays: whole("unpaidReminderDays"),
    unpaidCloseDays: whole("unpaidCloseDays"),
    notifyFounder: formData.get("notifyFounder") === "on",
  });
  if (!result.ok) finish(SETTINGS_PATH, "error", result.messages.join(" "));
  finish(
    SETTINGS_PATH,
    "notice",
    formData.get("depositsEnabled") === "on" && !paymentsConfigured()
      ? "Settings saved. Deposits are switched on, but they apply only once payments are set up; until then customers accept the quote without paying."
      : "Settings saved."
  );
}
