import "server-only";
/**
 * Emails about an artist's application, in the style of the custom order emails
 * (src/lib/custom-orders/emails.ts) and through the same mail service.
 *
 * Without RESEND_API_KEY nothing is sent and the application is stored all the same: each
 * email is recorded as skipped in one fixed sentence. The applicant is written to in the
 * language of the wording they ticked; the founder's notice is English and carries no detail
 * of the applicant (it says only that an application arrived). Nothing the applicant typed
 * is put into a subject or a log. No email here carries a link.
 *
 * The "received" email goes to an address nobody has checked yet (whoever filled in the form
 * typed it), so it carries NOTHING the sender typed, not even their name: it could otherwise
 * deliver a stranger's words from Thi Bút's own address (review of stage A1, M1). The
 * "approved" and "declined" emails are sent by the administrator after reading the
 * application, and greet the applicant by name.
 */
import { Resend } from "resend";
import { fill, getDictionary } from "@/i18n/dictionaries";
import { escapeXml } from "@/lib/security/xml";
import { isApplicationEmail } from "./application";
import type { ApplicationLocale } from "./applicationConsent";
import type { ApplicationNotifierPort } from "./applicationSubmit";

const FROM = "Thi Bút <hello@thibut.com>";
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/;

export type ApplicantEmailKind = "received" | "declined" | "approved";

export const FOUNDER_APPLICATION_SUBJECT = "A new artist application arrived";

/** True when the mail key is set: an applicant can be written to. */
export function applicationEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

/** The founder's address for notices: the one the custom orders already use. */
function founderAddress(): string | null {
  const address = process.env.CUSTOM_ORDERS_NOTIFY_EMAIL?.trim() ?? "";
  return address.length <= 254 && EMAIL.test(address) ? address : null;
}

interface EmailParts {
  subject: string;
  heading: string;
  greeting: string;
  body: string;
  noteIntro: string | null;
  note: string | null;
  signature: string;
}

/** One email's sentences in one language. Nothing here is escaped yet. */
export function applicantEmailParts(
  kind: ApplicantEmailKind,
  locale: ApplicationLocale,
  name: string | null,
  note: string | null = null
): EmailParts {
  const t = getDictionary(locale).artistEmails;
  const typed = note?.trim() ?? "";
  const words = {
    received: { subject: t.receivedSubject, heading: t.receivedHeading, body: t.receivedBody },
    declined: { subject: t.declinedSubject, heading: t.declinedHeading, body: t.declinedBody },
    approved: { subject: t.approvedSubject, heading: t.approvedHeading, body: t.approvedBody },
  }[kind];
  return {
    subject: words.subject,
    heading: words.heading,
    // Never the typed name in the "received" email: its address is unchecked (see above).
    greeting: kind !== "received" && name ? fill(t.greetingNamed, { name }) : t.greeting,
    body: words.body,
    noteIntro: kind === "declined" && typed ? t.declinedNoteIntro : null,
    note: kind === "declined" && typed ? typed : null,
    // The shop's name, never translated.
    signature: "Thi Bút",
  };
}

/** The applicant's email as HTML. Every value is escaped. */
export function applicantEmailHtml(parts: EmailParts, locale: ApplicationLocale): string {
  const note =
    parts.note && parts.noteIntro
      ? `<p>${escapeXml(parts.noteIntro)}</p><p style="white-space: pre-line;">${escapeXml(parts.note)}</p>`
      : "";
  return `
      <div lang="${locale}" style="font-family: sans-serif; padding: 20px;">
        <h2>${escapeXml(parts.heading)}</h2>
        <p>${escapeXml(parts.greeting)}</p>
        <p>${escapeXml(parts.body)}</p>
        ${note}
        <p>${escapeXml(parts.signature)}</p>
      </div>
    `;
}

/** The same email as plain text. */
export function applicantEmailPlain(parts: EmailParts): string {
  return [
    parts.heading,
    "",
    parts.greeting,
    "",
    parts.body,
    ...(parts.note && parts.noteIntro ? ["", parts.noteIntro, parts.note] : []),
    "",
    parts.signature,
  ].join("\n");
}

async function sendApplicant(
  kind: ApplicantEmailKind,
  notice: { email: string; name: string | null; locale: ApplicationLocale; note?: string | null }
): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    console.info(`[Artists] Email not configured; the applicant's "${kind}" email was skipped`);
    return false;
  }
  if (!isApplicationEmail(notice.email)) return false;
  try {
    const locale: ApplicationLocale = notice.locale === "vi" ? "vi" : "en";
    const parts = applicantEmailParts(kind, locale, notice.name, notice.note ?? null);
    const resend = new Resend(apiKey);
    const result = await resend.emails.send({
      from: FROM,
      to: notice.email,
      subject: parts.subject,
      html: applicantEmailHtml(parts, locale),
      text: applicantEmailPlain(parts),
    });
    if (result.error) {
      console.error(`[Artists] The applicant's "${kind}" email was refused`);
      return false;
    }
    return true;
  } catch (error: unknown) {
    console.error(`[Artists] The applicant's "${kind}" email failed:`, error instanceof Error ? error.name : "UnknownError");
    return false;
  }
}

async function sendFounder(): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const to = founderAddress();
  if (!apiKey || !to) {
    console.info("[Artists] Founder notice of a new application skipped");
    return false;
  }
  try {
    const resend = new Resend(apiKey);
    const result = await resend.emails.send({
      from: FROM,
      to,
      subject: FOUNDER_APPLICATION_SUBJECT,
      // No detail of the applicant and no link travel by email to the founder.
      html: `
      <div style="font-family: sans-serif; padding: 20px;">
        <h2>${escapeXml(FOUNDER_APPLICATION_SUBJECT)}</h2>
        <p>Sign in to the admin and open Artists, Applications to read it.</p>
      </div>
    `,
    });
    return !result.error;
  } catch (error: unknown) {
    console.error("[Artists] Founder notice failed:", error instanceof Error ? error.name : "UnknownError");
    return false;
  }
}

/** The form's notifier: the applicant's confirmation and the founder's notice. Never throws. */
export const applicationNotifier: ApplicationNotifierPort = {
  async received(notice) {
    const emailedApplicant = await sendApplicant("received", { email: notice.email, name: null, locale: notice.locale });
    await sendFounder();
    return { emailedApplicant };
  },
};

/** Tells an applicant, politely and in their language, that the application was declined. Never throws. */
export function sendApplicationDeclined(notice: {
  email: string;
  name: string | null;
  locale: ApplicationLocale;
  note: string | null;
}): Promise<boolean> {
  return sendApplicant("declined", notice);
}

/**
 * Tells an applicant, in their language, that the application was accepted: Thi Bút will be
 * in touch about the next steps and how to sign in, and nothing is published yet. No promise
 * about sales or dates. Never throws.
 */
export function sendApplicationApproved(notice: {
  email: string;
  name: string | null;
  locale: ApplicationLocale;
}): Promise<boolean> {
  return sendApplicant("approved", notice);
}
