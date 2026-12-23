import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { StudioFrame } from "@/components/artists/studio/StudioFrame";
import { fill } from "@/i18n/dictionaries";
import { getSectionDictionary } from "@/i18n/server";
import { STUDIO_ACCOUNT_PATH, STUDIO_PROFILE_PATH, STUDIO_WORKS_PATH } from "@/lib/artists/studio";
import { agreementVersion } from "@/lib/artists/studioAgreement";
import { studioDate, studioPage } from "@/lib/artists/studioPage";
import { profileChangeDeps } from "@/lib/artists/studioRuntime";
import { latestAgreement } from "@/lib/artists/studioStore";
import { prismaWorkSubmissionStore } from "@/lib/artists/workSubmissionStore";
import { artistProfilePath } from "@/lib/shop-paths";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("shopping");
  return { title: t.studio.metaTitle, robots: { index: false, follow: false } };
}

const CARD = "rounded-lg border border-surface-variant bg-surface-container-lowest p-6 space-y-3";
const LINK = "inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline";

/** Studio, Overview: where the artist's profile, waiting change and agreement stand. */
export default async function StudioOverviewPage() {
  // Signed-in artists only; everything below is read for that artist's own id.
  const { artist, profile, locale, t } = await studioPage();
  const s = t.studio;
  const name = (locale === "vi" && profile.displayNameVi) || profile.displayName;
  const [pending, agreement, works] = await Promise.all([
    profileChangeDeps().store.loadPending(artist.creatorId).catch(() => null),
    latestAgreement(artist.creatorId).catch(() => null),
    prismaWorkSubmissionStore.listForCreator(artist.creatorId).catch(() => null),
  ]);
  const agreed = agreement !== null && agreement.version === agreementVersion(agreement.locale);
  const waitingWorks = works ? works.filter((w) => w.status === "SUBMITTED").length : 0;
  const approvedWorks = works ? works.filter((w) => w.status === "APPROVED").length : 0;

  return (
    <StudioFrame t={s} name={name} current="overview">
      <h1 className="font-headline-md text-headline-md text-primary">{fill(s.overviewTitle, { name })}</h1>
      <section className={CARD}>
        <h2 className="font-headline-sm text-headline-sm text-on-background">{s.navProfile}</h2>
        <p className="font-body-md text-body-md text-on-surface">{profile.visible ? s.profileShown : s.profileHidden}</p>
        <p className="font-body-md text-body-md text-on-surface-variant">{pending ? s.changeWaiting : s.noChangeWaiting}</p>
        <p className="flex flex-wrap gap-x-6">
          <Link href={STUDIO_PROFILE_PATH} className={LINK}>
            {s.editProfile}
          </Link>
          {profile.visible && (
            <Link href={artistProfilePath(profile.slug)} className={LINK}>
              {s.viewPublicPage}
            </Link>
          )}
        </p>
      </section>
      <section className={CARD}>
        <h2 className="font-headline-sm text-headline-sm text-on-background">{s.worksHeading}</h2>
        <p className="font-body-md text-body-md text-on-surface">
          {works === null
            ? s.worksUnavailable
            : works.length === 0
              ? s.worksOverviewEmpty
              : fill(s.worksOverviewSummary, {
                  total: String(works.length),
                  waiting: String(waitingWorks),
                  approved: String(approvedWorks),
                })}
        </p>
        <Link href={STUDIO_WORKS_PATH} className={LINK}>
          {s.openWorks}
        </Link>
      </section>
      <section className={CARD}>
        <h2 className="font-headline-sm text-headline-sm text-on-background">{s.agreementHeading}</h2>
        <p className="font-body-md text-body-md text-on-surface">
          {agreed && agreement ? fill(s.agreementDone, { date: studioDate(agreement.acceptedAt, locale) }) : s.agreementNeeded}
        </p>
        <Link href={STUDIO_ACCOUNT_PATH} className={LINK}>
          {s.openAccount}
        </Link>
      </section>
      <p className="font-body-md text-body-md text-on-surface-variant">{s.comingNext}</p>
    </StudioFrame>
  );
}
