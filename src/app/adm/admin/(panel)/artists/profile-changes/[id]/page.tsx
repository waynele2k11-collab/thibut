import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminNotice, ADMIN_BUTTON, ADMIN_FIELD, ADMIN_LABEL } from "@/components/admin/AdminNotice";
import { ArtListTicks } from "@/components/admin/ArtListTicks";
import { TranslateBioToVietnamese } from "@/components/admin/TranslateBioToVietnamese";
import { adminPath } from "@/lib/admin-path";
import {
  ARTIST_BIO_MAX,
  ARTIST_LINKS_MAX,
  ARTIST_LINK_LABEL_MAX,
  ARTIST_NAME_MAX,
  ARTIST_PLACE_MAX,
  ARTIST_URL_MAX,
  type ArtistLink,
} from "@/lib/artists/artist";
import { loadArtistForAdmin } from "@/lib/artists/artistStore";
import { loadArtListsForAdmin } from "@/lib/artists/artListStore";
import {
  CHANGE_VERSION_FIELD,
  PROFILE_DECLINE_NOTE_MAX,
  hasProposedPicture,
  profileChangeVersion,
  proposalOf,
  type ProfileProposal,
} from "@/lib/artists/profileChange";
import { STUDIO_MIGRATION_TEXT, isStudioSchemaMissing } from "@/lib/artists/studio";
import { prismaProfileChangeStore } from "@/lib/artists/studioStore";
import { requireAdmin } from "@/utils/admin/auth";
import { approveProfileChangeFormAction, declineProfileChangeFormAction } from "../../studio-actions";

