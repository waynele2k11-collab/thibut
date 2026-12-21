/**
 * A change an artist proposes to their own profile in the studio (stage A2 of the artist
 * area, docs/PHASE2_PLAN.md). Pure: the database, the private file store and the picture
 * encoder are passed in.
 *
 * Nothing an artist types or uploads here is public. It is stored as ONE waiting change set
 * for that artist (text, a picture, or both), which the administrator reads beside the
 * current profile, may correct, and approves or declines. Approving writes exactly the
 * fields of the change set and nothing else: never the address word, never "shown on the
 * site", never the hand-made confirmation, never the shop's own notes. The artist can
 * replace or withdraw a waiting change set; a new one takes the place of the old.
 *
 * The same limits as the admin's own artist form (artist.ts): plain text, https links only.
 * Nothing here is sent to an AI service.
 */
import crypto from "node:crypto";
import { checkUploadCandidate } from "../custom-orders/upload-rules";
import { objectKeyInFolder } from "../catalog/catalogImages";
import {
  ARTIST_BIO_MAX,
  ARTIST_LINKS_MAX,
  ARTIST_LINK_LABEL_MAX,
  ARTIST_NAME_MAX,
  ARTIST_NAME_MIN,
  ARTIST_PICTURE_FOLDER,
  ARTIST_PICTURE_MAX_BYTES,
  ARTIST_PLACE_MAX,
  artistLinksOf,
  artistPicturePath,
  plainLine,
  plainParagraph,
  safeHttpsUrl,
  type ArtistLink,
} from "./artist";
import { isWebp } from "./artistPicture";
import { isArtListId, tickedArtListIds, ART_LIST_CHOICE_MAX } from "./artLists";

/** The profile text an artist may propose. The address word is not among it. */
export interface ProfileProposal {
  displayName: string;
  displayNameVi: string | null;
  bio: string | null;
  bioVi: string | null;
  city: string | null;
  country: string | null;
  websiteUrl: string | null;
  links: ArtistLink[];
  styleIds: string[];
  specialtyIds: string[];
}

/** The only keys a stored proposal may have, in the order they are written. */
export const PROFILE_PROPOSAL_KEYS = [
  "displayName",
  "displayNameVi",
  "bio",
  "bioVi",
  "city",
  "country",
  "websiteUrl",
  "links",
  "styleIds",
  "specialtyIds",
] as const;

/** The sentences the parser answers with, in the reader's language. */
export interface ProposalWords {
  errName: string;
  errNameVi: string;
  errBio: string;
  errStyle: string;
  errPlace: string;
  errWebsite: string;
  errLink: string;
}

/** The same sentences for the administrator's own corrections (English only). */
export const ADMIN_PROPOSAL_WORDS: ProposalWords = {
  errName: `The name must be ${ARTIST_NAME_MIN} to ${ARTIST_NAME_MAX} characters.`,
  errNameVi: `The Vietnamese name must be ${ARTIST_NAME_MAX} characters or fewer.`,
  errBio: `Each bio must be ${ARTIST_BIO_MAX.toLocaleString("en-US")} characters or fewer.`,
  errStyle: "Tick at least one style.",
  errPlace: `Country and city must be ${ARTIST_PLACE_MAX} characters or fewer.`,
  errWebsite: "The website must be a full https:// address.",
  errLink: `Each link needs a name of 1 to ${ARTIST_LINK_LABEL_MAX} characters and a full https:// address.`,
};

export type ProposalResult = { ok: true; proposal: ProfileProposal } | { ok: false; message: string };

/**
 * What a profile form sent, checked. `fields` is a plain object of the form's text values:
 * links are "linkLabel1".."linkLabel5" with "linkUrl1".."linkUrl5"; styles and specialties
 * are the ticked "style_<id>" and "specialty_<id>" boxes. Whether each id is a value of its
 * list is checked against the list by the caller. Nothing is guessed.
 */
