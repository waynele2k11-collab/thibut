import "server-only";
/**
 * Emails to an artist about the studio (stage A2 of the artist area), in the style of the
 * application emails and through the same mail service.
 *
 * The sign-in code is in the body of one email and nowhere else: never in a subject, never
 * in a log, never on a page. Without RESEND_API_KEY nothing is sent, and since a code can
 * only arrive by email, nobody can sign in: admin says so. No address is written to a log.
 */
import { Resend } from "resend";
import { fill, getDictionary } from "@/i18n/dictionaries";
import { localePath } from "@/i18n/locale";
import { escapeXml } from "@/lib/security/xml";
import { STUDIO_SIGN_IN_PATH, normaliseStudioEmail, type StudioLocale } from "./studio";

const FROM = "Thi Bút <hello@thibut.com>";
const SITE = "https://thibut.com";

export type StudioEmailKind =
  | "invitation"
  | "code"
  | "change-approved"
  | "change-declined"
  | "work-approved"
  | "work-changes-requested"
  | "work-declined";

/** True when the mail key is set: a code can be sent. */
export function studioEmailConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.RESEND_API_KEY?.trim());
}

/** The sign-in page's full address, in the artist's language. Fixed: never taken from a request. */
export function studioSignInUrl(locale: StudioLocale): string {
  return `${SITE}${localePath(locale, STUDIO_SIGN_IN_PATH)}`;
}

/** "20 December 2026 at 14:05": when a code was asked for, in UTC, in plain words. */
export function codeRequestedWhen(at: Date, locale: StudioLocale): string {
  return new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-GB", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(at);
}

export interface StudioEmailParts {
  subject: string;
  heading: string;
  greeting: string;
  /** Paragraphs, in order. Nothing here is escaped yet. */
  paragraphs: string[];
  /** The one-time code, shown on a line of its own; null for every other email. */
  code: string | null;
  /** A fixed link of this site; null when the email carries none. */
  link: string | null;
  /** The administrator's note on a declined change, with its introduction. */
  noteIntro: string | null;
  note: string | null;
}

/** One email's sentences in one language. */
export function studioEmailParts(
  kind: StudioEmailKind,
  locale: StudioLocale,
  detail: { name?: string | null; code?: string; requestedAt?: Date; note?: string | null; title?: string | null } = {}
): StudioEmailParts {
  const dictionary = getDictionary(locale);
  const t = dictionary.studioEmails;
  const hello = dictionary.artistEmails;
  // The code email greets nobody by name: it is the same for everyone.
  const greeting = kind !== "code" && detail.name ? fill(hello.greetingNamed, { name: detail.name }) : hello.greeting;
  const base = { greeting, code: null, link: null, noteIntro: null, note: null };
  if (kind === "invitation") {
    return {
      ...base,
      subject: t.inviteSubject,
      heading: t.inviteHeading,
      paragraphs: [t.inviteBody, t.inviteLinkIntro],
      link: studioSignInUrl(locale),
    };
  }
  if (kind === "code") {
    const when = codeRequestedWhen(detail.requestedAt ?? new Date(), locale);
    return {
      ...base,
      subject: t.codeSubject,
      heading: t.codeHeading,
      paragraphs: [t.codeIntro, fill(t.codeBody, { when }), t.codeNever],
      code: detail.code ?? null,
    };
  }
  if (kind === "change-approved") {
    return { ...base, subject: t.changeApprovedSubject, heading: t.changeApprovedHeading, paragraphs: [t.changeApprovedBody] };
  }
  if (kind === "work-approved") {
    const title = detail.title?.trim() ?? "";
    return {
      ...base,
      subject: t.workApprovedSubject,
      heading: t.workApprovedHeading,
      paragraphs: [title ? fill(t.workApprovedBodyNamed, { title }) : t.workApprovedBody],
    };
  }
  if (kind === "work-changes-requested") {
    const note = detail.note?.trim() ?? "";
    const title = detail.title?.trim() ?? "";
    return {
      ...base,
      subject: t.workChangesSubject,
      heading: t.workChangesHeading,
      paragraphs: [title ? fill(t.workChangesBodyNamed, { title }) : t.workChangesBody],
      noteIntro: note ? hello.declinedNoteIntro : null,
      note: note || null,
    };
  }
  if (kind === "work-declined") {
    const note = detail.note?.trim() ?? "";
    const title = detail.title?.trim() ?? "";
    return {
      ...base,
      subject: t.workDeclinedSubject,
      heading: t.workDeclinedHeading,
      paragraphs: [title ? fill(t.workDeclinedBodyNamed, { title }) : t.workDeclinedBody],
      noteIntro: note ? hello.declinedNoteIntro : null,
      note: note || null,
    };
  }
  const note = detail.note?.trim() ?? "";
  return {
    ...base,
    subject: t.changeDeclinedSubject,
    heading: t.changeDeclinedHeading,
    paragraphs: [t.changeDeclinedBody],
    noteIntro: note ? hello.declinedNoteIntro : null,
    note: note || null,
  };
}

