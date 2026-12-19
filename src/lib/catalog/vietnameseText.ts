/**
 * Vietnamese wording for catalog text, and how it is chosen. Pure: no database, no framework.
 *
 * English is the text every row has. Vietnamese is optional and lives in the CatalogTextVi
 * table (migration 0011). Each stored Vietnamese text is kept together with the English it
 * was written for, and counts only while the row's English still reads exactly like that: a
 * renamed category does not keep the Vietnamese name of what it used to be.
 *
 * On a Vietnamese page the order of preference for one piece of text is:
 *   1. the Vietnamese text stored for the row, while it is still current (see above);
 *   2. the reviewed wording in vietnameseReference.ts, while the row's English still reads
 *      exactly as that list has it;
 *   3. the English text.
 * On an English page it is always the English text.
 *
 * Deploy order is "apply the migration, then deploy". If the code does go live first, or the
 * read fails for any other reason, steps 2 and 3 still apply and no shop page fails. Admin is
 * stricter: it reads with `strictVietnameseRead`, and a failed read hides the Vietnamese
 * fields, so a failure can never become an empty field that is then saved.
 */
import type { Locale } from "@/i18n/locale";
import type { ReferencePair, ReferenceText } from "./vietnameseReference";

export const VIETNAMESE_TEXT_KINDS = ["CATEGORY", "DESIGN", "PRODUCT"] as const;
export type VietnameseTextKind = (typeof VIETNAMESE_TEXT_KINDS)[number];

/** One row's stored Vietnamese text, each field with the English it was written for. */
export interface StoredVietnamese {
  name: string | null;
  /** The English name the Vietnamese name translates. */
  nameFor: string | null;
  description: string | null;
  /** The English description the Vietnamese description translates. */
  descriptionFor: string | null;
}

export interface StoredVietnameseRow extends StoredVietnamese {
  rowId: string;
}

/** Folds white space and stores letters with their marks in one fixed form (NFC). */
export function tidyText(text: string | null | undefined): string {
  return typeof text === "string" ? text.normalize("NFC").replace(/\s+/g, " ").trim() : "";
}

/** The text in the page's language: the Vietnamese one on a Vietnamese page when there is one. */
export function localized(english: string, vietnamese: string | null | undefined, locale: Locale): string;
export function localized(
  english: string | null,
  vietnamese: string | null | undefined,
  locale: Locale
): string | null;
export function localized(
  english: string | null,
  vietnamese: string | null | undefined,
  locale: Locale
): string | null {
  if (locale !== "vi") return english;
  const text = tidyText(vietnamese);
  return text.length > 0 ? text : english;
}

/** The reviewed wording for this English text, or null when the English has been changed. */
export function referenceVietnamese(
  english: string | null | undefined,
  pair: ReferencePair | null | undefined
): string | null {
  if (!pair) return null;
  return tidyText(english) === tidyText(pair.english) && tidyText(english).length > 0
    ? pair.vietnamese
    : null;
}

export type StoredField = "name" | "description";

/**
 * A stored Vietnamese field, when it is still current: there is text, and the English it was
 * written for is the row's English now. Null otherwise (nothing stored, or the English changed).
 */
export function currentStored(
  stored: StoredVietnamese | null | undefined,
  field: StoredField,
  english: string | null | undefined
): string | null {
  if (!stored) return null;
  const text = tidyText(field === "name" ? stored.name : stored.description);
  if (!text) return null;
  const writtenFor = field === "name" ? stored.nameFor : stored.descriptionFor;
  if (writtenFor === null || writtenFor === undefined) return null;
  return tidyText(writtenFor) === tidyText(english) ? text : null;
}

/** True when a field holds Vietnamese text written for an English text that has since changed. */
export function storedIsStale(
  stored: StoredVietnamese | null | undefined,
  field: StoredField,
  english: string | null | undefined
): boolean {
  if (!stored) return false;
  const text = tidyText(field === "name" ? stored.name : stored.description);
  return text.length > 0 && currentStored(stored, field, english) === null;
}

