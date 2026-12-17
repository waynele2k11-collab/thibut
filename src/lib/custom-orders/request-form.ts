/**
 * The custom request form, as the server reads it (docs/CUSTOM_ORDER_PLAN.md, section 4).
 * Pure. The browser repeats some of these checks for convenience; only this file decides.
 *
 * Text is stored the way the keepsake editor stores it: line breaks kept, hidden characters
 * (zero-width, direction controls, soft hyphens) removed, NFC. Text over a limit is refused,
 * never silently cut.
 */
import { z } from "zod";
import { SEED_OCCASION_INDEX, occasionsStamp, type OccasionIndex } from "../catalog/categoryTree";
import { isDivisionSlug, type DivisionSlug } from "../catalog/divisions";
import { hiddenCharCount, normalizeText } from "../keepsake-editor/scene";
import { fill, getDictionary, type Dictionary } from "../../i18n/dictionaries";
import { MAX_REFERENCES_LIMIT } from "./settings";
import { SIZE_UNITS, type SizeUnit } from "./size";
import { MAX_PHOTOS } from "./upload-rules";
import { UPLOAD_SESSION_MAX_LENGTH, UPLOAD_TICKET_MAX_LENGTH } from "./upload-ticket";
import { findLibraryVerse, type VerseLanguage } from "./verses";

export const NAME_MAX = 120;
export const NAMES_FIELD_MAX = 120;
export const EVENT_DATE_MAX = 120;
export const VERSE_MAX = 600;
export const NOTES_MAX = 1000;
export const EMAIL_MAX = 254;
export const PHONE_MAX = 40;

export const OTHER_OCCASION = "other";
export const OTHER_SIZE = "other";

export const SIDES = ["single", "double"] as const;
export type Sides = (typeof SIDES)[number];

export const VERSE_CHOICES = ["none", "library", "typed"] as const;
export type VerseChoice = (typeof VERSE_CHOICES)[number];

export const LANGUAGES = ["en", "vi", "both"] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Deliberately simple: one @, something on both sides, a dot in the domain, no spaces.
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/;
const PHONE = /^\+?[0-9 ().-]{7,40}$/;

/** One line of text: normalised, line breaks turned into spaces, trimmed. */
export function oneLine(raw: string): string {
  return normalizeText(raw).replace(/\n+/g, " ").replace(/ {2,}/g, " ").trim();
}