/** The email as HTML. Every value is escaped. */
export function studioEmailHtml(parts: StudioEmailParts, locale: StudioLocale): string {
  const [first, ...rest] = parts.paragraphs;
  const code = parts.code
    ? `<p style="font-size: 28px; letter-spacing: 6px; font-weight: bold;">${escapeXml(parts.code)}</p>`
    : "";
  const link = parts.link ? `<p><a href="${escapeXml(parts.link)}">${escapeXml(parts.link)}</a></p>` : "";
  const note =
    parts.note && parts.noteIntro
      ? `<p>${escapeXml(parts.noteIntro)}</p><p style="white-space: pre-line;">${escapeXml(parts.note)}</p>`
      : "";
  return `
      <div lang="${locale}" style="font-family: sans-serif; padding: 20px;">
        <h2>${escapeXml(parts.heading)}</h2>
        <p>${escapeXml(parts.greeting)}</p>
        <p>${escapeXml(first ?? "")}</p>
        ${code}
        ${rest.map((paragraph) => `<p>${escapeXml(paragraph)}</p>`).join("\n        ")}
        ${link}
        ${note}
        <p>Thi Bút</p>
      </div>
    `;
}

/** The same email as plain text. */
export function studioEmailPlain(parts: StudioEmailParts): string {
  const [first, ...rest] = parts.paragraphs;
  return [
    parts.heading,
    "",
    parts.greeting,
    "",
    first ?? "",
    ...(parts.code ? ["", parts.code] : []),
    ...rest.flatMap((paragraph) => ["", paragraph]),
    ...(parts.link ? [parts.link] : []),
    ...(parts.note && parts.noteIntro ? ["", parts.noteIntro, parts.note] : []),
    "",
    "Thi Bút",
  ].join("\n");
}

async function send(kind: StudioEmailKind, to: string, locale: StudioLocale, parts: StudioEmailParts): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    console.info(`[Studio] Email not configured; the "${kind}" email was skipped`);
    return false;
  }
  const address = normaliseStudioEmail(to);
  if (!address) return false;
  try {
    const result = await new Resend(apiKey).emails.send({
      from: FROM,
      to: address,
      subject: parts.subject,
      html: studioEmailHtml(parts, locale),
      text: studioEmailPlain(parts),
    });
    if (result.error) {
      console.error(`[Studio] The "${kind}" email was refused`);
      return false;
    }
    return true;
  } catch (error: unknown) {
    // The error's name only: never the address, never the code.
    console.error(`[Studio] The "${kind}" email failed:`, error instanceof Error ? error.name : "UnknownError");
    return false;
  }
}

/** The invitation, in the artist's language, with the fixed link to the sign-in page. Never throws. */
export function sendStudioInvitation(notice: { to: string; locale: StudioLocale; name?: string | null }): Promise<boolean> {
  return send("invitation", notice.to, notice.locale, studioEmailParts("invitation", notice.locale, { name: notice.name ?? null }));
}

