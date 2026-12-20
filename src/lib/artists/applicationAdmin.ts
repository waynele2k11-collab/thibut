import "server-only";
import prisma from "@/lib/prisma";
import { objectKeyInFolder } from "@/lib/catalog/catalogImages";
import {
  ARTIST_LINK_LABEL_MAX,
  ARTIST_NAME_MAX,
  artistSlugFromName,
  isValidArtistSlug,
  safeHttpsUrl,
  type ArtistInput,
  type ArtistLink,
} from "./artist";
import {
  APPLICATION_DECLINE_NOTE_MAX,
  APPLICATION_SAMPLE_FOLDER,
  APPLICATION_SAMPLE_RETENTION_DAYS,
  applicantConfirmationVersion,
} from "./application";
import { sendApplicationApproved, sendApplicationDeclined } from "./applicationEmails";
import {
  countApplicationsWithExpiredImages,
  decideApplication,
  listApplicationsWithExpiredImages,
  loadApplicationForAdmin,
  loadApplicationImageFile,
  loadApplicationImageKeys,
  markApplicationImagesDeleted,
  recordApprovedArtist,
  reopenApplication,
  type AdminApplication,
} from "./applicationStore";
import { existingArtListIds } from "./artListStore";
import { createArtist, findArtistByConfirmation } from "./artistStore";

/**
 * What the administrator does with an artist's application (Admin, Artists, Applications).
 * Server only; every caller (an action or the picture route) has checked the administrator's
 * session first. Nothing here sends a word or a picture to an AI service, creates a sign-in
 * or makes anything public: approving creates a HIDDEN artist.
 */

export type ApplicationActionResult = { ok: true; message: string; artistId?: string } | { ok: false; message: string };

const NOT_FOUND = "That application was not found. Reload the list.";
const ALREADY_DECIDED = "That application has already been decided. Reload the page to see what was done.";

/** "nguyen-van-a", then "nguyen-van-a-2" … : the first address word nobody has yet. */
async function freeArtistSlug(name: string, applicationId: string): Promise<string> {
  const base = artistSlugFromName(name);
  const candidates = isValidArtistSlug(base)
    ? [base, ...Array.from({ length: 20 }, (_, index) => `${base.slice(0, 55)}-${index + 2}`)]
    : [];
  for (const slug of candidates) {
    if (!isValidArtistSlug(slug)) continue;
    const taken = await prisma.creatorProfile.findUnique({ where: { slug }, select: { id: true } });
    if (!taken) return slug;
  }
  // A name with no letters this site can make an address from, or twenty namesakes.
  return `artist-${applicationId.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 12)}`;
}

/** A link as an artist's page shows it: named by the site it leads to. */
function linkOf(url: string): ArtistLink | null {
  const safe = safeHttpsUrl(url);
  if (!safe) return null;
  const host = new URL(safe).hostname.replace(/^www\./, "");
  return { label: host.slice(0, ARTIST_LINK_LABEL_MAX), url: safe };
}

/** The artist an application becomes: the applicant's own details, nothing added. */
export function artistInputFromApplication(application: AdminApplication, slug: string): ArtistInput {
  const vietnamese = application.locale === "vi";
  return {
    displayName: application.name.slice(0, ARTIST_NAME_MAX),
    displayNameVi: null,
    slug,
    // The introduction goes into the language the applicant wrote the form in; the other
    // one is typed, or drafted with "Translate to Vietnamese", on the artist's page.
    bio: vietnamese ? null : application.bio,
    bioVi: vietnamese ? application.bio : null,
    styleIds: application.styleIds,
    specialtyIds: application.specialtyIds,
    country: application.country,
    city: application.city,
    websiteUrl: application.websiteUrl ? safeHttpsUrl(application.websiteUrl) : null,
    links: application.links.map(linkOf).filter((link): link is ArtistLink => link !== null),
    handMadeAgreed: true,
    taxFormOnFile: false,
    payoutNote: null,
  };
}

export const APPROVE_NEEDS_A_LISTED_STYLE =
  "None of the styles this applicant ticked is in the list any more. Open Artists, Styles & specialties, add or keep the style, then approve again.";

