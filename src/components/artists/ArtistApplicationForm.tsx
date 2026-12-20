"use client";

import { useActionState, useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PhotoTicketField } from "@/components/custom/PhotoTicketField";
import { fill, type Dictionary } from "@/i18n/dictionaries";
import {
  APPLICATION_BIO_MAX,
  APPLICATION_EMAIL_MAX,
  APPLICATION_LINKS_MAX,
  APPLICATION_MAX_SAMPLES,
  INITIAL_APPLICATION_FORM_STATE,
  type ApplicationEchoed,
  type ApplicationFormState,
} from "@/lib/artists/application";
import { ARTIST_NAME_MAX, ARTIST_PLACE_MAX, ARTIST_URL_MAX } from "@/lib/artists/artist";
import { CONSENT_VERSION_FIELD, SHOWN_LOCALE_FIELD } from "@/lib/custom-orders/form-state";
import { HONEYPOT_FIELD } from "@/lib/custom-orders/request-form";

type FormAction = (previous: ApplicationFormState, formData: FormData) => Promise<ApplicationFormState>;

/** A style or a specialty as the form offers it: its id and its name in the page's language. */
export interface ApplicationChoice {
  id: string;
  name: string;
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

/**
 * The artist application form (/artists/apply). Every sentence is passed in from the page,
 * in the page's language. The sample pictures are uploaded one by one, ahead of the form,
 * through the custom request form's own upload service; the form then carries sealed
 * tickets, not files. Everything is checked again on the server.
 */
export default function ArtistApplicationForm({
  action,
  t,
  honeypotLabel,
  styles,
  specialties,
  uploadsAvailable,
  uploadSession,
  shownWording,
}: {
  action: FormAction;
  t: Dictionary["artistApply"];
  honeypotLabel: string;
  styles: ApplicationChoice[];
  specialties: ApplicationChoice[];
  uploadsAvailable: boolean;
  /** Sealed by the server for this showing of the page; sent with each upload and the form. */
  uploadSession: string;
  /**
   * The wording this form shows: its language and its version, as the server drew it. Sent
   * back in two hidden fields so the application records what the applicant actually ticked.
   */
  shownWording: { locale: string; version: string };
}) {
  const [state, formAction, pending] = useActionState(action, INITIAL_APPLICATION_FORM_STATE);
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const errors = state.errors;
  const echoed = (field: ApplicationEchoed) => state.values?.[field] ?? "";
  const wasTicked = (kind: "styleIds" | "specialtyIds", valueId: string) => state.ticked?.[kind].includes(valueId) ?? false;
  const [uploading, setUploading] = useState(false);

  return (
    <form action={formAction} className="space-y-8">
      {state.formError && (
        <div role="alert" className="p-3.5 rounded border border-error/30 bg-error-container font-body-md text-body-md text-on-error-container">
          {state.formError}
        </div>
      )}

      {/* People never see this field. A script that fills it in is ignored. */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor={id("hp")}>{honeypotLabel}</label>
        <input id={id("hp")} name={HONEYPOT_FIELD} type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <input type="hidden" name="uploadSession" value={uploadSession} />
      <input type="hidden" name={SHOWN_LOCALE_FIELD} value={shownWording.locale} />
      <input type="hidden" name={CONSENT_VERSION_FIELD} value={shownWording.version} />

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">{t.sectionAbout}</h2>
        <div className="space-y-2">
          <label htmlFor={id("name")} className={LABEL}>
            {t.name}
          </label>
          <input
            id={id("name")}
            name="name"
            required
            maxLength={ARTIST_NAME_MAX}
            defaultValue={echoed("name")}
            autoComplete="name"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={`${id("name")}-help`}
            className={FIELD}
          />
          <p id={`${id("name")}-help`} className={HINT}>
            {t.nameHelp}
          </p>
          <FieldError id={`${id("name")}-error`} message={errors.name} />
        </div>
        <div className="space-y-2">
          <label htmlFor={id("email")} className={LABEL}>
            {t.email}
          </label>
          <input
            id={id("email")}
            name="email"
            type="email"
            required
            maxLength={APPLICATION_EMAIL_MAX}
            defaultValue={echoed("email")}
            autoComplete="email"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={`${id("email")}-help`}
            className={FIELD}
          />
          <p id={`${id("email")}-help`} className={HINT}>
            {t.emailHelp}
          </p>
          <FieldError id={`${id("email")}-error`} message={errors.email} />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label htmlFor={id("city")} className={LABEL}>
              {t.city}
            </label>
            <input id={id("city")} name="city" maxLength={ARTIST_PLACE_MAX} defaultValue={echoed("city")} className={FIELD} />
          </div>
          <div className="space-y-2">
            <label htmlFor={id("country")} className={LABEL}>
              {t.country}
            </label>
            <input
              id={id("country")}
              name="country"
              maxLength={ARTIST_PLACE_MAX}
              defaultValue={echoed("country")}
              autoComplete="country-name"
              className={FIELD}
            />
          </div>
        </div>
        <FieldError id={`${id("place")}-error`} message={errors.place} />
      </Card>

      <Card className="p-6 md:p-8 space-y-6">
        <h2 className="font-headline-sm text-headline-sm text-primary">{t.sectionWork}</h2>
        <fieldset className="space-y-1">
          <legend className={LABEL}>{t.styles}</legend>
          <div className="flex flex-wrap gap-x-6">
            {styles.map((value) => (
              <label key={value.id} className={CHOICE}>
                <input type="checkbox" name={`style_${value.id}`} defaultChecked={wasTicked("styleIds", value.id)} className="mt-1" />
                <span>{value.name}</span>
              </label>
            ))}
          </div>
          <FieldError id={`${id("styles")}-error`} message={errors.styles} />
        </fieldset>
        {specialties.length > 0 && (
          <fieldset className="space-y-1">
            <legend className={LABEL}>{t.specialties}</legend>
            <div className="flex flex-wrap gap-x-6">
              {specialties.map((value) => (
                <label key={value.id} className={CHOICE}>
                  <input
                    type="checkbox"
                    name={`specialty_${value.id}`}
                    defaultChecked={wasTicked("specialtyIds", value.id)}
                    className="mt-1"
                  />
                  <span>{value.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="space-y-2">
          <label htmlFor={id("bio")} className={LABEL}>
            {t.bio}
          </label>
          <textarea
            id={id("bio")}
            name="bio"
            rows={6}
            required
            maxLength={APPLICATION_BIO_MAX}
            defaultValue={echoed("bio")}
            aria-invalid={errors.bio ? true : undefined}
            aria-describedby={`${id("bio")}-help`}
            className={FIELD}
          />
          <p id={`${id("bio")}-help`} className={HINT}>
            {t.bioHelp}
          </p>
          <FieldError id={`${id("bio")}-error`} message={errors.bio} />
        </div>
        <div className="space-y-2">
          <label htmlFor={id("websiteUrl")} className={LABEL}>
            {t.website}
          </label>
          <input
            id={id("websiteUrl")}
            name="websiteUrl"
            type="url"
            inputMode="url"
            placeholder="https://"
            maxLength={ARTIST_URL_MAX}
            defaultValue={echoed("websiteUrl")}
            aria-invalid={errors.websiteUrl ? true : undefined}
            className={FIELD}
          />
          <FieldError id={`${id("websiteUrl")}-error`} message={errors.websiteUrl} />
        </div>
        <fieldset className="space-y-2">
          <legend className={LABEL}>{t.links}</legend>
          <p className={HINT}>{t.linksHelp}</p>
          {Array.from({ length: APPLICATION_LINKS_MAX }, (_, index) => {
            const field = `link${index + 1}` as ApplicationEchoed;
            return (
              <input
                key={field}
                name={field}
                type="url"
                inputMode="url"
                placeholder="https://"
                aria-label={fill(t.linkLabel, { n: index + 1 })}
                maxLength={ARTIST_URL_MAX}
                defaultValue={echoed(field)}
                aria-invalid={errors.links ? true : undefined}
                className={FIELD}
              />
            );
          })}
          <FieldError id={`${id("links")}-error`} message={errors.links} />
        </fieldset>
        {uploadsAvailable ? (
          <PhotoTicketField
            inputId={id("samples")}
            label={fill(t.samples, { max: APPLICATION_MAX_SAMPLES })}
            help={t.samplesHelp}
            maxPhotos={APPLICATION_MAX_SAMPLES}
            uploadSession={uploadSession}
            disabled={pending}
            errorMessage={errors.samples}
            onBusyChange={setUploading}
          />
        ) : (
          <div className="space-y-1">
            <p className={LABEL}>{fill(t.samples, { max: APPLICATION_MAX_SAMPLES })}</p>
            <p className={HINT}>{t.samplesOff}</p>
            <FieldError id={`${id("samples")}-error`} message={errors.samples} />
          </div>
        )}
      </Card>

      <Card className="p-6 md:p-8 space-y-4">
        <h2 className="font-headline-sm text-headline-sm text-primary">{t.sectionConfirm}</h2>
        {(
          [
            ["consentHand", t.consentHand],
            ["consentRights", t.consentRights],
            ["consentTranslate", t.consentTranslate],
          ] as const
        ).map(([name, sentence]) => (
          <label key={name} className={CHOICE}>
            <input type="checkbox" name={name} required className="mt-1" />
            <span>{sentence}</span>
          </label>
        ))}
        <FieldError id={`${id("consent")}-error`} message={errors.consent} />
        <p data-application-not-account className={HINT}>
          {t.notAccount}
        </p>
      </Card>

      <div className="flex flex-col items-center gap-2">
        <Button type="submit" size="lg" disabled={pending || uploading}>
          {pending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          {pending ? t.sending : t.submit}
        </Button>
        <p aria-live="polite" className={HINT}>
          {uploading ? t.waitForUploads : ""}
        </p>
      </div>
    </form>
  );
}
