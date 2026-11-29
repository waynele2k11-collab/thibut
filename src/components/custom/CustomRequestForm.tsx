"use client";

import { useActionState, useId, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  INITIAL_CUSTOM_REQUEST_FORM_STATE,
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
  MAX_UPLOAD_FILE_BYTES,
  MAX_UPLOAD_FILE_LABEL,
  type UploadPurpose,
} from "@/lib/custom-orders/upload-rules";
import { SIZE_ORIENTATION_NOTE } from "@/lib/catalog/sizeLabel";

type FormAction = (
  previous: CustomRequestFormState,
  formData: FormData
) => Promise<CustomRequestFormState>;

interface DivisionOption {
  slug: string;
  name: string;
  occasions: { slug: string; name: string }[];
}

interface UploadedImage {
  ticket: string;
  label: string;
}

// One image travels per request and a request may carry about 4 MB, less than most phone
// photos. Above this size the browser makes a smaller JPEG first: 3000 px on the long edge is
// enough for the largest piece at print resolution. If that is still too large it tries again
// smaller. The server checks the size and the image itself whatever the browser did.
const SHRINK_ABOVE_BYTES = 3_500_000;
const SHRINK_STEPS: readonly { longEdge: number; quality: number }[] = [
  { longEdge: 3000, quality: 0.9 },
  { longEdge: 3000, quality: 0.8 },
  { longEdge: 2400, quality: 0.8 },
  { longEdge: 1800, quality: 0.75 },
];

async function shrinkIfLarge(file: File): Promise<Blob> {
  const accepted = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
  if (accepted && file.size <= SHRINK_ABOVE_BYTES) return file;
  try {
    const bitmap = await createImageBitmap(file);
    let best: Blob = file;
    for (const step of SHRINK_STEPS) {
      const scale = Math.min(1, step.longEdge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) break;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", step.quality)
      );
      if (!blob) break;
      best = blob;
      if (blob.size <= MAX_UPLOAD_FILE_BYTES) break;
    }
    bitmap.close();
    return best;
  } catch {
    // The browser cannot decode this file: send it as it is and let the server answer.
    return file;
  }
}

