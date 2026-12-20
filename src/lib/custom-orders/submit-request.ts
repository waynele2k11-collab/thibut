/**
 * Use case: a customer submits the custom request form (docs/CUSTOM_ORDER_PLAN.md, flow
 * "Custom", steps 1 and 2). No database, storage or email code here: see ports.ts.
 *
 * Everything is decided on the server from stored settings and sealed upload tickets.
 * Nothing in this file logs what the customer typed.
 */
import crypto from "node:crypto";
import { fill, getDictionary } from "../../i18n/dictionaries";
import { customerText } from "./customer-words";
import type { CustomOrderNotifier, CustomRequestStore, NewRequestFile, NewRequestReference } from "./ports";
import type { OccasionIndex } from "../catalog/categoryTree";
import { formWords, parseCustomRequestForm, type FieldErrors } from "./request-form";
import { consentRecord, type ConsentChoice } from "./consent-text";
import type { SiteLocale } from "./request-locale";
import { termsSnapshot } from "./settings";
import { checkCustomSize, formatLimits, type SizeProblem } from "./size";
import { generateLinkToken, generateRequestNumber, hashLinkToken } from "./token";
import { MAX_UPLOAD_TOTAL_BYTES } from "./upload-rules";
import { openFormUploadSession, openUploadTicket, type UploadTicketPayload } from "./upload-ticket";
import { findLibraryVerse, libraryVerseText } from "./verses";

/**
 * Caps on requests actually created, counted in the database (review findings CO-H2, CO-M1,
 * CO-L3). They are checked only after the whole form has passed validation, so a form that is
 * refused for a field never uses up anyone's allowance. If the database cannot be asked, the
 * count throws and nothing is saved: the caps fail closed.
 *
 * The per-email cap looks back 24 hours only, so nobody can keep an address blocked for
 * longer than that, and the refusal says nothing about the address.
 */
export const MAX_REQUESTS_PER_ADDRESS_PER_HOUR = 3;
export const MAX_REQUESTS_PER_EMAIL_PER_DAY = 3;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface SubmitRequestDeps {
  store: CustomRequestStore;
  notifier: CustomOrderNotifier;
  now: () => Date;
  /** Key that opens upload tickets, or null when tickets cannot be checked on this deployment. */
  ticketKey: Uint8Array | null;
  /**
   * The visible divisions and occasions right now (the category tree managed in admin).
   * When absent, the built-in list is used.
   */
  loadOccasions?: () => Promise<OccasionIndex>;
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
      /**
       * The private link token. Shown once to the customer; never stored or logged. Null when
       * the request is held for review: the link is sent when the admin releases it.
       */
      token: string | null;
      emailedCustomer: boolean;
      /** Saved, but held for the admin to look at before the customer is sent a link. */
      held: boolean;
    }
  | { ok: false; fieldErrors: FieldErrors; formError?: string };

const CREATE_ATTEMPTS = 3;

function fail(fieldErrors: FieldErrors, formError?: string): SubmitRequestResult {
  return { ok: false, fieldErrors, formError };
}

/**
 * Who is sending, and in which language.
 *  - `locale`: the language the server draws this form in now; every refusal below is in it.
 *  - `siteLocale`: the language of the address it was sent from. Written into the event as
 *    a fact about the address, and nothing else follows from it.
 *  - `consent`: which wording the customer was shown and ticked, as decided by
 *    `decideConsent` (consent-text.ts). Its language is the request's language: it is
 *    stored with the request, and the private page and the emails follow it. Absent:
 *    nothing about language is stored or recorded.
 */
export interface SubmitContext {
  clientHash: string | null;
  locale?: SiteLocale;
  siteLocale?: SiteLocale;
  consent?: ConsentChoice;
}

const SIZE_PROBLEM_KEY: Record<SizeProblem, "sizeNotANumber" | "sizeTooSmall" | "sizeTooLarge"> = {
  "not-a-number": "sizeNotANumber",
  "too-small": "sizeTooSmall",
  "too-large": "sizeTooLarge",
};