/**
 * One row's name and description in the page's language (see the order of preference above).
 * `stored` is the row's CatalogTextVi text, `reference` its entry in the reviewed list.
 */
export function localizedText(
  locale: Locale,
  english: { name: string; description: string | null },
  stored: StoredVietnamese | null | undefined,
  reference: ReferenceText | null | undefined
): { name: string; description: string | null } {
  if (locale !== "vi") return english;
  return {
    name: localized(
      english.name,
      currentStored(stored, "name", english.name) ??
        referenceVietnamese(english.name, reference?.name),
      locale
    ),
    description: localized(
      english.description,
      currentStored(stored, "description", english.description) ??
        referenceVietnamese(english.description, reference?.description),
      locale
    ),
  };
}

/** One row's name in the page's language, by the same order of preference. */
export function localizedName(
  locale: Locale,
  english: string,
  stored: StoredVietnamese | null | undefined,
  reference: ReferenceText | null | undefined
): string {
  return localizedText(locale, { name: english, description: null }, stored, reference).name;
}

/** True when a Vietnamese name exists for this row: a current stored one, or a reviewed one. */
export function hasVietnameseName(
  english: string,
  stored: StoredVietnamese | null | undefined,
  reference: ReferenceText | null | undefined
): boolean {
  return (
    currentStored(stored, "name", english) !== null ||
    referenceVietnamese(english, reference?.name) !== null
  );
}

// ---------------------------------------------------------------- reading

/**
 * Why a read or a write failed, without anything from the database's message: the error's
 * code (Prisma's "P2021", or "unknown"), and whether it means "the table is not there".
 * "Not there" is the table or a column missing (P2021, P2022), or a database client generated
 * before the model existed (the delegate is undefined, a TypeError).
 */
export function vietnameseFailure(error: unknown): { code: string; missing: boolean } {
  const raw = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  const code = typeof raw === "string" && /^[A-Z0-9_]{1,24}$/.test(raw) ? raw : "unknown";
  const missing = code === "P2021" || code === "P2022" || error instanceof TypeError;
  return { code, missing };
}

export const VIETNAMESE_TABLE_MISSING_LOG =
  "[catalog] The Vietnamese catalog text table is not there (apply migration 0011); the built-in wording and English are shown.";

export function vietnameseReadFailedLog(code: string): string {
  return `[catalog] Vietnamese catalog text could not be read (error code ${code}); the built-in wording and English are shown for this page.`;
}

/** How long the read is skipped after the table was found missing, so it is not retried on every page. */
export const VIETNAMESE_READ_HOLD_MS = 60_000;

export type VietnameseTextReader = (
  kind: VietnameseTextKind,
  ids: readonly string[]
) => Promise<StoredVietnameseRow[]>;

export interface VietnameseReadState {
  /** Until this time (ms) the read is not tried again. Set only when the table is missing. */
  skipUntil: number;
}

export function newVietnameseReadState(): VietnameseReadState {
  return { skipUntil: 0 };
}

function wantedIds(ids: ReadonlyArray<string | null | undefined>): string[] {
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))];
}

function byRow(rows: readonly StoredVietnameseRow[]): Map<string, StoredVietnamese> {
  const found = new Map<string, StoredVietnamese>();
  for (const row of rows) {
    const name = tidyText(row.name) || null;
    const description = tidyText(row.description) || null;
    if (!name && !description) continue;
    found.set(row.rowId, {
      name,
      nameFor: name ? (row.nameFor ?? null) : null,
      description,
      descriptionFor: description ? (row.descriptionFor ?? null) : null,
    });
  }
  return found;
}

/**
 * The shop's read. Stored Vietnamese text by row id; rows with nothing usable are left out.
 * Never throws. A missing table gives an empty map, one fixed log line, and no further tries
 * for a minute. Any other failure gives an empty map for this one read, is logged with its
 * code, and is tried again on the next read.
 */