export const metadata: Metadata = { title: "Profile change", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const CARD = "bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-4";
const AREA =
  "w-full rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body-md text-body-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";
const ID = /^[A-Za-z0-9-]{1,64}$/;

const linksText = (links: readonly ArtistLink[]): string => links.map((link) => `${link.label}: ${link.url}`).join("\n");

/**
 * Admin, Artists, Profile changes, one change: what the profile says now beside what the
 * artist proposes, then the proposal in a form the administrator may correct before
 * approving. "Translate to Vietnamese" sends the English bio only, on a press, as a draft.
 * A proposed picture is shown from its private, admin-only address and is never sent to an
 * AI service.
 */
export default async function AdminProfileChangePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const { notice, error } = await searchParams;
  if (!ID.test(id)) notFound();
  let change: Awaited<ReturnType<typeof prismaProfileChangeStore.loadById>>;
  try {
    change = await prismaProfileChangeStore.loadById(id);
  } catch (problem: unknown) {
    return (
      <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
        {isStudioSchemaMissing(problem) ? STUDIO_MIGRATION_TEXT : "The change could not be read just now. Reload this page."}
      </p>
    );
  }
  if (!change) notFound();
  const artist = await loadArtistForAdmin(change.creatorId).catch(() => null);
  if (!artist) notFound();
  const back = (
    <Link href={adminPath("/artists/profile-changes")} className="font-label-caps text-label-caps uppercase text-secondary hover:underline">
      All profile changes
    </Link>
  );
  if (change.status !== "PENDING") {
    return (
      <div className="space-y-6">
        {back}
        <AdminNotice notice={notice} error={error} />
        <p className="font-body-md text-body-md text-on-surface">
          This change is no longer waiting ({change.status.toLowerCase()}). Nothing more can be done with it.
        </p>
      </div>
    );
  }
  const proposal: ProfileProposal | null = proposalOf(change.proposed);
  // What this page shows, as one value both forms send back: a proposal the artist replaced
  // after this page was drawn (a different picture, say) is then not decided (review M2).
  const reviewed = profileChangeVersion(change);
  const listsRead = await loadArtListsForAdmin();
  const names = (ids: readonly string[], kind: "styles" | "specialties"): string =>
    listsRead.ok
      ? ids
          .map((value) => listsRead[kind].find((row) => row.id === value)?.nameEn ?? "(removed value)")
          .join(", ")
      : `${ids.length} chosen`;
  const rows: Array<{ label: string; now: string; proposed: string }> = proposal
    ? [
        { label: "Name", now: artist.displayName, proposed: proposal.displayName },
        { label: "Name in Vietnamese", now: artist.displayNameVi ?? "", proposed: proposal.displayNameVi ?? "" },
        { label: "Bio in English", now: artist.bio ?? "", proposed: proposal.bio ?? "" },
        { label: "Bio in Vietnamese", now: artist.bioVi ?? "", proposed: proposal.bioVi ?? "" },
        { label: "City", now: artist.city ?? "", proposed: proposal.city ?? "" },
        { label: "Country", now: artist.country ?? "", proposed: proposal.country ?? "" },
        { label: "Website", now: artist.websiteUrl ?? "", proposed: proposal.websiteUrl ?? "" },
        { label: "Links", now: linksText(artist.links), proposed: linksText(proposal.links) },
        { label: "Styles", now: names(artist.styleIds, "styles"), proposed: names(proposal.styleIds, "styles") },
        { label: "Specialties", now: names(artist.specialtyIds, "specialties"), proposed: names(proposal.specialtyIds, "specialties") },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        {back}
        <h1 className="font-headline-md text-headline-md text-on-background mt-2 mb-2">Profile change: {artist.displayName}</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Sent from the studio. The address word of the artist’s page ({artist.slug}) is not part of a change. Open{" "}
          <Link href={adminPath(`/artists/${artist.id}`)} className="text-secondary underline">
            the artist’s page
          </Link>{" "}
          for everything else.
        </p>
      </div>
      <AdminNotice notice={notice} error={error} />

      {proposal && (
        <section className={CARD}>
          <h2 className="font-headline-sm text-headline-sm text-on-background">Now and proposed</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left font-body-md text-body-md text-on-surface">
              <thead>
                <tr className="border-b border-surface-variant">
                  <th scope="col" className="py-2 pr-4 w-40">
                    Field
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    On the profile now
                  </th>
                  <th scope="col" className="py-2">
                    Proposed by the artist
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label} className="border-b border-surface-variant align-top">
                    <th scope="row" className="py-2 pr-4 font-normal text-on-surface-variant">
                      {row.label}
                      {row.now !== row.proposed ? " (changed)" : ""}
                    </th>
                    <td className="py-2 pr-4 whitespace-pre-wrap break-words">{row.now || "(empty)"}</td>
                    <td className={`py-2 whitespace-pre-wrap break-words ${row.now !== row.proposed ? "font-semibold" : ""}`}>
                      {row.proposed || "(empty)"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {hasProposedPicture(change) && (
        <section className={CARD}>
          <h2 className="font-headline-sm text-headline-sm text-on-background">Picture</h2>
          <div className="flex flex-wrap gap-8">
            <figure className="space-y-2">
              <figcaption className="font-body-md text-body-md text-on-surface-variant">On the profile now</figcaption>
              {artist.picturePath ? (
                <picture className="contents">
                  <img src={artist.picturePath} alt="" className="h-40 w-40 rounded border border-surface-variant object-contain bg-surface-container" />
                </picture>
              ) : (
                <p className="font-body-md text-body-md text-on-surface">No picture.</p>
              )}
            </figure>
            <figure className="space-y-2">
              <figcaption className="font-body-md text-body-md text-on-surface-variant">Proposed (private until approved)</figcaption>
              <picture className="contents">
                <img
                  src={`/api/admin/artists/profile-changes/${change.id}/picture`}
                  alt=""
                  className="h-40 w-40 rounded border border-surface-variant object-contain bg-surface-container"
                />
              </picture>
            </figure>
          </div>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Approving makes the proposed picture the profile’s picture. Declining removes the proposed file. If the artist
            sends another picture or other text while this page is open, your decision is refused and you are asked to
            reload: only what you were shown is ever approved.
          </p>
        </section>
      )}

      <section className={CARD}>
        <h2 className="font-headline-sm text-headline-sm text-on-background">Approve</h2>
        {proposal && !listsRead.ok ? (
          <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
            {listsRead.message}
          </p>
        ) : (
          <form action={approveProfileChangeFormAction} className="space-y-4">
            <input type="hidden" name="changeId" value={change.id} />
            <input type="hidden" name={CHANGE_VERSION_FIELD} value={reviewed} />
            {proposal && listsRead.ok ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <p className="md:col-span-2 font-body-md text-body-md text-on-surface-variant">
                  The proposal, as it will be written to the profile. Correct anything before approving; exactly these
                  fields are written, and nothing else on the profile changes.
                </p>
                <div>
                  <label htmlFor="change-displayName" className={ADMIN_LABEL}>
                    Name
                  </label>
                  <input id="change-displayName" name="displayName" required maxLength={ARTIST_NAME_MAX} defaultValue={proposal.displayName} className={ADMIN_FIELD} />
                </div>
                <div>
                  <label htmlFor="change-displayNameVi" className={ADMIN_LABEL}>
                    Name as written in Vietnamese (optional)
                  </label>
                  <input id="change-displayNameVi" name="displayNameVi" maxLength={ARTIST_NAME_MAX} defaultValue={proposal.displayNameVi ?? ""} className={ADMIN_FIELD} />
                </div>
                <div>
                  <label htmlFor="change-bio" className={ADMIN_LABEL}>
                    Bio in English
                  </label>
                  <textarea id="change-bio" name="bio" rows={6} maxLength={ARTIST_BIO_MAX} defaultValue={proposal.bio ?? ""} className={AREA} />
                </div>
                <div>
                  <label htmlFor="change-bioVi" className={ADMIN_LABEL}>
                    Bio in Vietnamese
                  </label>
                  <textarea id="change-bioVi" name="bioVi" rows={6} maxLength={ARTIST_BIO_MAX} defaultValue={proposal.bioVi ?? ""} className={AREA} />
                </div>
                <TranslateBioToVietnamese className="md:col-span-2" artistId={artist.id} ids={{ bio: "change-bio", bioVi: "change-bioVi" }} />
                <ArtListTicks className="md:col-span-2" legend="Styles (at least one)" prefix="style" values={listsRead.styles} chosen={proposal.styleIds} />
                <ArtListTicks className="md:col-span-2" legend="Specialties (optional)" prefix="specialty" values={listsRead.specialties} chosen={proposal.specialtyIds} />
                <div>
                  <label htmlFor="change-city" className={ADMIN_LABEL}>
                    City (optional)
                  </label>
                  <input id="change-city" name="city" maxLength={ARTIST_PLACE_MAX} defaultValue={proposal.city ?? ""} className={ADMIN_FIELD} />
                </div>
                <div>
                  <label htmlFor="change-country" className={ADMIN_LABEL}>
                    Country (optional)
                  </label>
                  <input id="change-country" name="country" maxLength={ARTIST_PLACE_MAX} defaultValue={proposal.country ?? ""} className={ADMIN_FIELD} />
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="change-websiteUrl" className={ADMIN_LABEL}>
                    Website (optional, https://…)
                  </label>
                  <input id="change-websiteUrl" name="websiteUrl" maxLength={ARTIST_URL_MAX} defaultValue={proposal.websiteUrl ?? ""} className={ADMIN_FIELD} />
                </div>
                <fieldset className="md:col-span-2 space-y-2">
                  <legend className={ADMIN_LABEL}>Links (name and https:// address, up to {ARTIST_LINKS_MAX})</legend>
                  {Array.from({ length: ARTIST_LINKS_MAX }, (_, index) => index + 1).map((number) => (
                    <div key={number} className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <input
                        name={`linkLabel${number}`}
                        aria-label={`Name of link ${number}`}
                        maxLength={ARTIST_LINK_LABEL_MAX}
                        defaultValue={proposal.links[number - 1]?.label ?? ""}
                        className={ADMIN_FIELD}
                      />
                      <input
                        name={`linkUrl${number}`}
                        aria-label={`Address of link ${number}`}
                        maxLength={ARTIST_URL_MAX}
                        defaultValue={proposal.links[number - 1]?.url ?? ""}
                        className={`${ADMIN_FIELD} md:col-span-2`}
                      />
                    </div>
                  ))}
                </fieldset>
              </div>
            ) : (
              <p className="font-body-md text-body-md text-on-surface-variant">This change is a picture only: no text on the profile changes.</p>
            )}
            <button type="submit" className={ADMIN_BUTTON}>
              Approve and publish
            </button>
            <p className="font-body-md text-body-md text-on-surface-variant">
              The artist is emailed that the change is published. A hidden artist stays hidden.
            </p>
          </form>
        )}
      </section>

      <section className={CARD}>
        <h2 className="font-headline-sm text-headline-sm text-on-background">Decline</h2>
        <form action={declineProfileChangeFormAction} className="space-y-4">
          <input type="hidden" name="changeId" value={change.id} />
          <input type="hidden" name={CHANGE_VERSION_FIELD} value={reviewed} />
          <div>
            <label htmlFor="change-note" className={ADMIN_LABEL}>
              Note to the artist (optional, emailed as typed)
            </label>
            <textarea id="change-note" name="note" rows={3} maxLength={PROFILE_DECLINE_NOTE_MAX} className={AREA} />
          </div>
          <button type="submit" className={ADMIN_BUTTON}>
            Decline
          </button>
          <p className="font-body-md text-body-md text-on-surface-variant">Nothing on the profile changes. The artist can send a new change.</p>
        </form>
      </section>
    </div>
  );
}
