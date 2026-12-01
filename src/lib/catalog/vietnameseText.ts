/**
 * Vietnamese wording for catalog text, and how it is chosen. Pure: no database, no framework.
 *
 * English is the text every row has. Vietnamese is optional and lives in the CatalogTextVi
 * table (migration 0011). On a Vietnamese page the order of preference for one piece of text is:
 *   1. the Vietnamese text stored for the row;
 *   2. the reviewed wording in vietnameseReference.ts, while the row's English still reads
 *      exactly as that list has it;
 *   3. the English text.
 * On an English page it is always the English text.
 *
 * Deploy order is "apply the migration, then deploy". If the code does go live first, or the
 * read fails for any other reason, steps 2 and 3 still apply and no page fails.
 */
import type { Locale } from "@/i18n/locale";
import type { ReferencePair, ReferenceText } from "./vietnameseReference";

export const VIETNAMESE_TEXT_KINDS = ["CATEGORY", "DESIGN", "PRODUCT"] as const;
export type VietnameseTextKind = (typeof VIETNAMESE_TEXT_KINDS)[number];

export interface VietnameseText {
  name: string | null;
  description: string | null;
}

export interface VietnameseTextRow extends VietnameseText {
  rowId: string;
}

function tidy(text: string | null | undefined): string {
  return typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
}

/** The text in the page's language: the Vietnamese one on a Vietnamese page when there is one. */
export function localized(
  english: string,
  vietnamese: string | null | undefined,
  locale: Locale
): string;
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
  const text = tidy(vietnamese);
  return text.length > 0 ? text : english;
}

/** The reviewed wording for this English text, or null when the English has been changed. */
export function referenceVietnamese(
  english: string | null | undefined,
  pair: ReferencePair | null | undefined
): string | null {
  if (!pair) return null;
  return tidy(english) === tidy(pair.english) && tidy(english).length > 0 ? pair.vietnamese : null;
}

/**
 * One row's name and description in the page's language (see the order of preference above).
 * `stored` is the row's CatalogTextVi text, `reference` its entry in the reviewed list.
 */
export function localizedText(
  locale: Locale,
  english: { name: string; description: string | null },
  stored: VietnameseText | null | undefined,
  reference: ReferenceText | null | undefined
): { name: string; description: string | null } {
  if (locale !== "vi") return english;
  return {
    name: localized(
      english.name,
      tidy(stored?.name) || referenceVietnamese(english.name, reference?.name),
      locale
    ),
    description: localized(
      english.description,
      tidy(stored?.description) || referenceVietnamese(english.description, reference?.description),
      locale
    ),
  };
}

/** One row's name in the page's language, by the same order of preference. */
export function localizedName(
  locale: Locale,
  english: string,
  stored: VietnameseText | null | undefined,
  reference: ReferenceText | null | undefined
): string {
  return localizedText(locale, { name: english, description: null }, stored, reference).name;
}

// ---------------------------------------------------------------- reading, tolerantly

export const VIETNAMESE_TEXT_SKIPPED_LOG =
  "[catalog] Vietnamese catalog text could not be read (is migration 0011 applied?); the built-in wording and English are shown.";

/** How long the read is skipped after it failed, so a missing table is not retried on every page. */
export const VIETNAMESE_READ_HOLD_MS = 60_000;

export type VietnameseTextReader = (
  kind: VietnameseTextKind,
  ids: readonly string[]
) => Promise<VietnameseTextRow[]>;

export interface VietnameseReadState {
  /** Until this time (ms) the read is not tried again. */
  skipUntil: number;
}

export function newVietnameseReadState(): VietnameseReadState {
  return { skipUntil: 0 };
}

/**
 * Stored Vietnamese text by row id. Rows with nothing usable are left out. Never throws: a
 * failed read gives an empty map and one fixed log line, then stays quiet for a minute.
 */
