/**
 * Use case: a customer submits the custom request form (docs/CUSTOM_ORDER_PLAN.md, flow
 * "Custom", steps 1 and 2). No database, storage or email code here: see ports.ts.
 *
 * Everything is decided on the server from stored settings and sealed upload tickets.
 * Nothing in this file logs what the customer typed.
 */
import crypto from "node:crypto";
import type { CustomOrderNotifier, CustomRequestStore, NewRequestFile, NewRequestReference } from "./ports";
import { parseCustomRequestForm, type FieldErrors } from "./request-form";
import { SIZE_PROBLEM_TEXT, checkCustomSize, formatLimits } from "./size";
import { generateLinkToken, generateRequestNumber, hashLinkToken } from "./token";
import { MAX_UPLOAD_TOTAL_BYTES } from "./upload-rules";
import { openUploadSession, openUploadTicket, type UploadTicketPayload } from "./upload-ticket";
import { findLibraryVerse, libraryVerseText } from "./verses";

/** At most this many open requests per email address (plan, section 4). */
export const MAX_OPEN_REQUESTS_PER_EMAIL = 3;

export interface SubmitRequestDeps {
  store: CustomRequestStore;
  notifier: CustomOrderNotifier;
  now: () => Date;
  /** Key that opens upload tickets, or null when tickets cannot be checked on this deployment. */
  ticketKey: Uint8Array | null;
  /** Replaceable in tests. */
  newRequestNumber?: () => string;
  newLinkToken?: () => string;
  newId?: () => string;
}

export type SubmitRequestResult =
  | {
      ok: true;
      requestId: string;
      requestNumber: string;
      /** The private link token. Shown once to the customer; never stored or logged. */
      token: string;
      emailedCustomer: boolean;
    }
  | { ok: false; fieldErrors: FieldErrors; formError?: string };

const CREATE_ATTEMPTS = 3;

function fail(fieldErrors: FieldErrors, formError?: string): SubmitRequestResult {
  return { ok: false, fieldErrors, formError };
}

