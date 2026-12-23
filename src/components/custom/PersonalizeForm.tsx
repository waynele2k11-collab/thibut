"use client";

import { useActionState, useId, useState } from "react";
import Link from "@/i18n/Link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  INITIAL_PERSONALIZE_FORM_STATE,
  type PersonalizeEchoedField,
  type PersonalizeFormState,
} from "@/lib/custom-orders/personalize-form";
import { CONSENT_VERSION_FIELD, SHOWN_LOCALE_FIELD } from "@/lib/custom-orders/form-state";
import { HONEYPOT_FIELD, NAME_MAX, NOTES_MAX } from "@/lib/custom-orders/request-form";
import { LIBRARY_VERSES, findLibraryVerse } from "@/lib/custom-orders/verses";
import { VERSES_PATH } from "@/lib/shop-paths";
import { fill } from "@/i18n/dictionaries";
import { useSectionDictionary } from "@/i18n/LocaleProvider";
import { fillRich } from "@/i18n/rich";
import { PhotoTicketField } from "./PhotoTicketField";

type FormAction = (previous: PersonalizeFormState, formData: FormData) => Promise<PersonalizeFormState>;

export interface PersonalizeSizeOption {
  variantId: string;
  label: string;
  /** "$149.00", formatted on the server. */
  priceLabel: string;
  /** What this size's request says about paying; wording from customer-text.ts. */
  paymentSentences: string[];
}

/** Every sentence about price, deposit, photos and consent comes from customer-text.ts. */
export interface PersonalizeFormText {
  noTextNote: string;
  photoHelp: string;
  priceNote: string;
  consentRights: string;
  consentPhoto: string;
  terms: string;
  uploadsUnavailable: string;
}

const LABEL = "block font-label-caps text-label-caps uppercase text-on-surface-variant";
const HINT = "font-body-md text-body-md text-on-surface-variant";
const FIELD =
  "w-full rounded border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 font-body-md text-body-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary aria-invalid:border-error";
const CHOICE = "flex items-start gap-3 font-body-md text-body-md text-on-surface min-h-11 py-2 cursor-pointer";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="font-body-md text-body-md text-error mt-1">
      {message}
    </p>
  );
}