export async function readVietnameseText(
  kind: VietnameseTextKind,
  ids: ReadonlyArray<string | null | undefined>,
  reader: VietnameseTextReader,
  state: VietnameseReadState,
  log: (line: string) => void,
  now: () => number = Date.now
): Promise<Map<string, StoredVietnamese>> {
  const wanted = wantedIds(ids);
  if (wanted.length === 0 || now() < state.skipUntil) return new Map();
  try {
    return byRow(await reader(kind, wanted));
  } catch (error: unknown) {
    const failure = vietnameseFailure(error);
    if (failure.missing) {
      // Several reads of one page can fail together; say it once.
      if (now() >= state.skipUntil) log(VIETNAMESE_TABLE_MISSING_LOG);
      state.skipUntil = now() + VIETNAMESE_READ_HOLD_MS;
    } else {
      log(vietnameseReadFailedLog(failure.code));
    }
    return new Map();
  }
}

export type StrictVietnameseRead =
  | { ok: true; rows: Map<string, StoredVietnamese> }
  /** `missing`: the table is not there yet (migration 0011). Otherwise the read itself failed. */
  | { ok: false; missing: boolean; code: string };

/**
 * Admin's read. It says when it failed, and is never skipped: an admin form must know the
 * difference between "nothing is stored" and "we could not look".
 */
export async function strictVietnameseRead(
  kind: VietnameseTextKind,
  ids: ReadonlyArray<string | null | undefined>,
  reader: VietnameseTextReader
): Promise<StrictVietnameseRead> {
  const wanted = wantedIds(ids);
  if (wanted.length === 0) return { ok: true, rows: new Map() };
  try {
    return { ok: true, rows: byRow(await reader(kind, wanted)) };
  } catch (error: unknown) {
    return { ok: false, ...vietnameseFailure(error) };
  }
}

/** What an admin page says in place of the Vietnamese fields when they could not be loaded. */
export function vietnameseUnavailableNote(read: { missing: boolean }): string {
  return read.missing
    ? "Vietnamese text can be entered here after the latest database update (migration 0011) is applied. Until then the Vietnamese pages show the built-in wording, or English."
    : "The Vietnamese text could not be loaded just now, so it is not shown. Saving this form leaves it exactly as it is. Reload the page to edit it.";
}

// ---------------------------------------------------------------- admin forms

export const VIETNAMESE_NAME_MAX = 140;
export const VIETNAMESE_DESCRIPTION_MAX = 1000;

/** What one Vietnamese field of an admin form starts with. */
export interface VietnameseFieldState {
  /** The stored text, current or not. Empty when nothing is stored. */
  value: string;
  /** The stored text was written for an English text that has since changed. */
  stale: boolean;
  /** The reviewed wording the shop shows while the field is empty. Never the field's value. */
  builtIn: string | null;
}

/**
 * How a Vietnamese field is drawn. The reviewed wording is only ever a hint beside the field:
 * it is not the field's value, so saving the form for another reason never stores it.
 */
export function vietnameseFieldState(
  field: StoredField,
  english: string | null | undefined,
  stored: StoredVietnamese | null | undefined,
  reference: ReferenceText | null | undefined
): VietnameseFieldState {
  const text = tidyText(field === "name" ? stored?.name : stored?.description);
  return {
    value: text,
    stale: storedIsStale(stored, field, english),
    builtIn: referenceVietnamese(english, field === "name" ? reference?.name : reference?.description),
  };
}

/** Said beside a field whose stored text was written for a different English text. */
export const VIETNAMESE_STALE_NOTE =
  "The English changed; check the Vietnamese. It is not shown on the Vietnamese pages until you change it, or tick the box to keep it.";
export const VIETNAMESE_KEEP_LABEL = "Keep this Vietnamese for the new English";

/** One Vietnamese field as an admin form posts it. */
export interface VietnameseFieldPost {
  /** The field's value. Undefined when the form does not carry the field. */
  posted: unknown;
  /** What the field held when the form was drawn. */
  was: unknown;
  /** The form was drawn with the stale note for this field. */
  stale: boolean;
  /** "Keep this Vietnamese for the new English" was ticked. */
  keep: boolean;
}

export interface VietnameseFormPost {
  /** True only when the form was drawn with the Vietnamese fields, from a read that worked. */
  loaded: boolean;
  name: VietnameseFieldPost;
  description: VietnameseFieldPost;
}

