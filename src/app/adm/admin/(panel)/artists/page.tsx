import type { Metadata } from "next";
import Link from "next/link";
import { AdminNotice, ADMIN_BUTTON } from "@/components/admin/AdminNotice";
import { ArtistFormFields } from "@/components/admin/ArtistFormFields";
import { adminPath } from "@/lib/admin-path";
import { ART_STYLE_ADMIN_NAMES } from "@/lib/artists/artist";
import { loadArtistsForAdmin } from "@/lib/artists/artistStore";
import prisma from "@/lib/prisma";
import { requireAdmin } from "@/utils/admin/auth";
import { createArtistFormAction } from "./actions";

export const metadata: Metadata = { title: "Artists", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Admin, Artists (step 2a-2 of docs/PHASE2_PLAN.md): the artists whose hand-made work the
 * shop reproduces. The founder creates and edits each profile; artists have no sign-in.
 */
export default async function AdminArtistsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  // Each page checks access itself; the layout is not a security boundary.
  await requireAdmin();
  const { notice, error } = await searchParams;
  const read = await loadArtistsForAdmin();
  const counts = new Map<string, { all: number; published: number }>();
  if (read.ok && read.artists.length > 0) {
    const designs = await prisma.design.findMany({
      where: { creatorId: { in: read.artists.map((artist) => artist.id) } },
      select: { creatorId: true, status: true, visibility: true },
    });
    for (const design of designs) {
      const count = counts.get(design.creatorId) ?? { all: 0, published: 0 };
      count.all += 1;
      if (design.status === "PUBLISHED" && design.visibility === "PUBLIC") count.published += 1;
      counts.set(design.creatorId, count);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline-md text-headline-md text-on-background mb-2">Artists</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          The artists whose hand-made work the shop reproduces. You create and edit each profile; an artist has no
          sign-in. A new artist starts hidden. To list a work, upload it in Catalog, Buy Now and choose the artist there.
        </p>
      </div>
      <AdminNotice notice={notice} error={error} />

      {!read.ok ? (
        <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
          {read.message}
        </p>
      ) : (
        <>
          <section className="bg-surface-container-lowest border border-surface-variant rounded-lg overflow-hidden">
            <h2 className="px-6 py-4 font-headline-sm text-headline-sm text-on-background border-b border-surface-variant">
              Artists ({read.artists.length})
            </h2>
            {read.artists.length === 0 ? (
              <p className="px-6 py-4 font-body-md text-body-md text-on-surface-variant">
                No artist yet. Add the first one with the form below.
              </p>
            ) : (
              <ul className="divide-y divide-surface-variant">
                {read.artists.map((artist) => {
                  const count = counts.get(artist.id) ?? { all: 0, published: 0 };
                  return (
                    <li key={artist.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                      <span className="min-w-0">
                        <Link
                          href={adminPath(`/artists/${artist.id}`)}
                          className="block font-headline-sm text-headline-sm text-on-background hover:text-secondary"
                        >
                          {artist.displayName}
                        </Link>
                        <span className="block font-body-md text-body-md text-on-surface-variant">
                          {artist.artStyles.map((style) => ART_STYLE_ADMIN_NAMES[style]).join(", ") || "No art style"}
                          {" · "}
                          {count.all} work{count.all === 1 ? "" : "s"} ({count.published} published)
                          {artist.handMadeAgreedAt ? "" : " · hand-made confirmation not recorded"}
                        </span>
                      </span>
                      <span
                        className={`px-2 py-1 rounded font-label-caps text-label-caps uppercase ${
                          artist.visible ? "bg-primary text-on-primary" : "bg-surface-container-high text-on-surface"
                        }`}
                      >
                        {artist.visible ? "Shown" : "Hidden"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-4">
            <h2 className="font-headline-sm text-headline-sm text-on-background">Add an artist</h2>
            <form action={createArtistFormAction} className="space-y-4">
              <ArtistFormFields artist={null} idPrefix="new-artist" />
              <button type="submit" className={ADMIN_BUTTON}>
                Add artist (hidden)
              </button>
            </form>
          </section>
        </>
      )}
    </div>
  );
}
