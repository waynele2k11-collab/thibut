/**
 * How the shop reads the category tree and old addresses when the database is not in the
 * expected state. No database and no framework here: the readers are passed in, so the
 * behaviour is tested with fakes.
 *
 * Deploy order is "apply the migration, then deploy". If the code does go live first, these
 * functions keep the shop working:
 *  - the tree is read with the columns that existed before migration 0008 (real names,
 *    order and hidden categories; descriptions from the reference list);
 *  - a missing redirect table means "no redirect", never an error page.
 */
import {
  buildCategoryTree,
  seedCategoryTree,
  subcategorySegment,
  type CategoryTree,
  type CategoryTreeRow,
} from "./categoryTree";
import { isDivisionSlug } from "./divisions";
import { categoryPath } from "../shop-paths";

export const CATEGORY_TREE_LEGACY_LOG =
  "[catalog] Category columns from migration 0008 are missing; reading categories without descriptions. Apply the migration.";
export const CATEGORY_TREE_FALLBACK_LOG =
  "[catalog] Category tree could not be read from the database; using the built-in list.";
export const CATEGORY_REDIRECT_SKIPPED_LOG =
  "[catalog] Old category addresses could not be looked up; no redirect was made.";

/** How long the full read is skipped after it failed, so a missing column is not retried on every page. */
export const LEGACY_READ_HOLD_MS = 60_000;

export interface TreeReaders {
  /** All rows with the columns added by migration 0008. Throws when they are missing. */
  full(): Promise<CategoryTreeRow[]>;
  /** All rows with the columns that existed before it. */
  legacy(): Promise<CategoryTreeRow[]>;
}

export interface TreeReadState {
  /** Until this time (ms) the full read is not tried again. */
  legacyUntil: number;
}

export function newTreeReadState(): TreeReadState {
  return { legacyUntil: 0 };
}

/**
 * Reads the tree. Order of preference: the full read; the pre-0008 read (one fixed log line
 * the first time, then quietly for a minute); the built-in list (one fixed log line).
 * Never throws.
 */
export async function readCategoryTree(
  readers: TreeReaders,
  state: TreeReadState,
  log: (line: string) => void,
  now: () => number = Date.now
): Promise<CategoryTree> {
  if (now() >= state.legacyUntil) {
    try {
      return buildCategoryTree(await readers.full());
    } catch {
      state.legacyUntil = now() + LEGACY_READ_HOLD_MS;
      log(CATEGORY_TREE_LEGACY_LOG);
    }
  }
  try {
    return buildCategoryTree(await readers.legacy());
  } catch {
    log(CATEGORY_TREE_FALLBACK_LOG);
    return seedCategoryTree();
  }
}

export interface RedirectReaders {
  /** Where an old stored slug leads now. May throw (table missing, database down). */
  findTarget(fromSlug: string): Promise<{ division: string; storedSlug: string } | null>;
  loadTree(): Promise<CategoryTree>;
}

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The current address for an old one, as a site path, or null. Never throws: a missing
 * redirect table (migration 0008 not applied yet) or a database error means "no redirect",
 * and the page answers "not found" as it would for any unknown address.
 */
export async function resolveCategoryRedirectPath(
  readers: RedirectReaders,
  division: string,
  segment: string,
  log: (line: string) => void
): Promise<string | null> {
  if (!isDivisionSlug(division) || !SEGMENT.test(segment) || segment.length > 80) return null;
  try {
    const target = await readers.findTarget(`${division}-${segment}`);
    if (!target || !isDivisionSlug(target.division)) return null;
    const tree = await readers.loadTree();
    // Only redirect to something a visitor can open.
    if (!tree.divisions.some((d) => d.slug === target.division)) return null;
    return categoryPath(target.division, subcategorySegment(target.division, target.storedSlug));
  } catch {
    log(CATEGORY_REDIRECT_SKIPPED_LOG);
    return null;
  }
}
