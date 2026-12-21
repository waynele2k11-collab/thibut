import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminNotice, ADMIN_BUTTON } from "@/components/admin/AdminNotice";
import { AdminPictureUpload } from "@/components/admin/AdminPictureUpload";
import { ArtistFormFields } from "@/components/admin/ArtistFormFields";
import { StudioAccessBlock } from "@/components/admin/StudioAccessBlock";
import { adminPath } from "@/lib/admin-path";
import {
  ARTISTS_MIGRATION_TEXT,
  ARTIST_PICTURE_MAX_BYTES,
  ARTIST_SHOW_NEEDS_AGREEMENT,
  CONFIRMATION_SOURCE_TEXT,
  confirmationSource,
  isArtistSchemaMissing,
} from "@/lib/artists/artist";
import { loadArtistForAdmin, loadConfirmationWithdrawal, type AdminArtist } from "@/lib/artists/artistStore";
import { loadArtListsForAdmin } from "@/lib/artists/artListStore";
import { isStudioConfigured } from "@/lib/artists/studio";
import { studioEmailConfigured } from "@/lib/artists/studioEmails";
import { applicationContactFor, loadStudioAccessForAdmin } from "@/lib/artists/studioStore";
import { BUY_NOW_TAB_PATH } from "@/lib/catalog/buyNow";
import prisma from "@/lib/prisma";
import { artistProfilePath } from "@/lib/shop-paths";
import { requireAdmin } from "@/utils/admin/auth";
import { setArtistVisibleFormAction, updateArtistFormAction } from "../actions";
import { clearStudioSignInLockFormAction, inviteArtistToStudioFormAction, suspendStudioAccessFormAction } from "../studio-actions";

