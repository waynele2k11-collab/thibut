/**
 * The Personalized form, as the server reads it (docs/CUSTOM_ORDER_PLAN.md, section 4,
 * "Personalized form"). Pure. The browser repeats some checks for convenience; only this
 * file decides. There is no editable text in version 1: the design's wording is fixed.
 */
import { z } from "zod";
import { EMAIL_MAX, NAME_MAX, NOTES_MAX, PHONE_MAX, manyLines, oneLine, type FieldErrors } from "./request-form";
import { PERSONALIZED_MAX_PHOTOS } from "./template-rules";
import { UPLOAD_SESSION_MAX_LENGTH, UPLOAD_TICKET_MAX_LENGTH } from "./upload-ticket";
import {
  PERSONALIZE_CONSENT_RIGHTS_NEEDED,
  PERSONALIZE_PHOTO_REQUIRED,
  PERSONALIZE_TERMS_NEEDED,
} from "./customer-text";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/;
const PHONE = /^\+?[0-9 ().-]{7,40}$/;

const rawSchema = z.strictObject({
  designSlug: z.string().max(120).regex(SLUG, "This design is not available."),
  sizeChoice: z.string().regex(UUID, "Choose a size."),
  notes: z
    .string()
    .max(NOTES_MAX * 4, "Your note is too long.")
    .transform(manyLines)
    .refine((value) => value.length <= NOTES_MAX, `A note can be at most ${NOTES_MAX} characters.`),
  customerName: z
    .string()
    .max(NAME_MAX * 4, "Your name is too long.")
    .transform(oneLine)
    .refine((value) => value.length >= 1, "Tell us your name.")
    .refine((value) => value.length <= NAME_MAX, `Your name can be at most ${NAME_MAX} characters.`),
  email: z
    .string()
    .max(EMAIL_MAX * 2, "That email address is too long.")
    .transform((value) => oneLine(value).toLowerCase())
    .refine((value) => value.length <= EMAIL_MAX && EMAIL.test(value), "Enter a valid email address."),
  phone: z
    .string()
    .max(PHONE_MAX * 2, "That phone number is too long.")
    .transform(oneLine)
    .refine((value) => value === "" || PHONE.test(value), "Enter a phone number, or leave it empty."),
  uploadSession: z.string().max(UPLOAD_SESSION_MAX_LENGTH),
  photoTickets: z
    .array(z.string().min(1).max(UPLOAD_TICKET_MAX_LENGTH))
    .min(1, PERSONALIZE_PHOTO_REQUIRED)
    .max(PERSONALIZED_MAX_PHOTOS, `You can send at most ${PERSONALIZED_MAX_PHOTOS} photos.`),
  consentRights: z.literal("on", PERSONALIZE_CONSENT_RIGHTS_NEEDED),
  consentPhoto: z.literal("on", "Please agree to how your photos are used."),
  consentTerms: z.literal("on", PERSONALIZE_TERMS_NEEDED),
});

export type RawPersonalizeForm = z.input<typeof rawSchema>;

export interface PersonalizeInput {
  designSlug: string;
  variantId: string;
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

export function parsePersonalizeForm(raw: unknown): ParsedPersonalizeForm {
  const parsed = rawSchema.safeParse(raw);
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

export const PERSONALIZE_ECHOED_FIELDS = ["sizeChoice", "notes", "customerName", "email", "phone"] as const;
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
