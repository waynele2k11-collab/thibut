/**
 * Reading the real width and height of catalog variants (columns added by migration 0009)
 * without breaking a page when they are not there. No database and no framework here: the
 * reader is passed in, so the behaviour is tested with fakes.
 *
 * Deploy order is "apply the migration, then deploy". If the code does go live first, or the
 * read fails for any other reason, every size is simply shown by its name, as it was before.
 */
import { usableDimensions, type DimensionsMm } from "./sizeLabel";

export const VARIANT_DIMENSIONS_SKIPPED_LOG =
  "[catalog] Variant dimensions could not be read (is migration 0009 applied?); sizes are shown by name only.";

/** How long the read is skipped after it failed, so a missing column is not retried on every page. */
export const DIMENSIONS_READ_HOLD_MS = 60_000;

export interface VariantDimensionsRow {
  id: string;
  widthMm: number | null;
  heightMm: number | null;
}

export type VariantDimensionsReader = (ids: readonly string[]) => Promise<VariantDimensionsRow[]>;

export interface DimensionsReadState {
  /** Until this time (ms) the read is not tried again. */
  skipUntil: number;
}

export function newDimensionsReadState(): DimensionsReadState {
  return { skipUntil: 0 };
}

/**
 * Dimensions by variant id. Variants with no stored dimensions are left out. Never throws:
 * a failed read gives an empty map and one fixed log line, then stays quiet for a minute.
 */
export async function readVariantDimensions(
  ids: ReadonlyArray<string | null | undefined>,
  reader: VariantDimensionsReader,
  state: DimensionsReadState,
  log: (line: string) => void,
  now: () => number = Date.now
): Promise<Map<string, DimensionsMm>> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))];
  const found = new Map<string, DimensionsMm>();
  if (wanted.length === 0 || now() < state.skipUntil) return found;
  try {
    for (const row of await reader(wanted)) {
      const dimensions = usableDimensions(row);
      if (dimensions) found.set(row.id, dimensions);
    }
    return found;
  } catch {
    state.skipUntil = now() + DIMENSIONS_READ_HOLD_MS;
    log(VARIANT_DIMENSIONS_SKIPPED_LOG);
    return new Map();
  }
}
