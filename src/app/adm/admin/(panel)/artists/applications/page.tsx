import type { Metadata } from "next";
import Link from "next/link";
import { AdminNotice, ADMIN_BUTTON } from "@/components/admin/AdminNotice";
import { adminPath } from "@/lib/admin-path";
import { loadApplicationsForAdmin } from "@/lib/artists/applicationStore";
import { APPLICATION_SAMPLE_RETENTION_DAYS, type ApplicationStatus } from "@/lib/artists/application";
import { deleteExpiredApplicationImages } from "@/lib/artists/applicationAdmin";
import { applicationEmailConfigured } from "@/lib/artists/applicationEmails";
import { applicationsEnvironment, applicationsSwitch } from "@/lib/artists/applicationSwitchRuntime";
import { PAYMENTS_ENVIRONMENT_LABELS } from "@/lib/payments/online-payments";
import { requireAdmin } from "@/utils/admin/auth";
import { setApplicationsOpenFormAction } from "./actions";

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
  // A few old sample pictures are cleared whenever this page is opened: pictures of
  // applications decided more than 30 days ago. Bounded, and it never fails the page.
  await deleteExpiredApplicationImages(new Date(), 5);
  const environment = applicationsEnvironment();
  const accepting = await applicationsSwitch().load(environment);
  const changes = await applicationsSwitch().recentChanges(environment, 5);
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
            Email is not set up on this server (no mail key), so applicants get no confirmation, no acceptance email
            and no decline email. Applications are stored all the same; after you approve one, write to the applicant
            yourself before you show them on the site.
          </p>
        )}
      </div>
      <AdminNotice notice={notice} error={error} />

      <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-3">
        <h2 className="font-headline-sm text-headline-sm text-on-background">
          Accept artist applications: {accepting.open ? "On" : "Off"}
        </h2>
        <p className="font-body-md text-body-md text-on-surface-variant">
          {accepting.open
            ? "The form at thibut.com/artists/apply is open."
            : "The form at thibut.com/artists/apply says applications are not open, and nothing sent to it is stored."}{" "}
          This is the switch for {PAYMENTS_ENVIRONMENT_LABELS[environment]}; each environment keeps its own. Turn it off
          during a wave of junk, or while you are away. Applications already received are never touched.
        </p>
        {accepting.problem === "not-migrated" && (
          <p className="font-body-md text-body-md text-on-surface">
            The switch cannot be saved yet: database migration 0024 (artist application switch) is not applied. Until
            it is, applications are open.
          </p>
        )}
        {accepting.problem === "read-failed" && (
          <p role="alert" className="font-body-md text-body-md text-on-surface">
            The switch could not be read just now, so the form is closed for the moment. Reload this page.
          </p>
        )}
        <form action={setApplicationsOpenFormAction}>
          <input type="hidden" name="open" value={accepting.open ? "no" : "yes"} />
          <button type="submit" className={ADMIN_BUTTON}>
            {accepting.open ? "Stop accepting applications" : "Accept applications again"}
          </button>
        </form>
        {changes.length > 0 && (
          <ul className="font-body-md text-body-md text-on-surface-variant">
            {changes.map((change) => (
              <li key={change.createdAt.toISOString()}>
                {change.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC: switched{" "}
                {change.toOpen ? "on" : "off"}
              </li>
            ))}
          </ul>
        )}
        <p className="font-body-md text-body-md text-on-surface-variant">
          Sample pictures are private and are removed {APPLICATION_SAMPLE_RETENTION_DAYS} days after you decide an
          application: a few each time this page is opened, and the rest when you press “Delete expired files” in
          Custom Orders.
        </p>
      </section>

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
