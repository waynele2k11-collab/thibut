/**
 * How a design is made: its material and finish. Pure: no database, no framework.
 *
 * Founder's decision (17 December 2026): a piece is made one of three ways, depending on the
 * design: cast resin, clear acrylic with a UV print, or clear acrylic engraved. Each design
 * says which on its own page; the shop's general wording names no single material.
 *
 * The value lives in the DesignMaterial table (migration 0020), one row per design. No row is
 * "not set": the design's page then says the material and finish are confirmed before the
 * piece is made. A value that is not one of the three is never stored and never shown.
 */

export const MATERIAL_FINISHES = ["RESIN", "ACRYLIC_UV_PRINT", "ACRYLIC_ENGRAVED"] as const;
export type MaterialFinish = (typeof MATERIAL_FINISHES)[number];

/** The name of the field in the admin forms and in the upload's details. */
export const MATERIAL_FINISH_FIELD = "materialFinish";

export function isMaterialFinish(value: unknown): value is MaterialFinish {
  return typeof value === "string" && (MATERIAL_FINISHES as readonly string[]).includes(value);
}

/** A stored value as the shop reads it: one of the three, or null for anything else. */
export function materialFinishOr(value: unknown): MaterialFinish | null {
  return isMaterialFinish(value) ? value : null;
}

export type MaterialFinishChoice =
  /** `value: null` is the admin's "Not set". */
  | { ok: true; value: MaterialFinish | null }
  | { ok: false; message: string };

export const MATERIAL_FINISH_INVALID = "Choose a material and finish from the list, or “Not set”.";

/**
 * What an admin form or the upload's details sent. Nothing, null or an empty string is
 * "Not set"; one of the three codes is that code; anything else is refused, never guessed.
 */
export function parseMaterialFinish(posted: unknown): MaterialFinishChoice {
  if (posted === undefined || posted === null) return { ok: true, value: null };
  if (typeof posted !== "string") return { ok: false, message: MATERIAL_FINISH_INVALID };
  const text = posted.trim();
  if (text === "") return { ok: true, value: null };
  return isMaterialFinish(text) ? { ok: true, value: text } : { ok: false, message: MATERIAL_FINISH_INVALID };
}

/** Admin wording (English only). */
export const MATERIAL_FINISH_ADMIN_LABEL = "Material and finish";
export const MATERIAL_FINISH_ADMIN_NOT_SET = "Not set (the page says it is confirmed before making)";
export const MATERIAL_FINISH_ADMIN_NAMES: Readonly<Record<MaterialFinish, string>> = {
  RESIN: "Resin (clear cast resin)",
  ACRYLIC_UV_PRINT: "Acrylic, UV printed",
  ACRYLIC_ENGRAVED: "Acrylic, engraved",
};
export const MATERIAL_FINISH_ADMIN_HINT =
  "Shown on the design’s page in English and Vietnamese. Choose how this design is made; leave “Not set” while it is undecided.";

/** The sentences of the shop's dictionary this line is built from (src/i18n/en.ts, vi.ts). */
export interface MaterialFinishWords {
  materialLabel: string;
  materialNotSet: string;
  material: Readonly<Record<MaterialFinish, string>>;
}

/**
 * The one line a design page shows: "Material and finish: Clear acrylic, UV printed". With
 * no value (or one that is not of the three) it says the choice is confirmed before making.
 */
export function materialFinishLine(
  words: MaterialFinishWords,
  value: unknown
): { label: string; text: string; line: string } {
  const known = materialFinishOr(value);
  const text = known ? words.material[known] : words.materialNotSet;
  return { label: words.materialLabel, text, line: `${words.materialLabel}: ${text}` };
}

// ---------------------------------------------------------------- reading

export const MATERIAL_FINISH_SKIPPED_LOG =
  "[catalog] Material and finish could not be read (is migration 0020 applied?); design pages say it is confirmed before making.";

/** How long the shop's read is skipped after it found the table missing, so that is not retried on every page. */
export const MATERIAL_FINISH_READ_HOLD_MS = 60_000;

export interface MaterialFinishRow {
  designId: string;
  materialFinish: string;
}

export type MaterialFinishReader = (designIds: readonly string[]) => Promise<MaterialFinishRow[]>;

export interface MaterialFinishReadState {
  /** Until this time (ms) the read is not tried again. */
  skipUntil: number;
}

