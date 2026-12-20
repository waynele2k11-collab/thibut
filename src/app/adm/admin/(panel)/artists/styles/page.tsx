import type { Metadata } from "next";
import Link from "next/link";
import { AdminNotice, ADMIN_BUTTON, ADMIN_FIELD, ADMIN_LABEL } from "@/components/admin/AdminNotice";
import { adminPath } from "@/lib/admin-path";
import { ART_LIST_NAME_MAX, ART_LIST_SLUG_MAX, type ArtListKind, type ArtListRow } from "@/lib/artists/artLists";
import { artListValueUse, loadArtListsForAdmin } from "@/lib/artists/artListStore";
import { requireAdmin } from "@/utils/admin/auth";
import {
  createArtListValueFormAction,
  deleteArtListValueFormAction,
  moveArtListValueFormAction,
  setArtListValueHiddenFormAction,
  updateArtListValueFormAction,
} from "./actions";

export const metadata: Metadata = { title: "Styles & specialties", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const SMALL_BUTTON =
  "inline-flex items-center justify-center min-h-11 px-3 rounded border border-outline-variant font-label-caps text-label-caps uppercase text-on-surface hover:border-outline disabled:opacity-50";

interface Use {
  artists: number;
  works: number;
}

function ListSection({
  kind,
  title,
  lead,
  page,
  rows,
  use,
}: {
  kind: ArtListKind;
  title: string;
  lead: string;
  /** The public page of one value, before its address word. */
  page: string;
  rows: ArtListRow[];
  use: Map<string, Use>;
}) {
  return (
    <section className="bg-surface-container-lowest border border-surface-variant rounded-lg overflow-hidden">
      <div className="px-6 py-4 border-b border-surface-variant">
        <h2 className="font-headline-sm text-headline-sm text-on-background">
          {title} ({rows.length})
        </h2>
        <p className="font-body-md text-body-md text-on-surface-variant">{lead}</p>
      </div>
      {rows.length === 0 ? (
        <p className="px-6 py-4 font-body-md text-body-md text-on-surface-variant">Nothing in this list yet.</p>
      ) : (
        <ul className="divide-y divide-surface-variant">
          {rows.map((row, index) => {
            const used = use.get(row.id) ?? { artists: 0, works: 0 };
            const inUse = used.artists + used.works > 0;
            return (
              <li key={row.id} className="px-6 py-4 space-y-3">
                <form action={updateArtListValueFormAction} className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-3 items-end">
                  <input type="hidden" name="kind" value={kind} />
                  <input type="hidden" name="id" value={row.id} />
                  <div>
                    <label htmlFor={`${row.id}-en`} className={ADMIN_LABEL}>
                      English name
                    </label>
                    <input id={`${row.id}-en`} name="nameEn" required maxLength={ART_LIST_NAME_MAX} defaultValue={row.nameEn} className={ADMIN_FIELD} />
                  </div>
                  <div>
                    <label htmlFor={`${row.id}-vi`} className={ADMIN_LABEL}>
                      Vietnamese name
                    </label>
                    <input id={`${row.id}-vi`} name="nameVi" required maxLength={ART_LIST_NAME_MAX} defaultValue={row.nameVi} className={ADMIN_FIELD} />
                  </div>
                  <div>
                    <label htmlFor={`${row.id}-slug`} className={ADMIN_LABEL}>
                      Address word
                    </label>
                    <input
                      id={`${row.id}-slug`}
                      name="slug"
                      required
                      maxLength={ART_LIST_SLUG_MAX}
                      defaultValue={row.slug}
                      readOnly={inUse}
                      className={ADMIN_FIELD}
                    />
                  </div>
                  <button type="submit" className={ADMIN_BUTTON}>
                    Save
                  </button>
                </form>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-1 rounded font-label-caps text-label-caps uppercase ${
                      row.hidden ? "bg-surface-container-high text-on-surface" : "bg-primary text-on-primary"
                    }`}
                  >
                    {row.hidden ? "Hidden" : "Shown"}
                  </span>
                  <span className="font-body-md text-body-md text-on-surface-variant">
                    thibut.com{page}
                    {row.slug} · used by {used.artists} artist{used.artists === 1 ? "" : "s"} and {used.works} work
                    {used.works === 1 ? "" : "s"}
                    {inUse ? " · the address word is locked while it is used" : ""}
                  </span>
                  <span className="grow" />
                  {(["up", "down"] as const).map((direction) => (
                    <form key={direction} action={moveArtListValueFormAction}>
                      <input type="hidden" name="kind" value={kind} />
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="direction" value={direction} />
                      <button
                        type="submit"
                        disabled={direction === "up" ? index === 0 : index === rows.length - 1}
                        className={SMALL_BUTTON}
                        aria-label={`Move ${row.nameEn} ${direction}`}
                      >
                        {direction === "up" ? "Up" : "Down"}
                      </button>
                    </form>
                  ))}
                  <form action={setArtListValueHiddenFormAction}>
                    <input type="hidden" name="kind" value={kind} />
                    <input type="hidden" name="id" value={row.id} />
                    <input type="hidden" name="hidden" value={row.hidden ? "0" : "1"} />
                    <button type="submit" className={SMALL_BUTTON}>
                      {row.hidden ? "Show" : "Hide"}
                    </button>
                  </form>
                  <form action={deleteArtListValueFormAction}>
                    <input type="hidden" name="kind" value={kind} />
                    <input type="hidden" name="id" value={row.id} />
                    <button
                      type="submit"
                      disabled={inUse}
                      title={inUse ? "In use: hide it instead" : undefined}
                      className={SMALL_BUTTON}
                    >
                      Delete
                    </button>
                  </form>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <form
        action={createArtListValueFormAction}
        className="px-6 py-4 border-t border-surface-variant grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-3 items-end"
      >
        <input type="hidden" name="kind" value={kind} />
        <div>
          <label htmlFor={`new-${kind}-en`} className={ADMIN_LABEL}>
            New: English name
          </label>
          <input id={`new-${kind}-en`} name="nameEn" required maxLength={ART_LIST_NAME_MAX} className={ADMIN_FIELD} />
        </div>
        <div>
          <label htmlFor={`new-${kind}-vi`} className={ADMIN_LABEL}>
            Vietnamese name
          </label>
          <input id={`new-${kind}-vi`} name="nameVi" required maxLength={ART_LIST_NAME_MAX} className={ADMIN_FIELD} />
        </div>
        <div>
          <label htmlFor={`new-${kind}-slug`} className={ADMIN_LABEL}>
            Address word (optional)
          </label>
          <input
            id={`new-${kind}-slug`}
            name="slug"
            maxLength={ART_LIST_SLUG_MAX}
            placeholder="Made from the English name"
            className={ADMIN_FIELD}
          />
        </div>
        <button type="submit" className={ADMIN_BUTTON}>
          Add
        </button>
      </form>
    </section>
  );
}

/**
 * Admin, Artists, Styles & specialties: the two lists an artist's and a work's styles and
 * specialties are ticked from (migration 0023). A style says how a work is made; a
 * specialty says what it is for. The Artists page filters by both.
 */
export default async function AdminArtListsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  // Each page checks access itself; the layout is not a security boundary.
  await requireAdmin();
  const { notice, error } = await searchParams;
  const read = await loadArtListsForAdmin();
  const use = new Map<string, Use>();
  if (read.ok) {
    const all: Array<[ArtListKind, ArtListRow]> = [
      ...read.styles.map((row): [ArtListKind, ArtListRow] => ["style", row]),
      ...read.specialties.map((row): [ArtListKind, ArtListRow] => ["specialty", row]),
    ];
    await Promise.all(
      all.map(async ([kind, row]) => {
        try {
          use.set(row.id, await artListValueUse(kind, row.id));
        } catch {
          // Unknown: drawn as in use, so nothing can be deleted or re-addressed on a guess.
          use.set(row.id, { artists: 1, works: 0 });
        }
      })
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href={adminPath("/artists")} className="font-label-caps text-label-caps uppercase text-secondary hover:underline">
          All artists
        </Link>
        <h1 className="font-headline-md text-headline-md text-on-background mt-2 mb-2">Styles &amp; specialties</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Two lists you manage. An artist can have several of each, and so can a work: a t-shirt design can be an
          illustration with calligraphy. The Artists page lets visitors filter by both. A value that is used cannot be
          deleted; hide it instead.
        </p>
      </div>
      <AdminNotice notice={notice} error={error} />
      {!read.ok ? (
        <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
          {read.message}
        </p>
      ) : (
        <>
          <ListSection
            kind="style"
            title="Styles"
            lead="How a work is made: calligraphy, painting, illustration."
            page="/artists/style/"
            rows={read.styles}
            use={use}
          />
          <ListSection
            kind="specialty"
            title="Specialties"
            lead="What a work is for: wall art, t-shirt design, logo and signage."
            page="/artists/specialty/"
            rows={read.specialties}
            use={use}
          />
        </>
      )}
    </div>
  );
}