export function parseProfileProposal(fields: Readonly<Record<string, unknown>>, words: ProposalWords): ProposalResult {
  const refuse = (message: string): ProposalResult => ({ ok: false, message });
  const displayName = plainLine(fields.displayName);
  if (displayName.length < ARTIST_NAME_MIN || displayName.length > ARTIST_NAME_MAX) return refuse(words.errName);
  const displayNameVi = plainLine(fields.displayNameVi);
  if (displayNameVi.length > ARTIST_NAME_MAX) return refuse(words.errNameVi);
  const bio = plainParagraph(fields.bio);
  const bioVi = plainParagraph(fields.bioVi);
  if (bio.length > ARTIST_BIO_MAX || bioVi.length > ARTIST_BIO_MAX) return refuse(words.errBio);
  const styleIds = tickedArtListIds(fields, "style");
  const specialtyIds = tickedArtListIds(fields, "specialty");
  if (styleIds.length === 0) return refuse(words.errStyle);
  const country = plainLine(fields.country);
  const city = plainLine(fields.city);
  if (country.length > ARTIST_PLACE_MAX || city.length > ARTIST_PLACE_MAX) return refuse(words.errPlace);
  const websiteText = plainLine(fields.websiteUrl);
  const websiteUrl = websiteText.length > 0 ? safeHttpsUrl(websiteText) : null;
  if (websiteText.length > 0 && !websiteUrl) return refuse(words.errWebsite);
  const links: ArtistLink[] = [];
  for (let index = 1; index <= ARTIST_LINKS_MAX; index += 1) {
    const label = plainLine(fields[`linkLabel${index}`]);
    const urlText = plainLine(fields[`linkUrl${index}`]);
    if (label.length === 0 && urlText.length === 0) continue;
    const url = safeHttpsUrl(urlText);
    if (label.length === 0 || label.length > ARTIST_LINK_LABEL_MAX || !url) return refuse(words.errLink);
    links.push({ label, url });
  }
  return {
    ok: true,
    proposal: {
      displayName,
      displayNameVi: displayNameVi || null,
      bio: bio || null,
      bioVi: bioVi || null,
      city: city || null,
      country: country || null,
      websiteUrl,
      links,
      styleIds,
      specialtyIds,
    },
  };
}

function idList(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [];
  return [...new Set(list.filter(isArtListId))].slice(0, ART_LIST_CHOICE_MAX);
}

/**
 * A stored proposal as it may be used: every value checked again, so a row edited by hand in
 * the database cannot put a bad link or an over-long text on a page. Null when it is not a
 * proposal (the change set is then a picture only, or unusable).
 */
export function proposalOf(stored: unknown): ProfileProposal | null {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return null;
  const row = stored as Record<string, unknown>;
  const displayName = plainLine(row.displayName);
  if (displayName.length < ARTIST_NAME_MIN || displayName.length > ARTIST_NAME_MAX) return null;
  const cut = (text: string, max: number) => (text.length > max ? null : text || null);
  const website = plainLine(row.websiteUrl);
  return {
    displayName,
    displayNameVi: cut(plainLine(row.displayNameVi), ARTIST_NAME_MAX),
    bio: cut(plainParagraph(row.bio), ARTIST_BIO_MAX),
    bioVi: cut(plainParagraph(row.bioVi), ARTIST_BIO_MAX),
    city: cut(plainLine(row.city), ARTIST_PLACE_MAX),
    country: cut(plainLine(row.country), ARTIST_PLACE_MAX),
    websiteUrl: website ? safeHttpsUrl(website) : null,
    links: artistLinksOf(row.links),
    styleIds: idList(row.styleIds),
    specialtyIds: idList(row.specialtyIds),
  };
}

/** The proposal as form fields again: what the administrator's "correct and approve" form starts from. */
export function proposalFields(proposal: ProfileProposal): Record<string, string> {
  const fields: Record<string, string> = {
    displayName: proposal.displayName,
    displayNameVi: proposal.displayNameVi ?? "",
    bio: proposal.bio ?? "",
    bioVi: proposal.bioVi ?? "",
    city: proposal.city ?? "",
    country: proposal.country ?? "",
    websiteUrl: proposal.websiteUrl ?? "",
  };
  proposal.links.forEach((link, index) => {
    fields[`linkLabel${index + 1}`] = link.label;
    fields[`linkUrl${index + 1}`] = link.url;
  });
  for (const id of proposal.styleIds) fields[`style_${id}`] = "on";
  for (const id of proposal.specialtyIds) fields[`specialty_${id}`] = "on";
  return fields;
}

// ---------------------------------------------------------------- the stored change set

export const PROFILE_CHANGE_STATUSES = ["PENDING", "APPROVED", "DECLINED", "WITHDRAWN"] as const;
export type ProfileChangeStatus = (typeof PROFILE_CHANGE_STATUSES)[number];

