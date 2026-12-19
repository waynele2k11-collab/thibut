/**
 * Category administration use cases: create, rename, describe, hide, reorder, change address,
 * move to another division, move designs, delete; and the three divisions' own text, order
 * and visibility. Written against a port so the rules are tested without a database.
 *
 * Every function returns a sentence for the administrator. None of them throws on input.
 */
import {
  CATEGORY_DESCRIPTION_MAX,
  CATEGORY_NAME_MAX,
  checkCategoryDescription,
  checkCategoryName,
  checkDirection,
  checkDivision,
  checkTypedSegment,
  categorySegmentFromText,
  deleteDecision,
  firstFreeSegment,
  reorderIds,
  storedCategorySlug,
} from "./categoryRules";
import { subcategorySegment } from "./categoryTree";
import { isDivisionSlug, type DivisionSlug } from "./divisions";
import { categoryPath } from "../shop-paths";
import {
  changeIsEmpty,
  planVietnameseChange,
  vietnameseFailure,
  vietnameseNotSavedNote,
  type VietnameseChange,
  type VietnameseChangeResult,
  type VietnameseFormPost,
} from "./vietnameseText";

export interface CategoryRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  active: boolean;
  sortOrder: number;
  version: number;
  parentId: string | null;
  /** The stored slug of the parent; null for a division. */
  parentSlug: string | null;
}

export interface CategoryChangeEntry {
  categoryId: string | null;
  categorySlug: string;
  action:
    | "CREATED"
    | "UPDATED"
    | "HIDDEN"
    | "SHOWN"
    | "REORDERED"
    | "ADDRESS_CHANGED"
    | "MOVED_DIVISION"
    | "DESIGNS_MOVED"
    | "DELETED";
  detail: string;
  adminUserId: string | null;
}

export interface CategoryAdminStore {
  findById(id: string): Promise<CategoryRecord | null>;
  findBySlug(slug: string): Promise<CategoryRecord | null>;
  /** Children of a division (or the divisions themselves for null), in shop order. */
  listChildren(parentId: string | null): Promise<CategoryRecord[]>;
  /** The category an old address redirects to, or null. */
  findRedirect(fromSlug: string): Promise<{ categoryId: string } | null>;
  countDesigns(categoryId: string): Promise<number>;
  /** Custom requests that name this division and occasion. */
  countRequests(division: string, segment: string): Promise<number>;
  create(data: {
    slug: string;
    name: string;
    description: string | null;
    active: boolean;
    sortOrder: number;
    parentId: string;
  }): Promise<CategoryRecord | null>;
  /** Applies the change only if the row still has this version. False when it moved on. */
  update(
    id: string,
    version: number,
    data: { name?: string; description?: string | null; active?: boolean }
  ): Promise<boolean>;
  /** Writes positions 0, 1, 2… in the order given. */
  setOrder(orderedIds: readonly string[]): Promise<void>;
  /**
   * Gives the category a new stored slug (and parent, when it changes division) in one
   * transaction: the old slug becomes a redirect to it, a redirect that used the new slug is
   * removed, and custom requests that named the old address are pointed at the new one.
   * "stale" when the version moved on; "taken" when another category took the new address
   * in the same moment.
   */
  changeSlug(change: {
    id: string;
    version: number;
    fromSlug: string;
    toSlug: string;
    newParentId: string | null;
    newSortOrder: number | null;
    requestsFrom: { division: string; segment: string };
    requestsTo: { division: string; segment: string };
  }): Promise<"changed" | "stale" | "taken">;
  /** Moves every design of one category to another in one step. Returns the moved design ids. */
  moveDesigns(fromId: string, toId: string): Promise<string[]>;
  /**
   * Checks and deletes in one transaction: the row must still have this version, no design
   * may be attached and no custom request may name `requests`. A design or request that
   * arrives in the same instant makes this return false instead of losing its category.
   */
  remove(id: string, version: number, requests: { division: string; segment: string }): Promise<boolean>;
  log(entry: CategoryChangeEntry): Promise<void>;
  /**
   * Stores the named fields of a category's Vietnamese text (see VietnameseChange). Optional:
   * a store without it keeps English only. Throws when it cannot store.
   */
  saveVietnamese?(id: string, change: VietnameseChange): Promise<void>;
  /** Removes a deleted category's Vietnamese text. False when it could not; never throws. */
  removeVietnamese?(id: string): Promise<boolean>;
}

