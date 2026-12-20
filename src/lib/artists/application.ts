/**
 * An artist's application (the public form at /artists/apply; stage A1 of the artist area,
 * docs/PHASE2_PLAN.md, founder's decisions of 20 December 2026). Pure: no database, no
 * framework, nothing server-only, so the form in the browser and the server share it.
 *
 * An application is not an account. It is stored privately, read only by the administrator
 * (Admin, Artists, Applications) and answered by email. Approving it creates a HIDDEN artist
 * with the application's details; nothing is public until the administrator shows the
 * artist. No part of an application is ever sent to an AI service.
 *
 * Everything the applicant sends is checked on the server from these rules, whatever the
 * browser did. Nothing the applicant typed is written to a log.
 */
import { chosenFrom, tickedArtListIds, type ArtLists } from "./artLists";
import { ARTIST_BIO_MAX, ARTIST_NAME_MAX, ARTIST_NAME_MIN, ARTIST_PLACE_MAX, safeHttpsUrl } from "./artist";

export const APPLICATION_STATUSES = ["NEW", "APPROVED", "DECLINED", "SPAM"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export function isApplicationStatus(value: unknown): value is ApplicationStatus {
  return typeof value === "string" && (APPLICATION_STATUSES as readonly string[]).includes(value);
}

/** The same number the upload service allows one visit to a form (MAX_PHOTOS). */
export const APPLICATION_MAX_SAMPLES = 5;
export const APPLICATION_LINKS_MAX = 5;
export const APPLICATION_BIO_MIN = 20;
export const APPLICATION_BIO_MAX = ARTIST_BIO_MAX;
export const APPLICATION_EMAIL_MAX = 254;
export const APPLICATION_DECLINE_NOTE_MAX = 600;

/**
 * Caps on applications actually stored, counted in the database after the whole form has
 * passed validation. If the database cannot be asked the count throws and nothing is saved:
 * the caps fail closed. The refusals say nothing about the address or the email.
 *
 * One network address may store 3 in an hour and 5 in a day, so a single address can never
 * use up the day's total by itself (review of stage A1, L2). An application the
 * administrator marked as spam still counts against the address and the email that sent it,
 * and no longer counts toward the day's total: marking spam gives the room back to real
 * applicants and gives the sender nothing.
 */
export const MAX_APPLICATIONS_PER_ADDRESS_PER_HOUR = 3;
export const MAX_APPLICATIONS_PER_ADDRESS_PER_DAY = 5;
export const MAX_APPLICATIONS_PER_EMAIL_PER_DAY = 2;
export const MAX_APPLICATIONS_PER_DAY = 40;

export const APPLICATION_FIELDS = ["name", "email", "place", "styles", "bio", "websiteUrl", "links", "samples", "consent"] as const;
export type ApplicationField = (typeof APPLICATION_FIELDS)[number];
export type ApplicationErrors = Partial<Record<ApplicationField, string>>;

/** The form's text fields, echoed back after a refused send so nothing typed is lost. */
export const APPLICATION_ECHOED = ["name", "email", "city", "country", "bio", "websiteUrl", "link1", "link2", "link3", "link4", "link5"] as const;
export type ApplicationEchoed = (typeof APPLICATION_ECHOED)[number];

export interface ApplicationFormState {
  formError: string | null;
  errors: ApplicationErrors;
  values: Partial<Record<ApplicationEchoed, string>> | null;
  /** Ids of the styles and specialties that were ticked, echoed back like the text. */
  ticked: { styleIds: string[]; specialtyIds: string[] } | null;
}

export const INITIAL_APPLICATION_FORM_STATE: ApplicationFormState = {
  formError: null,
  errors: {},
  values: null,
  ticked: null,
};

/** The sentences the parser answers with: the "artistApply" section of the dictionaries. */
export interface ApplicationWords {
  errName: string;
  errEmail: string;
  errPlace: string;
  errStyles: string;
  errBio: string;
  errWebsite: string;
  errLinks: string;
  errWork: string;
  errTooManySamples: string;
  errConsent: string;
}

export interface RawApplication {
  name: string;
  email: string;
  city: string;
  country: string;
  bio: string;
  websiteUrl: string;
  links: string[];
  styleIds: string[];
  specialtyIds: string[];
  /** Sealed upload tickets, one per sample picture. */
  tickets: string[];
  /** The sealed upload session of this showing of the form. */
  uploadSession: string;
  consentHand: boolean;
  consentRights: boolean;
  consentTranslate: boolean;
}

function text(formData: FormData, name: string, max: number): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.slice(0, max) : "";
}

function ticked(formData: FormData, name: string): boolean {
  const value = formData.get(name);
  return value === "on" || value === "1" || value === "true";
}

/** Reads the form as sent; everything is cut to a safe length here and checked by parseApplication. */
export function readApplicationForm(formData: FormData): RawApplication {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && (key.startsWith("style_") || key.startsWith("specialty_"))) fields[key] = value;
  }
  return {
    name: text(formData, "name", 400),
    email: text(formData, "email", 400),
    city: text(formData, "city", 400),
    country: text(formData, "country", 400),
    bio: text(formData, "bio", 8000),
    websiteUrl: text(formData, "websiteUrl", 1000),
    links: Array.from({ length: APPLICATION_LINKS_MAX }, (_, index) => text(formData, `link${index + 1}`, 1000)),
    styleIds: tickedArtListIds(fields, "style"),
    specialtyIds: tickedArtListIds(fields, "specialty"),
    tickets: formData
      .getAll("photoTicket")
      .filter((value): value is string => typeof value === "string")
      .slice(0, APPLICATION_MAX_SAMPLES + 1),
    uploadSession: text(formData, "uploadSession", 2000),
    consentHand: ticked(formData, "consentHand"),
    consentRights: ticked(formData, "consentRights"),
    consentTranslate: ticked(formData, "consentTranslate"),
  };
}