export async function submitCustomRequest(
  deps: SubmitRequestDeps,
  rawForm: unknown
): Promise<SubmitRequestResult> {
  const parsed = parseCustomRequestForm(rawForm);
  if (!parsed.ok) return fail(parsed.fieldErrors, "Please check the marked fields.");
  const input = parsed.input;
  const now = deps.now();
  const settings = await deps.store.getSettings();
  const fieldErrors: FieldErrors = {};

  // Size: an offered catalog size, or an "Other size" inside the admin's limits.
  let catalogVariantId: string | null = null;
  let customWidthMm: number | null = null;
  let customHeightMm: number | null = null;
  if (input.size.kind === "catalog") {
    const option = await deps.store.findCustomSizeOption(input.size.variantId);
    if (!option) fieldErrors.sizeChoice = "That size is not available. Choose another.";
    else catalogVariantId = option.variantId;
  } else {
    const checked = checkCustomSize(input.size.rawWidth, input.size.rawHeight, input.size.unit, settings);
    if (!checked.ok) {
      fieldErrors.otherWidth = `${SIZE_PROBLEM_TEXT[checked.problem]} We make ${formatLimits(settings)}.`;
    } else {
      customWidthMm = checked.size.widthMm;
      customHeightMm = checked.size.heightMm;
    }
  }

  // References: catalog designs looked up on the server, plus uploaded images.
  const referenceCount = input.referenceDesignSlugs.length + input.referenceTickets.length;
  if (referenceCount > settings.maxReferences) {
    fieldErrors.references =
      settings.maxReferences === 0
        ? "References are not accepted at the moment."
        : `You can attach at most ${settings.maxReferences} references.`;
  }
  const designs = await deps.store.findPublicDesignsBySlugs(input.referenceDesignSlugs);
  if (designs.length !== input.referenceDesignSlugs.length) {
    fieldErrors.referenceDesigns = "One of the reference designs is no longer available.";
  }

  // Uploaded files arrive as sealed tickets. A ticket that does not open is refused.
  const tickets: Array<UploadTicketPayload> = [];
  const allTickets: Array<[string, "PHOTO" | "REFERENCE", string]> = [
    ...input.photoTickets.map((t): [string, "PHOTO", string] => [t, "PHOTO", "photoTickets"]),
    ...input.referenceTickets.map((t): [string, "REFERENCE", string] => [t, "REFERENCE", "referenceTickets"]),
  ];
  if (allTickets.length > 0 && !deps.ticketKey) {
    fieldErrors.photoTickets = "Photo upload is not available right now";
  } else {
    // Tickets count only with the upload session of the form they were uploaded from.
    const session =
      allTickets.length > 0
        ? openUploadSession(input.uploadSession, deps.ticketKey as Uint8Array, now)
        : null;
    for (const [ticket, purpose, field] of allTickets) {
      const opened = openUploadTicket(ticket, deps.ticketKey as Uint8Array, now, purpose);
      if (!opened || !session || opened.sessionId !== session.sessionId) {
        fieldErrors[field] = "One of your images has expired. Please add it again.";
        continue;
      }
      tickets.push(opened);
    }
  }
  if (new Set(tickets.map((t) => t.objectKey)).size !== tickets.length) {
    fieldErrors.photoTickets = "The same image was added twice.";
  }
  const totalBytes = tickets.reduce((sum, t) => sum + t.sizeBytes, 0);
  if (totalBytes > MAX_UPLOAD_TOTAL_BYTES) {
    fieldErrors.photoTickets = "Your images are larger than 30 MB in total. Remove one and try again.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return fail(fieldErrors, "Please check the marked fields.");
  }

  const open = await deps.store.countOpenRequestsForEmail(input.email);
  if (open >= MAX_OPEN_REQUESTS_PER_EMAIL) {
    return fail(
      {},
      "You already have requests in progress with this email address. Please use the link we sent you, or write to us."
    );
  }

  // The verse is stored as text either way, so a later change to the library cannot alter it.
  let verseText = input.verseText;
  if (input.verseId) {
    const verse = findLibraryVerse(input.verseId);
    verseText = verse ? libraryVerseText(verse, input.language) : null;
  }

  const newId = deps.newId ?? (() => crypto.randomUUID());
  const files: NewRequestFile[] = tickets.map((t) => ({
    id: newId(),
    purpose: t.purpose,
    objectKey: t.objectKey,
    mimeType: t.mimeType,
    sha256: t.sha256,
    width: t.width,
    height: t.height,
    sizeBytes: t.sizeBytes,
  }));
  const references: NewRequestReference[] = [];
  for (const design of designs) {
    references.push({ kind: "CATALOG_DESIGN", designId: design.id, fileId: null, position: references.length });
  }
  for (const file of files.filter((f) => f.purpose === "REFERENCE")) {
    references.push({ kind: "UPLOAD", designId: null, fileId: file.id, position: references.length });
  }

  for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt++) {
    const requestNumber = (deps.newRequestNumber ?? generateRequestNumber)();
    const token = (deps.newLinkToken ?? generateLinkToken)();
    const created = await deps.store.createRequest({
      requestNumber,
      tier: "CUSTOM",
      status: "SUBMITTED",
      customerName: input.customerName,
      email: input.email,
      phone: input.phone,
      division: input.division,
      occasion: input.occasion,
      catalogVariantId,
      customWidthMm,
      customHeightMm,
      sides: input.sides,
      names: input.names,
      eventDate: input.eventDate,
      verseId: input.verseId,
      verseText,
      language: input.language,
      notes: input.notes,
      consentAt: now,
      createdAt: now,
      linkTokenHash: hashLinkToken(token),
      files,
      references,
      event: {
        actor: "CUSTOMER",
        type: "REQUEST_SUBMITTED",
        detail: {
          photos: files.filter((f) => f.purpose === "PHOTO").length,
          catalogReferences: designs.length,
          uploadedReferences: files.filter((f) => f.purpose === "REFERENCE").length,
          customSize: catalogVariantId === null,
          hiddenCharsRemoved: input.hiddenCharsRemoved,
        },
      },
    });
    if (!created.ok && created.reason === "file-reused") {
      return fail(
        { photoTickets: "One of your images was already sent with another request. Please add it again." },
        "Please check the marked fields."
      );
    }
    if (!created.ok) continue;

    const sent = await deps.notifier.requestReceived({
      requestNumber,
      email: input.email,
      customerName: input.customerName,
      token,
      notifyFounder: settings.notifyFounder,
    });
    return {
      ok: true,
      requestId: created.id,
      requestNumber,
      token,
      emailedCustomer: sent.emailedCustomer,
    };
  }
  return fail({}, "We could not save your request just now. Please try again.");
}