/**
 * The Vietnamese fields of a category form, as posted (readVietnameseForm). Left out, or
 * posted by a form that was drawn without them, means "leave the stored text as it is".
 */
export interface VietnameseFields {
  vietnamese?: VietnameseFormPost;
}

export interface CategoryAdminDeps {
  store: CategoryAdminStore;
  adminUserId: string | null;
}

export type CategoryAdminResult = { ok: true; message: string } | { ok: false; message: string };

const STALE = "This category was changed in another tab. Reload the page and try again.";
const ADDRESS_JUST_TAKEN = "That address was just taken by another category. Type a different one.";
export const MOVE_NEEDS_CONFIRMATION = "Tick the box to confirm before moving the designs.";
const NOT_FOUND = "Category not found.";

function fail(message: string): CategoryAdminResult {
  return { ok: false, message };
}

function done(message: string): CategoryAdminResult {
  return { ok: true, message };
}

/** Checked before anything is written, against the English text as it will be after the save. */
function checkVietnamese(
  input: VietnameseFields,
  english: { name: string; description: string | null }
): VietnameseChangeResult {
  return planVietnameseChange(input.vietnamese, english, {
    nameMax: CATEGORY_NAME_MAX,
    descriptionMax: CATEGORY_DESCRIPTION_MAX,
  });
}

/**
 * Stores the Vietnamese text after the category itself was saved (so the version check has
 * already passed: a stale tab never gets here). Returns the failure when it could not be
 * stored; the English change stays saved either way.
 */
async function storeVietnamese(
  deps: CategoryAdminDeps,
  id: string,
  change: VietnameseChange
): Promise<{ missing: boolean; code: string } | null> {
  if (changeIsEmpty(change) || !deps.store.saveVietnamese) return null;
  try {
    await deps.store.saveVietnamese(id, change);
    return null;
  } catch (error: unknown) {
    return vietnameseFailure(error);
  }
}

function vietnameseNotSaved(name: string, failure: { missing: boolean; code: string }): CategoryAdminResult {
  return fail(`${name} was saved, but its Vietnamese text was not. ${vietnameseNotSavedNote(failure)}`);
}

function parseVersion(raw: unknown): number | null {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!/^\d{1,9}$/.test(text)) return null;
  return Number.parseInt(text, 10);
}

function parseId(raw: unknown): string | null {
  const text = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(text) ? text : null;
}

async function log(deps: CategoryAdminDeps, entry: Omit<CategoryChangeEntry, "adminUserId">): Promise<void> {
  // The record is a convenience; a change that succeeded is never undone because of it.
  await deps.store.log({ ...entry, adminUserId: deps.adminUserId }).catch(() => undefined);
}

/** Loads a subcategory (a row with a division as parent) or says why not. */
async function loadSubcategory(
  deps: CategoryAdminDeps,
  rawId: unknown
): Promise<{ ok: true; row: CategoryRecord; division: DivisionSlug } | { ok: false; message: string }> {
  const id = parseId(rawId);
  if (!id) return { ok: false, message: NOT_FOUND };
  const row = await deps.store.findById(id);
  if (!row || row.parentId === null || !row.parentSlug || !isDivisionSlug(row.parentSlug)) {
    return { ok: false, message: NOT_FOUND };
  }
  return { ok: true, row, division: row.parentSlug };
}

async function loadDivision(
  deps: CategoryAdminDeps,
  rawId: unknown
): Promise<{ ok: true; row: CategoryRecord } | { ok: false; message: string }> {
  const id = parseId(rawId);
  if (!id) return { ok: false, message: "Division not found." };
  const row = await deps.store.findById(id);
  if (!row || row.parentId !== null || !isDivisionSlug(row.slug)) {
    return { ok: false, message: "Division not found." };
  }
  return { ok: true, row };
}

/** True when the stored slug is used by a category or reserved by an old address. */
async function storedSlugTaken(
  deps: CategoryAdminDeps,
  slug: string,
  allowRedirectOf: string | null
): Promise<boolean> {
  if (await deps.store.findBySlug(slug)) return true;
  const redirect = await deps.store.findRedirect(slug);
  return redirect !== null && redirect.categoryId !== allowRedirectOf;
}

