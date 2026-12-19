"use client";

import { useActionState, useId, useRef, useState } from "react";
import Link from "@/i18n/Link";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  INITIAL_CUSTOM_REQUEST_FORM_STATE,
  CONSENT_VERSION_FIELD,
  SHOWN_LOCALE_FIELD,
  UPLOAD_ENDPOINT,
  type CustomRequestFormState,
  type EchoedField,
} from "@/lib/custom-orders/form-state";
import {
  EVENT_DATE_MAX,
  HONEYPOT_FIELD,
  NAMES_FIELD_MAX,
  NAME_MAX,
  NOTES_MAX,
  OTHER_OCCASION,
  OTHER_SIZE,
  VERSE_MAX,
} from "@/lib/custom-orders/request-form";
import {
  MAX_PHOTOS,
  MAX_UPLOAD_FILE_LABEL,
  type UploadPurpose,
} from "@/lib/custom-orders/upload-rules";
import { fill } from "@/i18n/dictionaries";
import { useLocale, useSectionDictionary } from "@/i18n/LocaleProvider";
import { sectionLocale } from "@/i18n/release";
import { fillRich } from "@/i18n/rich";
import { uploadWords } from "@/i18n/uploadText";
import { uploadOne, type UploadedImage } from "./upload-image";

type FormAction = (
  previous: CustomRequestFormState,
  formData: FormData
) => Promise<CustomRequestFormState>;

interface DivisionOption {
  slug: string;
  name: string;
  occasions: { slug: string; name: string }[];
}

const LABEL = "block font-label-caps text-label-caps uppercase text-on-surface-variant";
const HINT = "font-body-md text-body-md text-on-surface-variant";
const FIELD =
  "w-full rounded border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 font-body-md text-body-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary aria-invalid:border-error";
const CHOICE =
  "flex items-start gap-3 font-body-md text-body-md text-on-surface min-h-11 py-2 cursor-pointer";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="font-body-md text-body-md text-error mt-1">
      {message}
    </p>
  );
}

