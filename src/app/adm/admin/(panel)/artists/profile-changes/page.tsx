import type { Metadata } from "next";
import Link from "next/link";
import { AdminNotice } from "@/components/admin/AdminNotice";
import { adminPath } from "@/lib/admin-path";
import { STUDIO_MIGRATION_TEXT } from "@/lib/artists/studio";
import { loadProfileChangesForAdmin } from "@/lib/artists/studioStore";
import { requireAdmin } from "@/utils/admin/auth";

export const metadata: Metadata = { title: "Profile changes", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const WHEN = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

/**
 * Admin, Artists, Profile changes: the changes artists sent from the studio and that wait
 * for a decision. Nothing an artist sends is public until it is approved here.
 */
export default async function AdminProfileChangesPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  // Each page checks access itself; the layout is not a security boundary.
  await requireAdmin();
  const { notice, error } = await searchParams;
  const read = await loadProfileChangesForAdmin();

  return (
    <div className="space-y-6">
      <div>
        <Link href={adminPath("/artists")} className="font-label-caps text-label-caps uppercase text-secondary hover:underline">
          All artists
        </Link>
        <h1 className="font-headline-md text-headline-md text-on-background mt-2 mb-2">Profile changes</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Changes artists sent from the studio. Each artist has at most one waiting; sending again replaces it. Nothing
          is public until you approve it. Oldest first.
        </p>
      </div>
      <AdminNotice notice={notice} error={error} />
      {!read.ok ? (
        <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
          {read.missing ? STUDIO_MIGRATION_TEXT : "The changes could not be read just now. Reload this page."}
        </p>
      ) : read.changes.length === 0 ? (
        <p className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-4 font-body-md text-body-md text-on-surface-variant">
          No change is waiting.
        </p>
      ) : (
        <ul className="bg-surface-container-lowest border border-surface-variant rounded-lg divide-y divide-surface-variant">
          {read.changes.map((change) => (
            <li key={change.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="font-body-md text-body-md text-on-surface">
                <span className="font-semibold">{change.artistName}</span>
                <span className="text-on-surface-variant">
                  {" "}
                  · {[change.hasText ? "text" : null, change.hasPicture ? "picture" : null].filter(Boolean).join(" and ") || "empty"} · sent{" "}
                  {WHEN.format(change.updatedAt)} UTC
                </span>
              </div>
              <Link
                href={adminPath(`/artists/profile-changes/${change.id}`)}
                className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline"
              >
                Review
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