// ── Subcategories ────────────────────────────────────────────────────────────

export async function createSubcategory(
  deps: CategoryAdminDeps,
  input: {
    division: unknown;
    name: unknown;
    description: unknown;
    address: unknown;
    active: boolean;
    position: unknown;
  } & VietnameseFields
): Promise<CategoryAdminResult> {
  const division = checkDivision(input.division);
  if (!division.ok) return fail(division.message);
  const name = checkCategoryName(input.name);
  if (!name.ok) return fail(name.message);
  const description = checkCategoryDescription(input.description);
  if (!description.ok) return fail(description.message);
  const typed = checkTypedSegment(input.address);
  if (!typed.ok) return fail(typed.message);
  const vietnamese = checkVietnamese(input, { name: name.value, description: description.value });
  if (!vietnamese.ok) return fail(vietnamese.message);

  const root = await deps.store.findBySlug(division.value);
  if (!root || root.parentId !== null) {
    return fail("That division is not in the database yet. Run the keepsake seed first.");
  }

  let segment: string | null;
  if (typed.value !== null) {
    // A typed address is used exactly, or refused with a reason the admin can act on.
    if (await storedSlugTaken(deps, storedCategorySlug(division.value, typed.value), null)) {
      return fail("That address is already used in this division. Type another, or leave it empty.");
    }
    segment = typed.value;
  } else {
    // No address typed: one is made from the name, numbered when the plain one is taken.
    segment = await firstFreeSegment(categorySegmentFromText(name.value), (candidate) =>
      storedSlugTaken(deps, storedCategorySlug(division.value, candidate), null)
    );
    if (segment === null) return fail("Too many categories share that name. Choose a different name.");
  }

  const siblings = await deps.store.listChildren(root.id);
  const atStart = input.position === "start";
  const created = await deps.store.create({
    slug: storedCategorySlug(division.value, segment),
    name: name.value,
    // "" is "no description, on purpose": the reference text is never filled in again.
    description: description.value ?? "",
    active: input.active,
    sortOrder: atStart ? -1 : siblings.length,
    parentId: root.id,
  });
  // Two tabs can pick the same free address at once; the unique slug lets only one in.
  if (!created) return fail("That address was just taken. Try again.");
  const order = atStart
    ? [created.id, ...siblings.map((s) => s.id)]
    : [...siblings.map((s) => s.id), created.id];
  await deps.store.setOrder(order);
  await log(deps, {
    categoryId: created.id,
    categorySlug: created.slug,
    action: "CREATED",
    detail: `Added "${name.value}" to ${root.name}${input.active ? "" : " (hidden)"}.`,
  });
  const notStored = await storeVietnamese(deps, created.id, vietnamese.change);
  if (notStored) return vietnameseNotSaved(name.value, notStored);
  return done(`${name.value} added to ${root.name}.`);
}

export async function updateSubcategory(
  deps: CategoryAdminDeps,
  input: { id: unknown; version: unknown; name: unknown; description: unknown; active: boolean } & VietnameseFields
): Promise<CategoryAdminResult> {
  const loaded = await loadSubcategory(deps, input.id);
  if (!loaded.ok) return fail(loaded.message);
  const version = parseVersion(input.version);
  if (version === null) return fail(STALE);
  const name = checkCategoryName(input.name);
  if (!name.ok) return fail(name.message);
  const description = checkCategoryDescription(input.description);
  if (!description.ok) return fail(description.message);
  const vietnamese = checkVietnamese(input, { name: name.value, description: description.value });
  if (!vietnamese.ok) return fail(vietnamese.message);

  const { row } = loaded;
  // Renaming never changes the address: links and stored references keep working.
  const changed = await deps.store.update(row.id, version, {
    name: name.value,
    // "" is "no description, on purpose": the reference text is never filled in again.
    description: description.value ?? "",
    active: input.active,
  });
  if (!changed) return fail(STALE);
  await log(deps, {
    categoryId: row.id,
    categorySlug: row.slug,
    action: row.active === input.active ? "UPDATED" : input.active ? "SHOWN" : "HIDDEN",
    detail:
      row.name === name.value
        ? `Saved "${name.value}"${row.active === input.active ? "" : input.active ? ", now shown" : ", now hidden"}.`
        : `Renamed "${row.name}" to "${name.value}".`,
  });
  const notStored = await storeVietnamese(deps, row.id, vietnamese.change);
  if (notStored) return vietnameseNotSaved(name.value, notStored);
  return done(
    row.active && !input.active
      ? `${name.value} is now hidden from the shop's listings, the forms and the Studio. Its designs keep their own pages and can still be bought from them.`
      : `${name.value} saved.`
  );
}

