import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import Link from "@/i18n/Link";
import { StudioFrame } from "@/components/artists/studio/StudioFrame";
import { resolveWorkError, resolveWorkNotice } from "@/components/artists/studio/workBanner";
import { WorkFileUploader } from "@/components/artists/studio/WorkFileUploader";
import { fill } from "@/i18n/dictionaries";
import { getSectionDictionary } from "@/i18n/server";
import { loadArtListsStrict } from "@/lib/artists/artListStore";
import { STUDIO_WORKS_PATH } from "@/lib/artists/studio";
import { studioPage } from "@/lib/artists/studioPage";
import {
  WORK_MEDIA_OPTIONS,
  canArtistEdit,
  canArtistWithdraw,
  hasWorkArtwork,
  hasWorkProof,
  isWorkSubmissionId,
  workDeclarationSentences,
  workDeclarationVersion,
} from "@/lib/artists/workSubmission";
import { prismaWorkSubmissionStore } from "@/lib/artists/workSubmissionStore";
import { submitWorkAction, updateWorkDraftAction, withdrawWorkAction } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("shopping");
  return { title: `${t.studio.worksEditTitle} — ${t.studio.metaTitle}`, robots: { index: false, follow: false } };
}

const CARD = "rounded-lg border border-surface-variant bg-surface-container-lowest p-6 space-y-4";
const INPUT = "w-full min-h-11 rounded border border-outline-variant bg-surface-container px-3 py-2 font-body-md text-body-md text-on-surface disabled:opacity-60";
const LABEL = "block font-label-caps text-label-caps uppercase text-on-surface-variant mb-1";