/** The one-time code. Never throws; the code goes nowhere but this email's body. */
export function sendStudioCode(notice: { to: string; code: string; locale: StudioLocale; requestedAt: Date }): Promise<boolean> {
  return send("code", notice.to, notice.locale, studioEmailParts("code", notice.locale, { code: notice.code, requestedAt: notice.requestedAt }));
}

/** Tells the artist what the administrator decided about a profile change. Never throws. */
export function sendProfileChangeDecision(notice: {
  to: string;
  locale: StudioLocale;
  name: string | null;
  approved: boolean;
  note?: string | null;
}): Promise<boolean> {
  const kind: StudioEmailKind = notice.approved ? "change-approved" : "change-declined";
  return send(kind, notice.to, notice.locale, studioEmailParts(kind, notice.locale, { name: notice.name, note: notice.note ?? null }));
}

/** Tells the artist what the administrator decided about a submitted work. Never throws. */
export function sendWorkSubmissionDecision(notice: {
  to: string;
  locale: StudioLocale;
  name: string | null;
  title: string | null;
  decision: "approved" | "changes-requested" | "declined";
  note?: string | null;
}): Promise<boolean> {
  const kind: StudioEmailKind =
    notice.decision === "approved"
      ? "work-approved"
      : notice.decision === "changes-requested"
        ? "work-changes-requested"
        : "work-declined";
  return send(
    kind,
    notice.to,
    notice.locale,
    studioEmailParts(kind, notice.locale, { name: notice.name, title: notice.title, note: notice.note ?? null })
  );
}

// ---------------------------------------------------------------- to the administrator

export const STUDIO_LOCK_NOTICE_SUBJECT = "Artist studio: sign-in was paused for one artist";

/** The sentences of the notice that a studio sign-in was paused. English; never a code or an address. */
export function studioLockNoticeText(artistName: string | null, until: Date): string[] {
  const who = artistName ? `the artist “${artistName}”` : "one artist";
  return [
    `Three sign-in codes for ${who} were used up by wrong tries within a day, so their studio sign-in is paused until ${until.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
    "This can be the artist mistyping, or someone else guessing. Nobody was signed in by it, and sessions that were already open keep working.",
    "To let the artist sign in sooner, sign in to the admin, open Artists, open the artist and press “Clear lock” under Studio access. If you did not expect this, confirm the artist’s address with them first.",
  ];
}

/** The administrator's address for notices: the one the custom orders already use. */
function administratorAddress(): string | null {
  return normaliseStudioEmail(process.env.CUSTOM_ORDERS_NOTIFY_EMAIL ?? "");
}

/**
 * Tells the administrator, once per pause, that an artist's sign-in was paused (review of
 * stage A2, L2). Never throws. Nothing of the sign-in itself travels in it.
 */
export async function sendStudioLockNotice(notice: { artistName: string | null; until: Date }): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const address = administratorAddress();
  if (!apiKey || !address) {
    console.info("[Studio] The notice of a paused sign-in was skipped: mail is not set up");
    return false;
  }
  const lines = studioLockNoticeText(notice.artistName, notice.until);
  try {
    const result = await new Resend(apiKey).emails.send({
      from: FROM,
      to: address,
      subject: STUDIO_LOCK_NOTICE_SUBJECT,
      html: `
      <div style="font-family: sans-serif; padding: 20px;">
        <h2>${escapeXml(STUDIO_LOCK_NOTICE_SUBJECT)}</h2>
        ${lines.map((line) => `<p>${escapeXml(line)}</p>`).join("\n        ")}
      </div>
    `,
      text: [STUDIO_LOCK_NOTICE_SUBJECT, "", ...lines.flatMap((line) => [line, ""])].join("\n"),
    });
    return !result.error;
  } catch (error: unknown) {
    console.error("[Studio] The notice of a paused sign-in failed:", error instanceof Error ? error.name : "UnknownError");
    return false;
  }
}
