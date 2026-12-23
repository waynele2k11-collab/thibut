import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { StudioFrame } from "@/components/artists/studio/StudioFrame";
import { resolveWorkError, resolveWorkNotice } from "@/components/artists/studio/workBanner";
import { getSectionDictionary } from "@/i18n/server";
import { STUDIO_ACCOUNT_PATH, STUDIO_WORKS_PATH } from "@/lib/artists/studio";
import { studioDate, studioPage } from "@/lib/artists/studioPage";
import {
  isWorkSubmissionSchemaMissing,
  type StoredWorkSubmission,
  type WorkSubmissionStatus,
} from "@/lib/artists/workSubmission";
import { prismaWorkSubmissionStore } from "@/lib/artists/workSubmissionStore";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("shopping");
  return { title: `${t.studio.worksTitle} — ${t.studio.metaTitle}`, robots: { index: false, follow: false } };
}

function statusLabel(
  status: WorkSubmissionStatus,
  s: Awaited<ReturnType<typeof studioPage>>["t"]["studio"]
): string {
  switch (status) {
    case "DRAFT":
      return s.worksStatusDraft;
    case "SUBMITTED":
      return s.worksStatusSubmitted;
    case "CHANGES_REQUESTED":
      return s.worksStatusChanges;
    case "APPROVED":
      return s.worksStatusApproved;
    case "DECLINED":
      return s.worksStatusDeclined;
    case "WITHDRAWN":
      return s.worksStatusWithdrawn;
  }
}

export default async function StudioWorksPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { artist, profile, locale, t } = await studioPage();
  const s = t.studio;
  const name = (locale === "vi" && profile.displayNameVi) || profile.displayName;
  const { notice: noticeCode, error: errorCode } = await searchParams;
  const notice = resolveWorkNotice(noticeCode, s);
  const error = resolveWorkError(errorCode, s);

  let works: StoredWorkSubmission[] | null = null;
  let schemaMissing = false;
  try {
    works = await prismaWorkSubmissionStore.listForCreator(artist.creatorId);
  } catch (err: unknown) {
    schemaMissing = isWorkSubmissionSchemaMissing(err);
  }

  return (
    <StudioFrame t={s} name={name} current="works">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <h1 className="font-headline-md text-headline-md text-primary">{s.worksTitle}</h1>
          <p className="font-body-md text-body-md text-on-surface-variant">{s.worksLead}</p>
        </div>
        {!schemaMissing && (
          <Link
            href={`${STUDIO_WORKS_PATH}/new`}
            className="inline-flex items-center justify-center min-h-11 px-5 rounded bg-primary text-on-primary! font-label-caps text-label-caps uppercase hover:bg-secondary"
          >
            {s.worksNewCta}
          </Link>
        )}
      </div>

      {notice && (
        <p role="status" className="rounded border border-outline-variant bg-surface-container px-4 py-3 font-body-md text-body-md text-on-surface">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
          {error}
        </p>
      )}
      {!profile.handMadeAgreedAt && (
        <p role="status" className="rounded border border-outline-variant bg-surface-container px-4 py-3 font-body-md text-body-md text-on-surface">
          {s.agreementNeeded}{" "}
          <Link href={STUDIO_ACCOUNT_PATH} className="text-secondary underline">
            {s.openAccount}
          </Link>
        </p>
      )}

      {works === null ? (
        <p role="status" className="rounded-lg border border-surface-variant bg-surface-container-lowest p-6 font-body-md text-body-md text-on-surface-variant">
          {s.worksUnavailable}
        </p>
      ) : works.length === 0 ? (
        <section className="rounded-lg border border-surface-variant bg-surface-container-lowest p-6 space-y-4">
          <p className="font-body-md text-body-md text-on-surface-variant">{s.worksEmpty}</p>
          <Link
            href={`${STUDIO_WORKS_PATH}/new`}
            className="inline-flex items-center justify-center min-h-11 px-5 rounded bg-primary text-on-primary! font-label-caps text-label-caps uppercase hover:bg-secondary"
          >
            {s.worksNewCta}
          </Link>
        </section>
      ) : (
        <ul className="divide-y divide-surface-variant rounded-lg border border-surface-variant bg-surface-container-lowest overflow-hidden">
          {works.map((work) => {
            const title = (locale === "vi" && work.titleVi) || work.title;
            return (
              <li key={work.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <Link
                    href={`${STUDIO_WORKS_PATH}/${work.id}`}
                    className="block font-headline-sm text-headline-sm text-on-background hover:text-secondary"
                  >
                    {title}
                  </Link>
                  <p className="font-body-md text-body-md text-on-surface-variant">
                    {studioDate(work.updatedAt, locale)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center px-3 py-1 rounded border border-outline-variant bg-surface-container font-label-caps text-label-caps uppercase text-on-surface">
                    {statusLabel(work.status, s)}
                  </span>
                  <Link
                    href={`${STUDIO_WORKS_PATH}/${work.id}`}
                    className="inline-flex items-center min-h-11 px-3 font-label-caps text-label-caps uppercase text-secondary hover:underline"
                  >
                    {s.worksEditTitle}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </StudioFrame>
  );
}
