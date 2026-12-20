/**
 * Use case: an artist sends the application form (stage A1 of the artist area,
 * docs/PHASE2_PLAN.md). No database, storage or email code here: see the ports below.
 *
 * Everything is decided on the server from the lists as they are now and from sealed upload
 * tickets (the custom request form's own upload service). Nothing in this file logs what the
 * applicant typed, and nothing is sent to an AI service.
 */
import crypto from "node:crypto";
import { openFormUploadSession, openUploadTicket, type UploadTicketPayload } from "../custom-orders/upload-ticket";
import { MAX_UPLOAD_TOTAL_BYTES } from "../custom-orders/upload-rules";
import type { ArtLists } from "./artLists";
import {
  APPLICATION_UPLOAD_PURPOSE,
  MAX_APPLICATIONS_PER_ADDRESS_PER_DAY,
  MAX_APPLICATIONS_PER_ADDRESS_PER_HOUR,
  MAX_APPLICATIONS_PER_DAY,
  MAX_APPLICATIONS_PER_EMAIL_PER_DAY,
  parseApplication,
  type ApplicationErrors,
  type ApplicationInput,
  type ApplicationWords,
  type RawApplication,
} from "./application";
import type { ApplicationLocale } from "./applicationConsent";

export interface NewApplicationImage {
  id: string;
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
  position: number;
}

export interface NewApplication {
  id: string;
  name: string;
  email: string;
  city: string | null;
  country: string | null;
  bio: string;
  websiteUrl: string | null;
  links: string[];
  styleIds: string[];
  specialtyIds: string[];
  locale: ApplicationLocale;
  consentVersion: string;
  consentSentences: string[];
  consentAt: Date;
  clientHash: string | null;
  createdAt: Date;
  images: NewApplicationImage[];
}

export interface ApplicationStorePort {
  /** Applications stored since then, leaving out the ones the administrator marked as spam. */
  countSince(since: Date): Promise<number>;
  /** Applications one network address stored since then, spam included. */
  countForClientSince(clientHash: string, since: Date): Promise<number>;
  /** Applications naming one email stored since then, spam included. */
  countForEmailSince(email: string, since: Date): Promise<number>;
  /**
   * Stores the application and claims its uploaded pictures, in one transaction. "file-reused"
   * when a picture was already attached to something else: nothing is stored then.
   */
  create(record: NewApplication): Promise<{ ok: true } | { ok: false; reason: "file-reused" }>;
}

export interface ApplicationNotifierPort {
  /**
   * The applicant's confirmation and the founder's notice. Never throws. It is handed the
   * address and the language only: the confirmation carries nothing the sender typed.
   */
  received(notice: { email: string; locale: ApplicationLocale }): Promise<{ emailedApplicant: boolean }>;
}

export interface SubmitApplicationDeps {
  store: ApplicationStorePort;
  notifier: ApplicationNotifierPort;
  now: () => Date;
  /** Key that opens upload tickets, or null when tickets cannot be checked on this deployment. */
  ticketKey: Uint8Array | null;
  /** The visible styles and specialties right now. */
  lists: ArtLists;
  newId?: () => string;
}

/** The sentences the use case answers with, beyond the parser's own. */
export interface SubmitApplicationWords extends ApplicationWords {
  errSamples: string;
  errCheck: string;
  errTooMany: string;
  errRefused: string;
}

export interface SubmitApplicationContext {
  /** A keyed hash of the sender's network address, or null when none can be made. */
  clientHash: string | null;
  /** The wording the applicant was shown and ticked, as decided by decideConsent. */
  consent: { locale: ApplicationLocale; version: string; sentences: string[] };
}

export type SubmitApplicationResult =
  | { ok: true; applicationId: string; emailedApplicant: boolean }
  | { ok: false; errors: ApplicationErrors; formError: string };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function fail(errors: ApplicationErrors, formError: string): SubmitApplicationResult {
  return { ok: false, errors, formError };
}

