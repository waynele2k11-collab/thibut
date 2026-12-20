"use client";

// The artist's own profile form in the studio. What is sent is not public: it is stored as
// a change waiting for the administrator. The address of the artist's page is not a field.
import { useActionState, useId } from "react";
import { fill, type Dictionary } from "@/i18n/dictionaries";
import {
  ARTIST_BIO_MAX,
  ARTIST_LINKS_MAX,
  ARTIST_LINK_LABEL_MAX,
  ARTIST_NAME_MAX,
  ARTIST_PLACE_MAX,
  ARTIST_URL_MAX,
} from "@/lib/artists/artist";
import { INITIAL_PROFILE_STATE, type StudioProfileState } from "@/lib/artists/studioForms";

const LABEL = "block font-label-caps text-label-caps uppercase text-on-surface-variant";
const HINT = "font-body-md text-body-md text-on-surface-variant";
const FIELD =
  "w-full rounded border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 font-body-md text-body-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";
const CHOICE = "flex items-start gap-3 font-body-md text-body-md text-on-surface min-h-11 py-2 cursor-pointer";
const BUTTON =
  "inline-flex items-center justify-center min-h-11 bg-primary text-on-primary px-6 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";

export interface StudioListChoice {
  id: string;
  name: string;
}

export default function StudioProfileForm({
  action,
  t,
  start,
  styles,
  specialties,
}: {
  action: (state: StudioProfileState, formData: FormData) => Promise<StudioProfileState>;
  t: Dictionary["studio"];
  /** What the form starts from: the waiting change set when there is one, else the profile. */
  start: Record<string, string>;
  styles: StudioListChoice[];
  specialties: StudioListChoice[];
}) {
  const id = useId();
  const [state, formAction, pending] = useActionState(action, INITIAL_PROFILE_STATE);
  // After a refusal the form shows what was typed; otherwise what it started from.
  const values = state.values ?? start;
  const text = (name: string) => values[name] ?? "";
  const ticked = (name: string) => values[name] === "on";
  // A new set of values draws the fields again from them.
  const round = state.values ? JSON.stringify(state.values).length : 0;

  return (
    <form action={formAction} key={round} className="space-y-6">
      {state.error && (
        <p role="alert" className="p-3.5 rounded border border-error/30 bg-error-container font-body-md text-body-md text-on-error-container">
          {state.error}
        </p>
      )}
      {state.sent && (
        <p role="status" className="p-3.5 rounded border border-primary bg-surface-container-lowest font-body-md text-body-md text-on-background">
          {t.sent}
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label htmlFor={`${id}-name`} className={LABEL}>
            {t.nameLabel}
          </label>
          <input id={`${id}-name`} name="displayName" required maxLength={ARTIST_NAME_MAX} defaultValue={text("displayName")} className={FIELD} />
        </div>
        <div className="space-y-2">
          <label htmlFor={`${id}-name-vi`} className={LABEL}>
            {t.nameViLabel}
          </label>
          <input id={`${id}-name-vi`} name="displayNameVi" lang="vi" maxLength={ARTIST_NAME_MAX} defaultValue={text("displayNameVi")} className={FIELD} />
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-bio`} className={LABEL}>
          {t.bioLabel}
        </label>
        <textarea id={`${id}-bio`} name="bio" lang="en" rows={5} maxLength={ARTIST_BIO_MAX} defaultValue={text("bio")} className={FIELD} />
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-bio-vi`} className={LABEL}>
          {t.bioViLabel}
        </label>
        <textarea
          id={`${id}-bio-vi`}
          name="bioVi"
          lang="vi"
          rows={5}
          maxLength={ARTIST_BIO_MAX}
          defaultValue={text("bioVi")}
          aria-describedby={`${id}-bio-help`}
          className={FIELD}
        />
        <p id={`${id}-bio-help`} className={HINT}>
          {t.bioHelp}
        </p>
      </div>
      <fieldset className="space-y-1">
        <legend className={LABEL}>{t.stylesLegend}</legend>
        <div className="flex flex-wrap gap-x-6">
          {styles.map((value) => (
            <label key={value.id} className={CHOICE}>
              <input type="checkbox" name={`style_${value.id}`} defaultChecked={ticked(`style_${value.id}`)} className="mt-1" />
              {value.name}
            </label>
          ))}
        </div>
      </fieldset>
      {specialties.length > 0 && (
        <fieldset className="space-y-1">
          <legend className={LABEL}>{t.specialtiesLegend}</legend>
          <div className="flex flex-wrap gap-x-6">
            {specialties.map((value) => (
              <label key={value.id} className={CHOICE}>
                <input type="checkbox" name={`specialty_${value.id}`} defaultChecked={ticked(`specialty_${value.id}`)} className="mt-1" />
                {value.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label htmlFor={`${id}-city`} className={LABEL}>
            {t.cityLabel}
          </label>
          <input id={`${id}-city`} name="city" maxLength={ARTIST_PLACE_MAX} defaultValue={text("city")} className={FIELD} />
        </div>
        <div className="space-y-2">
          <label htmlFor={`${id}-country`} className={LABEL}>
            {t.countryLabel}
          </label>
          <input id={`${id}-country`} name="country" maxLength={ARTIST_PLACE_MAX} defaultValue={text("country")} className={FIELD} />
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-website`} className={LABEL}>
          {t.websiteLabel}
        </label>
        <input
          id={`${id}-website`}
          name="websiteUrl"
          type="url"
          inputMode="url"
          placeholder="https://"
          maxLength={ARTIST_URL_MAX}
          defaultValue={text("websiteUrl")}
          aria-describedby={`${id}-website-help`}
          className={FIELD}
        />
        <p id={`${id}-website-help`} className={HINT}>
          {t.websiteHelp}
        </p>
      </div>
      <fieldset className="space-y-3">
        <legend className={LABEL}>{t.linksLegend}</legend>
        {Array.from({ length: ARTIST_LINKS_MAX }, (_, index) => index + 1).map((number) => (
          <div key={number} className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              name={`linkLabel${number}`}
              aria-label={fill(t.linkNameLabel, { number })}
              maxLength={ARTIST_LINK_LABEL_MAX}
              defaultValue={text(`linkLabel${number}`)}
              className={FIELD}
            />
            <input
              name={`linkUrl${number}`}
              type="url"
              inputMode="url"
              placeholder="https://"
              aria-label={fill(t.linkUrlLabel, { number })}
              maxLength={ARTIST_URL_MAX}
              defaultValue={text(`linkUrl${number}`)}
              className={`${FIELD} md:col-span-2`}
            />
          </div>
        ))}
      </fieldset>
      <button type="submit" disabled={pending} className={BUTTON}>
        {t.send}
      </button>
    </form>
  );
}
