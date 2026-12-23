import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { StudioFrame } from "@/components/artists/studio/StudioFrame";
import { resolveWorkError } from "@/components/artists/studio/workBanner";
import { getSectionDictionary } from "@/i18n/server";
import { loadArtListsStrict } from "@/lib/artists/artListStore";
import { STUDIO_WORKS_PATH } from "@/lib/artists/studio";
import { studioPage } from "@/lib/artists/studioPage";
import { WORK_MEDIA_OPTIONS } from "@/lib/artists/workSubmission";
import { workSubmissionsTablesState } from "@/lib/artists/workSubmissionStore";
import { createWorkDraftAction } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("shopping");
  return { title: `${t.studio.worksNewTitle} — ${t.studio.metaTitle}`, robots: { index: false, follow: false } };
}

const INPUT = "w-full min-h-11 rounded border border-outline-variant bg-surface-container px-3 py-2 font-body-md text-body-md text-on-surface";
const LABEL = "block font-label-caps text-label-caps uppercase text-on-surface-variant mb-1";

export default async function StudioNewWorkPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { profile, locale, t } = await studioPage();
  const s = t.studio;
  const name = (locale === "vi" && profile.displayNameVi) || profile.displayName;
  const { error: errorCode } = await searchParams;
  const error = resolveWorkError(errorCode, s);
  const [tableState, lists] = await Promise.all([
    workSubmissionsTablesState(),
    loadArtListsStrict().catch(() => null),
  ]);

  return (
    <StudioFrame t={s} name={name} current="works">
      <div className="space-y-2">
        <Link
          href={STUDIO_WORKS_PATH}
          className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline"
        >
          {s.worksBackToList}
        </Link>
        <h1 className="font-headline-md text-headline-md text-primary">{s.worksNewTitle}</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">{s.worksNewLead}</p>
      </div>

      {error && (
        <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
          {error}
        </p>
      )}

      {tableState !== "ready" ? (
        <p role="status" className="rounded-lg border border-surface-variant bg-surface-container-lowest p-6 font-body-md text-body-md text-on-surface-variant">
          {s.worksUnavailable}
        </p>
      ) : (
      <form action={createWorkDraftAction} className="rounded-lg border border-surface-variant bg-surface-container-lowest p-6 space-y-5">
        <div>
          <label htmlFor="work-title" className={LABEL}>{s.worksTitleLabel}</label>
          <input id="work-title" name="title" type="text" required minLength={3} maxLength={140} className={INPUT} />
        </div>
        <div>
          <label htmlFor="work-title-vi" className={LABEL}>{s.worksTitleViLabel}</label>
          <input id="work-title-vi" name="titleVi" type="text" maxLength={140} className={INPUT} />
        </div>
        <div>
          <label htmlFor="work-desc" className={LABEL}>{s.worksDescriptionLabel}</label>
          <textarea id="work-desc" name="description" rows={4} maxLength={1000} className={INPUT} />
        </div>
        <div>
          <label htmlFor="work-desc-vi" className={LABEL}>{s.worksDescriptionViLabel}</label>
          <textarea id="work-desc-vi" name="descriptionVi" rows={4} maxLength={1000} className={INPUT} />
          <p className="mt-1 font-body-md text-body-md text-on-surface-variant">{s.worksDescriptionHelp}</p>
        </div>

        {lists ? (
          <>
            <fieldset className="space-y-2">
              <legend className={LABEL}>{s.stylesLegend}</legend>
              <div className="flex flex-wrap gap-3">
                {lists.styles.map((style) => (
                  <label key={style.id} className="inline-flex items-center gap-2 min-h-11 px-3 rounded border border-outline-variant bg-surface-container cursor-pointer">
                    <input type="checkbox" name={`style_${style.id}`} className="h-4 w-4" />
                    <span className="font-body-md text-body-md text-on-surface">
                      {locale === "vi" && style.nameVi ? style.nameVi : style.nameEn}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {lists.specialties.length > 0 && (
              <fieldset className="space-y-2">
                <legend className={LABEL}>{s.specialtiesLegend}</legend>
                <div className="flex flex-wrap gap-3">
                  {lists.specialties.map((spec) => (
                    <label key={spec.id} className="inline-flex items-center gap-2 min-h-11 px-3 rounded border border-outline-variant bg-surface-container cursor-pointer">
                      <input type="checkbox" name={`specialty_${spec.id}`} className="h-4 w-4" />
                      <span className="font-body-md text-body-md text-on-surface">
                        {locale === "vi" && spec.nameVi ? spec.nameVi : spec.nameEn}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </>
        ) : (
          <p className="font-body-md text-body-md text-on-surface-variant">{s.listsUnavailable}</p>
        )}

        <fieldset className="space-y-2">
          <legend className={LABEL}>{s.worksMediaLegend}</legend>
          <div className="flex flex-wrap gap-3">
            {WORK_MEDIA_OPTIONS.map((option) => (
              <label key={option.code} className="inline-flex items-center gap-2 min-h-11 px-3 rounded border border-outline-variant bg-surface-container cursor-pointer">
                <input type="checkbox" name={`media_${option.code}`} className="h-4 w-4" />
                <span className="font-body-md text-body-md text-on-surface">
                  {locale === "vi" ? option.labelVi : option.labelEn}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <button
          type="submit"
          className="inline-flex items-center justify-center min-h-11 px-6 rounded bg-primary text-on-primary font-label-caps text-label-caps uppercase hover:bg-secondary cursor-pointer"
        >
          {s.worksCreateDraft}
        </button>
      </form>
      )}
    </StudioFrame>
  );
}
