// The fields of the admin's artist form (Admin, Artists): the same for "Add artist" and for
// an artist's own page. Drawn on the server; the names are the ones parseArtistInput reads
// (src/lib/artists/artist.ts). English only, like all of admin. The Vietnamese bio can be
// drafted with "Translate to Vietnamese" (Thi Bút provides the translation for its artists,
// founder's decision of 19 December 2026, evening): one press sends the English bio only and
// fills a draft the administrator reads before saving. The name has no such button and is
// never sent; no picture is ever sent to an AI service.
import { ADMIN_FIELD, ADMIN_LABEL } from "@/components/admin/AdminNotice";
import {
  ARTIST_BIO_MAX,
  ARTIST_LINKS_MAX,
  ARTIST_LINK_LABEL_MAX,
  ARTIST_NAME_MAX,
  ARTIST_PAYOUT_NOTE_MAX,
  ARTIST_PLACE_MAX,
  ARTIST_SLUG_MAX,
  ARTIST_URL_MAX,
  HAND_MADE_AGREEMENT_HINT,
  HAND_MADE_AGREEMENT_SENTENCE,
} from "@/lib/artists/artist";
import type { AdminArtist } from "@/lib/artists/artistStore";
import type { ArtListRow } from "@/lib/artists/artLists";
import { ArtListTicks } from "@/components/admin/ArtListTicks";
import { TranslateBioToVietnamese } from "@/components/admin/TranslateBioToVietnamese";

const AREA =
  "w-full rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body-md text-body-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";
const CHECK = "inline-flex items-start gap-2 min-h-11 font-body-md text-body-md text-on-surface";

