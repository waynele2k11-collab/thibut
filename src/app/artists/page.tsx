import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { ArrowRight } from "lucide-react";
import { ArtistPortrait } from "@/components/artists/ArtistPortrait";
import { fill } from "@/i18n/dictionaries";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { artistName, artistPlace } from "@/lib/artists/artist";
import { anyArtistVisible, countArtistWorks, loadVisibleArtists } from "@/lib/artists/artistStore";
import { ARTISTS_PATH, SHOP_PATH, artistProfilePath } from "@/lib/shop-paths";

/**
 * The artists Thi Bút shows (step 2a-2 of docs/PHASE2_PLAN.md): each with a picture or
 * seal, name, art styles, where they are based and how many works a shopper can open. Only
 * artists switched to "shown" in admin are here; a hidden artist is on no public page.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("shopping");
  // With no artist to show this page only says "soon": search engines are asked not to list
  // it until there is one (review L5). The header's own answer is used, so it costs no read.
  const shown = await anyArtistVisible();
  return {
    title: t.artists.metaTitle,
    description: t.artists.metaDescription,
    alternates: sectionAlternates("shopping", requestLocale, ARTISTS_PATH),
    openGraph: sectionCard("shopping", requestLocale, ARTISTS_PATH, t.artists.metaTitle, t.artists.metaDescription),
    ...(shown ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function ArtistsPage() {
  const { locale, t } = await getSectionDictionary("shopping");
  const a = t.artists;
  const artists = await loadVisibleArtists();
  const works = await countArtistWorks(artists.map((artist) => artist.id));

  return (
    <main className="min-h-screen bg-background text-on-background pb-16 md:pb-24">
      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pt-8 md:pt-16 pb-8 text-center flex flex-col items-center gap-3">
        <p className="font-label-caps text-label-caps uppercase text-secondary">{a.eyebrow}</p>
        <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary">
          {a.title}
        </h1>
        <p className="font-body-lg text-body-lg text-on-surface-variant max-w-2xl">{a.lead}</p>
      </section>

      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop">
        {artists.length === 0 ? (
          <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-8 md:p-12 text-center flex flex-col items-center gap-4">
            <p className="font-body-lg text-body-lg text-on-surface-variant max-w-md">{a.empty}</p>
            <Link
              href={SHOP_PATH}
              className="inline-flex items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-8 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none"
            >
              {a.browseShop}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-gutter">
            {artists.map((artist) => {
              const name = artistName(locale, artist);
              const place = artistPlace(artist);
              const count = works.get(artist.id) ?? 0;
              return (
                <li key={artist.id}>
                  <Link
                    href={artistProfilePath(artist.slug)}
                    className="group flex h-full flex-col gap-3 rounded-lg border border-surface-variant bg-surface-container-lowest p-4 hover:border-outline transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  >
                    <ArtistPortrait
                      picturePath={artist.picturePath}
                      name={name}
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                    />
                    <div className="flex flex-col gap-1">
                      <h2 className="font-headline-sm text-headline-sm text-primary">{name}</h2>
                      {artist.artStyles.length > 0 && (
                        <p className="font-label-caps text-label-caps uppercase text-secondary">
                          {artist.artStyles.map((style) => a.styles[style]).join(" · ")}
                        </p>
                      )}
                      {place && <p className="font-body-md text-body-md text-on-surface-variant">{place}</p>}
                      <p className="font-body-md text-body-md text-on-surface-variant">
                        {count === 0 ? a.noWorksYet : count === 1 ? a.oneWork : fill(a.works, { count })}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
