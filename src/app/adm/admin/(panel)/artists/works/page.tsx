import type { Metadata } from "next";
import Link from "next/link";
import { AdminNotice } from "@/components/admin/AdminNotice";
import { adminPath } from "@/lib/admin-path";
import { WORK_MIGRATION_TEXT } from "@/lib/artists/workSubmission";
import { listWorkSubmissionsForAdmin } from "@/lib/artists/workSubmissionStore";
import { requireAdmin } from "@/utils/admin/auth";

export const metadata: Metadata = { title: "Submitted works", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

function formatUtc(date: Date | null): string {
  return date ? `${date.toISOString().slice(0, 16).replace("T", " ")} UTC` : "—";
}

export default async function AdminArtistWorksQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { notice, error } = await searchParams;
  const read = await listWorkSubmissionsForAdmin();

  return (
    <div className="space-y-6">
      <div>
        <Link href={adminPath("/artists")} className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline">
          ← Artists
        </Link>
        <h1 className="font-headline-md text-headline-md text-on-background mt-2 mb-2">Submitted works</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Hand-made artworks submitted by invited artists through the studio. Inspect the private original and hand-made proof picture before approving.
          Approved artist works can be displayed right away; LIVE online checkout stays blocked until Wave 6 royalty rules are enabled.
        </p>
      </div>

      <AdminNotice notice={notice} error={error} />

      {!read.ok ? (
        <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
          {read.missing ? WORK_MIGRATION_TEXT : "Submitted works could not be loaded right now. Try reloading."}
        </p>
      ) : (
        <>
          <section className="bg-surface-container-lowest border border-surface-variant rounded-lg overflow-hidden">
            <h2 className="px-6 py-4 font-headline-sm text-headline-sm text-on-background border-b border-surface-variant">
              Waiting for review ({read.waiting.length})
            </h2>
            {read.waiting.length === 0 ? (
              <p className="px-6 py-4 font-body-md text-body-md text-on-surface-variant">
                No artist works are waiting for review right now.
              </p>
            ) : (
              <ul className="divide-y divide-surface-variant">
                {read.waiting.map(({ submission, artistName, handMadeAgreed }) => (
                  <li key={submission.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <Link
                        href={adminPath(`/artists/works/${submission.id}`)}
                        className="block font-headline-sm text-headline-sm text-on-background hover:text-secondary"
                      >
                        {submission.title}
                      </Link>
                      <p className="font-body-md text-body-md text-on-surface-variant">
                        By {artistName} · Submitted {formatUtc(submission.submittedAt)} · Rev {submission.revision}
                        {!handMadeAgreed ? " · Hand-made confirmation missing" : ""}
                      </p>
                    </div>
                    <Link
                      href={adminPath(`/artists/works/${submission.id}`)}
                      className="inline-flex items-center min-h-11 px-4 rounded bg-primary text-on-primary! font-label-caps text-label-caps uppercase hover:bg-secondary"
                    >
                      Review
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="bg-surface-container-lowest border border-surface-variant rounded-lg overflow-hidden">
            <h2 className="px-6 py-4 font-headline-sm text-headline-sm text-on-background border-b border-surface-variant">
              Recent decisions ({read.recent.length})
            </h2>
            {read.recent.length === 0 ? (
              <p className="px-6 py-4 font-body-md text-body-md text-on-surface-variant">No recent decisions yet.</p>
            ) : (
              <ul className="divide-y divide-surface-variant">
                {read.recent.map(({ submission, artistName }) => (
                  <li key={submission.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <Link
                        href={adminPath(`/artists/works/${submission.id}`)}
                        className="block font-body-lg text-body-lg text-on-background hover:text-secondary"
                      >
                        {submission.title}
                      </Link>
                      <p className="font-body-md text-body-md text-on-surface-variant">
                        By {artistName} · {submission.status} · Updated {formatUtc(submission.updatedAt)}
                      </p>
                    </div>
                    <Link
                      href={adminPath(`/artists/works/${submission.id}`)}
                      className="inline-flex items-center min-h-11 px-3 font-label-caps text-label-caps uppercase text-secondary hover:underline"
                    >
                      Inspect
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
