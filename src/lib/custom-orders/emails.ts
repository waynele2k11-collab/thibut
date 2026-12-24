import "server-only";
/**
 * Custom order emails (docs/CUSTOM_ORDER_PLAN.md, section 9), in the style of src/lib/email.ts.
 *
 * Without RESEND_API_KEY nothing is sent: each email is recorded as skipped in one fixed
 * sentence that carries the request number only. The private link token goes into the
 * customer's email and nowhere else: never into a log line, never to the founder.
 * Nothing a customer typed is put into an email subject or a log.
 *
 * Language (docs/LANGUAGE_VERSIONS_PLAN.md, Batch B): an email to the customer is written in
 * the language their request was sent in, once the "request" section is released; until then
 * every email is English, as before. The link is always the one private address. Emails to
 * the founder are always English.
 */
import { Resend } from "resend";
import { fill, getDictionary } from "@/i18n/dictionaries";
import { isReleased } from "@/i18n/release";
import { escapeXml } from "@/lib/security/xml";
import { PERSONALIZED_EMAIL_TEXT } from "./customer-text";
import { customerText, type SiteLocale } from "./customer-words";
import type { CustomOrderNotifier } from "./ports";
import { REQUEST_NUMBER_PATTERN, customerLinkPath, isWellFormedLinkToken } from "./token";
import type { CustomerEmailKind, FounderEmailKind, WorkflowNotifier } from "./workflow-ports";

const FROM = "Thi Bút <hello@thibut.com>";
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/;

/**
 * The site's own address for links in emails, or null. In production it must be configured
 * and must be https: an email is never sent carrying a link to "localhost".
 */
export function emailLinkBase(
  appUrl: string | undefined = process.env.NEXT_PUBLIC_APP_URL,
  production: boolean = process.env.NODE_ENV === "production"
): string | null {
  const raw = appUrl?.trim() ?? "";
  if (!raw) return production ? null : "http://localhost:3000";
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (production && (parsed.protocol !== "https:" || parsed.hostname === "localhost")) return null;
  return parsed.origin;
}

/** True when a customer email with a private link can be sent: the mail key AND the site address. */
export function customOrderEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim()) && emailLinkBase() !== null;
}

/** Why no email can go out, for the admin's notice. Null when email is ready. */
export function customOrderEmailProblem(): string | null {
  if (!process.env.RESEND_API_KEY?.trim()) return "Email is not set up (no mail key).";
  if (emailLinkBase() === null) {
    return "Email is switched off because the site address (NEXT_PUBLIC_APP_URL) is not set to an https address.";
  }
  return null;
}

/** The founder's address for custom order notices, when one is set and looks like an address. */
function founderAddress(): string | null {
  const address = process.env.CUSTOM_ORDERS_NOTIFY_EMAIL?.trim() ?? "";
  return address.length <= 254 && EMAIL.test(address) ? address : null;
}

/**
 * The English wording of each email. The custom kinds are the English dictionary's
 * (src/i18n/en.ts, requestEmails), so each sentence is written once beside its Vietnamese;
 * the Personalized kinds live with every other Personalized sentence (customer-text.ts).
 */
const ENGLISH_EMAILS = getDictionary("en").requestEmails;
export const CUSTOMER_EMAIL_TEXT: Record<
  CustomerEmailKind,
  { subject: string; heading: string; body: string; button: string }
> = {
  REQUEST_RECEIVED: ENGLISH_EMAILS.REQUEST_RECEIVED,
  QUOTE_READY: ENGLISH_EMAILS.QUOTE_READY,
  DESIGN_READY: ENGLISH_EMAILS.DESIGN_READY,
  CHANGE_RECEIVED: ENGLISH_EMAILS.CHANGE_RECEIVED,
  PERSONALIZED_RECEIVED: PERSONALIZED_EMAIL_TEXT.PERSONALIZED_RECEIVED,
  PHOTO_SWAP_RECEIVED: PERSONALIZED_EMAIL_TEXT.PHOTO_SWAP_RECEIVED,
  PERSONALIZED_UNPAID_REMINDER: PERSONALIZED_EMAIL_TEXT.PERSONALIZED_UNPAID_REMINDER,
  UNPAID_REMINDER: ENGLISH_EMAILS.UNPAID_REMINDER,
};