/** Opens the form's upload tickets. Null when any does not open for this form's own session. */
function openTickets(input: ApplicationInput, key: Uint8Array | null, now: Date): UploadTicketPayload[] | null {
  if (input.tickets.length === 0) return [];
  if (!key) return null;
  const session = openFormUploadSession(input.uploadSession, key, now, "application");
  if (!session) return null;
  const opened: UploadTicketPayload[] = [];
  for (const ticket of input.tickets) {
    const payload = openUploadTicket(ticket, key, now, APPLICATION_UPLOAD_PURPOSE);
    // A ticket counts only with the upload session of the form it was uploaded from.
    if (!payload || payload.sessionId !== session.sessionId) return null;
    opened.push(payload);
  }
  // One picture, one ticket.
  if (new Set(opened.map((payload) => payload.objectKey)).size !== opened.length) return null;
  if (opened.reduce((sum, payload) => sum + payload.sizeBytes, 0) > MAX_UPLOAD_TOTAL_BYTES) return null;
  return opened;
}

export async function submitArtistApplication(
  deps: SubmitApplicationDeps,
  raw: RawApplication,
  context: SubmitApplicationContext,
  words: SubmitApplicationWords
): Promise<SubmitApplicationResult> {
  const parsed = parseApplication(raw, deps.lists, words);
  if (!parsed.ok) return fail(parsed.errors, words.errCheck);
  const input = parsed.input;
  const now = deps.now();

  const tickets = openTickets(input, deps.ticketKey, now);
  if (!tickets) return fail({ samples: words.errSamples }, words.errCheck);

  // The form is complete and valid. Only now do the caps apply, and they count applications
  // that were really stored. A count that cannot be made throws: nothing is saved.
  //
  // Each cap is counted and then the application is written: sends that arrive at the very
  // same moment can each pass a count before any of them is stored, so a burst can go a
  // little over a cap. That is accepted (the loose limit on tries bounds it); closing it
  // would take a lock around the one public write.
  const dayAgo = new Date(now.getTime() - DAY_MS);
  if (context.clientHash) {
    const fromAddress = await deps.store.countForClientSince(context.clientHash, new Date(now.getTime() - HOUR_MS));
    if (fromAddress >= MAX_APPLICATIONS_PER_ADDRESS_PER_HOUR) return fail({}, words.errTooMany);
    // One address cannot use up the day's total by itself.
    const fromAddressToday = await deps.store.countForClientSince(context.clientHash, dayAgo);
    if (fromAddressToday >= MAX_APPLICATIONS_PER_ADDRESS_PER_DAY) return fail({}, words.errRefused);
  }
  if ((await deps.store.countForEmailSince(input.email, dayAgo)) >= MAX_APPLICATIONS_PER_EMAIL_PER_DAY) {
    return fail({}, words.errRefused);
  }
  if ((await deps.store.countSince(dayAgo)) >= MAX_APPLICATIONS_PER_DAY) return fail({}, words.errRefused);

  const newId = deps.newId ?? (() => crypto.randomUUID());
  const applicationId = newId();
  const created = await deps.store.create({
    id: applicationId,
    name: input.name,
    email: input.email,
    city: input.city,
    country: input.country,
    bio: input.bio,
    websiteUrl: input.websiteUrl,
    links: input.links,
    styleIds: input.styleIds,
    specialtyIds: input.specialtyIds,
    locale: context.consent.locale,
    consentVersion: context.consent.version,
    consentSentences: context.consent.sentences,
    consentAt: now,
    clientHash: context.clientHash,
    createdAt: now,
    images: tickets.map((ticket, position) => ({
      id: newId(),
      objectKey: ticket.objectKey,
      mimeType: ticket.mimeType,
      sha256: ticket.sha256,
      width: ticket.width,
      height: ticket.height,
      sizeBytes: ticket.sizeBytes,
      position,
    })),
  });
  if (!created.ok) return fail({ samples: words.errSamples }, words.errCheck);

  // After the application is safely stored, and never part of that write.
  const sent = await deps.notifier.received({ email: input.email, locale: context.consent.locale });
  return { ok: true, applicationId, emailedApplicant: sent.emailedApplicant };
}