/** What the admin is told when the artist exists but the approval could not be told by email. */
const WRITE_TO_THEM =
  "No email could be sent to the applicant (email is not set up, or it was refused): write to them yourself before you show them on the site. The application page promises nothing is published until they have heard from us.";

/** The sentence after a successful approval, with or without the email. */
function approvedMessage(name: string, emailed: boolean): string {
  return `${name} is now an artist, hidden. Check the profile, add a picture and the other language, then press “Show on the site”. No sign-in was created and nothing is public yet. ${
    emailed ? "The applicant was told by email that the application was accepted." : WRITE_TO_THEM
  }`;
}

type MadeArtist = { ok: true; artistId: string } | { ok: false; message: string };

/** Creates the hidden artist an application becomes. Refusals are clean: nothing was made. */
async function makeArtist(application: AdminApplication, now: Date): Promise<MadeArtist> {
  const slug = await freeArtistSlug(application.name, application.id);
  const created = await createArtist(artistInputFromApplication(application, slug), now, {
    at: application.consentAt,
    version: applicantConfirmationVersion(application.consentVersion),
  });
  return created.ok ? { ok: true, artistId: created.artistId } : { ok: false, message: created.message };
}

/**
 * After the artist exists: writes down which artist the application became and, once that
 * is written, tells the applicant. From here on the application is NEVER put back to waiting
 * (review of stage A1, L3): the artist exists, and approving again would make a second one.
 * A link that cannot be recorded is said plainly, with the artist's name, and "Finish
 * approval" records it later. The link is written once only, and the email goes out with
 * that one write, so the applicant is never told twice.
 */
async function afterArtistMade(application: AdminApplication, artistId: string): Promise<ApplicationActionResult> {
  let linked = false;
  try {
    linked = await recordApprovedArtist(application.id, artistId);
  } catch (error: unknown) {
    console.error("[ArtistApplications] The approved artist could not be recorded:", error instanceof Error ? error.name : "UnknownError");
  }
  if (!linked) {
    return {
      ok: true,
      artistId,
      message: `${application.name} is now an artist, hidden, but one thing did not save: the application does not yet say which artist it became. The artist “${application.name}” EXISTS (see Artists): do not add them again. Open the application and press “Finish approval” to record the link; the applicant is told by email then, not before.`,
    };
  }
  // The applicant is told now, in their language: the page they sent the form from promised
  // that nothing is published until Thi Bút has written to them (review of stage A1, L8).
  const emailed = await sendApplicationApproved({
    email: application.email,
    name: application.name,
    locale: application.locale,
  });
  return { ok: true, artistId, message: approvedMessage(application.name, emailed) };
}

/**
 * Approves an application: creates the artist HIDDEN, with the application's details and the
 * applicant's own confirmation (hand-drawn, no AI, rights held, non-exclusive licence)
 * recorded as the artist's, with its date and the version of the wording they ticked. No
 * sign-in is created and nothing becomes public. The applicant is told by email.
 *
 * Three writes, in this order: the decision (once: a second press finds nothing to decide),
 * the artist, the link. If the artist is cleanly refused, the application goes back to
 * waiting. If making the artist fails in a way that leaves it unknown whether the artist was
 * made, the application stays approved and "Finish approval" completes it without ever
 * making a second artist.
 */