export const FOUNDER_EMAIL_TEXT: Record<FounderEmailKind | "NEW_REQUEST", string> = {
  PHOTO_SWAP_REQUESTED: "A customer sent a different photo",
  NEW_REQUEST: "A new custom request arrived",
  CHANGE_REQUESTED: "A customer asked for a change",
  DESIGN_APPROVED: "A customer approved their design",
  QUOTE_ACCEPTED: "A customer accepted their quote",
  BALANCE_PAID: "A customer paid their final balance and placed an order",
  LATE_PAYMENT_REVIEW: "A late or unprogressed custom payment needs review",
};

/** Emails about a Personalized order: it has a fixed price and a preview, not a quote. */
const PERSONALIZED_EMAIL_KINDS: readonly CustomerEmailKind[] = [
  "PERSONALIZED_RECEIVED",
  "PHOTO_SWAP_RECEIVED",
  "PERSONALIZED_UNPAID_REMINDER",
];

type EmailWords = { subject: string; heading: string; body: string; button: string };

/**
 * One email's sentences in one language. English is CUSTOMER_EMAIL_TEXT above, unchanged.
 * Vietnamese: the custom kinds from the dictionary (src/i18n/vi.ts, requestEmails), the
 * Personalized kinds from customer-text.vi.ts, where their English also lives.
 */
export function customerEmailWords(kind: CustomerEmailKind, locale: SiteLocale = "en"): EmailWords {
  if (locale === "en") return CUSTOMER_EMAIL_TEXT[kind];
  const personalized = customerText(locale).PERSONALIZED_EMAIL_TEXT;
  if (kind === "PERSONALIZED_RECEIVED" || kind === "PHOTO_SWAP_RECEIVED" || kind === "PERSONALIZED_UNPAID_REMINDER") {
    return personalized[kind];
  }
  return getDictionary(locale).requestEmails[kind];
}

/** The parts every customer email shares, in one language. Nothing here is escaped yet. */
function emailParts(kind: CustomerEmailKind, requestNumber: string, customerName: string | null, locale: SiteLocale) {
  const words = customerEmailWords(kind, locale);
  const t = getDictionary(locale).requestEmails;
  const text = customerText(locale);
  return {
    words,
    greeting: customerName ? fill(t.greetingNamed, { name: customerName }) : t.greeting,
    note: PERSONALIZED_EMAIL_KINDS.includes(kind)
      ? text.PERSONALIZED_EMAIL_PRIVATE_LINK_NOTE
      : text.EMAIL_PRIVATE_LINK_NOTE,
    reference: fill(t.reference, { number: requestNumber }),
  };
}

/** The customer's email as HTML. Every value is escaped; the link is built here, not passed in. */
export function customerEmailHtml(
  kind: CustomerEmailKind,
  requestNumber: string,
  customerName: string | null,
  link: string,
  locale: SiteLocale = "en"
): string {
  const { words, greeting, note, reference } = emailParts(kind, requestNumber, customerName, locale);
  return `
      <div lang="${locale}" style="font-family: sans-serif; padding: 20px;">
        <h2>${escapeXml(words.heading)}</h2>
        <p>${escapeXml(greeting)}</p>
        <p>${escapeXml(words.body)}</p>
        <a href="${escapeXml(link)}" style="display: inline-block; padding: 10px 20px; background-color: #111; color: #fff; text-decoration: none; border-radius: 5px;">${escapeXml(words.button)}</a>
        <p>${escapeXml(note)}</p>
        <p>${escapeXml(reference)}</p>
        <p>Thi Bút</p>
      </div>
    `;
}

/** The same email as plain text, for mail programs that do not show HTML. */
export function customerEmailPlain(
  kind: CustomerEmailKind,
  requestNumber: string,
  customerName: string | null,
  link: string,
  locale: SiteLocale = "en"
): string {
  const { words, greeting, note, reference } = emailParts(kind, requestNumber, customerName, locale);
  return [words.heading, "", greeting, "", words.body, "", `${words.button}: ${link}`, "", note, "", reference, "", "Thi Bút"].join("\n");
}

/**
 * The language of an email: the request's site language once the "request" section is
 * released, English until then. The language comes with the notice when the sender knows it
 * (a form just sent); otherwise it is looked up by the request number. Never throws.
 */