export default async function StudioWorkDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { artist, profile, locale, t } = await studioPage();
  const s = t.studio;
  const name = (locale === "vi" && profile.displayNameVi) || profile.displayName;
  const { id } = await params;
  const { notice: noticeCode, error: errorCode } = await searchParams;
  const notice = resolveWorkNotice(noticeCode, s);
  const error = resolveWorkError(errorCode, s);
  if (!isWorkSubmissionId(id)) notFound();

  const [submission, lists] = await Promise.all([
    prismaWorkSubmissionStore.loadForCreator(id, artist.creatorId).catch(() => null),
    loadArtListsStrict().catch(() => null),
  ]);
  if (!submission) notFound();

  const editable = canArtistEdit(submission.status);
  const withdrawable = canArtistWithdraw(submission.status);
  const artworkReady = hasWorkArtwork(submission);
  const proofReady = hasWorkProof(submission);
  const declarationSentences = workDeclarationSentences(locale);
  const declarationVer = workDeclarationVersion(locale);
  const titleDisplay = (locale === "vi" && submission.titleVi) || submission.title;

  const uploaderLabels = {
    uploading: s.worksUploading,
    errTooLarge: s.worksErrFileTooLarge,
    errNotImage: s.worksErrFileNotImage,
    errTooSmall: s.worksErrFileTooSmall,
    errStorage: s.worksErrFileStorage,
    errLocked: s.worksErrLocked,
    errNotSaved: s.worksErrNotSaved,
  };

  return (
    <StudioFrame t={s} name={name} current="works">
      <div className="space-y-2">
        <Link
          href={STUDIO_WORKS_PATH}
          className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline"
        >
          {s.worksBackToList}
        </Link>
        <h1 className="font-headline-md text-headline-md text-primary">{titleDisplay}</h1>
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

      {submission.status === "SUBMITTED" && (
        <p role="status" className="rounded border border-outline-variant bg-surface-container px-4 py-3 font-body-md text-body-md text-on-surface">
          {s.worksWaitingNotice}
        </p>
      )}
      {submission.status === "APPROVED" && (
        <p role="status" className="rounded border border-outline-variant bg-surface-container px-4 py-3 font-body-md text-body-md text-on-surface">
          {s.worksApprovedNotice}
        </p>
      )}
      {submission.status === "DECLINED" && (
        <p role="status" className="rounded border border-outline-variant bg-surface-container px-4 py-3 font-body-md text-body-md text-on-surface">
          {s.worksDeclinedNotice}
        </p>
      )}
      {submission.status === "WITHDRAWN" && (
        <p role="status" className="rounded border border-outline-variant bg-surface-container px-4 py-3 font-body-md text-body-md text-on-surface">
          {s.worksWithdrawnNotice}
        </p>
      )}

      {submission.reviewNote && (
        <section className="rounded-lg border border-secondary bg-surface-container-lowest p-5 space-y-2">
          <h2 className="font-headline-sm text-headline-sm text-secondary">{s.worksReviewNoteHeading}</h2>
          <p className="font-body-md text-body-md text-on-surface whitespace-pre-line">{submission.reviewNote}</p>
        </section>
      )}

      <section className={CARD}>
        <h2 className="font-headline-sm text-headline-sm text-on-background">{s.worksFilesHeading}</h2>
        <p className="font-body-md text-body-md text-on-surface-variant">{s.worksFilesLead}</p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter">
          <div className="rounded border border-surface-variant p-4 space-y-3">
            <h3 className="font-headline-sm text-headline-sm text-on-background">{s.worksArtworkHeading}</h3>
            <p className="font-body-md text-body-md text-on-surface-variant">{s.worksArtworkHelp}</p>
            {artworkReady ? (
              <div className="space-y-2">
                <p className="font-body-md text-body-md text-on-surface">
                  {fill(s.worksArtworkUploaded, {
                    width: String(submission.artworkWidth ?? 0),
                    height: String(submission.artworkHeight ?? 0),
                  })}
                </p>
                <Image
                  src={`/api/studio/works/${submission.id}/file?kind=artwork&v=${submission.revision}`}
                  alt={s.worksArtworkHeading}
                  width={submission.artworkWidth ?? 600}
                  height={submission.artworkHeight ?? 600}
                  unoptimized
                  className="max-h-64 w-auto rounded border border-surface-variant bg-surface-container object-contain"
                />
              </div>
            ) : (
              <p className="font-body-md text-body-md text-on-surface-variant">{s.worksArtworkMissing}</p>
            )}
            {editable && (
              <WorkFileUploader
                submissionId={submission.id}
                kind="artwork"
                disabled={!editable}
                labels={{ ...uploaderLabels, choose: s.worksArtworkChoose, upload: s.worksArtworkUpload }}
              />
            )}
          </div>

          <div className="rounded border border-surface-variant p-4 space-y-3">
            <h3 className="font-headline-sm text-headline-sm text-on-background">{s.worksProofHeading}</h3>
            <p className="font-body-md text-body-md text-on-surface-variant">{s.worksProofHelp}</p>
            {proofReady ? (
              <div className="space-y-2">
                <p className="font-body-md text-body-md text-on-surface">{s.worksProofUploaded}</p>
                <Image
                  src={`/api/studio/works/${submission.id}/file?kind=proof&v=${submission.revision}`}
                  alt={s.worksProofHeading}
                  width={600}
                  height={600}
                  unoptimized
                  className="max-h-64 w-auto rounded border border-surface-variant bg-surface-container object-contain"
                />
              </div>
            ) : (
              <p className="font-body-md text-body-md text-on-surface-variant">{s.worksProofMissing}</p>
            )}
            {editable && (
              <WorkFileUploader
                submissionId={submission.id}
                kind="proof"
                disabled={!editable}
                labels={{ ...uploaderLabels, choose: s.worksProofChoose, upload: s.worksProofUpload }}
              />
            )}
          </div>
        </div>
      </section>

      <form action={updateWorkDraftAction} className={CARD}>
        <input type="hidden" name="submissionId" value={submission.id} />
        <div>
          <label htmlFor="edit-title" className={LABEL}>{s.worksTitleLabel}</label>
          <input id="edit-title" name="title" type="text" required minLength={3} maxLength={140} defaultValue={submission.title} disabled={!editable} className={INPUT} />
        </div>
        <div>
          <label htmlFor="edit-title-vi" className={LABEL}>{s.worksTitleViLabel}</label>
          <input id="edit-title-vi" name="titleVi" type="text" maxLength={140} defaultValue={submission.titleVi ?? ""} disabled={!editable} className={INPUT} />
        </div>
        <div>
          <label htmlFor="edit-desc" className={LABEL}>{s.worksDescriptionLabel}</label>
          <textarea id="edit-desc" name="description" rows={4} maxLength={1000} defaultValue={submission.description ?? ""} disabled={!editable} className={INPUT} />
        </div>
        <div>
          <label htmlFor="edit-desc-vi" className={LABEL}>{s.worksDescriptionViLabel}</label>
          <textarea id="edit-desc-vi" name="descriptionVi" rows={4} maxLength={1000} defaultValue={submission.descriptionVi ?? ""} disabled={!editable} className={INPUT} />
        </div>

        {lists && (
          <>
            <fieldset className="space-y-2" disabled={!editable}>
              <legend className={LABEL}>{s.stylesLegend}</legend>
              <div className="flex flex-wrap gap-3">
                {lists.styles.map((style) => (
                  <label key={style.id} className="inline-flex items-center gap-2 min-h-11 px-3 rounded border border-outline-variant bg-surface-container cursor-pointer">
                    <input
                      type="checkbox"
                      name={`style_${style.id}`}
                      defaultChecked={submission.styleIds.includes(style.id)}
                      className="h-4 w-4"
                    />
                    <span className="font-body-md text-body-md text-on-surface">
                      {locale === "vi" && style.nameVi ? style.nameVi : style.nameEn}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {lists.specialties.length > 0 && (
              <fieldset className="space-y-2" disabled={!editable}>
                <legend className={LABEL}>{s.specialtiesLegend}</legend>
                <div className="flex flex-wrap gap-3">
                  {lists.specialties.map((spec) => (
                    <label key={spec.id} className="inline-flex items-center gap-2 min-h-11 px-3 rounded border border-outline-variant bg-surface-container cursor-pointer">
                      <input
                        type="checkbox"
                        name={`specialty_${spec.id}`}
                        defaultChecked={submission.specialtyIds.includes(spec.id)}
                        className="h-4 w-4"
                      />
                      <span className="font-body-md text-body-md text-on-surface">
                        {locale === "vi" && spec.nameVi ? spec.nameVi : spec.nameEn}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </>
        )}

        <fieldset className="space-y-2" disabled={!editable}>
          <legend className={LABEL}>{s.worksMediaLegend}</legend>
          <div className="flex flex-wrap gap-3">
            {WORK_MEDIA_OPTIONS.map((option) => (
              <label key={option.code} className="inline-flex items-center gap-2 min-h-11 px-3 rounded border border-outline-variant bg-surface-container cursor-pointer">
                <input
                  type="checkbox"
                  name={`media_${option.code}`}
                  defaultChecked={submission.requestedMediaCodes.includes(option.code)}
                  className="h-4 w-4"
                />
                <span className="font-body-md text-body-md text-on-surface">
                  {locale === "vi" ? option.labelVi : option.labelEn}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {editable && (
          <button
            type="submit"
            className="inline-flex items-center justify-center min-h-11 px-6 rounded border border-outline-variant bg-surface-container text-on-surface font-label-caps text-label-caps uppercase hover:bg-surface-container-high cursor-pointer"
          >
            {s.worksSaveDraft}
          </button>
        )}
      </form>

      {editable && (
        <form action={submitWorkAction} className={CARD}>
          <input type="hidden" name="submissionId" value={submission.id} />
          <input type="hidden" name="declarationVersion" value={declarationVer} />
          <h2 className="font-headline-sm text-headline-sm text-on-background">{s.worksSubmitHeading}</h2>
          <p className="font-body-md text-body-md text-on-surface-variant">{s.worksSubmitLead}</p>
          <ol className="list-decimal pl-5 space-y-2 font-body-md text-body-md text-on-surface">
            {declarationSentences.map((sentence) => (
              <li key={sentence}>{sentence}</li>
            ))}
          </ol>
          <label className="flex items-start gap-3 min-h-11 cursor-pointer">
            <input type="checkbox" name="declarationAccepted" required className="mt-1 h-4 w-4" />
            <span className="font-body-md text-body-md text-on-surface">{s.worksDeclarationTick}</span>
          </label>
          <button
            type="submit"
            className="inline-flex items-center justify-center min-h-11 px-6 rounded bg-primary text-on-primary font-label-caps text-label-caps uppercase hover:bg-secondary cursor-pointer"
          >
            {s.worksSubmitButton}
          </button>
        </form>
      )}

      {withdrawable && (
        <form action={withdrawWorkAction} className={CARD}>
          <input type="hidden" name="submissionId" value={submission.id} />
          <p className="font-body-md text-body-md text-on-surface-variant">{s.worksWithdrawHelp}</p>
          <button
            type="submit"
            className="inline-flex items-center justify-center min-h-11 px-5 rounded border border-error text-error font-label-caps text-label-caps uppercase hover:bg-error-container cursor-pointer"
          >
            {s.worksWithdrawButton}
          </button>
        </form>
      )}
    </StudioFrame>
  );
}
