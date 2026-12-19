import { categoryPath } from "@/lib/shop-paths";
import { adminPath } from "@/lib/admin-path";
import {
  changeSubcategoryAddressFormAction,
  createSubcategoryFormAction,
  deleteSubcategoryFormAction,
  moveCategoryDesignsFormAction,
  moveDivisionPositionFormAction,
  moveSubcategoryPositionFormAction,
  reviewMoveCategoryDesignsFormAction,
  updateDivisionFormAction,
  updateSubcategoryFormAction,
} from "@/app/actions/category-admin";
import {
  ADMIN_BUTTON,
  ADMIN_FIELD,
  ADMIN_LABEL,
  AdminNotice,
} from "@/components/admin/AdminNotice";
import { loadAdminCategoryListing } from "@/lib/catalog/categoryAdminStore";
import {
  CATEGORY_DESCRIPTION_MAX,
  CATEGORY_NAME_MAX,
  CATEGORY_NAME_MIN,
  CATEGORY_SEGMENT_MAX,
} from "@/lib/catalog/categoryRules";
import { referenceDescription, subcategorySegment } from "@/lib/catalog/categoryTree";
import { isDivisionSlug } from "@/lib/catalog/divisions";
import {
  VietnameseField,
  VietnameseFieldsLoaded,
  VietnameseUnavailable,
} from "@/components/admin/VietnameseFields";
import { CATEGORY_REFERENCE } from "@/lib/catalog/vietnameseReference";
import { vietnameseFieldState, type VietnameseFieldState } from "@/lib/catalog/vietnameseText";
import { loadVietnameseTextForAdmin } from "@/lib/catalog/vietnameseTextStore";

/** A new category has no stored text and no built-in wording yet. */
const NO_VIETNAMESE: VietnameseFieldState = { value: "", stale: false, builtIn: null };
import { requireAdmin } from "@/utils/admin/auth";
import { CatalogTabs } from "../CatalogTabs";

export const dynamic = "force-dynamic";

const SMALL_BUTTON =
  "inline-flex items-center justify-center min-h-11 min-w-11 px-3 rounded border border-outline-variant font-label-caps text-label-caps uppercase text-on-surface hover:bg-surface-container-high transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary disabled:opacity-40 disabled:cursor-not-allowed";
const DANGER_BUTTON =
  "inline-flex items-center justify-center min-h-11 px-5 rounded border border-error text-error font-label-caps text-label-caps uppercase hover:bg-error-container transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary disabled:opacity-40 disabled:cursor-not-allowed";
const CHECK_LABEL =
  "inline-flex items-center gap-2 min-h-11 font-body-md text-body-md text-on-surface";
const HINT = "font-body-md text-body-md text-on-surface-variant";

function when(date: Date): string {
  return date.toISOString().slice(0, 16).replace("T", " ");
}

