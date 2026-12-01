/**
 * Use case: a customer submits the Personalized form (docs/CUSTOM_ORDER_PLAN.md, flow
 * "Personalized", CO-11). No database, storage or email code here.
 *
 * The price is never taken from the browser: it is the chosen size's own price, read from
 * the template at the moment of the request and written down with it. There is no quote
 * step, so the request starts at "awaiting deposit" with its fixed price already recorded:
 * the customer confirms it (or, once payments exist, pays the deposit) on the private page.
 * The caps are the custom form's caps, counted over all requests of both kinds.
 */
import crypto from "node:crypto";
import {
  FORM_BUSY,
  FORM_REFUSED_FOR_NOW,
  FORM_TOO_MANY_TRIES,
  PERSONALIZE_CHECK_FIELDS,
  PERSONALIZE_NOT_AVAILABLE,
  PERSONALIZE_NOT_SAVED,
  PERSONALIZE_PHOTOS_TOO_LARGE,
  PERSONALIZE_PHOTO_EXPIRED,
  PERSONALIZE_PHOTO_REUSED,
  PERSONALIZE_PHOTO_TWICE,
  PERSONALIZE_SIZE_GONE,
  PERSONALIZE_UPLOAD_OFF,
} from "./customer-text";
import { depositAmountMinor } from "./deposit";
import type { CustomOrderNotifier, CustomRequestStore, NewRequestFile } from "./ports";
import { parsePersonalizeForm } from "./personalize-form";
import { computeQuote } from "./quote";
import type { FieldErrors } from "./request-form";
import { depositsActive, termsSnapshot } from "./settings";
import {
  MAX_REQUESTS_PER_ADDRESS_PER_HOUR,
  MAX_REQUESTS_PER_EMAIL_PER_DAY,
} from "./submit-request";
import type { TemplateStore } from "./template-ports";
import { templateOfferBySlug } from "./templates";
import { generateLinkToken, generateRequestNumber, hashLinkToken } from "./token";
import { MAX_UPLOAD_TOTAL_BYTES } from "./upload-rules";
import { openFormUploadSession, openUploadTicket, type UploadTicketPayload } from "./upload-ticket";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const CREATE_ATTEMPTS = 3;

export interface SubmitPersonalizedDeps {
  store: Pick<
    CustomRequestStore,
    | "getSettings"
    | "countRecentRequestsForEmail"
    | "countRequestsSince"
    | "countRequestsForClientSince"
    | "createRequest"
  >;
  templates: TemplateStore;
  notifier: CustomOrderNotifier;
  now: () => Date;
  /** Key that opens upload tickets, or null when tickets cannot be checked on this deployment. */
  ticketKey: Uint8Array | null;
  /** True when the payment provider's keys are present on this deployment. */
  paymentsConfigured: boolean;
  /** Replaceable in tests. */
  newRequestNumber?: () => string;
  newLinkToken?: () => string;
  newId?: () => string;
}

export type SubmitPersonalizedResult =
  | {
      ok: true;
      requestId: string;
      requestNumber: string;
      /** Shown once to the customer; never stored or logged. Null when held for review. */
      token: string | null;
      emailedCustomer: boolean;
      held: boolean;
      /** What was written down, for the tests and nothing else. */
      priceMinor: bigint;
      depositMinor: bigint | null;
    }
  | { ok: false; fieldErrors: FieldErrors; formError?: string };

function fail(fieldErrors: FieldErrors, formError?: string): SubmitPersonalizedResult {
  return { ok: false, fieldErrors, formError };
}

const CHECK_FIELDS = PERSONALIZE_CHECK_FIELDS;