export async function approveApplication(id: string, now: Date = new Date()): Promise<ApplicationActionResult> {
  const application = await loadApplicationForAdmin(id);
  if (!application) return { ok: false, message: NOT_FOUND };
  if (application.status !== "NEW") return { ok: false, message: ALREADY_DECIDED };
  const chosen = await existingArtListIds({ styleIds: application.styleIds, specialtyIds: application.specialtyIds });
  if (chosen.styles.length === 0) return { ok: false, message: APPROVE_NEEDS_A_LISTED_STYLE };
  // Decided first, once: a second press finds nothing to decide and creates no second artist.
  if (!(await decideApplication(id, "APPROVED", now))) return { ok: false, message: ALREADY_DECIDED };
  let made: MadeArtist;
  try {
    made = await makeArtist(application, now);
  } catch (error: unknown) {
    // Unknown whether the artist was made (the write may have gone through before the
    // failure). The application stays approved; "Finish approval" looks before it creates.
    console.error("[ArtistApplications] Creating the artist failed:", error instanceof Error ? error.name : "UnknownError");
    return { ok: false, message: APPROVAL_UNFINISHED };
  }
  if (!made.ok) {
    // A clean refusal: no artist exists, so the application can wait again.
    await reopenApplication(id, "APPROVED").catch(() => undefined);
    return { ok: false, message: `The artist could not be created: ${made.message} The application is still waiting.` };
  }
  return afterArtistMade(application, made.artistId);
}

export const APPROVAL_UNFINISHED =
  "The application is approved, but creating the artist did not finish. Reload this page and press “Finish approval”: it uses the artist if one was made, and makes one only if none was.";

const NOTHING_TO_FINISH = "This application has nothing to finish. Reload the page to see what was done.";

/**
 * "Finish approval": for an application that is approved but names no artist (the approval
 * stopped half way). It first looks for the artist this application already became (by the
 * applicant's own confirmation time and wording, which no other artist carries) and only
 * creates one when there is none, so it can be pressed again safely.
 */
export async function finishApproval(id: string, now: Date = new Date()): Promise<ApplicationActionResult> {
  const application = await loadApplicationForAdmin(id);
  if (!application) return { ok: false, message: NOT_FOUND };
  if (application.status !== "APPROVED" || application.approvedCreatorId) return { ok: false, message: NOTHING_TO_FINISH };
  const existing = await findArtistByConfirmation(
    application.consentAt,
    applicantConfirmationVersion(application.consentVersion)
  );
  if (existing) return afterArtistMade(application, existing.id);
  const chosen = await existingArtListIds({ styleIds: application.styleIds, specialtyIds: application.specialtyIds });
  if (chosen.styles.length === 0) return { ok: false, message: APPROVE_NEEDS_A_LISTED_STYLE };
  const made = await makeArtist(application, now);
  if (!made.ok) return { ok: false, message: `The artist could not be created: ${made.message} Press “Finish approval” again when that is put right.` };
  return afterArtistMade(application, made.artistId);
}

function noteOf(value: unknown): string {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim().slice(0, APPLICATION_DECLINE_NOTE_MAX) : "";
}

/** Declines an application and writes to the applicant, in their language, with an optional note. */
export async function declineApplication(id: string, note: unknown, now: Date = new Date()): Promise<ApplicationActionResult> {
  const application = await loadApplicationForAdmin(id);
  if (!application) return { ok: false, message: NOT_FOUND };
  if (application.status !== "NEW") return { ok: false, message: ALREADY_DECIDED };
  const typed = noteOf(note);
  if (!(await decideApplication(id, "DECLINED", now, typed || null))) return { ok: false, message: ALREADY_DECIDED };
  const sent = await sendApplicationDeclined({
    email: application.email,
    name: application.name,
    locale: application.locale,
    note: typed || null,
  });
  return {
    ok: true,
    message: sent
      ? `Declined. ${application.name} was told by email.`
      : `Declined. No email could be sent to ${application.name} (email is not set up, or it was refused): write to them yourself if you wish.`,
  };
}

/** Removes an application's stored sample pictures. Returns how many are gone and how many would not go. */
async function removeImages(applicationId: string, now: Date): Promise<{ removed: number; kept: number }> {
  const stored = await loadApplicationImageKeys(applicationId);
  if (stored.length === 0) return { removed: 0, kept: 0 };
  // Loaded only when there is a file to remove: the storage service is not needed otherwise.
  const { removeStoredFile } = await import("@/lib/custom-orders/runtime");
  const gone: string[] = [];
  let kept = 0;
  for (const image of stored) {
    // Only ever a file in the sample folder is removed here, whatever a row may hold.
    if (objectKeyInFolder(image.objectKey, APPLICATION_SAMPLE_FOLDER) && (await removeStoredFile(image.objectKey))) {
      gone.push(image.id);
    } else {
      kept += 1;
    }
  }
  await markApplicationImagesDeleted(gone, now);
  return { removed: gone.length, kept };
}