/** What to store: only the fields named here are written. `text: null` clears a field. */
export interface VietnameseChange {
  name?: { text: string | null; english: string };
  description?: { text: string | null; english: string | null };
}

export type VietnameseChangeResult =
  | { ok: true; change: VietnameseChange }
  | { ok: false; message: string };

/**
 * Decides what an admin save does to the stored Vietnamese text. Checked before anything is
 * written. The rules, per field:
 *  - the form was not drawn with the Vietnamese fields (the read failed, or an older page):
 *    nothing is touched;
 *  - the field is not in the form: nothing is touched;
 *  - the field still holds what it was drawn with: nothing is touched. So a save made for
 *    another reason never rewrites it, and if that save changed the English, the Vietnamese
 *    stays tied to the old English and stops being shown;
 *  - the field was changed: the new text is stored for the row's English as it is after this
 *    save. An emptied field is stored as "none";
 *  - the field was stale and "keep" was ticked: the same text is stored for the new English.
 */
export function planVietnameseChange(
  form: VietnameseFormPost | null | undefined,
  english: { name: string; description: string | null },
  limits: { nameMax?: number; descriptionMax?: number; nameLabel?: string } = {}
): VietnameseChangeResult {
  const change: VietnameseChange = {};
  if (!form || !form.loaded) return { ok: true, change };
  const nameMax = limits.nameMax ?? VIETNAMESE_NAME_MAX;
  const descriptionMax = limits.descriptionMax ?? VIETNAMESE_DESCRIPTION_MAX;
  const label = limits.nameLabel ?? "name";

  const decide = (post: VietnameseFieldPost, max: number, what: string) => {
    if (typeof post.posted !== "string") return { ok: true as const, write: false as const };
    const text = tidyText(post.posted);
    if ([...text].length > max) {
      return { ok: false as const, message: `Keep the Vietnamese ${what} to ${max} characters.` };
    }
    const was = tidyText(typeof post.was === "string" ? post.was : "");
    const unchanged = text === was;
    if (unchanged && !(post.stale && post.keep && text.length > 0)) {
      return { ok: true as const, write: false as const };
    }
    return { ok: true as const, write: true as const, text: text || null };
  };

  const name = decide(form.name, nameMax, label);
  if (!name.ok) return { ok: false, message: name.message };
  const description = decide(form.description, descriptionMax, "description");
  if (!description.ok) return { ok: false, message: description.message };
  if (name.write) change.name = { text: name.text, english: tidyText(english.name) };
  if (description.write) {
    change.description = { text: description.text, english: tidyText(english.description) || null };
  }
  return { ok: true, change };
}

export function changeIsEmpty(change: VietnameseChange): boolean {
  return change.name === undefined && change.description === undefined;
}

/** The names of the form fields, shared by the admin forms and the actions that read them. */
export const VIETNAMESE_FORM_FIELDS = {
  loaded: "viLoaded",
  name: "nameVi",
  description: "descriptionVi",
} as const;

/** Reads the Vietnamese fields out of a posted admin form. */
export function readVietnameseForm(get: (name: string) => unknown): VietnameseFormPost {
  const field = (name: string): VietnameseFieldPost => {
    const posted = get(name);
    return {
      posted: typeof posted === "string" ? posted.slice(0, 4000) : undefined,
      was: get(`${name}Was`),
      stale: get(`${name}Stale`) === "1",
      keep: get(`${name}Keep`) === "on",
    };
  };
  return {
    loaded: get(VIETNAMESE_FORM_FIELDS.loaded) === "1",
    name: field(VIETNAMESE_FORM_FIELDS.name),
    description: field(VIETNAMESE_FORM_FIELDS.description),
  };
}

/** Said in admin when the English text was saved and the Vietnamese text could not be. */
export function vietnameseNotSavedNote(failure: { missing: boolean; code: string }): string {
  return failure.missing
    ? "The Vietnamese text could not be stored. Apply the latest database update (migration 0011), then save again."
    : `The Vietnamese text could not be stored (error code ${failure.code}). It is unchanged; try again.`;
}