/** Several lines: normalised, each line trimmed at the end, blank lines at the edges removed. */
export function manyLines(raw: string): string {
  return normalizeText(raw)
    .split("\n")
    .map((line) => line.replace(/ +$/g, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "")
    .replace(/\n{3,}/g, "\n\n");
}

/** The form's refusals in one language (src/i18n/en.ts and vi.ts, section formErrors). */
export type FormWords = Dictionary["formErrors"];
export type FormLocale = "en" | "vi";

export function formWords(locale: FormLocale = "en"): FormWords {
  return getDictionary(locale).formErrors;
}

const optionalLine = (max: number, tooLong: string, atMost: string) =>
  z
    .string()
    .max(max * 4, tooLong)
    .transform(oneLine)
    .refine((value) => value.length <= max, fill(atMost, { max }));

const ticketList = (max: number, atMost: string) =>
  z.array(z.string().min(1).max(UPLOAD_TICKET_MAX_LENGTH)).max(max, fill(atMost, { max }));

/** The same checks whatever the language; only the sentence a refusal carries differs. */
function buildSchema(m: FormWords) {
  return z.strictObject({
    division: z.string().refine(isDivisionSlug, m.division),
    occasion: z.string().max(80),
    // The fingerprint of the occasions the form was drawn with (see `occasionsStamp`).
    occasionsStamp: z.string().max(16).optional(),
    sizeChoice: z.string().max(80),
    otherWidth: z.string().max(12),
    otherHeight: z.string().max(12),
    otherUnit: z.string().max(4),
    sides: z.enum(SIDES, m.sides),
    names: optionalLine(NAMES_FIELD_MAX, m.namesTooLong, m.namesAtMost),
    eventDate: optionalLine(EVENT_DATE_MAX, m.dateTooLong, m.dateAtMost),
    verseChoice: z.enum(VERSE_CHOICES, m.verseChoice),
    verseId: z.string().max(80),
    verseText: z
      .string()
      .max(VERSE_MAX * 4, m.wordingTooLong)
      .transform(manyLines)
      .refine((value) => value.length <= VERSE_MAX, fill(m.wordingAtMost, { max: VERSE_MAX })),
    language: z.enum(LANGUAGES, m.language),
    notes: z
      .string()
      .max(NOTES_MAX * 4, m.notesTooLong)
      .transform(manyLines)
      .refine((value) => value.length <= NOTES_MAX, fill(m.notesAtMost, { max: NOTES_MAX })),
    customerName: z
      .string()
      .max(NAME_MAX * 4, m.nameTooLong)
      .transform(oneLine)
      .refine((value) => value.length >= 1, m.nameMissing)
      .refine((value) => value.length <= NAME_MAX, fill(m.nameAtMost, { max: NAME_MAX })),
    email: z
      .string()
      .max(EMAIL_MAX * 2, m.emailTooLong)
      .transform((value) => oneLine(value).toLowerCase())
      .refine((value) => value.length <= EMAIL_MAX && EMAIL.test(value), m.emailInvalid),
    phone: z
      .string()
      .max(PHONE_MAX * 2, m.phoneTooLong)
      .transform(oneLine)
      .refine((value) => value === "" || PHONE.test(value), m.phoneInvalid),
    uploadSession: z.string().max(UPLOAD_SESSION_MAX_LENGTH),
    photoTickets: ticketList(MAX_PHOTOS, m.photosAtMost),
    referenceTickets: ticketList(MAX_REFERENCES_LIMIT, m.referenceImagesAtMost),
    referenceDesigns: z
      .array(z.string().max(120).regex(SLUG, m.referenceDesignInvalid))
      .max(MAX_REFERENCES_LIMIT, fill(m.referenceDesignsAtMost, { max: MAX_REFERENCES_LIMIT })),
    consentRights: z.literal("on", m.consentRights),
    consentPhoto: z.literal("on", m.consentPhoto),
    consentTerms: z.literal("on", m.consentTerms),
  });
}

const rawSchema = buildSchema(formWords("en"));
let vietnameseSchema: typeof rawSchema | null = null;

function schemaFor(locale: FormLocale): typeof rawSchema {
  if (locale !== "vi") return rawSchema;
  vietnameseSchema ??= buildSchema(formWords("vi"));
  return vietnameseSchema;
}

/**
 * A check that has no sentence of its own (a field far longer than any browser sends) gets
 * the validator's own English message. On a Vietnamese page that is replaced by one general
 * sentence; English behaves exactly as it always has.
 */
export function parseOptions(locale: FormLocale): { error: () => string } | undefined {
  return locale === "vi" ? { error: () => formWords("vi").fieldInvalid } : undefined;
}

export type RawCustomRequestForm = z.input<typeof rawSchema>;

export type RequestedSize =
  | { kind: "catalog"; variantId: string }
  | { kind: "other"; rawWidth: string; rawHeight: string; unit: SizeUnit };

/** What the use case receives: checked, normalised, and nothing else. */
export interface CustomRequestInput {
  division: DivisionSlug;
  /** A subcategory slug of the division, or null for "something else". */
  occasion: string | null;
  size: RequestedSize;
  sides: Sides;
  names: string | null;
  eventDate: string | null;
  verseId: string | null;
  verseText: string | null;
  language: VerseLanguage;
  notes: string | null;
  customerName: string;
  email: string;
  phone: string | null;
  /** The sealed upload session the form was shown with. Checked when there are tickets. */
  uploadSession: string;
  photoTickets: string[];
  referenceTickets: string[];
  referenceDesignSlugs: string[];
  /** How many hidden characters were removed from the free-text fields. */
  hiddenCharsRemoved: number;
}

export type FieldErrors = Partial<Record<string, string>>;

export const OCCASIONS_CHANGED_MESSAGE = formWords("en").occasionsChanged;

export type ParsedCustomRequest =
  | { ok: true; input: CustomRequestInput }
  | { ok: false; fieldErrors: FieldErrors };

function emptyToNull(value: string): string | null {
  return value === "" ? null : value;
}

/**
 * Checks and normalises one submission. Never throws on customer input.
 *
 * `occasions` is the live list of visible divisions and their occasions (the category tree
 * managed in admin). A division or occasion that is hidden or deleted there is refused here,
 * whatever the browser sent. Without it, the built-in list is used.
 */
export function parseCustomRequestForm(
  raw: unknown,
  occasions: OccasionIndex = SEED_OCCASION_INDEX,
  locale: FormLocale = "en"
): ParsedCustomRequest {
  const m = formWords(locale);
  const parsed = schemaFor(locale).safeParse(raw, parseOptions(locale));
  if (!parsed.success) {
    const fieldErrors: FieldErrors = {};
    for (const issue of parsed.error.issues) {
      const field = typeof issue.path[0] === "string" ? issue.path[0] : "form";
      if (!fieldErrors[field]) fieldErrors[field] = issue.message;
    }
    return { ok: false, fieldErrors };
  }
  const data = parsed.data;
  const fieldErrors: FieldErrors = {};

  const division = data.division as DivisionSlug;
  const offered = Object.hasOwn(occasions, division) ? occasions[division] : null;
  if (!offered) fieldErrors.division = m.division;
  let occasion: string | null = null;
  if (data.occasion !== OTHER_OCCASION) {
    if (offered && offered.includes(data.occasion)) occasion = data.occasion;
    else {
      // The form was open while the categories were changed in admin: say so plainly.
      const drawnWith = data.occasionsStamp ?? "";
      fieldErrors.occasion =
        drawnWith !== "" && drawnWith !== occasionsStamp(occasions)
          ? m.occasionsChanged
          : m.occasion;
    }
  }

  let size: RequestedSize | null = null;
  if (data.sizeChoice === OTHER_SIZE) {
    if (!(SIZE_UNITS as readonly string[]).includes(data.otherUnit)) {
      fieldErrors.otherUnit = m.unit;
    } else {
      size = {
        kind: "other",
        rawWidth: data.otherWidth,
        rawHeight: data.otherHeight,
        unit: data.otherUnit as SizeUnit,
      };
    }
  } else if (UUID.test(data.sizeChoice)) {
    size = { kind: "catalog", variantId: data.sizeChoice.toLowerCase() };
  } else {
    fieldErrors.sizeChoice = m.size;
  }

  let verseId: string | null = null;
  let verseText: string | null = null;
  if (data.verseChoice === "library") {
    const verse = findLibraryVerse(data.verseId);
    if (!verse) fieldErrors.verseId = m.verseFromList;
    else verseId = verse.id;
  } else if (data.verseChoice === "typed") {
    if (data.verseText.length === 0) fieldErrors.verseText = m.wordingMissing;
    else verseText = data.verseText;
  }

  if (new Set(data.referenceDesigns).size !== data.referenceDesigns.length) {
    fieldErrors.referenceDesigns = m.referenceDesignTwice;
  }
  if (new Set(data.photoTickets).size !== data.photoTickets.length) {
    fieldErrors.photoTickets = m.photoTwice;
  }
  if (new Set(data.referenceTickets).size !== data.referenceTickets.length) {
    fieldErrors.referenceTickets = m.referenceImageTwice;
  }

  if (Object.keys(fieldErrors).length > 0 || size === null) {
    return { ok: false, fieldErrors };
  }

  const rawRecord = raw as Record<string, unknown>;
  const hiddenCharsRemoved = ["names", "eventDate", "verseText", "notes", "customerName"]
    .map((key) => (typeof rawRecord[key] === "string" ? hiddenCharCount(rawRecord[key] as string) : 0))
    .reduce((sum, count) => sum + count, 0);

  return {
    ok: true,
    input: {
      division,
      occasion,
      size,
      sides: data.sides,
      names: emptyToNull(data.names),
      eventDate: emptyToNull(data.eventDate),
      verseId,
      verseText,
      language: data.language,
      notes: emptyToNull(data.notes),
      customerName: data.customerName,
      email: data.email,
      phone: emptyToNull(data.phone),
      uploadSession: data.uploadSession,
      photoTickets: data.photoTickets,
      referenceTickets: data.referenceTickets,
      referenceDesignSlugs: data.referenceDesigns,
      hiddenCharsRemoved,
    },
  };
}

/** The honeypot field: people never see it, so anything in it means a script filled the form. */
export const HONEYPOT_FIELD = "website";

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function texts(formData: FormData, name: string): string[] {
  return formData.getAll(name).filter((value): value is string => typeof value === "string" && value !== "");
}

/** Picks the known fields out of a submitted form. Unknown fields are ignored, files too. */
export function readCustomRequestFormData(formData: FormData): RawCustomRequestForm {
  return {
    division: text(formData, "division"),
    occasion: text(formData, "occasion"),
    occasionsStamp: text(formData, "occasionsStamp").slice(0, 16),
    sizeChoice: text(formData, "sizeChoice"),
    otherWidth: text(formData, "otherWidth"),
    otherHeight: text(formData, "otherHeight"),
    otherUnit: text(formData, "otherUnit") || "in",
    sides: text(formData, "sides") as Sides,
    names: text(formData, "names"),
    eventDate: text(formData, "eventDate"),
    verseChoice: (text(formData, "verseChoice") || "none") as VerseChoice,
    verseId: text(formData, "verseId"),
    verseText: text(formData, "verseText"),
    language: (text(formData, "language") || "en") as VerseLanguage,
    notes: text(formData, "notes"),
    customerName: text(formData, "customerName"),
    email: text(formData, "email"),
    phone: text(formData, "phone"),
    uploadSession: text(formData, "uploadSession"),
    photoTickets: texts(formData, "photoTicket"),
    referenceTickets: texts(formData, "referenceTicket"),
    referenceDesigns: texts(formData, "referenceDesign"),
    consentRights: text(formData, "consentRights") as "on",
    consentPhoto: text(formData, "consentPhoto") as "on",
    consentTerms: text(formData, "consentTerms") as "on",
  };
}

export function honeypotTripped(formData: FormData): boolean {
  return text(formData, HONEYPOT_FIELD).trim() !== "";
}
