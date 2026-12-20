"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { actionLocale } from "@/i18n/actionLocale";
import { getDictionary } from "@/i18n/dictionaries";
import { sectionLocale } from "@/i18n/release";
import {
  INITIAL_APPLICATION_FORM_STATE,
  echoApplicationValues,
  readApplicationForm,
  type ApplicationErrors,
  type ApplicationFormState,
} from "@/lib/artists/application";
import { applicationConsentSentences, applicationConsentVersion } from "@/lib/artists/applicationConsent";
import { applicationNotifier } from "@/lib/artists/applicationEmails";
import { prismaApplicationStore } from "@/lib/artists/applicationStore";
import { applicationsAccepted } from "@/lib/artists/applicationSwitchRuntime";
import { submitArtistApplication } from "@/lib/artists/applicationSubmit";
import type { ArtLists } from "@/lib/artists/artLists";
import { loadArtListsStrict } from "@/lib/artists/artListStore";
import { decideConsent, readShownWording, reloadAndSendMessage } from "@/lib/custom-orders/consent-text";
import { receivedAddress } from "@/lib/custom-orders/form-state";
import { honeypotTripped } from "@/lib/custom-orders/request-form";
import { clientHashFor, uploadTicketKey } from "@/lib/custom-orders/runtime";
import { RateLimitError, enforceDistributedRateLimit, getClientIpFromHeaders } from "@/lib/security/rate-limit";
import { ARTISTS_APPLY_RECEIVED_PATH } from "@/lib/shop-paths";

const HOUR_MS = 60 * 60_000;

/**
 * The public artist application form (/artists/apply; stage A1 of the artist area,
 * docs/PHASE2_PLAN.md). Anyone may call this, so everything is checked here on the server:
 * the fields, the styles against the lists as they are now, the upload tickets, the three
 * confirmations and the wording they were shown in. It uses the custom request form's own
 * protections (the honeypot, the rate limits, the sealed upload tickets, the consent wording
 * version) and adds none of its own.
 *
 * An application is not an account: it is stored privately for the administrator and
 * answered by email. Nothing the applicant typed is written to the log, and nothing is sent
 * to an AI service.
 */
export async function submitArtistApplicationAction(
  _previous: ApplicationFormState,
  formData: FormData
): Promise<ApplicationFormState> {
  const raw = readApplicationForm(formData);
  const refuse = (formError: string, errors: ApplicationErrors = {}): ApplicationFormState => ({
    ...INITIAL_APPLICATION_FORM_STATE,
    formError,
    errors,
    values: echoApplicationValues(formData),
    ticked: { styleIds: raw.styleIds, specialtyIds: raw.specialtyIds },
  });

  // The language of the address the form was sent from (the proxy's mark on this POST), and
  // the language the server draws that address in now.
  const siteLocale = await actionLocale();
  const locale = sectionLocale("shopping", siteLocale);
  const t = getDictionary(locale).artistApply;
  // The "received" page in the visitor's language: a form sent from /vi stays under /vi.
  const received = receivedAddress(ARTISTS_APPLY_RECEIVED_PATH, siteLocale);

  const clientIp = getClientIpFromHeaders(await headers());
  try {
    // A loose limit on every try, so a script cannot hammer the validation.
    await enforceDistributedRateLimit({
      bucket: "artist-application-try-ip",
      key: clientIp,
      limit: 20,
      windowMs: HOUR_MS,
    });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) return refuse(t.errTooMany);
    throw error;
  }

  // A filled honeypot means a script: answer as if it worked and store nothing.
  if (honeypotTripped(formData)) {
    redirect(received);
  }

  // The administrator's switch (Admin, Artists, Applications; migration 0024). Off: nothing
  // is read further and nothing is stored, whatever page the form was sent from.
  if (!(await applicationsAccepted())) return refuse(t.closed);

  // Which wording was this applicant shown? The form says (two hidden fields the server wrote
  // when it drew the page) and the server checks it against what it would draw now. On any
  // disagreement nothing is stored and the applicant is asked to reload: the record of what
  // was agreed to is never a guess.
  const consent = decideConsent({ ...readShownWording(formData), serverLocale: locale }, applicationConsentVersion);
  if (!consent.ok || consent.basis !== "form") return refuse(reloadAndSendMessage(siteLocale));

  // The styles and specialties an application may name are the visible values in admin right
  // now. Without the lists (migration 0023 not applied) applications are not open.
  let lists: ArtLists | null;
  try {
    lists = await loadArtListsStrict();
  } catch {
    return refuse(t.errNotSaved);
  }
  if (!lists || lists.styles.length === 0) return refuse(t.closed);

  // The strict caps (per address, per email, per day) are counted in the database by the use
  // case, after the whole form has passed validation, and count only applications that were
  // really stored. Without a server secret no address can be told apart, so in production the
  // form is closed instead of running without that cap.
  const clientHash = clientHashFor(clientIp);
  if (!clientHash && process.env.NODE_ENV === "production") return refuse(t.errRefused);

  let result: Awaited<ReturnType<typeof submitArtistApplication>>;
  try {
    result = await submitArtistApplication(
      {
        store: prismaApplicationStore,
        notifier: applicationNotifier,
        now: () => new Date(),
        ticketKey: uploadTicketKey(),
        lists,
      },
      raw,
      {
        clientHash,
        consent: {
          locale: consent.locale,
          version: consent.version,
          // The sentences themselves, as they are in the code for that language and version.
          sentences: applicationConsentSentences(consent.locale),
        },
      },
      t
    );
  } catch (error: unknown) {
    console.error("[ArtistApplication] Submission failed:", error instanceof Error ? error.name : "UnknownError");
    return refuse(t.errNotSaved);
  }
  if (!result.ok) return refuse(result.formError, result.errors);
  redirect(received);
}