export async function emailLocale(
  notice: { requestNumber: string; siteLocale?: SiteLocale },
  // The two below are replaceable so a test can run the released path while it is held.
  released: boolean = isReleased("request"),
  lookUp: (requestNumber: string) => Promise<SiteLocale> = storedLocaleByNumber
): Promise<SiteLocale> {
  if (!released) return "en";
  if (notice.siteLocale) return notice.siteLocale === "vi" ? "vi" : "en";
  try {
    return (await lookUp(notice.requestNumber)) === "vi" ? "vi" : "en";
  } catch {
    return "en";
  }
}

async function storedLocaleByNumber(requestNumber: string): Promise<SiteLocale> {
  // Loaded only here, so this module does not pull the database client in for callers
  // (and tests) that only build an email's text.
  const { loadRequestSiteLocaleByNumber } = await import("./request-locale-store");
  return loadRequestSiteLocaleByNumber(requestNumber);
}

async function sendCustomer(
  kind: CustomerEmailKind,
  notice: { requestNumber: string; email: string; customerName: string | null; token: string; siteLocale?: SiteLocale }
): Promise<boolean> {
  // Only a well-formed request number is ever written to the log.
  const reference = REQUEST_NUMBER_PATTERN.test(notice.requestNumber) ? notice.requestNumber : "(unknown)";
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    console.info(`[CustomOrders] Email not configured; customer email skipped for request ${reference}`);
    return false;
  }
  const base = emailLinkBase();
  if (!base) {
    console.info(`[CustomOrders] Site address not configured; customer email skipped for request ${reference}`);
    return false;
  }
  if (!isWellFormedLinkToken(notice.token) || !EMAIL.test(notice.email)) return false;
  try {
    const locale = await emailLocale(notice);
    // One private address in both languages; the page itself turns to the request's language.
    const link = `${base}${customerLinkPath(notice.token)}`;
    const resend = new Resend(apiKey);
    const result = await resend.emails.send({
      from: FROM,
      to: notice.email,
      subject: customerEmailWords(kind, locale).subject,
      html: customerEmailHtml(kind, notice.requestNumber, notice.customerName, link, locale),
      text: customerEmailPlain(kind, notice.requestNumber, notice.customerName, link, locale),
    });
    if (result.error) {
      console.error(`[CustomOrders] Customer email was refused for request ${reference}`);
      return false;
    }
    return true;
  } catch (error: unknown) {
    console.error(
      `[CustomOrders] Customer email failed for request ${reference}:`,
      error instanceof Error ? error.name : "UnknownError"
    );
    return false;
  }
}

async function sendFounder(kind: FounderEmailKind | "NEW_REQUEST", requestNumber: string): Promise<boolean> {
  const reference = REQUEST_NUMBER_PATTERN.test(requestNumber) ? requestNumber : "(unknown)";
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const to = founderAddress();
  if (!apiKey || !to) {
    console.info(`[CustomOrders] Founder notice skipped for request ${reference}`);
    return false;
  }
  try {
    const resend = new Resend(apiKey);
    const result = await resend.emails.send({
      from: FROM,
      to,
      subject: `${FOUNDER_EMAIL_TEXT[kind]}: ${reference}`,
      // The request number only: no customer details and no link travel by email to the founder.
      html: `
      <div style="font-family: sans-serif; padding: 20px;">
        <h2>${escapeXml(FOUNDER_EMAIL_TEXT[kind])}</h2>
        <p>Request ${escapeXml(reference)}. Sign in to the admin and open Custom Orders to see it.</p>
      </div>
    `,
    });
    return !result.error;
  } catch (error: unknown) {
    console.error(
      `[CustomOrders] Founder notice failed for request ${reference}:`,
      error instanceof Error ? error.name : "UnknownError"
    );
    return false;
  }
}

/** One notifier for the form (part 1's port) and for everything after it. Never throws. */
export const customOrderNotifier: CustomOrderNotifier & WorkflowNotifier = {
  async requestReceived(notice) {
    // A request held for review carries no token: the customer is written to on release.
    const emailedCustomer =
      notice.token === null
        ? false
        : await sendCustomer(notice.tier === "PERSONALIZED" ? "PERSONALIZED_RECEIVED" : "REQUEST_RECEIVED", {
            ...notice,
            token: notice.token,
          });
    if (notice.notifyFounder) await sendFounder("NEW_REQUEST", notice.requestNumber);
    return { emailedCustomer };
  },
  async customer(kind, notice) {
    return { sent: await sendCustomer(kind, notice) };
  },
  async founder(kind, requestNumber) {
    return { sent: await sendFounder(kind, requestNumber) };
  },
};