export async function submitCustomRequest(
  deps: SubmitRequestDeps,
  rawForm: unknown,
  context: SubmitContext = { clientHash: null }
): Promise<SubmitRequestResult> {
  const locale = context.locale ?? "en";
  // The request's language: the wording the customer ticked, never the address alone.
  const language = context.consent?.locale;
  const m = formWords(locale);
  const text = customerText(locale);
  const occasions = deps.loadOccasions ? await deps.loadOccasions() : undefined;
  const parsed = parseCustomRequestForm(rawForm, occasions, locale);
  if (!parsed.ok) return fail(parsed.fieldErrors, m.checkFields);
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
    if (!option) fieldErrors.sizeChoice = m.sizeUnavailable;
    else catalogVariantId = option.variantId;
  } else {
    const checked = checkCustomSize(input.size.rawWidth, input.size.rawHeight, input.size.unit, settings);
    if (!checked.ok) {
      fieldErrors.otherWidth = fill(m.sizeProblemWithLimits, {
        problem: m[SIZE_PROBLEM_KEY[checked.problem]],
        limits: formatLimits(settings, getDictionary(locale).requestForm.limitsTo),
      });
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
        ? m.referencesOff
        : fill(m.referencesAtMost, { max: settings.maxReferences });
  }
  const designs = await deps.store.findPublicDesignsBySlugs(input.referenceDesignSlugs);
  if (designs.length !== input.referenceDesignSlugs.length) {
    fieldErrors.referenceDesigns = m.referenceDesignGone;
  }

  // Uploaded files arrive as sealed tickets. A ticket that does not open is refused.
  const tickets: Array<UploadTicketPayload> = [];
  const allTickets: Array<[string, "PHOTO" | "REFERENCE", string]> = [
    ...input.photoTickets.map((t): [string, "PHOTO", string] => [t, "PHOTO", "photoTickets"]),
    ...input.referenceTickets.map((t): [string, "REFERENCE", string] => [t, "REFERENCE", "referenceTickets"]),
  ];
  if (allTickets.length > 0 && !deps.ticketKey) {
    fieldErrors.photoTickets = m.uploadOff;
  } else {
    // Tickets count only with the upload session of the form they were uploaded from.
    const session =
      allTickets.length > 0
        ? openFormUploadSession(input.uploadSession, deps.ticketKey as Uint8Array, now, "request")
        : null;
    for (const [ticket, purpose, field] of allTickets) {
      const opened = openUploadTicket(ticket, deps.ticketKey as Uint8Array, now, purpose);
      if (!opened || !session || opened.sessionId !== session.sessionId) {
        fieldErrors[field] = m.imageExpired;
        continue;
      }
      tickets.push(opened);
    }
  }
  if (new Set(tickets.map((t) => t.objectKey)).size !== tickets.length) {
    fieldErrors.photoTickets = m.imageTwice;
  }
  const totalBytes = tickets.reduce((sum, t) => sum + t.sizeBytes, 0);
  if (totalBytes > MAX_UPLOAD_TOTAL_BYTES) {
    fieldErrors.photoTickets = m.imagesTooLarge;
  }

  if (Object.keys(fieldErrors).length > 0) {
    return fail(fieldErrors, m.checkFields);
  }

  // The form is complete and valid. Only now do the caps apply, and they count requests that
  // were really created.
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  const dayAgo = new Date(now.getTime() - DAY_MS);
  if (context.clientHash) {
    const fromAddress = await deps.store.countRequestsForClientSince(context.clientHash, hourAgo);
    if (fromAddress >= MAX_REQUESTS_PER_ADDRESS_PER_HOUR) return fail({}, text.FORM_TOO_MANY_TRIES);
  }
  const forEmail = await deps.store.countRecentRequestsForEmail(input.email, dayAgo);
  if (forEmail >= MAX_REQUESTS_PER_EMAIL_PER_DAY) return fail({}, text.FORM_REFUSED_FOR_NOW);
  const today = await deps.store.countRequestsSince(dayAgo);
  // Above the emergency ceiling nothing more is taken; the form points to email instead.
  if (today >= settings.emergencyStopPerDay) return fail({}, text.FORM_BUSY);
  // Above the review threshold the request is saved but held: no link goes out until the
  // admin has looked at it.
  const held = today >= settings.reviewHoldPerDay;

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
      clientHash: context.clientHash,
      heldAt: held ? now : null,
      files,
      references,
      // The deposit percentage in force now is written on the request (review PT-M5).
      terms: termsSnapshot(settings),
      event: {
        actor: "CUSTOMER",
        type: "REQUEST_SUBMITTED",
        detail: {
          photos: files.filter((f) => f.purpose === "PHOTO").length,
          catalogReferences: designs.length,
          uploadedReferences: files.filter((f) => f.purpose === "REFERENCE").length,
          customSize: catalogVariantId === null,
          hiddenCharsRemoved: input.hiddenCharsRemoved,
          held,
          // Which address the form was sent from and which wording the customer ticked.
          ...consentRecord(context.siteLocale, context.consent),
        },
      },
    });
    if (!created.ok && created.reason === "file-reused") {
      return fail({ photoTickets: m.imageReused }, m.checkFields);
    }
    if (!created.ok) continue;
    // After the request is safely written, and never part of that write: a database without
    // migration 0012 keeps the request and simply remembers no language (English). The store
    // promises not to throw; this does not rely on the promise (review B-L1).
    if (language) {
      try {
        await deps.store.saveSiteLocale?.(created.id, language);
      } catch {
        // The request is saved. Its language is still in the event written with it.
      }
    }

    const sent = await deps.notifier.requestReceived({
      requestNumber,
      email: input.email,
      customerName: input.customerName,
      token: held ? null : token,
      notifyFounder: settings.notifyFounder,
      // Named only when known, so the email follows the wording the customer ticked.
      ...(language ? { siteLocale: language } : {}),
    });
    return {
      ok: true,
      requestId: created.id,
      requestNumber,
      token: held ? null : token,
      emailedCustomer: held ? false : sent.emailedCustomer,
      held,
    };
  }
  return fail({}, m.notSaved);
}
