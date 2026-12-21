import type { Metadata } from "next";
import { StudioFrame } from "@/components/artists/studio/StudioFrame";
import StudioPictureUpload from "@/components/artists/studio/StudioPictureUpload";
import StudioProfileForm from "@/components/artists/studio/StudioProfileForm";
import { fill } from "@/i18n/dictionaries";
import { getSectionDictionary } from "@/i18n/server";
import { ARTIST_PICTURE_MAX_BYTES } from "@/lib/artists/artist";
import { artListName, type ArtLists } from "@/lib/artists/artLists";
import { loadArtListsStrict } from "@/lib/artists/artListStore";
import { hasProposedPicture, proposalFields, proposalOf, type StoredProfileChange } from "@/lib/artists/profileChange";
import { studioDate, studioPage } from "@/lib/artists/studioPage";
import { profileChangeDeps } from "@/lib/artists/studioRuntime";
import { submitProfileChangeAction, withdrawProfileChangeAction } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("shopping");
  return { title: t.studio.metaTitle, robots: { index: false, follow: false } };
}

const CARD = "rounded-lg border border-surface-variant bg-surface-container-lowest p-6 space-y-4";
const NOTE = "p-3.5 rounded border border-primary bg-surface-container-lowest font-body-md text-body-md text-on-background";

/**
 * Studio, Profile: the artist proposes changes to their own profile. Nothing sent from here
 * is public: it is one waiting change set the administrator approves, corrects or declines.
 */
export default async function StudioProfilePage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  // Signed-in artists only; everything below is read for that artist's own id.
  const { artist, profile, locale, t } = await studioPage();
  const s = t.studio;
  const { done } = await searchParams;
  const name = (locale === "vi" && profile.displayNameVi) || profile.displayName;
  let pending: StoredProfileChange | null = null;
  let lists: ArtLists | null = null;
  try {
    pending = await profileChangeDeps().store.loadPending(artist.creatorId);
    lists = await loadArtListsStrict();
  } catch {
    lists = null;
  }
  const waitingText = pending ? proposalOf(pending.proposed) : null;
  // The form starts from the waiting text when there is one, else from the profile as it is.
  const start = proposalFields(
    waitingText ?? {
      displayName: profile.displayName,
      displayNameVi: profile.displayNameVi,
      bio: profile.bio,
      bioVi: profile.bioVi,
      city: profile.city,
      country: profile.country,
      websiteUrl: profile.websiteUrl,
      links: profile.links,
      styleIds: profile.styleIds,
      specialtyIds: profile.specialtyIds,
    }
  );

  return (
    <StudioFrame t={s} name={name} current="profile">
      <header className="space-y-3">
        <h1 className="font-headline-md text-headline-md text-primary">{s.profileTitle}</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">{s.profileLead}</p>
      </header>
      {done === "withdrawn" && (
        <p role="status" className={NOTE}>
          {s.withdrawn}
        </p>
      )}
      {pending && (
        <section className={CARD}>
          <p className="font-body-md text-body-md text-on-surface">{fill(s.pendingNotice, { date: studioDate(pending.updatedAt, locale) })}</p>
          {hasProposedPicture(pending) && <p className="font-body-md text-body-md text-on-surface">{s.pictureWaiting}</p>}
          <form action={withdrawProfileChangeAction}>
            <button
              type="submit"
              className="inline-flex items-center min-h-11 px-4 rounded border border-outline-variant font-label-caps text-label-caps uppercase text-on-surface hover:bg-surface-container-high cursor-pointer"
            >
              {s.withdraw}
            </button>
          </form>
        </section>
      )}
      <section className={CARD}>
        {lists && lists.styles.length > 0 ? (
          <StudioProfileForm
            action={submitProfileChangeAction}
            t={s}
            start={start}
            styles={lists.styles.map((value) => ({ id: value.id, name: artListName(locale, value) }))}
            specialties={lists.specialties.map((value) => ({ id: value.id, name: artListName(locale, value) }))}
          />
        ) : (
          <p role="alert" className="font-body-md text-body-md text-on-surface">
            {s.listsUnavailable}
          </p>
        )}
      </section>
      <section className={CARD}>
        <h2 className="font-headline-sm text-headline-sm text-on-background">{s.pictureTitle}</h2>
        {profile.picturePath && profile.visible ? (
          <div className="space-y-2">
            <p className="font-body-md text-body-md text-on-surface-variant">{s.pictureCurrent}</p>
            <picture className="contents">
              <img src={profile.picturePath} alt="" className="h-24 w-24 rounded border border-surface-variant object-contain bg-surface-container" />
            </picture>
          </div>
        ) : (
          <p className="font-body-md text-body-md text-on-surface-variant">{profile.picturePath ? s.pictureOnFile : s.pictureNone}</p>
        )}
        <StudioPictureUpload
          t={{
            choose: s.pictureChoose,
            help: s.pictureHelp,
            send: s.pictureSend,
            sending: s.pictureSending,
            sent: s.pictureSent,
            tooLarge: s.errPictureTooLarge,
            notImage: s.errPictureNotImage,
            storage: s.errPictureStorage,
            notSaved: s.errNotSaved,
          }}
          maxSide={1600}
          maxBytes={ARTIST_PICTURE_MAX_BYTES - 64 * 1024}
        />
      </section>
    </StudioFrame>
  );
}
