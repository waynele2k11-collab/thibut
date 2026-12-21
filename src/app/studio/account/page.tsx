import type { Metadata } from "next";
import { StudioFrame } from "@/components/artists/studio/StudioFrame";
import StudioAgreementForm from "@/components/artists/studio/StudioAgreementForm";
import { fill } from "@/i18n/dictionaries";
import { getSectionDictionary } from "@/i18n/server";
import { agreementVersion } from "@/lib/artists/studioAgreement";
import { studioDate, studioPage } from "@/lib/artists/studioPage";
import { latestAgreement, listOpenSessions, type StudioSessionSummary } from "@/lib/artists/studioStore";
import { acceptAgreementAction, signOutEverywhereStudioAction } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("shopping");
  return { title: t.studio.metaTitle, robots: { index: false, follow: false } };
}

const CARD = "rounded-lg border border-surface-variant bg-surface-container-lowest p-6 space-y-4";
const H2 = "font-headline-sm text-headline-sm text-on-background";
const TEXT = "font-body-md text-body-md text-on-surface";
const HINT = "font-body-md text-body-md text-on-surface-variant";

/** Studio, Account: the sign-in address, the open sessions, and the artist agreement. */
export default async function StudioAccountPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  // Signed-in artists only; everything below is read for that artist's own id.
  const { artist, profile, locale, t } = await studioPage();
  const s = t.studio;
  const { done } = await searchParams;
  const name = (locale === "vi" && profile.displayNameVi) || profile.displayName;
  let sessions: StudioSessionSummary[] = [];
  try {
    sessions = await listOpenSessions(artist.creatorId, artist.sessionId, new Date());
  } catch {
    sessions = [];
  }
  const agreement = await latestAgreement(artist.creatorId).catch(() => null);
  // Accepted when the newest acceptance is of today's wording, in the language it was read in.
  const current = agreement !== null && agreement.version === agreementVersion(agreement.locale);

  return (
    <StudioFrame t={s} name={name} current="account">
      <h1 className="font-headline-md text-headline-md text-primary">{s.accountTitle}</h1>
      {done === "accepted" && (
        <p role="status" className="p-3.5 rounded border border-primary bg-surface-container-lowest font-body-md text-body-md text-on-background">
          {s.acceptedNotice}
        </p>
      )}
      <section className={CARD}>
        <h2 className={H2}>{s.emailHeading}</h2>
        <p className={TEXT}>{artist.email}</p>
        <p className={HINT}>{s.emailHelp}</p>
      </section>
      <section className={CARD}>
        <h2 className={H2}>{s.sessionsHeading}</h2>
        <ul className="space-y-2">
          {sessions.map((session) => (
            <li key={session.id} className={TEXT}>
              <span className="font-semibold">{session.current ? s.sessionCurrent : s.sessionOther}</span>
              {": "}
              {fill(s.sessionSince, { date: studioDate(session.createdAt, locale), last: studioDate(session.lastSeenAt, locale) })}
            </li>
          ))}
        </ul>
        <form action={signOutEverywhereStudioAction} className="space-y-2">
          <button
            type="submit"
            className="inline-flex items-center min-h-11 px-4 rounded border border-outline-variant font-label-caps text-label-caps uppercase text-on-surface hover:bg-surface-container-high cursor-pointer"
          >
            {s.signOutEverywhere}
          </button>
          <p className={HINT}>{s.signOutEverywhereHelp}</p>
        </form>
      </section>
      <section className={CARD}>
        <h2 className={H2}>{s.agreementHeading}</h2>
        <p className={HINT}>{s.agreementIntro}</p>
        <ol className="list-decimal pl-5 space-y-2">
          {s.agreementStatements.map((sentence) => (
            <li key={sentence} className={TEXT}>
              {sentence}
            </li>
          ))}
        </ol>
        <h3 className="font-label-caps text-label-caps uppercase text-on-surface-variant">{s.agreementSummaryHeading}</h3>
        <ul className="list-disc pl-5 space-y-1">
          {s.agreementSummary.map((sentence) => (
            <li key={sentence} className={TEXT}>
              {sentence}
            </li>
          ))}
        </ul>
        <p className={HINT}>{s.agreementNotReplace}</p>
        {current && agreement ? (
          <p role="status" className={TEXT}>
            {fill(s.accepted, { date: studioDate(agreement.acceptedAt, locale) })}
          </p>
        ) : (
          <>
            {agreement && <p className={TEXT}>{fill(s.acceptedEarlier, { date: studioDate(agreement.acceptedAt, locale) })}</p>}
            <StudioAgreementForm action={acceptAgreementAction} version={agreementVersion(locale)} tick={s.acceptTick} accept={s.accept} />
          </>
        )}
      </section>
    </StudioFrame>
  );
}