/** The text fields of a refused send, for the form to show again. */
export function echoApplicationValues(formData: FormData): Partial<Record<ApplicationEchoed, string>> {
  const values: Partial<Record<ApplicationEchoed, string>> = {};
  for (const field of APPLICATION_ECHOED) {
    const value = formData.get(field);
    if (typeof value === "string") values[field] = value.slice(0, 4000);
  }
  return values;
}

function line(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Several lines of plain text: trimmed, line ends kept, no other control characters. */
function paragraph(value: string): string {
  return [...value.replace(/\r\n?/g, "\n")]
    .filter((character) => {
      const code = character.codePointAt(0) ?? 0;
      return character === "\n" || (code >= 32 && code !== 127);
    })
    .join("")
    .trim();
}

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/;

export function isApplicationEmail(value: string): boolean {
  return value.length > 0 && value.length <= APPLICATION_EMAIL_MAX && EMAIL.test(value);
}

export interface ApplicationInput {
  name: string;
  email: string;
  city: string | null;
  country: string | null;
  bio: string;
  websiteUrl: string | null;
  /** Full https addresses, as the browser would write them, without repeats. */
  links: string[];
  styleIds: string[];
  specialtyIds: string[];
  tickets: string[];
  uploadSession: string;
}

export type ApplicationParse = { ok: true; input: ApplicationInput } | { ok: false; errors: ApplicationErrors };

/**
 * Checks an application. `lists` are the visible styles and specialties right now: a value
 * that is hidden or gone is not accepted, whatever the browser sent. An application must
 * show some work: at least one sample picture or one link.
 */
export function parseApplication(raw: RawApplication, lists: ArtLists, words: ApplicationWords): ApplicationParse {
  const errors: ApplicationErrors = {};
  const name = line(raw.name);
  if (name.length < ARTIST_NAME_MIN || name.length > ARTIST_NAME_MAX) errors.name = words.errName;
  const email = raw.email.trim().toLowerCase();
  if (!isApplicationEmail(email)) errors.email = words.errEmail;
  const city = line(raw.city);
  const country = line(raw.country);
  if (city.length > ARTIST_PLACE_MAX || country.length > ARTIST_PLACE_MAX) errors.place = words.errPlace;
  const styles = chosenFrom(lists.styles, raw.styleIds);
  const specialties = chosenFrom(lists.specialties, raw.specialtyIds);
  if (styles.length === 0) errors.styles = words.errStyles;
  const bio = paragraph(raw.bio);
  if (bio.length < APPLICATION_BIO_MIN || bio.length > APPLICATION_BIO_MAX) errors.bio = words.errBio;
  const websiteText = line(raw.websiteUrl);
  const websiteUrl = websiteText.length > 0 ? safeHttpsUrl(websiteText) : null;
  if (websiteText.length > 0 && !websiteUrl) errors.websiteUrl = words.errWebsite;
  const links: string[] = [];
  for (const typed of raw.links.slice(0, APPLICATION_LINKS_MAX)) {
    const value = line(typed);
    if (value.length === 0) continue;
    const url = safeHttpsUrl(value);
    if (!url) {
      errors.links = words.errLinks;
      continue;
    }
    if (!links.includes(url)) links.push(url);
  }
  const tickets = raw.tickets.filter((ticket) => ticket.length > 0);
  if (tickets.length > APPLICATION_MAX_SAMPLES) {
    errors.samples = words.errTooManySamples.replace("{max}", String(APPLICATION_MAX_SAMPLES));
  }
  if (!errors.samples && !errors.links && !errors.websiteUrl && tickets.length === 0 && links.length === 0 && !websiteUrl) {
    errors.samples = words.errWork;
  }
  if (!(raw.consentHand && raw.consentRights && raw.consentTranslate)) errors.consent = words.errConsent;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    input: {
      name,
      email,
      city: city || null,
      country: country || null,
      bio,
      websiteUrl,
      links,
      styleIds: styles.map((value) => value.id),
      specialtyIds: specialties.map((value) => value.id),
      tickets,
      uploadSession: raw.uploadSession,
    },
  };
}

/** The sample pictures are sent through the custom request form's own upload service, as photos. */
export const APPLICATION_UPLOAD_PURPOSE = "PHOTO" as const;
/** The private folder that service keeps photos in. Only this folder is ever read for an application. */
export const APPLICATION_SAMPLE_FOLDER = "custom-request-photos";

/**
 * How long the private sample pictures of a decided application are kept (approved, declined
 * or spam alike): they were sent to be looked at once. After that they are removed by the
 * admin's "Delete expired files" press and, a few at a time, whenever Admin, Artists,
 * Applications is opened (review of stage A1, L5).
 */
export const APPLICATION_SAMPLE_RETENTION_DAYS = 30;

/** The first moment a decided application's sample pictures may be removed. */
export function applicationSamplesRemovedAfter(decidedAt: Date): Date {
  return new Date(decidedAt.getTime() + APPLICATION_SAMPLE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

/** What the admin is told when an application's wording was the applicant's own confirmation. */
export function applicantConfirmationVersion(consentVersion: string): string {
  return `applicant:${consentVersion}`.slice(0, 120);
}