// ---------------------------------------------------------------- filling from the reviewed list

export interface FillCandidate {
  kind: VietnameseTextKind;
  rowId: string;
  /** For the report only. */
  label: string;
  english: { name: string; description: string | null };
  stored: StoredVietnamese | null;
  reference: ReferenceText | null;
  /** Earlier reviewed wordings of this row that the reference list has since replaced. */
  superseded?: SupersededVietnamese | null;
}

/** Reviewed Vietnamese wordings that were replaced in the reference list, per field. */
export interface SupersededVietnamese {
  name?: readonly string[];
  description?: readonly string[];
}

export interface FillWrite {
  kind: VietnameseTextKind;
  rowId: string;
  label: string;
  /** Only the fields that are filled. Each carries the English it is written for. */
  change: VietnameseChange;
  filled: StoredField[];
  /** Fields whose stored text was an untouched earlier reviewed wording, brought up to date. */
  replaced: StoredField[];
}

/**
 * What the fill script would store. A field is filled only while nothing at all is stored in
 * it and the row's English still reads exactly as the reviewed list has it. Rows with
 * nothing to write are left out.
 *
 * A stored Vietnamese text is replaced in one case only: it still reads exactly as an earlier
 * reviewed wording that the list has since replaced (`superseded`), it was written for the
 * English the row still has, and that English is still the reviewed list's. Any other stored
 * text, current or not, typed in admin or corrected there, is never replaced.
 */
/** True when a stored text is, word for word, an earlier reviewed wording and not the current one. */
function isSupersededWording(stored: string, current: string, earlier: readonly string[] | undefined): boolean {
  if (!earlier || stored === tidyText(current)) return false;
  return earlier.some((wording) => tidyText(wording) === stored);
}

export function planVietnameseFill(candidates: readonly FillCandidate[]): FillWrite[] {
  const writes: FillWrite[] = [];
  for (const candidate of candidates) {
    const change: VietnameseChange = {};
    const filled: StoredField[] = [];
    const replaced: StoredField[] = [];
    const storedName = tidyText(candidate.stored?.name);
    const nameText = referenceVietnamese(candidate.english.name, candidate.reference?.name);
    if (nameText) {
      if (!storedName) {
        change.name = { text: nameText, english: tidyText(candidate.english.name) };
        filled.push("name");
      } else if (
        isSupersededWording(storedName, nameText, candidate.superseded?.name) &&
        tidyText(candidate.stored?.nameFor) === tidyText(candidate.english.name)
      ) {
        change.name = { text: nameText, english: tidyText(candidate.english.name) };
        replaced.push("name");
      }
    }
    const storedDescription = tidyText(candidate.stored?.description);
    const descriptionText = referenceVietnamese(candidate.english.description, candidate.reference?.description);
    if (descriptionText) {
      if (!storedDescription) {
        change.description = { text: descriptionText, english: tidyText(candidate.english.description) || null };
        filled.push("description");
      } else if (
        isSupersededWording(storedDescription, descriptionText, candidate.superseded?.description) &&
        tidyText(candidate.stored?.descriptionFor) === tidyText(candidate.english.description)
      ) {
        change.description = { text: descriptionText, english: tidyText(candidate.english.description) || null };
        replaced.push("description");
      }
    }
    if (filled.length > 0 || replaced.length > 0) {
      writes.push({ kind: candidate.kind, rowId: candidate.rowId, label: candidate.label, change, filled, replaced });
    }
  }
  return writes;
}

/**
 * A change as the columns to write. Shared by the shop's store and the fill script so both
 * write a field and the English it was written for together, or not at all.
 */
export function changeColumns(change: VietnameseChange): {
  name?: string | null;
  nameFor?: string | null;
  description?: string | null;
  descriptionFor?: string | null;
} {
  return {
    ...(change.name
      ? { name: change.name.text, nameFor: change.name.text ? change.name.english : null }
      : {}),
    ...(change.description
      ? {
          description: change.description.text,
          descriptionFor: change.description.text ? (change.description.english ?? "") : null,
        }
      : {}),
  };
}