export interface StoredProfileChange {
  id: string;
  creatorId: string;
  status: ProfileChangeStatus;
  /** As stored; read it with proposalOf. */
  proposed: unknown;
  /** Where a proposed picture is kept. Never sent to anyone. */
  pictureObjectKey: string | null;
  declineNote: string | null;
  /** Goes up by one with every write to the row: what a review is held to. */
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * What the administrator's review page was showing, as one short value the page carries in
 * its forms: the change set's id, its revision, when it was last written, its proposed text
 * and (as part of the hash only) which picture file it proposes. "Approve" and "Decline"
 * must be sent with the value of the change set as it is at that moment; when the artist
 * replaced the text or the picture in between, the values differ and nothing is decided
 * (review of stage A2, M2). The value shows nothing of where a file is kept.
 */
export function profileChangeVersion(change: Pick<StoredProfileChange, "id" | "revision" | "updatedAt" | "proposed" | "pictureObjectKey">): string {
  const text = JSON.stringify([
    change.id,
    change.revision,
    change.updatedAt.getTime(),
    change.pictureObjectKey ?? "",
    JSON.stringify(change.proposed ?? null),
  ]);
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 40);
}

/** The name of the hidden field both review forms carry. */
export const CHANGE_VERSION_FIELD = "reviewed";

/** True when the change set proposes a picture. Pages ask this; they never see where the file is kept. */
export function hasProposedPicture(change: Pick<StoredProfileChange, "pictureObjectKey">): boolean {
  return typeof change.pictureObjectKey === "string" && change.pictureObjectKey.length > 0;
}

export interface ApprovedProfile {
  changeId: string;
  creatorId: string;
  /** Null when the change set is a picture only: no text is written then. */
  proposal: ProfileProposal | null;
  /** Null when no picture was proposed: the profile's picture is left as it is. */
  picture: { path: string; objectKey: string } | null;
  adminId: string;
  at: Date;
  /** The row as the administrator reviewed it: the write lands only on exactly that row. */
  reviewed: ReviewedChange;
}

/** What identifies the state of a change set that was reviewed. */
export interface ReviewedChange {
  revision: number;
  pictureObjectKey: string | null;
}

/** Why a decision could not be written: decided or withdrawn meanwhile, or replaced by the artist since it was read. */
export type DecisionRefusal = "not-pending" | "changed";

/** Everything the use cases need from the database. Every method throws when it cannot answer. */
export interface ProfileChangeStore {
  /** The artist's waiting change set, or null. Only ever this artist's own. */
  loadPending(creatorId: string): Promise<StoredProfileChange | null>;
  loadById(changeId: string): Promise<StoredProfileChange | null>;
  /** Of these ids, the ones that are visible values of their list right now. */
  visibleListIds(ids: { styleIds: string[]; specialtyIds: string[] }): Promise<{ styleIds: string[]; specialtyIds: string[] }>;
  /** Writes the text of the artist's waiting change set, making one when there is none. */
  savePendingText(creatorId: string, proposal: ProfileProposal, at: Date): Promise<void>;
  /** Records a proposed picture on the waiting change set (making one when there is none); returns the file it replaced. */
  savePendingPicture(creatorId: string, objectKey: string, at: Date): Promise<string | null>;
  /** Withdraws the artist's waiting change set; returns its picture file, or null when there was none waiting. */
  withdrawPending(creatorId: string, at: Date): Promise<{ pictureObjectKey: string | null } | null>;
  /**
   * In one transaction: the change set, still waiting AND still exactly as reviewed, becomes
   * APPROVED and its fields are written to the profile. "not-pending" when it was decided or
   * withdrawn meanwhile, "changed" when the artist replaced it after it was read (nothing is
   * written in either case). Returns the picture file the profile had before, if it was replaced.
   */
  applyApproved(approved: ApprovedProfile): Promise<{ ok: true; replacedPictureKey: string | null } | { ok: false; reason: DecisionRefusal | "no-style" }>;
  /** The change set, still waiting and still exactly as reviewed, becomes DECLINED. */
  decline(decision: {
    changeId: string;
    note: string | null;
    adminId: string;
    at: Date;
    reviewed: ReviewedChange;
  }): Promise<{ ok: true } | { ok: false; reason: DecisionRefusal }>;
}

export interface ProfilePictureFiles {
  /** The picture decoded and written again as one WebP file; null when it is not a picture. */
  encode(bytes: Uint8Array): Promise<Uint8Array | null>;
  /** Stores the file privately in the artist-picture folder; the storage address, or null. */
  store(bytes: Uint8Array): Promise<string | null>;
  remove(objectKey: string): Promise<void>;
  newId(): string;
}