export async function submitPersonalizedRequest(
  deps: SubmitPersonalizedDeps,
  rawForm: unknown,
  context: { clientHash: string | null } = { clientHash: null }
): Promise<SubmitPersonalizedResult> {
  const parsed = parsePersonalizeForm(rawForm);
  if (!parsed.ok) return fail(parsed.fieldErrors, CHECK_FIELDS);
  const input = parsed.input;
  const now = deps.now();

  // An unknown, hidden or unpublished design, and a template that is off, all answer the same.
  const offer = await templateOfferBySlug({ store: deps.templates }, input.designSlug);
  if (!offer) return fail({}, PERSONALIZE_NOT_AVAILABLE);
  const size = offer.sizes.find((candidate) => candidate.variantId === input.variantId);
  if (!size) return fail({ sizeChoice: PERSONALIZE_SIZE_GONE }, CHECK_FIELDS);

  const price = computeQuote([
    { kind: "BASE", label: `${offer.design.title}, ${size.label}`.slice(0, 120), amountMinor: size.priceMinor },
  ]);
  if (!price.ok) return fail({}, PERSONALIZE_NOT_AVAILABLE);

  // Photos arrive as sealed tickets from this form's own upload session.
  const fieldErrors: FieldErrors = {};
  const tickets: UploadTicketPayload[] = [];
  if (!deps.ticketKey) {
    fieldErrors.photoTickets = PERSONALIZE_UPLOAD_OFF;
  } else {
    const session = openFormUploadSession(input.uploadSession, deps.ticketKey, now);
    for (const ticket of input.photoTickets) {
      const opened = openUploadTicket(ticket, deps.ticketKey, now, "PHOTO");
      if (!opened || !session || opened.sessionId !== session.sessionId) {
        fieldErrors.photoTickets = PERSONALIZE_PHOTO_EXPIRED;
        continue;
      }
      tickets.push(opened);
    }
  }
  if (new Set(tickets.map((t) => t.objectKey)).size !== tickets.length) {
    fieldErrors.photoTickets = PERSONALIZE_PHOTO_TWICE;
  }
  if (tickets.reduce((sum, t) => sum + t.sizeBytes, 0) > MAX_UPLOAD_TOTAL_BYTES) {
    fieldErrors.photoTickets = PERSONALIZE_PHOTOS_TOO_LARGE;
  }
  if (Object.keys(fieldErrors).length > 0) return fail(fieldErrors, CHECK_FIELDS);

  // The form is complete and valid. Only now do the caps apply; they count requests that were
  // really created, custom and personalized together, and fail closed.
  const settings = await deps.store.getSettings();
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  const dayAgo = new Date(now.getTime() - DAY_MS);
  if (context.clientHash) {
    const fromAddress = await deps.store.countRequestsForClientSince(context.clientHash, hourAgo);
    if (fromAddress >= MAX_REQUESTS_PER_ADDRESS_PER_HOUR) return fail({}, FORM_TOO_MANY_TRIES);
  }
  const forEmail = await deps.store.countRecentRequestsForEmail(input.email, dayAgo);
  if (forEmail >= MAX_REQUESTS_PER_EMAIL_PER_DAY) return fail({}, FORM_REFUSED_FOR_NOW);
  const today = await deps.store.countRequestsSince(dayAgo);
  if (today >= settings.emergencyStopPerDay) return fail({}, FORM_BUSY);
  const held = today >= settings.reviewHoldPerDay;

  const active = depositsActive(settings, deps.paymentsConfigured);
  const depositMinor = active ? depositAmountMinor(price.totalMinor, settings.depositPercent) : null;

  const newId = deps.newId ?? (() => crypto.randomUUID());
  const files: NewRequestFile[] = tickets.map((t) => ({
    id: newId(),
    purpose: "PHOTO",
    objectKey: t.objectKey,
    mimeType: t.mimeType,
    sha256: t.sha256,
    width: t.width,
    height: t.height,
    sizeBytes: t.sizeBytes,
  }));

  for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt++) {
    const requestNumber = (deps.newRequestNumber ?? generateRequestNumber)();
    const token = (deps.newLinkToken ?? generateLinkToken)();
    const created = await deps.store.createRequest({
      requestNumber,
      tier: "PERSONALIZED",
      // No quote step: the fixed price is recorded now and waits for the customer's yes.
      status: "AWAITING_DEPOSIT",
      customerName: input.customerName,
      email: input.email,
      phone: input.phone,
      division: offer.design.division ?? "personal",
      occasion: null,
      catalogVariantId: size.variantId,
      customWidthMm: null,
      customHeightMm: null,
      sides: offer.sides,
      names: null,
      eventDate: null,
      verseId: null,
      verseText: null,
      language: "en",
      notes: input.notes,
      consentAt: now,
      createdAt: now,
      linkTokenHash: hashLinkToken(token),
      clientHash: context.clientHash,
      heldAt: held ? now : null,
      files,
      references: [{ kind: "CATALOG_DESIGN", designId: offer.design.id, fileId: null, position: 0 }],
      templateId: offer.templateId,
      // The terms in force now are written on the request (review PT-M5).
      terms: termsSnapshot(settings),
      fixedPrice: { lines: price.lines, totalMinor: price.totalMinor },
      event: {
        actor: "CUSTOMER",
        type: "PERSONALIZED_SUBMITTED",
        detail: {
          photos: files.length,
          priceMinor: price.totalMinor.toString(),
          depositPercent: active ? settings.depositPercent : null,
          depositMinor: depositMinor === null ? null : depositMinor.toString(),
          freePhotoSwaps: settings.freePhotoSwaps,
          maxPhotoSwaps: settings.maxPhotoSwapsPerOrder,
          held,
        },
      },
    });
    if (!created.ok && created.reason === "file-reused") {
      return fail({ photoTickets: PERSONALIZE_PHOTO_REUSED }, CHECK_FIELDS);
    }
    if (!created.ok) continue;

    const sent = await deps.notifier.requestReceived({
      requestNumber,
      email: input.email,
      customerName: input.customerName,
      token: held ? null : token,
      notifyFounder: settings.notifyFounder,
      tier: "PERSONALIZED",
    });
    return {
      ok: true,
      requestId: created.id,
      requestNumber,
      token: held ? null : token,
      emailedCustomer: held ? false : sent.emailedCustomer,
      held,
      priceMinor: price.totalMinor,
      depositMinor,
    };
  }
  return fail({}, PERSONALIZE_NOT_SAVED);
}