/**
 * "Change address" and "Move to another division" are the same operation: the stored slug
 * changes, and the old address redirects for good. With no address typed, a move keeps the
 * segment and a plain address change makes one from the current name.
 */
export async function changeSubcategoryAddress(
  deps: CategoryAdminDeps,
  input: { id: unknown; version: unknown; address: unknown; division: unknown }
): Promise<CategoryAdminResult> {
  const loaded = await loadSubcategory(deps, input.id);
  if (!loaded.ok) return fail(loaded.message);
  const version = parseVersion(input.version);
  if (version === null) return fail(STALE);
  const { row, division: fromDivision } = loaded;

  let toDivision: DivisionSlug = fromDivision;
  if (typeof input.division === "string" && input.division.length > 0) {
    const chosen = checkDivision(input.division);
    if (!chosen.ok) return fail(chosen.message);
    toDivision = chosen.value;
  }
  const typed = checkTypedSegment(input.address);
  if (!typed.ok) return fail(typed.message);

  const fromSegment = subcategorySegment(fromDivision, row.slug);
  const moving = toDivision !== fromDivision;
  let toSegment: string | null;
  if (typed.value !== null) {
    toSegment = typed.value;
    if (
      storedCategorySlug(toDivision, toSegment) !== row.slug &&
      (await storedSlugTaken(deps, storedCategorySlug(toDivision, toSegment), row.id))
    ) {
      return fail("That address is already used. Type another.");
    }
  } else if (moving) {
    toSegment = await firstFreeSegment(fromSegment, (candidate) =>
      storedSlugTaken(deps, storedCategorySlug(toDivision, candidate), row.id)
    );
  } else {
    const base = categorySegmentFromText(row.name);
    toSegment =
      base === fromSegment
        ? fromSegment
        : await firstFreeSegment(base, (candidate) =>
            storedSlugTaken(deps, storedCategorySlug(toDivision, candidate), row.id)
          );
  }
  if (toSegment === null) return fail("No free address was found. Type one.");
  const toSlug = storedCategorySlug(toDivision, toSegment);
  if (toSlug === row.slug) return fail("That is already this category's address. Nothing was changed.");

  let newParentId: string | null = null;
  let newSortOrder: number | null = null;
  let targetName = "";
  if (moving) {
    const target = await deps.store.findBySlug(toDivision);
    if (!target || target.parentId !== null) return fail("That division is not in the database.");
    newParentId = target.id;
    targetName = target.name;
    newSortOrder = (await deps.store.listChildren(target.id)).length;
  }

  const changed = await deps.store.changeSlug({
    id: row.id,
    version,
    fromSlug: row.slug,
    toSlug,
    newParentId,
    newSortOrder,
    requestsFrom: { division: fromDivision, segment: fromSegment },
    requestsTo: { division: toDivision, segment: toSegment },
  });
  if (changed === "taken") return fail(ADDRESS_JUST_TAKEN);
  if (changed !== "changed") return fail(STALE);
  if (moving && row.parentId) {
    // Close the gap the moved category left behind.
    const left = await deps.store.listChildren(row.parentId);
    await deps.store.setOrder(left.map((s) => s.id));
  }
  await log(deps, {
    categoryId: row.id,
    categorySlug: toSlug,
    action: moving ? "MOVED_DIVISION" : "ADDRESS_CHANGED",
    detail: `"${row.name}": ${categoryPath(fromDivision, fromSegment)} now redirects to ${categoryPath(toDivision, toSegment)}.`,
  });
  return done(
    moving
      ? `${row.name} moved to ${targetName}. The old address redirects to ${categoryPath(toDivision, toSegment)}.`
      : `${row.name} is now at ${categoryPath(toDivision, toSegment)}. The old address redirects there.`
  );
}

