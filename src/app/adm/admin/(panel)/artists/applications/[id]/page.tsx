import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminNotice, ADMIN_BUTTON, ADMIN_LABEL } from "@/components/admin/AdminNotice";
import { adminPath } from "@/lib/admin-path";
import {
  APPLICATION_DECLINE_NOTE_MAX,
  APPLICATION_SAMPLE_RETENTION_DAYS,
  applicationSamplesRemovedAfter,
} from "@/lib/artists/application";
import { applicationEmailConfigured } from "@/lib/artists/applicationEmails";
import { loadApplicationForAdmin, type AdminApplication } from "@/lib/artists/applicationStore";
import { ART_LISTS_MIGRATION_TEXT, chosenFrom, isArtListsMissing } from "@/lib/artists/artLists";
import { loadArtListsForAdmin } from "@/lib/artists/artListStore";
import { safeHttpsUrl } from "@/lib/artists/artist";
import { requireAdmin } from "@/utils/admin/auth";
import {
  approveApplicationFormAction,
  declineApplicationFormAction,
  deleteApplicationImagesFormAction,
  finishApprovalFormAction,
  markApplicationSpamFormAction,
} from "../actions";

export const metadata: Metadata = { title: "Artist application", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const AREA =
  "w-full rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body-md text-body-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";
const QUIET_BUTTON =
  "inline-flex items-center justify-center min-h-11 px-4 rounded border border-outline-variant font-label-caps text-label-caps uppercase text-on-surface hover:border-outline";

/** A link an applicant typed: shown as plain text, with a separate, safe way to open it. */
function TypedLink({ url }: { url: string }) {
  const safe = safeHttpsUrl(url);
  return (
    <li className="font-body-md text-body-md text-on-surface break-all">
      {url}
      {safe && (
        <>
          {" "}
          <a href={safe} target="_blank" rel="noopener noreferrer nofollow" className="text-secondary underline whitespace-nowrap">
            Open
          </a>
        </>
      )}
    </li>
  );
}

/** Admin, Artists, Applications: one application, its sample pictures and the three decisions. */
export default async function AdminArtistApplicationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const { notice, error } = await searchParams;
  let application: AdminApplication | null;
  try {
    application = await loadApplicationForAdmin(id);
  } catch (problem: unknown) {
    return (
      <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
        {isArtListsMissing(problem) ? ART_LISTS_MIGRATION_TEXT : "The application could not be read just now. Reload this page."}
      </p>
    );
  }
  if (!application) notFound();
  const lists = await loadArtListsForAdmin();
  const names = (list: "styles" | "specialties", ids: string[]) =>
    lists.ok
      ? chosenFrom(lists[list], ids)
          .map((value) => `${value.nameEn}${value.hidden ? " (hidden)" : ""}`)
          .join(", ") || "None"
      : "Could not be read";
  const waiting = application.status === "NEW";
  const pictures = application.images.filter((image) => !image.deleted);
  const place = [application.city, application.country].filter(Boolean).join(", ");
  // Approved, but the artist it became was never written down: the approval stopped half way.
  const unfinished = application.status === "APPROVED" && !application.approvedCreatorId;
  const removedAfter = application.decidedAt ? applicationSamplesRemovedAfter(application.decidedAt) : null;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={adminPath("/artists/applications")}
          className="font-label-caps text-label-caps uppercase text-secondary hover:underline"
        >
          All applications
        </Link>
        <h1 className="font-headline-md text-headline-md text-on-background mt-2 mb-2">{application.name}</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Sent {application.createdAt.toISOString().slice(0, 10)} on the {application.locale === "vi" ? "Vietnamese" : "English"} form.
          Status: {application.status === "NEW" ? "new, waiting for you" : application.status.toLowerCase()}
          {application.decidedAt ? `, decided ${application.decidedAt.toISOString().slice(0, 10)}` : ""}.
        </p>
        {application.approvedCreatorId && (
          <Link
            href={adminPath(`/artists/${application.approvedCreatorId}`)}
            className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline"
          >
            Open the artist this became
          </Link>
        )}
      </div>
      <AdminNotice notice={notice} error={error} />

      {unfinished && (
        <section className="rounded-lg border border-error bg-error-container text-on-error-container px-6 py-6 space-y-3">
          <h2 className="font-headline-sm text-headline-sm">This approval did not finish</h2>
          <p className="font-body-md text-body-md">
            The application is approved, but it does not say which artist it became. Do not add the artist by hand.
            “Finish approval” looks for the artist this application already made and uses it; it makes one only if
            there is none. The applicant is told by email when it finishes.
          </p>
          <form action={finishApprovalFormAction}>
            <input type="hidden" name="applicationId" value={application.id} />
            <button type="submit" className={ADMIN_BUTTON}>
              Finish approval
            </button>
          </form>
        </section>
      )}

      <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-4">
        <h2 className="font-headline-sm text-headline-sm text-on-background">What they sent</h2>
        <dl className="grid grid-cols-1 md:grid-cols-[12rem_1fr] gap-x-6 gap-y-3 font-body-md text-body-md">
          <dt className={ADMIN_LABEL}>Email</dt>
          <dd className="text-on-surface break-all">{application.email}</dd>
          <dt className={ADMIN_LABEL}>Based in</dt>
          <dd className="text-on-surface">{place || "Not given"}</dd>
          <dt className={ADMIN_LABEL}>Styles</dt>
          <dd className="text-on-surface">{names("styles", application.styleIds)}</dd>
          <dt className={ADMIN_LABEL}>Specialties</dt>
          <dd className="text-on-surface">{names("specialties", application.specialtyIds)}</dd>
          <dt className={ADMIN_LABEL}>Introduction</dt>
          {/* Plain text: line breaks are kept, nothing in it is read as markup. */}
          <dd className="text-on-surface whitespace-pre-line">{application.bio || "None"}</dd>
          <dt className={ADMIN_LABEL}>Website</dt>
          <dd>
            {application.websiteUrl ? (
              <ul>
                <TypedLink url={application.websiteUrl} />
              </ul>
            ) : (
              <span className="text-on-surface">None</span>
            )}
          </dd>
          <dt className={ADMIN_LABEL}>Links</dt>
          <dd>
            {application.links.length === 0 ? (
              <span className="text-on-surface">None</span>
            ) : (
              <ul className="space-y-1">
                {application.links.map((url) => (
                  <TypedLink key={url} url={url} />
                ))}
              </ul>
            )}
          </dd>
        </dl>
      </section>

      <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-4">
        <h2 className="font-headline-sm text-headline-sm text-on-background">
          Sample pictures ({pictures.length}
          {application.images.length !== pictures.length ? `; ${application.images.length - pictures.length} removed` : ""})
        </h2>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Stored privately. Only you can open them, through this page. They are never shown on the site and never sent
          to an AI service.{" "}
          {removedAfter
            ? pictures.length > 0
              ? `They are removed ${APPLICATION_SAMPLE_RETENTION_DAYS} days after the decision: on or after ${removedAfter.toISOString().slice(0, 10)}, the next time Applications is opened or “Delete expired files” is pressed in Custom Orders.`
              : ""
            : `Once you decide this application they are kept ${APPLICATION_SAMPLE_RETENTION_DAYS} more days, then removed.`}
        </p>
        {pictures.length === 0 ? (
          <p className="font-body-md text-body-md text-on-surface">No sample picture is stored.</p>
        ) : (
          <ul className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {pictures.map((image, index) => {
              const href = `/api/admin/artists/applications/${application.id}/images/${image.id}`;
              return (
                <li key={image.id}>
                  <a href={href} target="_blank" rel="noopener noreferrer" className="block">
                    <picture className="contents">
                      <img
                        src={href}
                        alt={`Sample picture ${index + 1}`}
                        loading="lazy"
                        className="w-full aspect-square object-contain rounded border border-surface-variant bg-surface-container"
                      />
                    </picture>
                  </a>
                  <p className="font-body-md text-body-md text-on-surface-variant mt-1">
                    {image.width} × {image.height} px
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        {!waiting && pictures.length > 0 && (
          <form action={deleteApplicationImagesFormAction}>
            <input type="hidden" name="applicationId" value={application.id} />
            <button type="submit" className={QUIET_BUTTON}>
              Remove the sample pictures
            </button>
          </form>
        )}
      </section>

      <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-3">
        <h2 className="font-headline-sm text-headline-sm text-on-background">What they confirmed</h2>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Ticked on {application.consentAt.toISOString().slice(0, 10)}, wording {application.consentVersion}. On approval
          this becomes the artist’s recorded hand-made confirmation.
        </p>
        <ul className="list-disc pl-6 space-y-1 font-body-md text-body-md text-on-surface">
          {application.consentSentences.map((sentence) => (
            <li key={sentence}>{sentence}</li>
          ))}
        </ul>
      </section>

      {waiting ? (
        <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-6">
          <h2 className="font-headline-sm text-headline-sm text-on-background">Decide</h2>
          <form action={approveApplicationFormAction} className="space-y-2">
            <input type="hidden" name="applicationId" value={application.id} />
            <button type="submit" className={ADMIN_BUTTON}>
              Approve (creates a hidden artist)
            </button>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Creates the artist with these details, hidden, and takes you to the artist’s page. No sign-in is created
              and nothing becomes public. The applicant gets a short email in their language (
              {application.locale === "vi" ? "Vietnamese" : "English"}) saying the application was accepted, that you
              will be in touch about the next steps and how to sign in, and that nothing is published yet
              {applicationEmailConfigured() ? "" : " (email is not set up on this server, so write to them yourself)"}.
              On the artist’s page you can add a picture, type the other language or draft it with “Translate to
              Vietnamese”, and press “Show on the site” when ready.
            </p>
          </form>
          <form action={declineApplicationFormAction} className="space-y-2">
            <input type="hidden" name="applicationId" value={application.id} />
            <label htmlFor="decline-note" className={ADMIN_LABEL}>
              Decline, with a note to the applicant (optional; sent as you type it, in your own words)
            </label>
            <textarea id="decline-note" name="note" rows={3} maxLength={APPLICATION_DECLINE_NOTE_MAX} className={AREA} />
            <button type="submit" className={QUIET_BUTTON}>
              Decline and tell the applicant
            </button>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Sends a short, polite email in the applicant’s language ({application.locale === "vi" ? "Vietnamese" : "English"}),
              followed by your note if you typed one.
            </p>
          </form>
          <form action={markApplicationSpamFormAction} className="space-y-2">
            <input type="hidden" name="applicationId" value={application.id} />
            <button type="submit" className={QUIET_BUTTON}>
              Mark as spam
            </button>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Sends no email and removes the sample pictures.
            </p>
          </form>
        </section>
      ) : (
        application.declineNote && (
          <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-2">
            <h2 className="font-headline-sm text-headline-sm text-on-background">Your note to the applicant</h2>
            <p className="font-body-md text-body-md text-on-surface whitespace-pre-line">{application.declineNote}</p>
          </section>
        )
      )}
    </div>
  );
}
