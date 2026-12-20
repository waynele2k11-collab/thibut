import type { Metadata } from "next";
import Link from "next/link";
import { AdminNotice } from "@/components/admin/AdminNotice";
import { adminPath } from "@/lib/admin-path";
import { loadApplicationsForAdmin } from "@/lib/artists/applicationStore";
import type { ApplicationStatus } from "@/lib/artists/application";
import { applicationEmailConfigured } from "@/lib/artists/applicationEmails";
import { requireAdmin } from "@/utils/admin/auth";

export const metadata: Metadata = { title: "Artist applications", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const STATUS_NAME: Record<ApplicationStatus, string> = {
  NEW: "New",
  APPROVED: "Approved",
  DECLINED: "Declined",
  SPAM: "Spam",
};

/**
 * Admin, Artists, Applications: what artists sent through the public form at
 * /artists/apply. New ones first. Nothing here is public, and an application is not an
 * artist until you approve it (which creates a hidden artist).
 */
export default async function AdminArtistApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  // Each page checks access itself; the layout is not a security boundary.
  await requireAdmin();
  const { notice, error } = await searchParams;
  const read = await loadApplicationsForAdmin();
  const waiting = read.ok ? read.applications.filter((one) => one.status === "NEW").length : 0;

  return (
    <div className="space-y-6">
      <div>
        <Link href={adminPath("/artists")} className="font-label-caps text-label-caps uppercase text-secondary hover:underline">
          All artists
        </Link>
        <h1 className="font-headline-md text-headline-md text-on-background mt-2 mb-2">Artist applications</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Sent through the public form at thibut.com/artists/apply. Approving creates a hidden artist with the
          applicant’s details and no sign-in; declining writes to the applicant; spam sends nothing. Nothing an
          applicant sent is shown on the site or sent to an AI service.
        </p>
        {!applicationEmailConfigured() && (
          <p className="font-body-md text-body-md text-on-surface mt-2">
            Email is not set up on this server (no mail key), so applicants get no confirmation and no decline email.
            Applications are stored all the same.
          </p>
        )}
      </div>
      <AdminNotice notice={notice} error={error} />

      {!read.ok ? (
        <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
          {read.message}
        </p>
      ) : (
        <section className="bg-surface-container-lowest border border-surface-variant rounded-lg overflow-hidden">
          <h2 className="px-6 py-4 font-headline-sm text-headline-sm text-on-background border-b border-surface-variant">
            Applications ({read.applications.length}; {waiting} new)
          </h2>
          {read.applications.length === 0 ? (
            <p className="px-6 py-4 font-body-md text-body-md text-on-surface-variant">No application yet.</p>
          ) : (
            <ul className="divide-y divide-surface-variant">
              {read.applications.map((application) => (
                <li key={application.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                  <span className="min-w-0">
                    <Link
                      href={adminPath(`/artists/applications/${application.id}`)}
                      className="block font-headline-sm text-headline-sm text-on-background hover:text-secondary"
                    >
                      {application.name}
                    </Link>
                    <span className="block font-body-md text-body-md text-on-surface-variant">
                      {application.email} · sent {application.createdAt.toISOString().slice(0, 10)} ·{" "}
                      {application.locale === "vi" ? "Vietnamese form" : "English form"}
                    </span>
                  </span>
                  <span
                    className={`px-2 py-1 rounded font-label-caps text-label-caps uppercase ${
                      application.status === "NEW" ? "bg-primary text-on-primary" : "bg-surface-container-high text-on-surface"
                    }`}
                  >
                    {STATUS_NAME[application.status]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