export async function moveSubcategoryPosition(
  deps: CategoryAdminDeps,
  input: { id: unknown; direction: unknown }
): Promise<CategoryAdminResult> {
  const loaded = await loadSubcategory(deps, input.id);
  if (!loaded.ok) return fail(loaded.message);
  const direction = checkDirection(input.direction);
  if (!direction.ok) return fail(direction.message);
  const { row } = loaded;
  const siblings = await deps.store.listChildren(row.parentId);
  const order = reorderIds(
    siblings.map((s) => s.id),
    row.id,
    direction.value
  );
  if (!order) return fail(`${row.name} is already ${direction.value === "up" ? "first" : "last"}.`);
  await deps.store.setOrder(order);
  await log(deps, {
    categoryId: row.id,
    categorySlug: row.slug,
    action: "REORDERED",
    detail: `Moved "${row.name}" ${direction.value}.`,
  });
  return done(`${row.name} moved ${direction.value}.`);
}

/**
 * Step one of "Move designs": checks the two categories and counts the designs, changing
 * nothing. The admin page then shows both names and the count and asks for a tick.
 */
export async function reviewMoveCategoryDesigns(
  deps: CategoryAdminDeps,
  input: { fromId: unknown; toId: unknown }
): Promise<
  | { ok: true; fromId: string; toId: string; fromName: string; toName: string; count: number }
  | { ok: false; message: string }
> {
  const from = await loadSubcategory(deps, input.fromId);
  if (!from.ok) return { ok: false, message: from.message };
  const to = await loadSubcategory(deps, input.toId);
  if (!to.ok) return { ok: false, message: "Choose the category to move the designs to." };
  if (from.row.id === to.row.id) return { ok: false, message: "Choose a different category to move the designs to." };
  const count = await deps.store.countDesigns(from.row.id);
  if (count === 0) return { ok: false, message: `${from.row.name} has no designs to move.` };
  return {
    ok: true,
    fromId: from.row.id,
    toId: to.row.id,
    fromName: from.row.name,
    toName: to.row.name,
    count,
  };
}

/**
 * Moves every design of one subcategory to another, so the first can then be deleted.
 * Needs the confirmation tick. The change record lists the moved design ids, so the move
 * can be reversed by hand.
 */
export async function moveCategoryDesigns(
  deps: CategoryAdminDeps,
  input: { fromId: unknown; toId: unknown; confirmed: boolean }
): Promise<CategoryAdminResult> {
  const from = await loadSubcategory(deps, input.fromId);
  if (!from.ok) return fail(from.message);
  const to = await loadSubcategory(deps, input.toId);
  if (!to.ok) return fail("Choose the category to move the designs to.");
  if (from.row.id === to.row.id) return fail("Choose a different category to move the designs to.");
  if (!input.confirmed) return fail(MOVE_NEEDS_CONFIRMATION);
  const movedIds = await deps.store.moveDesigns(from.row.id, to.row.id);
  const moved = movedIds.length;
  if (moved === 0) return fail(`${from.row.name} has no designs to move.`);
  await log(deps, {
    categoryId: from.row.id,
    categorySlug: from.row.slug,
    action: "DESIGNS_MOVED",
    detail: `Moved ${moved} design${moved === 1 ? "" : "s"} from "${from.row.name}" (${from.row.slug}) to "${to.row.name}" (${to.row.slug}). Design ids: ${movedIds.join(", ")}.`,
  });
  return done(
    `${moved} design${moved === 1 ? "" : "s"} moved from ${from.row.name} to ${to.row.name}.${
      to.row.active ? "" : ` ${to.row.name} is hidden, so they are not listed in the shop.`
    } The change record below lists them.`
  );
}