export default async function AdminCatalogCategoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string; moveFrom?: string; moveTo?: string }>;
}) {
  await requireAdmin();
  const { notice, error, moveFrom, moveTo } = await searchParams;

  const { divisions, recentChanges } = await loadAdminCategoryListing(
    isDivisionSlug,
    subcategorySegment
  );
  // Vietnamese names and descriptions (migration 0011), read strictly: when the read fails
  // the fields are not drawn at all, so a failure can never be saved as "no Vietnamese text".
  const vietnamese = await loadVietnameseTextForAdmin(
    "CATEGORY",
    divisions.flatMap((division) => [division.id, ...division.subcategories.map((sub) => sub.id)])
  );
  // What the two fields of one row start with: only what is stored. The built-in wording is
  // a hint beside the field, never its value.
  const vietnameseFields = (row: { id: string; slug: string; name: string }, shownDescription: string | null) => {
    const stored = vietnamese.ok ? vietnamese.rows.get(row.id) : null;
    const reference = CATEGORY_REFERENCE.get(row.slug);
    return {
      name: vietnameseFieldState("name", row.name, stored, reference),
      description: vietnameseFieldState("description", shownDescription, stored, reference),
    };
  };
  const divisionVi = (division: { id: string; slug: string; name: string; description: string | null }) =>
    vietnameseFields(
      division,
      division.description === null ? referenceDescription(division.slug, null) : division.description
    );
  const allSubcategories = divisions.flatMap((division) =>
    division.subcategories.map((sub) => ({
      id: sub.id,
      name: sub.name,
      designs: sub.published + sub.drafts,
      label: `${division.name} › ${sub.name}${sub.active && division.active ? "" : " (hidden)"}`,
    }))
  );
  // Step two of "Move designs": both categories are looked up again here by id, so the
  // names and the count shown are the current ones, whatever the address says.
  const moveSource = moveFrom ? allSubcategories.find((sub) => sub.id === moveFrom) : undefined;
  const moveTarget = moveTo ? allSubcategories.find((sub) => sub.id === moveTo) : undefined;
  const pendingMove =
    moveSource && moveTarget && moveSource.id !== moveTarget.id && moveSource.designs > 0
      ? { from: moveSource, to: moveTarget }
      : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline-md text-headline-md text-on-background mb-2">
          Categories
        </h1>
        <p className={HINT}>
          What you change here shows in the shop menu, the collection pages, the custom
          request form and the Studio&apos;s &ldquo;Save as sample&rdquo; at once.
        </p>
        <p className={`${HINT} mt-2`}>
          Hiding a category removes it from listings. Its designs keep their own pages. The
          same goes for a collection: its menu item, its pages and its designs in the
          listings are off, while each design can still be opened and bought from its own
          address.
        </p>
        <p className={`${HINT} mt-2`}>
          The shop has three collections. You can rename, describe, reorder and hide them,
          but not add or delete one: the shop&apos;s addresses and menu are built on these
          three.
        </p>
      </div>
      <CatalogTabs current={adminPath("/catalog/categories")} />
      <AdminNotice notice={notice} error={error} />

      {pendingMove && (
        <section
          id="confirm-move"
          aria-labelledby="confirm-move-title"
          className="bg-surface-container-lowest border-2 border-error rounded-lg p-6"
        >
          <h2 id="confirm-move-title" className="font-headline-sm text-headline-sm text-on-background mb-3">
            Move {pendingMove.from.designs} design{pendingMove.from.designs === 1 ? "" : "s"}?
          </h2>
          <p className={HINT}>
            From <span className="text-on-surface">{pendingMove.from.label}</span> to{" "}
            <span className="text-on-surface">{pendingMove.to.label}</span>. Drafts move too.
            There is no undo button: the change record at the bottom of this page lists the
            designs that moved, so they can be moved back by hand.
          </p>
          <form action={moveCategoryDesignsFormAction} className="mt-4 space-y-3">
            <input type="hidden" name="categoryId" value={pendingMove.from.id} />
            <input type="hidden" name="targetId" value={pendingMove.to.id} />
            <label className={CHECK_LABEL}>
              <input type="checkbox" name="confirm" className="w-5 h-5 accent-black" required />
              Yes, move {pendingMove.from.designs} design{pendingMove.from.designs === 1 ? "" : "s"} from{" "}
              {pendingMove.from.name} to {pendingMove.to.name}
            </label>
            <div className="flex flex-wrap gap-3">
              <button type="submit" className={DANGER_BUTTON}>
                Move designs
              </button>
              <a href={adminPath("/catalog/categories")} className={SMALL_BUTTON}>
                Cancel
              </a>
            </div>
          </form>
        </section>
      )}

      {divisions.length === 0 && (
        <p role="alert" className={HINT}>
          No collections are in the database yet. Run the keepsake seed once, then reload.
        </p>
      )}

      <section
        aria-labelledby="add-category"
        className="bg-surface-container-lowest border border-surface-variant rounded-lg p-6"
      >
        <h2 id="add-category" className="font-headline-sm text-headline-sm text-on-background mb-4">
          Add a category
        </h2>
        <form action={createSubcategoryFormAction} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="new-category-division" className={ADMIN_LABEL}>
              Collection
            </label>
            <select id="new-category-division" name="division" className={ADMIN_FIELD} required>
              {divisions.map((division) => (
                <option key={division.id} value={division.slug}>
                  {division.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="new-category-name" className={ADMIN_LABEL}>
              Name
            </label>
            <input
              id="new-category-name"
              name="name"
              minLength={CATEGORY_NAME_MIN}
              maxLength={CATEGORY_NAME_MAX}
              className={ADMIN_FIELD}
              required
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="new-category-description" className={ADMIN_LABEL}>
              Description (optional)
            </label>
            <input
              id="new-category-description"
              name="description"
              maxLength={CATEGORY_DESCRIPTION_MAX}
              aria-describedby="new-category-description-hint"
              className={ADMIN_FIELD}
            />
            <p id="new-category-description-hint" className={`${HINT} mt-1`}>
              Shown on the category page as what a custom design is worked from, for example
              &ldquo;Couple photos, names, wedding date, verse.&rdquo;
            </p>
          </div>
          {vietnamese.ok ? (
            <>
              <VietnameseFieldsLoaded />
              <VietnameseField
                id="new-category-name-vi"
                field="name"
                label="Vietnamese name (optional)"
                state={NO_VIETNAMESE}
                maxLength={CATEGORY_NAME_MAX}
              />
              <VietnameseField
                id="new-category-description-vi"
                field="description"
                label="Vietnamese description (optional)"
                state={NO_VIETNAMESE}
                maxLength={CATEGORY_DESCRIPTION_MAX}
              />
            </>
          ) : (
            <VietnameseUnavailable read={vietnamese} className="sm:col-span-2" />
          )}
          <div>
            <label htmlFor="new-category-address" className={ADMIN_LABEL}>
              Web address (optional)
            </label>
            <input
              id="new-category-address"
              name="address"
              maxLength={CATEGORY_SEGMENT_MAX}
              aria-describedby="new-category-address-hint"
              className={ADMIN_FIELD}
            />
            <p id="new-category-address-hint" className={`${HINT} mt-1`}>
              Leave empty and one is made from the name.
            </p>
          </div>
          <div>
            <label htmlFor="new-category-position" className={ADMIN_LABEL}>
              Position
            </label>
            <select id="new-category-position" name="position" className={ADMIN_FIELD} defaultValue="end">
              <option value="end">Last in its collection</option>
              <option value="start">First in its collection</option>
            </select>
          </div>
          <label className={CHECK_LABEL}>
            <input type="checkbox" name="active" defaultChecked className="w-5 h-5 accent-black" />
            Show in the shop now
          </label>
          <div className="sm:col-span-2">
            <button type="submit" className={ADMIN_BUTTON}>
              Add category
            </button>
          </div>
        </form>
      </section>

      {divisions.map((division, divisionIndex) => (
        <section
          key={division.id}
          aria-labelledby={`division-${division.id}`}
          className="bg-surface-container-lowest border border-surface-variant rounded-lg p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 id={`division-${division.id}`} className="font-headline-sm text-headline-sm text-on-background">
              {division.name}
              {division.active ? "" : " (hidden)"}
            </h2>
            <form action={moveDivisionPositionFormAction} className="flex gap-2">
              <input type="hidden" name="categoryId" value={division.id} />
              <button
                type="submit"
                name="direction"
                value="up"
                disabled={divisionIndex === 0}
                aria-label={`Move the ${division.name} collection earlier`}
                className={SMALL_BUTTON}
              >
                ↑
              </button>
              <button
                type="submit"
                name="direction"
                value="down"
                disabled={divisionIndex === divisions.length - 1}
                aria-label={`Move the ${division.name} collection later`}
                className={SMALL_BUTTON}
              >
                ↓
              </button>
            </form>
          </div>

          <form
            action={updateDivisionFormAction}
            className="grid grid-cols-1 sm:grid-cols-[220px_1fr_auto_auto] gap-3 items-end pb-5 mb-2 border-b border-surface-variant"
          >
            <input type="hidden" name="categoryId" value={division.id} />
            <input type="hidden" name="version" value={division.version} />
            <div>
              <label htmlFor={`division-name-${division.id}`} className={ADMIN_LABEL}>
                Collection name
              </label>
              <input
                id={`division-name-${division.id}`}
                name="name"
                defaultValue={division.name}
                minLength={CATEGORY_NAME_MIN}
                maxLength={CATEGORY_NAME_MAX}
                className={ADMIN_FIELD}
                required
              />
            </div>
            <div>
              <label htmlFor={`division-description-${division.id}`} className={ADMIN_LABEL}>
                Tagline
              </label>
              <input
                id={`division-description-${division.id}`}
                name="description"
                // A tagline nobody has set yet shows the built-in one in the shop; show it
                // here too, so saving a rename keeps it. Empty it to show none.
                defaultValue={division.description ?? referenceDescription(division.slug, null) ?? ""}
                maxLength={CATEGORY_DESCRIPTION_MAX}
                className={ADMIN_FIELD}
              />
            </div>
            {vietnamese.ok ? (
              <>
                <VietnameseFieldsLoaded />
                <VietnameseField
                  id={`division-name-vi-${division.id}`}
                  field="name"
                  label="Vietnamese name (optional)"
                  state={divisionVi(division).name}
                  maxLength={CATEGORY_NAME_MAX}
                  className="sm:col-start-1 sm:row-start-2"
                />
                <VietnameseField
                  id={`division-description-vi-${division.id}`}
                  field="description"
                  label="Vietnamese tagline (optional)"
                  state={divisionVi(division).description}
                  maxLength={CATEGORY_DESCRIPTION_MAX}
                  className="sm:col-start-2 sm:row-start-2"
                />
              </>
            ) : (
              <VietnameseUnavailable read={vietnamese} className="sm:col-start-1 sm:col-span-2 sm:row-start-2" />
            )}
            <label className={CHECK_LABEL}>
              <input
                type="checkbox"
                name="active"
                defaultChecked={division.active}
                className="w-5 h-5 accent-black"
              />
              Shown
            </label>
            <button type="submit" className={ADMIN_BUTTON}>
              Save
            </button>
          </form>

          {division.subcategories.length === 0 && (
            <p className={`${HINT} py-3`}>No categories in this collection yet.</p>
          )}
          <ul className="divide-y divide-surface-variant">
            {division.subcategories.map((category, index) => {
              const segment = subcategorySegment(division.slug, category.slug);
              // The English description the shop shows: the stored one, or the built-in one
              // while none was ever set. An emptied description ("") shows none.
              const categoryVi = vietnameseFields(
                category,
                category.description === null
                  ? referenceDescription(division.slug, segment)
                  : category.description
              );
              const total = category.published + category.drafts;
              const blocked = total > 0 || category.requests > 0;
              const otherDivisions = divisions.filter((d) => d.id !== division.id);
              return (
                <li key={category.id} className="py-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className={HINT}>
                      <span className="text-on-surface">{categoryPath(division.slug, segment)}</span>
                      {" · "}
                      {category.published} published, {category.drafts} draft
                      {category.requests > 0 ? `, ${category.requests} custom request${category.requests === 1 ? "" : "s"}` : ""}
                      {" · "}
                      {category.active ? "Shown" : "Hidden"}
                      {" · "}position {index + 1} of {division.subcategories.length}
                    </p>
                    <form action={moveSubcategoryPositionFormAction} className="flex gap-2">
                      <input type="hidden" name="categoryId" value={category.id} />
                      <button
                        type="submit"
                        name="direction"
                        value="up"
                        disabled={index === 0}
                        aria-label={`Move ${category.name} up`}
                        className={SMALL_BUTTON}
                      >
                        ↑
                      </button>
                      <button
                        type="submit"
                        name="direction"
                        value="down"
                        disabled={index === division.subcategories.length - 1}
                        aria-label={`Move ${category.name} down`}
                        className={SMALL_BUTTON}
                      >
                        ↓
                      </button>
                    </form>
                  </div>

                  <form
                    action={updateSubcategoryFormAction}
                    className="grid grid-cols-1 sm:grid-cols-[220px_1fr_auto_auto] gap-3 items-end"
                  >
                    <input type="hidden" name="categoryId" value={category.id} />
                    <input type="hidden" name="version" value={category.version} />
                    <div>
                      <label htmlFor={`name-${category.id}`} className={ADMIN_LABEL}>
                        Name
                      </label>
                      <input
                        id={`name-${category.id}`}
                        name="name"
                        defaultValue={category.name}
                        minLength={CATEGORY_NAME_MIN}
                        maxLength={CATEGORY_NAME_MAX}
                        className={ADMIN_FIELD}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor={`description-${category.id}`} className={ADMIN_LABEL}>
                        Description
                      </label>
                      <input
                        id={`description-${category.id}`}
                        name="description"
                        // Same rule as the tagline above: never-set shows the built-in text.
                        defaultValue={category.description ?? referenceDescription(division.slug, segment) ?? ""}
                        maxLength={CATEGORY_DESCRIPTION_MAX}
                        className={ADMIN_FIELD}
                      />
                    </div>
                    {vietnamese.ok ? (
                      <>
                        <VietnameseFieldsLoaded />
                        <VietnameseField
                          id={`name-vi-${category.id}`}
                          field="name"
                          label="Vietnamese name (optional)"
                          state={categoryVi.name}
                          maxLength={CATEGORY_NAME_MAX}
                          className="sm:col-start-1 sm:row-start-2"
                        />
                        <VietnameseField
                          id={`description-vi-${category.id}`}
                          field="description"
                          label="Vietnamese description (optional)"
                          state={categoryVi.description}
                          maxLength={CATEGORY_DESCRIPTION_MAX}
                          className="sm:col-start-2 sm:row-start-2"
                        />
                      </>
                    ) : (
                      <VietnameseUnavailable read={vietnamese} className="sm:col-start-1 sm:col-span-2 sm:row-start-2" />
                    )}
                    <label className={CHECK_LABEL}>
                      <input
                        type="checkbox"
                        name="active"
                        defaultChecked={category.active}
                        className="w-5 h-5 accent-black"
                      />
                      Shown
                    </label>
                    <button type="submit" className={ADMIN_BUTTON}>
                      Save
                    </button>
                  </form>

                  <details className="rounded border border-surface-variant">
                    <summary className="min-h-11 px-4 py-2.5 cursor-pointer font-label-caps text-label-caps uppercase text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary">
                      Address, move and delete
                    </summary>
                    <div className="p-4 space-y-5 border-t border-surface-variant">
                      <form
                        action={changeSubcategoryAddressFormAction}
                        className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end"
                      >
                        <input type="hidden" name="categoryId" value={category.id} />
                        <input type="hidden" name="version" value={category.version} />
                        <div>
                          <label htmlFor={`address-${category.id}`} className={ADMIN_LABEL}>
                            Change address
                          </label>
                          <input
                            id={`address-${category.id}`}
                            name="address"
                            placeholder={segment}
                            maxLength={CATEGORY_SEGMENT_MAX}
                            aria-describedby={`address-hint-${category.id}`}
                            className={ADMIN_FIELD}
                          />
                          <p id={`address-hint-${category.id}`} className={`${HINT} mt-1`}>
                            Renaming never changes the address. Type a new one here, or leave
                            it empty to make one from the current name. The old address
                            keeps working and redirects to the new one.
                          </p>
                        </div>
                        <button type="submit" className={SMALL_BUTTON}>
                          Change address
                        </button>
                      </form>

                      {otherDivisions.length > 0 && (
                        <form
                          action={changeSubcategoryAddressFormAction}
                          className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end"
                        >
                          <input type="hidden" name="categoryId" value={category.id} />
                          <input type="hidden" name="version" value={category.version} />
                          <div>
                            <label htmlFor={`move-${category.id}`} className={ADMIN_LABEL}>
                              Move to another collection
                            </label>
                            <select id={`move-${category.id}`} name="division" className={ADMIN_FIELD} required>
                              {otherDivisions.map((other) => (
                                <option key={other.id} value={other.slug}>
                                  {other.name}
                                </option>
                              ))}
                            </select>
                            <p className={`${HINT} mt-1`}>
                              Its designs move with it. The old address redirects to the new one.
                            </p>
                          </div>
                          <button type="submit" className={SMALL_BUTTON}>
                            Move
                          </button>
                        </form>
                      )}

                      {total > 0 && (
                        <form
                          action={reviewMoveCategoryDesignsFormAction}
                          className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end"
                        >
                          <input type="hidden" name="categoryId" value={category.id} />
                          <div>
                            <label htmlFor={`designs-${category.id}`} className={ADMIN_LABEL}>
                              Move its {total} design{total === 1 ? "" : "s"} to
                            </label>
                            <select
                              id={`designs-${category.id}`}
                              name="targetId"
                              className={ADMIN_FIELD}
                              defaultValue=""
                              aria-describedby={`designs-hint-${category.id}`}
                              required
                            >
                              <option value="" disabled>
                                Choose a category…
                              </option>
                              {allSubcategories
                                .filter((option) => option.id !== category.id)
                                .map((option) => (
                                  <option key={option.id} value={option.id}>
                                    {option.label}
                                  </option>
                                ))}
                            </select>
                            <p id={`designs-hint-${category.id}`} className={`${HINT} mt-1`}>
                              Nothing moves yet: the next step shows both names and the count
                              and asks you to confirm.
                            </p>
                          </div>
                          <button type="submit" className={SMALL_BUTTON}>
                            Review move
                          </button>
                        </form>
                      )}

                      <form action={deleteSubcategoryFormAction} className="space-y-2">
                        <input type="hidden" name="categoryId" value={category.id} />
                        <input type="hidden" name="version" value={category.version} />
                        <p className={ADMIN_LABEL}>Delete</p>
                        {blocked ? (
                          <p className={HINT}>
                            {total > 0
                              ? `This category has ${total} design${total === 1 ? "" : "s"}. Move them to another category first, or untick “Shown” to hide it instead.`
                              : `${category.requests} custom request${category.requests === 1 ? " names" : "s name"} this category, so it cannot be deleted. Untick “Shown” to hide it instead.`}
                          </p>
                        ) : (
                          <label className={CHECK_LABEL}>
                            <input type="checkbox" name="confirm" className="w-5 h-5 accent-black" required />
                            Yes, delete {category.name} for good
                          </label>
                        )}
                        <div>
                          <button type="submit" disabled={blocked} className={DANGER_BUTTON}>
                            Delete category
                          </button>
                        </div>
                      </form>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {recentChanges.length > 0 && (
        <section
          aria-labelledby="category-changes"
          className="bg-surface-container-lowest border border-surface-variant rounded-lg p-6"
        >
          <h2 id="category-changes" className="font-headline-sm text-headline-sm text-on-background mb-4">
            Recent changes
          </h2>
          <ul className="space-y-2">
            {recentChanges.map((change) => (
              <li key={change.id} className={HINT}>
                <span className="text-on-surface">{when(change.createdAt)} UTC</span> · {change.detail}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