export interface ProfileChangeDeps {
  store: ProfileChangeStore;
  files: ProfilePictureFiles;
  now: () => Date;
}

export type ProfileChangeResult = { ok: true } | { ok: false; message: string };

export interface StudioProfileWords extends ProposalWords {
  errNotSaved: string;
  errPictureTooLarge: string;
  errPictureNotImage: string;
  errPictureStorage: string;
}

async function removeQuietly(files: ProfilePictureFiles, objectKey: string | null | undefined): Promise<void> {
  // Only ever a file in the artist-picture folder is removed here.
  if (objectKey && objectKeyInFolder(objectKey, ARTIST_PICTURE_FOLDER)) await files.remove(objectKey).catch(() => undefined);
}

/**
 * The artist sends the profile form. `creatorId` comes from the studio session and from
 * nowhere else. The text replaces the text of their waiting change set, or starts one.
 */
export async function submitProfileChange(
  deps: ProfileChangeDeps,
  creatorId: string,
  fields: Readonly<Record<string, unknown>>,
  words: StudioProfileWords
): Promise<ProfileChangeResult> {
  const parsed = parseProfileProposal(fields, words);
  if (!parsed.ok) return parsed;
  try {
    // Only values the lists show right now can be proposed: a hidden or unknown id is dropped.
    const visible = await deps.store.visibleListIds({ styleIds: parsed.proposal.styleIds, specialtyIds: parsed.proposal.specialtyIds });
    if (visible.styleIds.length === 0) return { ok: false, message: words.errStyle };
    await deps.store.savePendingText(creatorId, { ...parsed.proposal, ...visible }, deps.now());
    return { ok: true };
  } catch {
    return { ok: false, message: words.errNotSaved };
  }
}

/**
 * The artist uploads a new picture or seal. Checked by its first bytes, decoded and written
 * again (which removes camera data), and stored privately. It is recorded on the artist's
 * waiting change set only: the public picture is unchanged until the administrator approves.
 */
export async function proposeProfilePicture(
  deps: ProfileChangeDeps,
  creatorId: string,
  bytes: Uint8Array,
  words: StudioProfileWords
): Promise<ProfileChangeResult & { status?: number }> {
  if (bytes.byteLength > ARTIST_PICTURE_MAX_BYTES) return { ok: false, status: 413, message: words.errPictureTooLarge };
  if (!checkUploadCandidate(bytes).ok) return { ok: false, status: 400, message: words.errPictureNotImage };
  const encoded = await deps.files.encode(bytes).catch(() => null);
  if (!encoded || !isWebp(encoded)) return { ok: false, status: 400, message: words.errPictureNotImage };
  const objectKey = await deps.files.store(encoded).catch(() => null);
  if (!objectKey) return { ok: false, status: 503, message: words.errPictureStorage };
  if (!objectKeyInFolder(objectKey, ARTIST_PICTURE_FOLDER)) {
    await deps.files.remove(objectKey).catch(() => undefined);
    return { ok: false, status: 500, message: words.errNotSaved };
  }
  let replaced: string | null;
  try {
    replaced = await deps.store.savePendingPicture(creatorId, objectKey, deps.now());
  } catch {
    await removeQuietly(deps.files, objectKey);
    return { ok: false, status: 503, message: words.errNotSaved };
  }
  if (replaced && replaced !== objectKey) await removeQuietly(deps.files, replaced);
  return { ok: true };
}

/** The artist withdraws their waiting change set. Its proposed picture file is removed. */
export async function withdrawProfileChange(deps: ProfileChangeDeps, creatorId: string, words: StudioProfileWords): Promise<ProfileChangeResult> {
  try {
    const withdrawn = await deps.store.withdrawPending(creatorId, deps.now());
    if (withdrawn) await removeQuietly(deps.files, withdrawn.pictureObjectKey);
    return { ok: true };
  } catch {
    return { ok: false, message: words.errNotSaved };
  }
}

// ---------------------------------------------------------------- the administrator's decision

export type AdminProfileDecision =
  | { ok: true; creatorId: string; message: string }
  | { ok: false; message: string };

export const CHANGE_NOT_WAITING =
  "This change is no longer waiting: the artist withdrew it, or it was already decided. Open Profile changes again.";
export const CHANGE_REPLACED_SINCE_REVIEW =
  "The artist changed this proposal after this page was opened, so nothing was decided and nothing on the profile changed. Reload this page, look at the proposal again, then decide.";