export const metadata: Metadata = { title: "Artist", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Admin, Artists: one artist's profile, picture, show/hide switch and list of works. */
export default async function AdminArtistPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const { notice, error } = await searchParams;
  let artist: AdminArtist | null;
  try {
    artist = await loadArtistForAdmin(id);
  } catch (problem: unknown) {
    return (
      <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
        {isArtistSchemaMissing(problem) ? ARTISTS_MIGRATION_TEXT : "The artist could not be read just now. Reload this page."}
      </p>
    );
  }
  if (!artist) notFound();
  // The two lists the styles and specialties are ticked from (migration 0023).
  const listsRead = await loadArtListsForAdmin();
  const designs = await prisma.design.findMany({
    where: { creatorId: artist.id },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, status: true, visibility: true },
  });
  // The artist's sign-in to the studio (stage A2), and the address of their approved application.
  const studioRead = await loadStudioAccessForAdmin(artist.id, new Date());
  const studioPrefill = await applicationContactFor(artist.id);
  const agreed = artist.handMadeAgreedAt !== null;
  // Whether the administrator took the confirmation back on purpose, and what the artist has
  // accepted in the studio since: a studio acceptance does not restore a withdrawn confirmation.
  const withdrawal = await loadConfirmationWithdrawal(artist.id).catch(() => null);
  const studioAgreement = studioRead.ok ? studioRead.agreement : null;
  const day = (at: Date): string => at.toISOString().slice(0, 10);
  // The one stored file, at its own address; an administrator also sees a hidden artist's.
  const thumb = artist.picturePath;

  return (
    <div className="space-y-6">
      <div>
        <Link href={adminPath("/artists")} className="font-label-caps text-label-caps uppercase text-secondary hover:underline">
          All artists
        </Link>
        <h1 className="font-headline-md text-headline-md text-on-background mt-2 mb-2">{artist.displayName}</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          {artist.visible ? "Shown on the site at " : "Hidden. When shown, the page will be at "}
          <span className="text-on-surface">thibut.com{artistProfilePath(artist.slug)}</span>
        </p>
      </div>
      <AdminNotice notice={notice} error={error} />

      <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-3">
        <h2 className="font-headline-sm text-headline-sm text-on-background">On the site</h2>
        <form action={setArtistVisibleFormAction} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="artistId" value={artist.id} />
          <input type="hidden" name="show" value={artist.visible ? "0" : "1"} />
          <button type="submit" disabled={!artist.visible && !agreed} className={`${ADMIN_BUTTON} disabled:opacity-60`}>
            {artist.visible ? "Hide from the site" : "Show on the site"}
          </button>
          <span className="font-body-md text-body-md text-on-surface-variant">
            {artist.visible
              ? "Hiding removes the artist’s page and their name from their designs. Nothing is deleted."
              : agreed
                ? "Showing adds the artist’s page, lists them under Artists and names them on their published designs."
                : ARTIST_SHOW_NEEDS_AGREEMENT}
          </span>
        </form>
        {artist.visible && (
          <Link
            href={artistProfilePath(artist.slug)}
            className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline"
          >
            View the artist’s page
          </Link>
        )}
      </section>

      <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-4">
        <h2 className="font-headline-sm text-headline-sm text-on-background">Studio access</h2>
        <StudioAccessBlock
          artistId={artist.id}
          read={studioRead}
          prefill={studioPrefill}
          secretReady={isStudioConfigured()}
          emailReady={studioEmailConfigured()}
          inviteAction={inviteArtistToStudioFormAction}
          suspendAction={suspendStudioAccessFormAction}
          clearLockAction={clearStudioSignInLockFormAction}
        />
      </section>

      <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-4">
        <h2 className="font-headline-sm text-headline-sm text-on-background">Picture or seal</h2>
        {thumb ? (
          <picture className="contents">
            <img
              src={thumb}
              alt=""
              className="h-24 w-24 rounded border border-surface-variant object-contain bg-surface-container"
            />
          </picture>
        ) : (
          <p className="font-body-md text-body-md text-on-surface-variant">No picture yet: the page shows the first letter of the name.</p>
        )}
        <AdminPictureUpload
          endpoint={`/api/admin/artists/${artist.id}/picture`}
          label={thumb ? "Replace the picture" : "Add a picture"}
          hint="A portrait or the artist’s seal, sent by the artist. JPEG, PNG or WebP. It is shown whole in a square, and only while the artist is shown."
          button="Store picture"
          doneText="The picture was stored."
          maxSide={1600}
          maxBytes={ARTIST_PICTURE_MAX_BYTES - 64 * 1024}
        />
      </section>

      <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-4">
        <h2 className="font-headline-sm text-headline-sm text-on-background">Profile</h2>
        {!listsRead.ok ? (
          <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
            {listsRead.message}
          </p>
        ) : (
          <form action={updateArtistFormAction} className="space-y-4">
            <input type="hidden" name="artistId" value={artist.id} />
            <p className="font-body-md text-body-md text-on-surface">
              Hand-made confirmation:{" "}
              {artist.handMadeAgreedAt
                ? `on record since ${day(artist.handMadeAgreedAt)}, ${CONFIRMATION_SOURCE_TEXT[confirmationSource(artist.handMadeAgreementVersion)]}.`
                : withdrawal
                  ? `withdrawn by you on ${day(withdrawal.withdrawnAt)}${
                      studioAgreement && studioAgreement.acceptedAt.getTime() > withdrawal.withdrawnAt.getTime()
                        ? `; the artist has since accepted version ${studioAgreement.version} on ${day(studioAgreement.acceptedAt)}`
                        : ""
                    }. The artist accepting the agreement in the studio does not restore it: tick the box below and save when you are satisfied.`
                  : "not on record yet."}
            </p>
            <ArtistFormFields artist={artist} idPrefix="artist" lists={listsRead} />
            <button type="submit" className={ADMIN_BUTTON}>
              Save
            </button>
          </form>
        )}
      </section>

      <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-3">
        <h2 className="font-headline-sm text-headline-sm text-on-background">Works ({designs.length})</h2>
        {designs.length === 0 ? (
          <p className="font-body-md text-body-md text-on-surface-variant">
            No work yet. Upload one in{" "}
            <Link href={`${adminPath(BUY_NOW_TAB_PATH)}#upload`} className="text-secondary underline">
              Catalog, Buy Now
            </Link>{" "}
            and choose this artist in the form.
          </p>
        ) : (
          <>
            <ul className="list-disc pl-5 font-body-md text-body-md text-on-surface">
              {designs.map((design) => (
                <li key={design.id}>
                  {design.title} ({design.status === "PUBLISHED" && design.visibility === "PUBLIC" ? "published" : "hidden"})
                </li>
              ))}
            </ul>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Sizes, proof pictures and publishing are in{" "}
              <Link href={adminPath(BUY_NOW_TAB_PATH)} className="text-secondary underline">
                Catalog, Buy Now
              </Link>
              .
            </p>
          </>
        )}
      </section>
    </div>
  );
}