export default function CustomRequestForm({
  action,
  divisions,
  occasionsStamp,
  sizes,
  limitsLabel,
  verses,
  referenceDesigns,
  preselectedDesignSlug,
  startDivisionSlug = null,
  startOccasionSlug = null,
  maxReferences,
  uploadsAvailable,
  uploadSession,
  depositSentences,
  noPaymentNote,
  termsEnding,
  shownWording,
}: {
  /** The server action, passed in by the page. */
  action: FormAction;
  divisions: DivisionOption[];
  /** A fingerprint of the occasions above, so the server can tell when the list changed. */
  occasionsStamp: string;
  sizes: { variantId: string; label: string }[];
  limitsLabel: string;
  verses: { id: string; occasion: string; preview: string }[];
  referenceDesigns: { slug: string; title: string }[];
  preselectedDesignSlug: string | null;
  /**
   * Where the first two fields start when the form was opened from a design's page: that
   * design's collection and occasion (src/lib/custom-orders/request-start.ts). Null for the
   * usual start. Only a start: an answer the server sent back always wins.
   */
  startDivisionSlug?: string | null;
  startOccasionSlug?: string | null;
  maxReferences: number;
  uploadsAvailable: boolean;
  /** Sealed by the server for this showing of the form; sent with each upload and the form. */
  uploadSession: string;
  /** The deposit rule, only when deposits are active; all wording comes from customer-text.ts. */
  depositSentences: string[];
  noPaymentNote: string;
  termsEnding: string;
  /**
   * The wording this form shows: its language and its version, as the server drew it. Sent
   * back in two hidden fields so the request records what the customer actually ticked.
   */
  shownWording: { locale: string; version: string };
}) {
  const [state, formAction, pending] = useActionState(action, INITIAL_CUSTOM_REQUEST_FORM_STATE);
  // The form's own words, in the page's language while the "request" section is released.
  const t = useSectionDictionary("request").requestForm;
  const words = uploadWords(sectionLocale("request", useLocale()));
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const errors = state.fieldErrors;
  const echoed = (field: EchoedField, fallback = "") => state.values?.[field] ?? fallback;

  const [division, setDivision] = useState(echoed("division", startDivisionSlug ?? divisions[0]?.slug ?? ""));
  const [sizeChoice, setSizeChoice] = useState(echoed("sizeChoice", sizes[0]?.variantId ?? OTHER_SIZE));
  const [verseChoice, setVerseChoice] = useState(echoed("verseChoice", "none"));
  const [chosenDesigns, setChosenDesigns] = useState<string[]>(
    preselectedDesignSlug ? [preselectedDesignSlug] : []
  );
  const [photos, setPhotos] = useState<UploadedImage[]>([]);
  const [references, setReferences] = useState<UploadedImage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const photoCounter = useRef(0);
  const referenceCounter = useRef(0);

  const occasions = divisions.find((d) => d.slug === division)?.occasions ?? [];
  const referencesUsed = chosenDesigns.length + references.length;
  const referencesLeft = Math.max(0, maxReferences - referencesUsed);
  const photosLeft = Math.max(0, MAX_PHOTOS - photos.length);

  async function addImages(files: FileList | null, purpose: UploadPurpose) {
    if (!files || files.length === 0) return;
    setUploadError(null);
    setUploading(true);
    let room = purpose === "PHOTO" ? photosLeft : referencesLeft;
    for (const file of Array.from(files)) {
      if (room <= 0) {
        setUploadError(
          purpose === "PHOTO"
            ? fill(t.tooManyPhotos, { max: MAX_PHOTOS })
            : fill(t.tooManyReferences, { max: maxReferences })
        );
        break;
      }
      const result = await uploadOne(file, purpose, uploadSession, UPLOAD_ENDPOINT, words);
      if (typeof result === "string") {
        setUploadError(result);
        continue;
      }
      room -= 1;
      if (purpose === "PHOTO") {
        photoCounter.current += 1;
        const label = fill(t.photoLabel, { n: photoCounter.current });
        setPhotos((current) => [...current, { ...result, label }]);
      } else {
        referenceCounter.current += 1;
        const label = fill(t.referenceLabel, { n: referenceCounter.current });
        setReferences((current) => [...current, { ...result, label }]);
      }
    }
    setUploading(false);
  }

  function toggleDesign(slug: string, checked: boolean) {
    setChosenDesigns((current) =>
      checked ? [...current.filter((s) => s !== slug), slug] : current.filter((s) => s !== slug)
    );
  }

  return (
    <form action={formAction} className="space-y-8">
      {state.formError && (
        <div
          role="alert"
          className="p-3.5 rounded border border-error/30 bg-error-container font-body-md text-body-md text-on-error-container"
        >
          {state.formError}
        </div>
      )}

      {/* People never see this field. A script that fills it in is ignored. */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor={id("hp")}>{t.honeypot}</label>
        <input id={id("hp")} name={HONEYPOT_FIELD} type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <input type="hidden" name="uploadSession" value={uploadSession} />
      <input type="hidden" name={SHOWN_LOCALE_FIELD} value={shownWording.locale} />
      <input type="hidden" name={CONSENT_VERSION_FIELD} value={shownWording.version} />
      <input type="hidden" name="occasionsStamp" value={occasionsStamp} />

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">{t.pieceHeading}</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label htmlFor={id("division")} className={LABEL}>
              {t.division}
            </label>
            <select
              id={id("division")}
              name="division"
              className={FIELD}
              value={division}
              onChange={(event) => setDivision(event.target.value)}
              aria-invalid={errors.division ? true : undefined}
              aria-describedby={errors.division ? id("division-error") : undefined}
              required
            >
              {divisions.map((option) => (
                <option key={option.slug} value={option.slug}>
                  {option.name}
                </option>
              ))}
            </select>
            <FieldError id={id("division-error")} message={errors.division} />
          </div>
          <div className="space-y-2">
            <label htmlFor={id("occasion")} className={LABEL}>
              {t.occasion}
            </label>
            <select
              key={division}
              id={id("occasion")}
              name="occasion"
              className={FIELD}
              defaultValue={echoed(
                "occasion",
                (division === startDivisionSlug ? startOccasionSlug : null) ?? occasions[0]?.slug ?? OTHER_OCCASION
              )}
              aria-invalid={errors.occasion ? true : undefined}
              aria-describedby={errors.occasion ? id("occasion-error") : undefined}
              required
            >
              {occasions.map((option) => (
                <option key={option.slug} value={option.slug}>
                  {option.name}
                </option>
              ))}
              <option value={OTHER_OCCASION}>{t.occasionOther}</option>
            </select>
            <FieldError id={id("occasion-error")} message={errors.occasion} />
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className={LABEL}>{t.size}</legend>
          <p className={HINT}>{t.sizeOrientationNote}</p>
          {sizes.map((size) => (
            <label key={size.variantId} className={CHOICE}>
              <input
                type="radio"
                name="sizeChoice"
                value={size.variantId}
                checked={sizeChoice === size.variantId}
                onChange={() => setSizeChoice(size.variantId)}
                className="mt-1"
              />
              {size.label}
            </label>
          ))}
          <label className={CHOICE}>
            <input
              type="radio"
              name="sizeChoice"
              value={OTHER_SIZE}
              checked={sizeChoice === OTHER_SIZE}
              onChange={() => setSizeChoice(OTHER_SIZE)}
              className="mt-1"
            />
            {t.sizeOther}
          </label>
          <FieldError id={id("size-error")} message={errors.sizeChoice} />
          {sizeChoice === OTHER_SIZE && (
            <div className="space-y-2 pl-7">
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-2">
                  <label htmlFor={id("width")} className={LABEL}>
                    {t.width}
                  </label>
                  <Input
                    id={id("width")}
                    name="otherWidth"
                    inputMode="decimal"
                    maxLength={8}
                    defaultValue={echoed("otherWidth")}
                    aria-invalid={errors.otherWidth ? true : undefined}
                    aria-describedby={id("size-hint")}
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor={id("height")} className={LABEL}>
                    {t.height}
                  </label>
                  <Input
                    id={id("height")}
                    name="otherHeight"
                    inputMode="decimal"
                    maxLength={8}
                    defaultValue={echoed("otherHeight")}
                    aria-invalid={errors.otherWidth ? true : undefined}
                    aria-describedby={id("size-hint")}
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor={id("unit")} className={LABEL}>
                    {t.unit}
                  </label>
                  <select
                    id={id("unit")}
                    name="otherUnit"
                    className={FIELD}
                    defaultValue={echoed("otherUnit", "in")}
                  >
                    <option value="in">{t.inches}</option>
                    <option value="mm">{t.millimetres}</option>
                  </select>
                </div>
              </div>
              <p id={id("size-hint")} className={HINT}>
                {fill(t.sizeLimits, { limits: limitsLabel })}
              </p>
              <FieldError id={id("other-size-error")} message={errors.otherWidth ?? errors.otherUnit} />
            </div>
          )}
        </fieldset>

        <fieldset className="space-y-1">
          <legend className={LABEL}>{t.sides}</legend>
          <label className={CHOICE}>
            <input
              type="radio"
              name="sides"
              value="single"
              defaultChecked={echoed("sides", "single") !== "double"}
              className="mt-1"
            />
            {t.sidesSingle}
          </label>
          <label className={CHOICE}>
            <input
              type="radio"
              name="sides"
              value="double"
              defaultChecked={echoed("sides") === "double"}
              className="mt-1"
            />
            {t.sidesDouble}
          </label>
          <FieldError id={id("sides-error")} message={errors.sides} />
        </fieldset>
      </Card>

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">{t.wordsHeading}</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label htmlFor={id("names")} className={LABEL}>
              {t.names}
            </label>
            <Input
              id={id("names")}
              name="names"
              maxLength={NAMES_FIELD_MAX}
              defaultValue={echoed("names")}
              aria-invalid={errors.names ? true : undefined}
            />
            <FieldError id={id("names-error")} message={errors.names} />
          </div>
          <div className="space-y-2">
            <label htmlFor={id("date")} className={LABEL}>
              {t.date}
            </label>
            <Input
              id={id("date")}
              name="eventDate"
              maxLength={EVENT_DATE_MAX}
              defaultValue={echoed("eventDate")}
              aria-invalid={errors.eventDate ? true : undefined}
            />
            <FieldError id={id("date-error")} message={errors.eventDate} />
          </div>
        </div>

        <fieldset className="space-y-1">
          <legend className={LABEL}>{t.verseLegend}</legend>
          {[
            { value: "none", label: t.verseNone },
            { value: "library", label: t.verseLibrary },
            { value: "typed", label: t.verseTyped },
          ].map((option) => (
            <label key={option.value} className={CHOICE}>
              <input
                type="radio"
                name="verseChoice"
                value={option.value}
                checked={verseChoice === option.value}
                onChange={() => setVerseChoice(option.value)}
                className="mt-1"
              />
              {option.label}
            </label>
          ))}
          {verseChoice === "library" && (
            <div className="space-y-2 pl-7">
              <label htmlFor={id("verse")} className={LABEL}>
                {t.verse}
              </label>
              <select
                id={id("verse")}
                name="verseId"
                className={FIELD}
                defaultValue={echoed("verseId", verses[0]?.id ?? "")}
                aria-invalid={errors.verseId ? true : undefined}
              >
                {verses.map((verse) => (
                  <option key={verse.id} value={verse.id}>
                    {verse.occasion}: {verse.preview}
                  </option>
                ))}
              </select>
              <FieldError id={id("verse-error")} message={errors.verseId} />
            </div>
          )}
          {verseChoice === "typed" && (
            <div className="space-y-2 pl-7">
              <label htmlFor={id("verse-text")} className={LABEL}>
                {t.wording}
              </label>
              <textarea
                id={id("verse-text")}
                name="verseText"
                rows={4}
                maxLength={VERSE_MAX}
                className={FIELD}
                defaultValue={echoed("verseText")}
                aria-invalid={errors.verseText ? true : undefined}
              />
              <p className={HINT}>
                {fill(t.wordingHint, { max: VERSE_MAX })}
              </p>
              <FieldError id={id("verse-text-error")} message={errors.verseText} />
            </div>
          )}
        </fieldset>

        <div className="space-y-2">
          <label htmlFor={id("language")} className={LABEL}>
            {t.language}
          </label>
          <select
            id={id("language")}
            name="language"
            className={FIELD}
            defaultValue={echoed("language", "en")}
          >
            <option value="en">{t.languageEn}</option>
            <option value="vi">{t.languageVi}</option>
            <option value="both">{t.languageBoth}</option>
          </select>
          <FieldError id={id("language-error")} message={errors.language} />
        </div>
      </Card>

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">{t.photosHeading}</h2>

        {!uploadsAvailable && (
          <p role="status" className="p-3.5 rounded border border-surface-variant bg-surface-container font-body-md text-body-md text-on-surface">
            {t.uploadsUnavailable}
          </p>
        )}

        <div className="space-y-2">
          <label htmlFor={id("photos")} className={LABEL}>
            {fill(t.photos, { max: MAX_PHOTOS })}
          </label>
          <input
            id={id("photos")}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            disabled={!uploadsAvailable || uploading || photosLeft === 0}
            onChange={(event) => {
              void addImages(event.target.files, "PHOTO");
              event.target.value = "";
            }}
            className={FIELD}
          />
          <p className={HINT}>
            {fill(t.photosHint, { size: MAX_UPLOAD_FILE_LABEL })}
          </p>
          <ul className="space-y-2">
            {photos.map((photo) => (
              <li key={photo.ticket} className="flex items-center justify-between gap-3 font-body-md text-body-md text-on-surface">
                <span>{fill(t.added, { label: photo.label })}</span>
                <input type="hidden" name="photoTicket" value={photo.ticket} />
                <button
                  type="button"
                  onClick={() => setPhotos((current) => current.filter((p) => p.ticket !== photo.ticket))}
                  className="inline-flex items-center gap-1 min-h-11 px-2 text-on-surface-variant hover:text-primary"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                  {t.remove}
                  <span className="sr-only"> {photo.label}</span>
                </button>
              </li>
            ))}
          </ul>
          <FieldError id={id("photos-error")} message={errors.photoTickets} />
        </div>

        {maxReferences > 0 && (
          <fieldset className="space-y-3">
            <legend className={LABEL}>{fill(t.referencesLegend, { max: maxReferences })}</legend>
            <p className={HINT}>
              {t.referencesHint}
            </p>
            {referenceDesigns.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5">
                {referenceDesigns.map((design) => {
                  const checked = chosenDesigns.includes(design.slug);
                  return (
                    <label key={design.slug} className={CHOICE}>
                      <input
                        type="checkbox"
                        name="referenceDesign"
                        value={design.slug}
                        checked={checked}
                        disabled={!checked && referencesLeft === 0}
                        onChange={(event) => toggleDesign(design.slug, event.target.checked)}
                        className="mt-1"
                      />
                      {design.title}
                    </label>
                  );
                })}
              </div>
            )}
            <div className="space-y-2">
              <label htmlFor={id("reference-upload")} className={LABEL}>
                {t.referenceUpload}
              </label>
              <input
                id={id("reference-upload")}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={!uploadsAvailable || uploading || referencesLeft === 0}
                onChange={(event) => {
                  void addImages(event.target.files, "REFERENCE");
                  event.target.value = "";
                }}
                className={FIELD}
              />
              <p className={HINT}>
                {t.referenceNote}
              </p>
              <ul className="space-y-2">
                {references.map((reference) => (
                  <li key={reference.ticket} className="flex items-center justify-between gap-3 font-body-md text-body-md text-on-surface">
                    <span>{fill(t.addedReference, { label: reference.label })}</span>
                    <input type="hidden" name="referenceTicket" value={reference.ticket} />
                    <button
                      type="button"
                      onClick={() =>
                        setReferences((current) => current.filter((r) => r.ticket !== reference.ticket))
                      }
                      className="inline-flex items-center gap-1 min-h-11 px-2 text-on-surface-variant hover:text-primary"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                      {t.remove}
                      <span className="sr-only"> {reference.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <FieldError
              id={id("references-error")}
              message={errors.references ?? errors.referenceDesigns ?? errors.referenceTickets}
            />
          </fieldset>
        )}

        <div aria-live="polite">
          {uploading && (
            <p className="inline-flex items-center gap-2 font-body-md text-body-md text-on-surface-variant">
              <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              {t.uploading}
            </p>
          )}
          {uploadError && (
            <p role="alert" className="font-body-md text-body-md text-error">
              {uploadError}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <label htmlFor={id("notes")} className={LABEL}>
            {t.notes}
          </label>
          <textarea
            id={id("notes")}
            name="notes"
            rows={4}
            maxLength={NOTES_MAX}
            className={FIELD}
            defaultValue={echoed("notes")}
            aria-invalid={errors.notes ? true : undefined}
          />
          <p className={HINT}>{t.notesHint}</p>
          <FieldError id={id("notes-error")} message={errors.notes} />
        </div>
      </Card>

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">{t.aboutHeading}</h2>
        <div className="space-y-2">
          <label htmlFor={id("customer-name")} className={LABEL}>
            {t.customerName}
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
              {t.email}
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
              {t.phone}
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
        <h2 className="font-headline-sm text-headline-sm text-primary">{t.beforeHeading}</h2>
        {depositSentences.length > 0 ? (
          <div className="space-y-2">
            <p className={LABEL}>{t.depositHeading}</p>
            <ul className="list-disc pl-5 space-y-1 font-body-md text-body-md text-on-surface">
              {depositSentences.map((sentence) => (
                <li key={sentence}>{sentence}</li>
              ))}
            </ul>
            <p className={HINT}>{noPaymentNote}</p>
          </div>
        ) : (
          <p className={HINT}>{noPaymentNote}</p>
        )}

        <label className={CHOICE}>
          <input type="checkbox" name="consentRights" required className="mt-1" />
          <span>{t.consentRights}</span>
        </label>
        <FieldError id={id("consent-rights-error")} message={errors.consentRights} />
        <label className={CHOICE}>
          <input type="checkbox" name="consentPhoto" required className="mt-1" />
          <span>{t.consentPhoto}</span>
        </label>
        <FieldError id={id("consent-photo-error")} message={errors.consentPhoto} />
        <label className={CHOICE}>
          <input type="checkbox" name="consentTerms" required className="mt-1" />
          <span>
            {fillRich(t.termsSentence, {
              terms: (
                <Link
                  href="/terms"
                  target="_blank"
                  rel="noopener"
                  className="underline underline-offset-4 hover:text-secondary"
                >
                  {t.termsLink}
                </Link>
              ),
              ending: termsEnding,
            })}
          </span>
        </label>
        {/* The Terms page is in English only: a form in another language says so here. */}
        {shownWording.locale !== "en" ? (
          <p className="font-body-md text-body-md text-on-surface-variant">{t.termsLanguageNote}</p>
        ) : null}
        <FieldError id={id("consent-terms-error")} message={errors.consentTerms} />

        <Button type="submit" size="lg" className="w-full" disabled={pending || uploading}>
          {pending ? (
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            t.submit
          )}
        </Button>
      </Card>
    </form>
  );
}