export default function PersonalizeForm({
  action,
  sizes,
  maxPhotos,
  uploadsAvailable,
  uploadSession,
  customHref,
  text,
  shownWording,
}: {
  /** The server action, passed in by the page (already bound to the design). */
  action: FormAction;
  sizes: PersonalizeSizeOption[];
  maxPhotos: number;
  uploadsAvailable: boolean;
  uploadSession: string;
  customHref: string;
  text: PersonalizeFormText;
  /**
   * The wording this form shows: its language and its version, as the server drew it. Sent
   * back in two hidden fields so the request records what the customer actually ticked.
   */
  shownWording: { locale: string; version: string };
}) {
  const [state, formAction, pending] = useActionState(action, INITIAL_PERSONALIZE_FORM_STATE);
  // The form's own words, in the page's language while the "request" section is released.
  const dictionary = useSectionDictionary("request");
  const t = dictionary.personalizeForm;
  const shared = dictionary.requestForm;
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const errors = state.fieldErrors;
  const echoed = (field: PersonalizeEchoedField, fallback = "") => state.values?.[field] ?? fallback;
  const [sizeChoice, setSizeChoice] = useState(echoed("sizeChoice", sizes[0]?.variantId ?? ""));
  const [verseId, setVerseId] = useState(echoed("verseId", ""));
  const [uploading, setUploading] = useState(false);
  const size = sizes.find((option) => option.variantId === sizeChoice) ?? sizes[0];
  const selectedVerse = verseId ? findLibraryVerse(verseId) : null;

  return (
    <form action={formAction} className="space-y-8">
      {state.formError && (
        <div role="alert" className="p-3.5 rounded border border-error/30 bg-error-container font-body-md text-body-md text-on-error-container">
          {state.formError}
        </div>
      )}

      {/* People never see this field. A script that fills it in is ignored. */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor={id("hp")}>{shared.honeypot}</label>
        <input id={id("hp")} name={HONEYPOT_FIELD} type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <input type="hidden" name="uploadSession" value={uploadSession} />
      <input type="hidden" name={SHOWN_LOCALE_FIELD} value={shownWording.locale} />
      <input type="hidden" name={CONSENT_VERSION_FIELD} value={shownWording.version} />

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">{t.sizeHeading}</h2>
        <fieldset className="space-y-1">
          <legend className={LABEL}>{t.chooseSize}</legend>
          {sizes.map((option) => (
            <label key={option.variantId} className={CHOICE}>
              <input
                type="radio"
                name="sizeChoice"
                value={option.variantId}
                checked={size?.variantId === option.variantId}
                onChange={() => setSizeChoice(option.variantId)}
                className="mt-1"
              />
              <span>
                {option.label}: {option.priceLabel}
              </span>
            </label>
          ))}
          <FieldError id={id("size-error")} message={errors.sizeChoice} />
        </fieldset>
        {size && (
          <p aria-live="polite" className="font-body-md text-body-md text-on-surface">
            {size.priceLabel}. {text.priceNote}
          </p>
        )}
        <p className={HINT}>
          {text.noTextNote}{" "}
          <Link href={customHref} className="underline underline-offset-4 hover:text-secondary">
            {t.startCustom}
          </Link>
        </p>
      </Card>

      <Card className="p-6 md:p-8 space-y-4">
        <h2 className="font-headline-sm text-headline-sm text-primary">{t.verseHeading}</h2>
        <div className="space-y-2">
          <label htmlFor={id("verse-id")} className={LABEL}>
            {t.verseLabel}
          </label>
          <select
            id={id("verse-id")}
            name="verseId"
            value={verseId}
            onChange={(event) => setVerseId(event.target.value)}
            aria-invalid={errors.verseId ? true : undefined}
            aria-describedby={errors.verseId ? id("verse-id-error") : undefined}
            className={`${FIELD} min-h-11`}
          >
            <option value="">{t.verseKeepDefault}</option>
            {LIBRARY_VERSES.map((verse) => {
              const occasions = dictionary.verse.occasions as Record<string, string>;
              const occasionLabel = occasions[verse.id] ?? verse.occasion;
              return (
                <option key={verse.id} value={verse.id}>
                  {occasionLabel} — {verse.vi[0]}
                </option>
              );
            })}
          </select>
          <FieldError id={id("verse-id-error")} message={errors.verseId} />
        </div>
        {selectedVerse && (
          <div className="rounded border border-surface-variant bg-surface-container-low p-4 space-y-1.5">
            {selectedVerse.vi.map((line) => (
              <p key={line} className="font-body-lg text-body-lg text-primary italic">
                {line}
              </p>
            ))}
            <p className="font-body-md text-body-md text-on-surface-variant">{selectedVerse.en}</p>
          </div>
        )}
        <p className={HINT}>
          {fillRich(t.verseHelp, {
            library: (
              <Link href={VERSES_PATH} target="_blank" rel="noopener" className="underline underline-offset-4 hover:text-secondary">
                {t.verseLibraryLink}
              </Link>
            ),
          })}
        </p>
      </Card>

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">{t.photoHeading}</h2>
        {!uploadsAvailable && (
          <p role="status" className="p-3.5 rounded border border-surface-variant bg-surface-container font-body-md text-body-md text-on-surface">
            {text.uploadsUnavailable}
          </p>
        )}
        <PhotoTicketField
          inputId={id("photos")}
          label={fill(t.photoLabel, { max: maxPhotos })}
          help={text.photoHelp}
          maxPhotos={maxPhotos}
          uploadSession={uploadSession}
          disabled={!uploadsAvailable}
          errorMessage={errors.photoTickets}
          onBusyChange={setUploading}
        />
        <div className="space-y-2">
          <label htmlFor={id("notes")} className={LABEL}>
            {t.photoNote}
          </label>
          <textarea
            id={id("notes")}
            name="notes"
            rows={3}
            maxLength={NOTES_MAX}
            className={FIELD}
            defaultValue={echoed("notes")}
            aria-invalid={errors.notes ? true : undefined}
          />
          <FieldError id={id("notes-error")} message={errors.notes} />
        </div>
      </Card>

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">{shared.aboutHeading}</h2>
        <div className="space-y-2">
          <label htmlFor={id("customer-name")} className={LABEL}>
            {shared.customerName}
          </label>
          <Input
            id={id("customer-name")}
            name="customerName"
            autoComplete="name"
            maxLength={NAME_MAX}
            defaultValue={echoed("customerName")}
            aria-invalid={errors.customerName ? true : undefined}
            required
          />
          <FieldError id={id("customer-name-error")} message={errors.customerName} />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label htmlFor={id("email")} className={LABEL}>
              {shared.email}
            </label>
            <Input
              id={id("email")}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={254}
              defaultValue={echoed("email")}
              aria-invalid={errors.email ? true : undefined}
              required
            />
            <FieldError id={id("email-error")} message={errors.email} />
          </div>
          <div className="space-y-2">
            <label htmlFor={id("phone")} className={LABEL}>
              {shared.phone}
            </label>
            <Input
              id={id("phone")}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={40}
              defaultValue={echoed("phone")}
              aria-invalid={errors.phone ? true : undefined}
            />
            <FieldError id={id("phone-error")} message={errors.phone} />
          </div>
        </div>
      </Card>

      <Card className="p-6 md:p-8 space-y-5">
        <h2 className="font-headline-sm text-headline-sm text-primary">{shared.beforeHeading}</h2>
        {size && size.paymentSentences.length > 0 && (
          <ul className="list-disc pl-5 space-y-1 font-body-md text-body-md text-on-surface">
            {size.paymentSentences.map((sentence) => (
              <li key={sentence}>{sentence}</li>
            ))}
          </ul>
        )}
        <label className={CHOICE}>
          <input type="checkbox" name="consentRights" required className="mt-1" />
          <span>{text.consentRights}</span>
        </label>
        <FieldError id={id("consent-rights-error")} message={errors.consentRights} />
        <label className={CHOICE}>
          <input type="checkbox" name="consentPhoto" required className="mt-1" />
          <span>{text.consentPhoto}</span>
        </label>
        <FieldError id={id("consent-photo-error")} message={errors.consentPhoto} />
        <label className={CHOICE}>
          <input type="checkbox" name="consentTerms" required className="mt-1" />
          <span>
            {fillRich(t.termsSentence, {
              price: text.terms,
              terms: (
                <Link href="/terms" target="_blank" rel="noopener" className="underline underline-offset-4 hover:text-secondary">
                  {shared.termsLink}
                </Link>
              ),
            })}
          </span>
        </label>
        {/* The Terms page is in English only: a form in another language says so here. */}
        {shownWording.locale !== "en" ? (
          <p className="font-body-md text-body-md text-on-surface-variant">{shared.termsLanguageNote}</p>
        ) : null}
        <FieldError id={id("consent-terms-error")} message={errors.consentTerms} />

        <Button type="submit" size="lg" className="w-full" disabled={pending || uploading}>
          {pending ? <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
          {pending ? t.sending : t.submit}
        </Button>
      </Card>
    </form>
  );
}