/** Null when the value a review form sent is the change set's value right now. */
function reviewRefusal(change: StoredProfileChange | null, sent: unknown): string | null {
  if (!change || change.status !== "PENDING") return CHANGE_NOT_WAITING;
  return typeof sent === "string" && sent === profileChangeVersion(change) ? null : CHANGE_REPLACED_SINCE_REVIEW;
}
export const PROFILE_DECLINE_NOTE_MAX = 600;

/**
 * "Approve": writes the change set to the artist's profile. When the change set has text,
 * `fields` is the administrator's form (the proposal, as he corrected it), checked by the
 * same rules; when it is a picture only, no text is written. A proposed picture becomes the
 * profile's picture under a new public address, and the old file is removed.
 */
export async function approveProfileChange(
  deps: ProfileChangeDeps,
  input: { changeId: string; fields: Readonly<Record<string, unknown>>; adminId: string; reviewed: unknown }
): Promise<AdminProfileDecision> {
  const change = await deps.store.loadById(input.changeId);
  const refusal = reviewRefusal(change, input.reviewed);
  if (!change || refusal) return { ok: false, message: refusal ?? CHANGE_NOT_WAITING };
  let proposal: ProfileProposal | null = null;
  if (proposalOf(change.proposed)) {
    const parsed = parseProfileProposal(input.fields, ADMIN_PROPOSAL_WORDS);
    if (!parsed.ok) return parsed;
    proposal = parsed.proposal;
  }
  let picture: { path: string; objectKey: string } | null = null;
  if (change.pictureObjectKey) {
    const path = artistPicturePath(deps.files.newId());
    if (!path || !objectKeyInFolder(change.pictureObjectKey, ARTIST_PICTURE_FOLDER)) {
      return { ok: false, message: "The proposed picture could not be used. Decline this change and ask the artist to send it again." };
    }
    picture = { path, objectKey: change.pictureObjectKey };
  }
  if (!proposal && !picture) return { ok: false, message: "This change set is empty. Decline it." };
  const applied = await deps.store.applyApproved({
    changeId: change.id,
    creatorId: change.creatorId,
    proposal,
    picture,
    adminId: input.adminId,
    at: deps.now(),
    // The picture written is the one on the row that was read here, and the write lands only
    // if the row is still that row.
    reviewed: { revision: change.revision, pictureObjectKey: change.pictureObjectKey },
  });
  if (!applied.ok) {
    return {
      ok: false,
      message:
        applied.reason === "no-style"
          ? "Tick at least one style that is in the list, then approve."
          : applied.reason === "changed"
            ? CHANGE_REPLACED_SINCE_REVIEW
            : CHANGE_NOT_WAITING,
    };
  }
  if (picture && applied.replacedPictureKey !== picture.objectKey) await removeQuietly(deps.files, applied.replacedPictureKey);
  return { ok: true, creatorId: change.creatorId, message: "Approved. The artist’s profile now shows the change." };
}

/** "Decline", with an optional note for the artist. The proposed picture file is removed. */
export async function declineProfileChange(
  deps: ProfileChangeDeps,
  input: { changeId: string; note: unknown; adminId: string; reviewed: unknown }
): Promise<(AdminProfileDecision & { note?: string | null })> {
  const note = plainParagraph(input.note);
  if (note.length > PROFILE_DECLINE_NOTE_MAX) {
    return { ok: false, message: `The note must be ${PROFILE_DECLINE_NOTE_MAX} characters or fewer.` };
  }
  const change = await deps.store.loadById(input.changeId);
  const refusal = reviewRefusal(change, input.reviewed);
  if (!change || refusal) return { ok: false, message: refusal ?? CHANGE_NOT_WAITING };
  const declined = await deps.store.decline({
    changeId: change.id,
    note: note || null,
    adminId: input.adminId,
    at: deps.now(),
    reviewed: { revision: change.revision, pictureObjectKey: change.pictureObjectKey },
  });
  if (!declined.ok) return { ok: false, message: declined.reason === "changed" ? CHANGE_REPLACED_SINCE_REVIEW : CHANGE_NOT_WAITING };
  // The file that is removed is the one on the row that was declined.
  await removeQuietly(deps.files, change.pictureObjectKey);
  return { ok: true, creatorId: change.creatorId, note: note || null, message: "Declined. Nothing on the artist’s profile changed." };
}