/** Marks an application as spam: no email, and its sample pictures are removed. */
export async function markApplicationSpam(id: string, now: Date = new Date()): Promise<ApplicationActionResult> {
  const application = await loadApplicationForAdmin(id);
  if (!application) return { ok: false, message: NOT_FOUND };
  if (application.status !== "NEW") return { ok: false, message: ALREADY_DECIDED };
  if (!(await decideApplication(id, "SPAM", now))) return { ok: false, message: ALREADY_DECIDED };
  const { removed, kept } = await removeImages(id, now);
  return {
    ok: true,
    message: `Marked as spam. No email was sent. ${removed} sample picture${removed === 1 ? " was" : "s were"} removed${
      kept > 0 ? `; ${kept} could not be removed just now: press “Remove the sample pictures” to try again` : ""
    }.`,
  };
}

/** Removes the sample pictures of an application that has been decided (they are no longer needed). */
export async function deleteApplicationImages(id: string, now: Date = new Date()): Promise<ApplicationActionResult> {
  const application = await loadApplicationForAdmin(id);
  if (!application) return { ok: false, message: NOT_FOUND };
  if (application.status === "NEW") {
    return { ok: false, message: "Decide the application first (approve, decline or spam); its pictures can be removed after that." };
  }
  const { removed, kept } = await removeImages(id, now);
  return {
    ok: true,
    message: `${removed} sample picture${removed === 1 ? " was" : "s were"} removed${
      kept > 0 ? `; ${kept} could not be removed just now: press “Remove the sample pictures” to try again` : ""
    }.`,
  };
}

export interface ExpiredSamplesResult {
  /** Sample pictures removed in this run. */
  deleted: number;
  /** Pictures that could not be removed just now; they are tried again next time. */
  failed: number;
  /** Decided applications past the keeping time that still have a stored picture. */
  remaining: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Removes the sample pictures of applications decided more than 30 days ago (approved,
 * declined or spam alike), a bounded number of applications at a time. Run by the admin's
 * "Delete expired files" press and, a few at a time, when Admin, Artists, Applications is
 * opened. Never throws: without the tables, or on any failure, nothing is removed.
 */
export async function deleteExpiredApplicationImages(now: Date = new Date(), batch = 50): Promise<ExpiredSamplesResult> {
  const result: ExpiredSamplesResult = { deleted: 0, failed: 0, remaining: 0 };
  try {
    const before = new Date(now.getTime() - APPLICATION_SAMPLE_RETENTION_DAYS * DAY_MS);
    for (const id of await listApplicationsWithExpiredImages(before, Math.max(1, Math.min(200, Math.trunc(batch))))) {
      const { removed, kept } = await removeImages(id, now);
      result.deleted += removed;
      result.failed += kept;
    }
    result.remaining = await countApplicationsWithExpiredImages(before);
  } catch (error: unknown) {
    console.error("[ArtistApplications] Removing old sample pictures failed:", error instanceof Error ? error.name : "UnknownError");
  }
  return result;
}

/** One sample picture of one application, for the admin route. Null when there is none or it cannot be read. */
export async function readApplicationImage(
  applicationId: string,
  imageId: string
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  let file: Awaited<ReturnType<typeof loadApplicationImageFile>>;
  try {
    file = await loadApplicationImageFile(applicationId, imageId);
  } catch {
    return null;
  }
  // Only the sample folder is ever read here, whatever a row may hold.
  if (!file || !objectKeyInFolder(file.objectKey, APPLICATION_SAMPLE_FOLDER)) return null;
  if (file.mimeType !== "image/png" && file.mimeType !== "image/webp") return null;
  // Loaded only when there is a file to read.
  const { privateFileStore } = await import("@/lib/custom-orders/private-files");
  const bytes = await privateFileStore.read(file.objectKey);
  return bytes ? { bytes, mimeType: file.mimeType } : null;
}