export async function deleteSubcategory(
  deps: CategoryAdminDeps,
  input: { id: unknown; version: unknown; confirmed: boolean }
): Promise<CategoryAdminResult> {
  const loaded = await loadSubcategory(deps, input.id);
  if (!loaded.ok) return fail(loaded.message);
  const version = parseVersion(input.version);
  if (version === null) return fail(STALE);
  if (!input.confirmed) return fail("Tick the box to confirm before deleting.");
  const { row, division } = loaded;

  const decision = deleteDecision({
    designs: await deps.store.countDesigns(row.id),
    requests: await deps.store.countRequests(division, subcategorySegment(division, row.slug)),
  });
  if (!decision.allowed) return fail(decision.message);

  // The store checks again and deletes in one transaction, so a design or a request saved
  // into it a moment ago makes the delete fail instead of losing its category.
  const removed = await deps.store.remove(row.id, version, {
    division,
    segment: subcategorySegment(division, row.slug),
  });
  if (!removed) {
    return fail(
      "The category changed, or gained a design or a custom request, while deleting. Reload the page and try again."
    );
  }
  if (row.parentId) {
    const left = await deps.store.listChildren(row.parentId);
    await deps.store.setOrder(left.map((s) => s.id));
  }
  await log(deps, {
    categoryId: row.id,
    categorySlug: row.slug,
    action: "DELETED",
    detail: `Deleted "${row.name}" (${row.slug}). It had no designs and no custom requests.`,
  });
  // Its Vietnamese text goes with it. The category is already gone, so a failure here is
  // said plainly and changes nothing else: the text is tied to an id that no longer exists.
  if (deps.store.removeVietnamese && !(await deps.store.removeVietnamese(row.id))) {
    return fail(
      `${row.name} was deleted, but its stored Vietnamese text could not be removed. It is not shown anywhere.`
    );
  }
  return done(`${row.name} deleted.`);
}

// ── Divisions ────────────────────────────────────────────────────────────────

export async function updateDivision(
  deps: CategoryAdminDeps,
  input: { id: unknown; version: unknown; name: unknown; description: unknown; active: boolean } & VietnameseFields
): Promise<CategoryAdminResult> {
  const loaded = await loadDivision(deps, input.id);
  if (!loaded.ok) return fail(loaded.message);
  const version = parseVersion(input.version);
  if (version === null) return fail(STALE);
  const name = checkCategoryName(input.name);
  if (!name.ok) return fail(name.message);
  const description = checkCategoryDescription(input.description);
  if (!description.ok) return fail(description.message);
  const vietnamese = checkVietnamese(input, { name: name.value, description: description.value });
  if (!vietnamese.ok) return fail(vietnamese.message);
  const { row } = loaded;

  const changed = await deps.store.update(row.id, version, {
    name: name.value,
    // "" is "no description, on purpose": the reference text is never filled in again.
    description: description.value ?? "",
    active: input.active,
  });
  if (!changed) return fail(STALE);
  await log(deps, {
    categoryId: row.id,
    categorySlug: row.slug,
    action: row.active === input.active ? "UPDATED" : input.active ? "SHOWN" : "HIDDEN",
    detail:
      row.name === name.value
        ? `Saved division "${name.value}"${row.active === input.active ? "" : input.active ? ", now shown" : ", now hidden"}.`
        : `Renamed division "${row.name}" to "${name.value}".`,
  });
  const notStored = await storeVietnamese(deps, row.id, vietnamese.change);
  if (notStored) return vietnameseNotSaved(name.value, notStored);
  return done(
    row.active && !input.active
      ? `${name.value} is now hidden: its menu item, its pages and its designs in the listings are off. Its designs keep their own pages and can still be bought from them.`
      : `${name.value} saved.`
  );
}

export async function moveDivisionPosition(
  deps: CategoryAdminDeps,
  input: { id: unknown; direction: unknown }
): Promise<CategoryAdminResult> {
  const loaded = await loadDivision(deps, input.id);
  if (!loaded.ok) return fail(loaded.message);
  const direction = checkDirection(input.direction);
  if (!direction.ok) return fail(direction.message);
  const roots = (await deps.store.listChildren(null)).filter((r) => isDivisionSlug(r.slug));
  const order = reorderIds(
    roots.map((r) => r.id),
    loaded.row.id,
    direction.value
  );
  if (!order) return fail(`${loaded.row.name} is already ${direction.value === "up" ? "first" : "last"}.`);
  await deps.store.setOrder(order);
  await log(deps, {
    categoryId: loaded.row.id,
    categorySlug: loaded.row.slug,
    action: "REORDERED",
    detail: `Moved division "${loaded.row.name}" ${direction.value}.`,
  });
  return done(`${loaded.row.name} moved ${direction.value}.`);
}
