// Admin only, on each design in Catalog (Buy Now and Designs): who made the design, its art
// style and its private proof picture (step 2a-2 of docs/PHASE2_PLAN.md). Drawn on the
// server. The rules are in src/lib/artists/artist.ts; the proof picture is read only by the
// admin route /api/admin/catalog/designs/<id>/proof.
import { assignDesignArtistFormAction } from "@/app/adm/admin/(panel)/artists/actions";
import { ADMIN_BUTTON, ADMIN_FIELD, ADMIN_LABEL } from "@/components/admin/AdminNotice";
import { AdminPictureUpload } from "@/components/admin/AdminPictureUpload";
import {
  ARTIST_PROOF_MAX_BYTES,
  SHOP_OWN_DESIGN_LABEL,
  artistPublishRefusal,
  type ArtistChoice,
} from "@/lib/artists/artist";
import type { ArtListRow } from "@/lib/artists/artLists";
import { ArtListTicks } from "@/components/admin/ArtListTicks";
import { RETURN_TO_BUY_NOW, RETURN_TO_FIELD } from "@/lib/catalog/buyNow";

export function DesignArtistBlock({
  designId,
  artists,
  ownerArtistId,
  lists,
  styleIds,
  specialtyIds,
  hasProof,
  proofUploadedAt,
  buyNow,
  assignable,
}: {
  designId: string;
  artists: readonly ArtistChoice[];
  /** Null when the design is one of the shop's own. */
  ownerArtistId: string | null;
  /** The two admin lists (Styles & specialties), hidden values included. */
  lists: { styles: readonly ArtListRow[]; specialties: readonly ArtListRow[] };
  /** What the work has ticked now. */
  styleIds: readonly string[];
  specialtyIds: readonly string[];
  hasProof: boolean;
  proofUploadedAt: Date | null;
  buyNow: boolean;
  /**
   * True for artwork uploaded in Catalog, Buy Now: the only kind of design that can be an
   * artist's work. A Studio sample or a seeded design stays the shop's own (the server
   * refuses it too).
   */
  assignable: boolean;
}) {
  const owner = ownerArtistId ? (artists.find((artist) => artist.id === ownerArtistId) ?? null) : null;
  const missing = artistPublishRefusal({
    artistOwned: ownerArtistId !== null,
    handMadeAgreed: owner?.handMadeAgreed ?? false,
    hasArtStyle: styleIds.length > 0,
    hasProof,
  });
  if (!assignable && ownerArtistId === null) {
    return (
      <section data-artist-block className="rounded border border-outline-variant px-4 py-4 space-y-2">
        <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant">Artist and proof</h2>
        <p className="font-body-md text-body-md text-on-surface-variant">
          One of the shop’s own designs. It was made in the Studio or is one of the shop’s samples, so it cannot be
          given to an artist: to sell an artist’s work, upload the artist’s file in Catalog, Buy Now and choose the
          artist there.
        </p>
      </section>
    );
  }
  return (
    <section data-artist-block className="rounded border border-outline-variant px-4 py-4 space-y-4">
      <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant">Artist and proof</h2>
      <form action={assignDesignArtistFormAction} className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
        <input type="hidden" name="designId" value={designId} />
        {buyNow && <input type="hidden" name={RETURN_TO_FIELD} value={RETURN_TO_BUY_NOW} />}
        <div>
          <label htmlFor={`artist-${designId}`} className={ADMIN_LABEL}>
            Made by
          </label>
          <select id={`artist-${designId}`} name="artistId" defaultValue={ownerArtistId ?? ""} className={ADMIN_FIELD}>
            <option value="">{SHOP_OWN_DESIGN_LABEL}</option>
            {artists.map((artist) => (
              <option key={artist.id} value={artist.id}>
                {artist.name}
                {artist.handMadeAgreed ? "" : " (hand-made confirmation not recorded)"}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={ADMIN_BUTTON}>
          Save artist
        </button>
        <ArtListTicks
          className="md:col-span-2"
          legend="Styles of this work (for an artist’s work; at least one)"
          prefix="style"
          values={lists.styles}
          chosen={styleIds}
        />
        <ArtListTicks
          className="md:col-span-2"
          legend="Specialties of this work (optional)"
          prefix="specialty"
          values={lists.specialties}
          chosen={specialtyIds}
        />
      </form>
      {ownerArtistId === null ? (
        <p className="font-body-md text-body-md text-on-surface-variant">
          One of the shop’s own designs: its page names no artist. Choose an artist to say who made it.
        </p>
      ) : (
        <>
          <p className="font-body-md text-body-md text-on-surface-variant">
            An artist’s work: its page says who made it and shows the hand-made mark while the artist is shown. An
            artist’s artwork and proof are never sent to an AI service. The title and description can be drafted with
            “Translate to Vietnamese”; read the draft before saving.
          </p>
          <div className="space-y-2">
            <p className="font-body-md text-body-md text-on-surface">
              {hasProof ? (
                <>
                  Proof picture stored{proofUploadedAt ? ` on ${proofUploadedAt.toISOString().slice(0, 10)}` : ""}.{" "}
                  <a
                    href={`/api/admin/catalog/designs/${designId}/proof`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-secondary underline"
                  >
                    View proof
                  </a>
                </>
              ) : (
                "No proof picture yet."
              )}
            </p>
            <AdminPictureUpload
              endpoint={`/api/admin/catalog/designs/${designId}/proof`}
              label={hasProof ? "Replace the proof picture" : "Proof picture"}
              hint="A photo of the original, or of the work in progress, sent by the artist. Kept privately as your record that the work was made by hand; it is never shown on the site."
              button="Store proof"
              doneText="The proof picture was stored."
              maxSide={2400}
              maxBytes={ARTIST_PROOF_MAX_BYTES - 64 * 1024}
            />
          </div>
          {missing && (
            <p role="alert" className="font-body-md text-body-md text-error">
              Not ready to publish: {missing}
            </p>
          )}
        </>
      )}
    </section>
  );
}