async function uploadOne(
  file: File,
  purpose: UploadPurpose,
  session: string
): Promise<UploadedImage | string> {
  const prepared = await shrinkIfLarge(file);
  if (prepared.size > MAX_UPLOAD_FILE_BYTES) {
    return `That image is larger than ${MAX_UPLOAD_FILE_LABEL} and could not be made smaller here. Save a smaller copy and try again.`;
  }
  const body = new FormData();
  body.set("purpose", purpose);
  body.set("session", session);
  body.set("file", prepared, "image");
  try {
    const response = await fetch(UPLOAD_ENDPOINT, { method: "POST", body });
    const payload: unknown = await response.json().catch(() => null);
    const record = (payload ?? {}) as { ticket?: unknown; error?: unknown };
    if (response.ok && typeof record.ticket === "string") {
      return { ticket: record.ticket, label: "" };
    }
    return typeof record.error === "string"
      ? record.error
      : "That image could not be uploaded. Please try again.";
  } catch {
    return "That image could not be uploaded. Check your connection and try again.";
  }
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
  maxReferences,
  uploadsAvailable,
  uploadSession,
  depositSentences,
  noPaymentNote,
  termsEnding,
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
  maxReferences: number;
  uploadsAvailable: boolean;
  /** Sealed by the server for this showing of the form; sent with each upload and the form. */
  uploadSession: string;
  /** The deposit rule, only when deposits are active; all wording comes from customer-text.ts. */
  depositSentences: string[];
  noPaymentNote: string;
  termsEnding: string;
}) {
  const [state, formAction, pending] = useActionState(action, INITIAL_CUSTOM_REQUEST_FORM_STATE);
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const errors = state.fieldErrors;
  const echoed = (field: EchoedField, fallback = "") => state.values?.[field] ?? fallback;

  const [division, setDivision] = useState(echoed("division", divisions[0]?.slug ?? ""));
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
            ? `You can send at most ${MAX_PHOTOS} photos.`
            : `You can attach at most ${maxReferences} references.`
        );
        break;
      }
      const result = await uploadOne(file, purpose, uploadSession);
      if (typeof result === "string") {
        setUploadError(result);
        continue;
      }
      room -= 1;
      if (purpose === "PHOTO") {
        photoCounter.current += 1;
        const label = `Photo ${photoCounter.current}`;
        setPhotos((current) => [...current, { ...result, label }]);
      } else {
        referenceCounter.current += 1;
        const label = `Reference image ${referenceCounter.current}`;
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
        <label htmlFor={id("hp")}>Website</label>
        <input id={id("hp")} name={HONEYPOT_FIELD} type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <input type="hidden" name="uploadSession" value={uploadSession} />
      <input type="hidden" name="occasionsStamp" value={occasionsStamp} />

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">The piece</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label htmlFor={id("division")} className={LABEL}>
              What is it for?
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
              Occasion
            </label>
            <select
              key={division}
              id={id("occasion")}
              name="occasion"
              className={FIELD}
              defaultValue={echoed("occasion", occasions[0]?.slug ?? OTHER_OCCASION)}
              aria-invalid={errors.occasion ? true : undefined}
              aria-describedby={errors.occasion ? id("occasion-error") : undefined}
              required
            >
              {occasions.map((option) => (
                <option key={option.slug} value={option.slug}>
                  {option.name}
                </option>
              ))}
              <option value={OTHER_OCCASION}>Something else</option>
            </select>
            <FieldError id={id("occasion-error")} message={errors.occasion} />
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className={LABEL}>Size</legend>
          <p className={HINT}>{SIZE_ORIENTATION_NOTE}</p>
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
            Other size
          </label>
          <FieldError id={id("size-error")} message={errors.sizeChoice} />
          {sizeChoice === OTHER_SIZE && (
            <div className="space-y-2 pl-7">
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-2">
                  <label htmlFor={id("width")} className={LABEL}>
                    Width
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
                    Height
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
                    Unit
                  </label>
                  <select
                    id={id("unit")}
                    name="otherUnit"
                    className={FIELD}
                    defaultValue={echoed("otherUnit", "in")}
                  >
                    <option value="in">inches</option>
                    <option value="mm">millimetres</option>
                  </select>
                </div>
              </div>
              <p id={id("size-hint")} className={HINT}>
                We make {limitsLabel}. Custom sizes cost more and take longer.
              </p>
              <FieldError id={id("other-size-error")} message={errors.otherWidth ?? errors.otherUnit} />
            </div>
          )}
        </fieldset>

        <fieldset className="space-y-1">
          <legend className={LABEL}>Sides</legend>
          <label className={CHOICE}>
            <input
              type="radio"
              name="sides"
              value="single"
              defaultChecked={echoed("sides", "single") !== "double"}
              className="mt-1"
            />
            Single-sided: one design on the front
          </label>
          <label className={CHOICE}>
            <input
              type="radio"
              name="sides"
              value="double"
              defaultChecked={echoed("sides") === "double"}
              className="mt-1"
            />
            Double-sided: a design on the front and on the back
          </label>
          <FieldError id={id("sides-error")} message={errors.sides} />
        </fieldset>
      </Card>

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">Words</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label htmlFor={id("names")} className={LABEL}>
              Names (optional)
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
              Date to show (optional)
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
          <legend className={LABEL}>Verse or message</legend>
          {[
            { value: "none", label: "No text" },
            { value: "library", label: "Choose from our verse library" },
            { value: "typed", label: "Write my own" },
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
                Verse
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
                Your wording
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
                Line breaks are kept as you type them. Up to {VERSE_MAX} characters.
              </p>
              <FieldError id={id("verse-text-error")} message={errors.verseText} />
            </div>
          )}
        </fieldset>

        <div className="space-y-2">
          <label htmlFor={id("language")} className={LABEL}>
            Language on the piece
          </label>
          <select
            id={id("language")}
            name="language"
            className={FIELD}
            defaultValue={echoed("language", "en")}
          >
            <option value="en">English</option>
            <option value="vi">Vietnamese</option>
            <option value="both">Both</option>
          </select>
          <FieldError id={id("language-error")} message={errors.language} />
        </div>
      </Card>

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">Photos and references</h2>

        {!uploadsAvailable && (
          <p role="status" className="p-3.5 rounded border border-surface-variant bg-surface-container font-body-md text-body-md text-on-surface">
            Photo upload is not available right now. You can still send your request, and we
            will ask for your photos by email.
          </p>
        )}

        <div className="space-y-2">
          <label htmlFor={id("photos")} className={LABEL}>
            Photos to appear in the piece (up to {MAX_PHOTOS})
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
            JPEG, PNG or WebP, up to {MAX_UPLOAD_FILE_LABEL} each. Larger photos are made
            smaller in your browser before they are sent.
          </p>
          <ul className="space-y-2">
            {photos.map((photo) => (
              <li key={photo.ticket} className="flex items-center justify-between gap-3 font-body-md text-body-md text-on-surface">
                <span>{photo.label}: added</span>
                <input type="hidden" name="photoTicket" value={photo.ticket} />
                <button
                  type="button"
                  onClick={() => setPhotos((current) => current.filter((p) => p.ticket !== photo.ticket))}
                  className="inline-flex items-center gap-1 min-h-11 px-2 text-on-surface-variant hover:text-primary"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                  Remove<span className="sr-only"> {photo.label}</span>
                </button>
              </li>
            ))}
          </ul>
          <FieldError id={id("photos-error")} message={errors.photoTickets} />
        </div>

        {maxReferences > 0 && (
          <fieldset className="space-y-3">
            <legend className={LABEL}>References (up to {maxReferences} in total)</legend>
            <p className={HINT}>
              Show us what you like: one of our designs, or an image of your own.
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
                Upload a reference image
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
                We create an original design inspired by your reference. It will not be an
                exact copy.
              </p>
              <ul className="space-y-2">
                {references.map((reference) => (
                  <li key={reference.ticket} className="flex items-center justify-between gap-3 font-body-md text-body-md text-on-surface">
                    <span>{reference.label}: added (inspiration only)</span>
                    <input type="hidden" name="referenceTicket" value={reference.ticket} />
                    <button
                      type="button"
                      onClick={() =>
                        setReferences((current) => current.filter((r) => r.ticket !== reference.ticket))
                      }
                      className="inline-flex items-center gap-1 min-h-11 px-2 text-on-surface-variant hover:text-primary"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                      Remove<span className="sr-only"> {reference.label}</span>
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
              Uploading…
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
            Anything else we should know (optional)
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
          <p className={HINT}>What you want, and what to change in a reference.</p>
          <FieldError id={id("notes-error")} message={errors.notes} />
        </div>
      </Card>

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">About you</h2>
        <div className="space-y-2">
          <label htmlFor={id("customer-name")} className={LABEL}>
            Your name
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
              Email address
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
              Phone (optional)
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
        <h2 className="font-headline-sm text-headline-sm text-primary">Before you send</h2>
        {depositSentences.length > 0 ? (
          <div className="space-y-2">
            <p className={LABEL}>How the deposit works</p>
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
          <span>
            I have the right to use the photos, logos, words and reference images I send.
            Thi Bút may decline a request.
          </span>
        </label>
        <FieldError id={id("consent-rights-error")} message={errors.consentRights} />
        <label className={CHOICE}>
          <input type="checkbox" name="consentPhoto" required className="mt-1" />
          <span>
            Thi Bút may use my photos to design and make this order only. They are not used
            for marketing.
          </span>
        </label>
        <FieldError id={id("consent-photo-error")} message={errors.consentPhoto} />
        <label className={CHOICE}>
          <input type="checkbox" name="consentTerms" required className="mt-1" />
          <span>
            I agree to the{" "}
            <Link
              href="/terms"
              target="_blank"
              rel="noopener"
              className="underline underline-offset-4 hover:text-secondary"
            >
              terms (opens in a new tab)
            </Link>
            {termsEnding}
          </span>
        </label>
        <FieldError id={id("consent-terms-error")} message={errors.consentTerms} />

        <Button type="submit" size="lg" className="w-full" disabled={pending || uploading}>
          {pending ? (
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            "Send my request"
          )}
        </Button>
      </Card>
    </form>
  );
}
