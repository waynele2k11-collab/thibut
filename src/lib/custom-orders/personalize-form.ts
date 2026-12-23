/**
 * The Personalized form, as the server reads it (docs/CUSTOM_ORDER_PLAN.md, section 4,
 * "Personalized form"). Pure. The browser repeats some checks for convenience; only this
 * file decides. There is no editable text in version 1: the design's wording is fixed.
 */
import { z } from "zod";
import { fill } from "../../i18n/dictionaries";
import { findLibraryVerse } from "./verses";
import {
  EMAIL_MAX,
  NAME_MAX,
  NOTES_MAX,
  PHONE_MAX,
  formWords,
  manyLines,
  oneLine,
  parseOptions,
  type FieldErrors,
  type FormLocale,
} from "./request-form";
import { PERSONALIZED_MAX_PHOTOS } from "./template-rules";
import { UPLOAD_SESSION_MAX_LENGTH, UPLOAD_TICKET_MAX_LENGTH } from "./upload-ticket";
import { customerText } from "./customer-words";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/;
const PHONE = /^\+?[0-9 ().-]{7,40}$/;

/** The same checks whatever the language; only the sentence a refusal carries differs. */
function buildSchema(locale: FormLocale) {
  const m = formWords(locale);
  const text = customerText(locale);
  return z.strictObject({
    designSlug: z.string().max(120).regex(SLUG, m.designUnavailable),
    sizeChoice: z.string().regex(UUID, m.size),
    verseId: z
      .string()
      .max(80, m.verseFromList)
      .optional()
      .default("")
      .transform((value) => oneLine(value))
      .refine((value) => value === "" || findLibraryVerse(value) !== null, m.verseFromList),
    notes: z
      .string()
      .max(NOTES_MAX * 4, m.noteTooLong)
      .transform(manyLines)
      .refine((value) => value.length <= NOTES_MAX, fill(m.noteAtMost, { max: NOTES_MAX })),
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
    photoTickets: z
      .array(z.string().min(1).max(UPLOAD_TICKET_MAX_LENGTH))
      .min(1, text.PERSONALIZE_PHOTO_REQUIRED)
      .max(PERSONALIZED_MAX_PHOTOS, fill(m.photosAtMost, { max: PERSONALIZED_MAX_PHOTOS })),
    consentRights: z.literal("on", text.PERSONALIZE_CONSENT_RIGHTS_NEEDED),
    consentPhoto: z.literal("on", m.consentPhoto),
    consentTerms: z.literal("on", text.PERSONALIZE_TERMS_NEEDED),
  });
}

const rawSchema = buildSchema("en");
let vietnameseSchema: typeof rawSchema | null = null;

function schemaFor(locale: FormLocale): typeof rawSchema {
  if (locale !== "vi") return rawSchema;
  vietnameseSchema ??= buildSchema("vi");
  return vietnameseSchema;
}

export type RawPersonalizeForm = z.input<typeof rawSchema>;

export interface PersonalizeInput {
  designSlug: string;
  variantId: string;
  verseId: string | null;
  notes: string | null;
  customerName: string;
  email: string;
  phone: string | null;
  uploadSession: string;
  photoTickets: string[];
}

export type ParsedPersonalizeForm =
  | { ok: true; input: PersonalizeInput }
  | { ok: false; fieldErrors: FieldErrors };

export function parsePersonalizeForm(raw: unknown, locale: FormLocale = "en"): ParsedPersonalizeForm {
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
  return {
    ok: true,
    input: {
      designSlug: data.designSlug,
      variantId: data.sizeChoice.toLowerCase(),
      verseId: data.verseId || null,
      notes: data.notes || null,
      customerName: data.customerName,
      email: data.email,
      phone: data.phone || null,
      uploadSession: data.uploadSession,
      photoTickets: data.photoTickets,
    },
  };
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** Picks the known fields out of a submitted form. Unknown fields are ignored, files too. */
export function readPersonalizeFormData(formData: FormData, designSlug: string): RawPersonalizeForm {
  return {
    designSlug,
    sizeChoice: text(formData, "sizeChoice"),
    verseId: text(formData, "verseId"),
    notes: text(formData, "notes"),
    customerName: text(formData, "customerName"),
    email: text(formData, "email"),
    phone: text(formData, "phone"),
    uploadSession: text(formData, "uploadSession"),
    photoTickets: formData
      .getAll("photoTicket")
      .filter((value): value is string => typeof value === "string" && value !== ""),
    consentRights: text(formData, "consentRights") as "on",
    consentPhoto: text(formData, "consentPhoto") as "on",
    consentTerms: text(formData, "consentTerms") as "on",
  };
}

export const PERSONALIZE_ECHOED_FIELDS = ["sizeChoice", "verseId", "notes", "customerName", "email", "phone"] as const;
export type PersonalizeEchoedField = (typeof PERSONALIZE_ECHOED_FIELDS)[number];

export interface PersonalizeFormState {
  formError: string | null;
  fieldErrors: FieldErrors;
  values: Partial<Record<PersonalizeEchoedField, string>> | null;
}

export const INITIAL_PERSONALIZE_FORM_STATE: PersonalizeFormState = {
  formError: null,
  fieldErrors: {},
  values: null,
};

export function echoPersonalizeValues(formData: FormData): Partial<Record<PersonalizeEchoedField, string>> {
  const values: Partial<Record<PersonalizeEchoedField, string>> = {};
  for (const field of PERSONALIZE_ECHOED_FIELDS) {
    const value = formData.get(field);
    if (typeof value === "string") values[field] = value.slice(0, 4000);
  }
  return values;
}

/** The sealed receipt cookie of the Personalized confirmation page. */
export const PERSONALIZE_RECEIPT_COOKIE = "tb_personalize_receipt";