export async function readVietnameseText(
  kind: VietnameseTextKind,
  ids: ReadonlyArray<string | null | undefined>,
  reader: VietnameseTextReader,
  state: VietnameseReadState,
  log: (line: string) => void,
  now: () => number = Date.now
): Promise<Map<string, VietnameseText>> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))];
  const found = new Map<string, VietnameseText>();
  if (wanted.length === 0 || now() < state.skipUntil) return found;
  try {
    for (const row of await reader(kind, wanted)) {
      const name = tidy(row.name) || null;
      const description = tidy(row.description) || null;
      if (name || description) found.set(row.rowId, { name, description });
    }
    return found;
  } catch {
    state.skipUntil = now() + VIETNAMESE_READ_HOLD_MS;
    log(VIETNAMESE_TEXT_SKIPPED_LOG);
    return new Map();
  }
}

// ---------------------------------------------------------------- admin input

export const VIETNAMESE_NAME_MAX = 140;
export const VIETNAMESE_DESCRIPTION_MAX = 1000;

export type VietnameseInputResult =
  | { ok: true; value: VietnameseText }
  | { ok: false; message: string };

/**
 * Reads the two optional Vietnamese fields of an admin form. Empty means "none": the English
 * text is shown. Line breaks and repeated spaces are folded to one space.
 */
export function checkVietnameseInput(
  rawName: unknown,
  rawDescription: unknown,
  limits: { nameMax?: number; descriptionMax?: number } = {}
): VietnameseInputResult {
  const name = tidy(typeof rawName === "string" ? rawName : "");
  const description = tidy(typeof rawDescription === "string" ? rawDescription : "");
  const nameMax = limits.nameMax ?? VIETNAMESE_NAME_MAX;
  const descriptionMax = limits.descriptionMax ?? VIETNAMESE_DESCRIPTION_MAX;
  if ([...name].length > nameMax) {
    return { ok: false, message: `Keep the Vietnamese name to ${nameMax} characters.` };
  }
  if ([...description].length > descriptionMax) {
    return { ok: false, message: `Keep the Vietnamese description to ${descriptionMax} characters.` };
  }
  return { ok: true, value: { name: name || null, description: description || null } };
}

/** Said in admin when the English text was saved and the Vietnamese text could not be. */
export const VIETNAMESE_NOT_SAVED_NOTE =
  "The Vietnamese text could not be stored. Apply the latest database update (migration 0011), then save again.";

// ---------------------------------------------------------------- filling from the reviewed list

export interface FillCandidate {
  kind: VietnameseTextKind;
  rowId: string;
  /** For the report only. */
  label: string;
  english: { name: string; description: string | null };
  stored: VietnameseText | null;
  reference: ReferenceText | null;
}

export interface FillWrite {
  kind: VietnameseTextKind;
  rowId: string;
  label: string;
  /** The whole text to store: what is already there plus what the list fills in. */
  text: VietnameseText;
  filled: ("name" | "description")[];
}

/**
 * What the fill script would store. A field is filled only while it is empty and the row's
 * English still reads exactly as the reviewed list has it; a stored Vietnamese text is never
 * replaced. Rows with nothing to fill are left out.
 */
export function planVietnameseFill(candidates: readonly FillCandidate[]): FillWrite[] {
  const writes: FillWrite[] = [];
  for (const candidate of candidates) {
    const storedName = tidy(candidate.stored?.name) || null;
    const storedDescription = tidy(candidate.stored?.description) || null;
    const name = storedName ?? referenceVietnamese(candidate.english.name, candidate.reference?.name);
    const description =
      storedDescription ??
      referenceVietnamese(candidate.english.description, candidate.reference?.description);
    const filled: ("name" | "description")[] = [];
    if (!storedName && name) filled.push("name");
    if (!storedDescription && description) filled.push("description");
    if (filled.length === 0) continue;
    writes.push({
      kind: candidate.kind,
      rowId: candidate.rowId,
      label: candidate.label,
      text: { name, description },
      filled,
    });
  }
  return writes;
}
