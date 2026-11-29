import "server-only";
/**
 * Custom order emails (docs/CUSTOM_ORDER_PLAN.md, section 9), in the style of src/lib/email.ts.
 *
 * Without RESEND_API_KEY nothing is sent: each email is recorded as skipped in one fixed
 * sentence that carries the request number only. The private link token goes into the
 * customer's email and nowhere else: never into a log line, never to the founder.
 * Nothing a customer typed is put into an email subject or a log.
 */
import { Resend } from "resend";
import { escapeXml } from "@/lib/security/xml";
import {
  EMAIL_PRIVATE_LINK_NOTE,
  PERSONALIZED_EMAIL_PRIVATE_LINK_NOTE,
  PERSONALIZED_EMAIL_TEXT,
} from "./customer-text";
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

export const CUSTOMER_EMAIL_TEXT: Record<
  CustomerEmailKind,
  { subject: string; heading: string; body: string; button: string }
> = {
  REQUEST_RECEIVED: {
    subject: "We received your Thi Bút custom request",
    heading: "Your request is with us",
    body: "We read every request ourselves and reply with a quote. No design work starts, and nothing is charged, before you agree to the quote.",
    button: "Open your request",
  },
  QUOTE_READY: {
    subject: "Your Thi Bút quote is ready",
    heading: "Your quote is ready",
    body: "Open your private page to see the price and what happens next.",
    button: "See your quote",
  },
  DESIGN_READY: {
    subject: "Your Thi Bút design is ready to review",
    heading: "Your design is ready",
    body: "Open your private page to see the design. It is a concept preview, not a photograph of the finished piece. You can approve it or ask for a change.",
    button: "See your design",
  },
  CHANGE_RECEIVED: {
    subject: "We received your change request",
    heading: "Change request received",
    body: "We are working on your design again and will write when the new version is ready.",
    button: "Open your request",
  },
  // Personalized: the sentences live with every other customer sentence (customer-text.ts).
  PERSONALIZED_RECEIVED: PERSONALIZED_EMAIL_TEXT.PERSONALIZED_RECEIVED,
  PHOTO_SWAP_RECEIVED: PERSONALIZED_EMAIL_TEXT.PHOTO_SWAP_RECEIVED,
  PERSONALIZED_UNPAID_REMINDER: PERSONALIZED_EMAIL_TEXT.PERSONALIZED_UNPAID_REMINDER,
  UNPAID_REMINDER: {
    subject: "Your Thi Bút quote is waiting",
    heading: "Your quote is still waiting",
    body: "Your quote has not been answered yet. If we do not hear from you, the request will close on its own. This email carries a new private link; the earlier one no longer works.",
    button: "See your quote",
  },
};

export const FOUNDER_EMAIL_TEXT: Record<FounderEmailKind | "NEW_REQUEST", string> = {
  PHOTO_SWAP_REQUESTED: "A customer sent a different photo",
  NEW_REQUEST: "A new custom request arrived",
  CHANGE_REQUESTED: "A customer asked for a change",
  DESIGN_APPROVED: "A customer approved their design",
  QUOTE_ACCEPTED: "A customer accepted their quote",
};

/** Emails about a Personalized order: it has a fixed price and a preview, not a quote. */
const PERSONALIZED_EMAIL_KINDS: readonly CustomerEmailKind[] = [
  "PERSONALIZED_RECEIVED",
  "PHOTO_SWAP_RECEIVED",
  "PERSONALIZED_UNPAID_REMINDER",
];

/** The customer's email as HTML. Every value is escaped; the link is built here, not passed in. */
export function customerEmailHtml(
  kind: CustomerEmailKind,
  requestNumber: string,
  customerName: string | null,
  link: string
): string {
  const text = CUSTOMER_EMAIL_TEXT[kind];
  const greeting = customerName ? `Hello ${escapeXml(customerName)},` : "Hello,";
  return `
      <div style="font-family: sans-serif; padding: 20px;">
        <h2>${escapeXml(text.heading)}</h2>
        <p>${greeting}</p>
        <p>${escapeXml(text.body)}</p>
        <a href="${escapeXml(link)}" style="display: inline-block; padding: 10px 20px; background-color: #111; color: #fff; text-decoration: none; border-radius: 5px;">${escapeXml(text.button)}</a>
        <p>${escapeXml(PERSONALIZED_EMAIL_KINDS.includes(kind) ? PERSONALIZED_EMAIL_PRIVATE_LINK_NOTE : EMAIL_PRIVATE_LINK_NOTE)}</p>
        <p>Reference: ${escapeXml(requestNumber)}</p>
        <p>Thi Bút</p>
      </div>
    `;
}

async function sendCustomer(
  kind: CustomerEmailKind,
  notice: { requestNumber: string; email: string; customerName: string | null; token: string }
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
    const resend = new Resend(apiKey);
    const result = await resend.emails.send({
      from: FROM,
      to: notice.email,
      subject: CUSTOMER_EMAIL_TEXT[kind].subject,
      html: customerEmailHtml(
        kind,
        notice.requestNumber,
        notice.customerName,
        `${base}${customerLinkPath(notice.token)}`
      ),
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