export function ArtistFormFields({
  artist,
  idPrefix,
  lists,
}: {
  artist: AdminArtist | null;
  idPrefix: string;
  /** The two admin lists (Styles & specialties), hidden values included. */
  lists: { styles: readonly ArtListRow[]; specialties: readonly ArtListRow[] };
}) {
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div>
        <label htmlFor={id("displayName")} className={ADMIN_LABEL}>
          Name
        </label>
        <input
          id={id("displayName")}
          name="displayName"
          required
          maxLength={ARTIST_NAME_MAX}
          defaultValue={artist?.displayName ?? ""}
          className={ADMIN_FIELD}
        />
      </div>
      <div>
        <label htmlFor={id("displayNameVi")} className={ADMIN_LABEL}>
          Name as written in Vietnamese (optional)
        </label>
        <input
          id={id("displayNameVi")}
          name="displayNameVi"
          maxLength={ARTIST_NAME_MAX}
          defaultValue={artist?.displayNameVi ?? ""}
          className={ADMIN_FIELD}
        />
      </div>
      <div className="md:col-span-2">
        <label htmlFor={id("slug")} className={ADMIN_LABEL}>
          Address word (the end of thibut.com/artists/…)
        </label>
        <input
          id={id("slug")}
          name="slug"
          maxLength={ARTIST_SLUG_MAX}
          defaultValue={artist?.slug ?? ""}
          placeholder="Leave empty to make it from the name, for example nguyen-van-a"
          readOnly={artist?.visible ?? false}
          className={ADMIN_FIELD}
        />
        <p className="font-body-md text-body-md text-on-surface-variant mt-1">
          Lower-case letters, digits and hyphens, without Vietnamese marks. The artist shares this address, so change
          it only before they do: the old address stops working.
          {artist?.visible
            ? " It cannot be changed while the artist is shown on the site: press “Hide from the site” first."
            : ""}
        </p>
      </div>
      <div>
        <label htmlFor={id("bio")} className={ADMIN_LABEL}>
          Bio in English
        </label>
        <textarea id={id("bio")} name="bio" rows={6} maxLength={ARTIST_BIO_MAX} defaultValue={artist?.bio ?? ""} className={AREA} />
      </div>
      <div>
        <label htmlFor={id("bioVi")} className={ADMIN_LABEL}>
          Bio in Vietnamese
        </label>
        <textarea id={id("bioVi")} name="bioVi" rows={6} maxLength={ARTIST_BIO_MAX} defaultValue={artist?.bioVi ?? ""} className={AREA} />
      </div>
      <p className="md:col-span-2 font-body-md text-body-md text-on-surface-variant">
        Plain text, shown as typed. Type both, paste the artist’s own words, or draft the Vietnamese from the English
        with the button below and read it before saving. A page shows the other language when one is empty.
      </p>
      <TranslateBioToVietnamese
        className="md:col-span-2"
        artistId={artist?.id ?? ""}
        ids={{ bio: id("bio"), bioVi: id("bioVi") }}
      />
      <ArtListTicks
        className="md:col-span-2"
        legend="Styles: how the work is made (at least one)"
        prefix="style"
        values={lists.styles}
        chosen={artist?.styleIds ?? []}
      />
      <ArtListTicks
        className="md:col-span-2"
        legend="Specialties: what the work is for (optional)"
        prefix="specialty"
        values={lists.specialties}
        chosen={artist?.specialtyIds ?? []}
      />
      <div>
        <label htmlFor={id("city")} className={ADMIN_LABEL}>
          City (optional)
        </label>
        <input id={id("city")} name="city" maxLength={ARTIST_PLACE_MAX} defaultValue={artist?.city ?? ""} className={ADMIN_FIELD} />
      </div>
      <div>
        <label htmlFor={id("country")} className={ADMIN_LABEL}>
          Country (optional)
        </label>
        <input id={id("country")} name="country" maxLength={ARTIST_PLACE_MAX} defaultValue={artist?.country ?? ""} className={ADMIN_FIELD} />
      </div>
      <div className="md:col-span-2">
        <label htmlFor={id("websiteUrl")} className={ADMIN_LABEL}>
          The artist’s own website (optional, https://…)
        </label>
        <input
          id={id("websiteUrl")}
          name="websiteUrl"
          type="url"
          maxLength={ARTIST_URL_MAX}
          defaultValue={artist?.websiteUrl ?? ""}
          className={ADMIN_FIELD}
        />
      </div>
      <fieldset className="md:col-span-2 space-y-2">
        <legend className={ADMIN_LABEL}>Other pages (up to {ARTIST_LINKS_MAX}; a name and a full https:// address)</legend>
        {Array.from({ length: ARTIST_LINKS_MAX }, (_, index) => {
          const link = artist?.links[index];
          return (
            <div key={index} className="grid grid-cols-1 md:grid-cols-[14rem_1fr] gap-2">
              <input
                name={`linkLabel${index + 1}`}
                aria-label={`Link ${index + 1} name`}
                placeholder="Facebook"
                maxLength={ARTIST_LINK_LABEL_MAX}
                defaultValue={link?.label ?? ""}
                className={ADMIN_FIELD}
              />
              <input
                name={`linkUrl${index + 1}`}
                aria-label={`Link ${index + 1} address`}
                type="url"
                placeholder="https://"
                maxLength={ARTIST_URL_MAX}
                defaultValue={link?.url ?? ""}
                className={ADMIN_FIELD}
              />
            </div>
          );
        })}
      </fieldset>
      <div className="md:col-span-2 rounded border border-outline-variant px-4 py-3 space-y-1">
        <label className={CHECK}>
          <input
            type="checkbox"
            name="handMadeAgreed"
            defaultChecked={artist ? artist.handMadeAgreedAt !== null : false}
            className="mt-1"
          />
          {HAND_MADE_AGREEMENT_SENTENCE}
        </label>
        <p className="font-body-md text-body-md text-on-surface-variant">
          {HAND_MADE_AGREEMENT_HINT}
          {artist?.handMadeAgreedAt
            ? ` Recorded on ${artist.handMadeAgreedAt.toISOString().slice(0, 10)} (wording of ${artist.handMadeAgreementVersion ?? "unknown date"}).`
            : " Not recorded yet: without it the artist cannot be shown and their designs cannot be published."}
        </p>
        {artist?.handMadeAgreedAt && (
          <p className="font-body-md text-body-md text-on-surface-variant">
            Unticking this and saving hides the artist and every design of theirs that is shown in the shop.
          </p>
        )}
      </div>
      <div className="md:col-span-2 rounded border border-outline-variant px-4 py-3 space-y-3">
        <p className={ADMIN_LABEL}>For your records only (never shown on the site)</p>
        <label className={CHECK}>
          <input type="checkbox" name="taxFormOnFile" defaultChecked={artist?.taxFormOnFile ?? false} className="mt-1" />
          A tax form from this artist is on file
        </label>
        <div>
          <label htmlFor={id("payoutNote")} className={ADMIN_LABEL}>
            Payout note (how this artist is paid)
          </label>
          <textarea
            id={id("payoutNote")}
            name="payoutNote"
            rows={3}
            maxLength={ARTIST_PAYOUT_NOTE_MAX}
            defaultValue={artist?.payoutNote ?? ""}
            className={AREA}
          />
        </div>
      </div>
    </div>
  );
}