export function newMaterialFinishReadState(): MaterialFinishReadState {
  return { skipUntil: 0 };
}

function wantedIds(ids: ReadonlyArray<string | null | undefined>): string[] {
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))];
}

function byDesign(rows: readonly MaterialFinishRow[]): Map<string, MaterialFinish> {
  const found = new Map<string, MaterialFinish>();
  for (const row of rows) {
    const value = materialFinishOr(row.materialFinish);
    if (value) found.set(row.designId, value);
  }
  return found;
}

/** Logged when the read failed for a reason other than a missing table; the next page tries again. */
export const MATERIAL_FINISH_READ_FAILED_LOG =
  "[catalog] Material and finish could not be read just now; this page says it is confirmed before making.";

/**
 * True when the failure means "migration 0020 has not been applied here": Prisma's codes for
 * a missing table (P2021) or column (P2022), or a database client generated before the model
 * existed (a TypeError). The same test as the Personalized template read uses.
 */
export function isMaterialFinishSchemaMissing(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : null;
  return code === "P2021" || code === "P2022";
}

/**
 * The shop's read: material and finish by design id; designs with none are left out. Never
 * throws: a failed read gives an empty map, so the page shows the "not set" line. Only a
 * missing table or column holds further reads back for a minute (it will not appear on its
 * own, so it is not retried on every page). Any other failure, such as a dropped connection,
 * is logged and the very next page reads again (review L6).
 */
export async function readMaterialFinish(
  ids: ReadonlyArray<string | null | undefined>,
  reader: MaterialFinishReader,
  state: MaterialFinishReadState,
  log: (line: string) => void,
  now: () => number = Date.now
): Promise<Map<string, MaterialFinish>> {
  const wanted = wantedIds(ids);
  if (wanted.length === 0 || now() < state.skipUntil) return new Map();
  try {
    return byDesign(await reader(wanted));
  } catch (error: unknown) {
    if (isMaterialFinishSchemaMissing(error)) {
      state.skipUntil = now() + MATERIAL_FINISH_READ_HOLD_MS;
      log(MATERIAL_FINISH_SKIPPED_LOG);
    } else {
      log(MATERIAL_FINISH_READ_FAILED_LOG);
    }
    return new Map();
  }
}

export type StrictMaterialFinishRead =
  | { ok: true; values: Map<string, MaterialFinish> }
  | { ok: false };

/**
 * Admin's read. It says when it failed, and is never skipped: a form must know the difference
 * between "not set" and "we could not look", so a failure is never saved as "Not set".
 */
export async function strictMaterialFinishRead(
  ids: ReadonlyArray<string | null | undefined>,
  reader: MaterialFinishReader
): Promise<StrictMaterialFinishRead> {
  const wanted = wantedIds(ids);
  if (wanted.length === 0) {
    // Asked anyway with no ids, so "the table is missing" is known before the first design exists.
    try {
      await reader([]);
      return { ok: true, values: new Map() };
    } catch {
      return { ok: false };
    }
  }
  try {
    return { ok: true, values: byDesign(await reader(wanted)) };
  } catch {
    return { ok: false };
  }
}

/** Said in an admin form in place of the field when the value could not be loaded. */
export const MATERIAL_FINISH_UNAVAILABLE_NOTE =
  "Material and finish can be chosen here after the latest database update (migration 0020) is applied. Saving this form leaves it as it is.";

/** Said after a save whose material and finish could not be stored. */
export const MATERIAL_FINISH_NOT_SAVED_NOTE =
  "Its material and finish could not be stored. Apply the latest database update (migration 0020), then save again.";

/** The field of an admin form that was drawn with the choice (so an absent field changes nothing). */
export const MATERIAL_FINISH_LOADED_FIELD = "materialFinishLoaded";

/**
 * What an admin form asks for. `change: false` when the form was drawn without the field (the
 * read failed): nothing is written then, whatever else the form carries.
 */
export function readMaterialFinishForm(
  get: (name: string) => unknown
): { ok: true; change: false } | { ok: true; change: true; value: MaterialFinish | null } | { ok: false; message: string } {
  if (get(MATERIAL_FINISH_LOADED_FIELD) !== "1") return { ok: true, change: false };
  const parsed = parseMaterialFinish(get(MATERIAL_FINISH_FIELD));
  return parsed.ok ? { ok: true, change: true, value: parsed.value } : parsed;
}
