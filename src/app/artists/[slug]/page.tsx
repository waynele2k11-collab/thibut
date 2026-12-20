import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ArtistPortrait } from "@/components/artists/ArtistPortrait";
import { CopyLinkButton } from "@/components/artists/CopyLinkButton";
import { DesignCard } from "@/components/catalog/DesignCard";
import { fill } from "@/i18n/dictionaries";
import { localePath } from "@/i18n/locale";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { artistBio, artistName, artistPlace, jsonLdText, personJsonLd } from "@/lib/artists/artist";
import { artListName } from "@/lib/artists/artLists";
import { loadArtistProfileBySlug } from "@/lib/artists/artistStore";
import { listArtistDesigns } from "@/lib/catalog/keepsakeCatalog";
import { ARTISTS_PATH, artistProfilePath, artistsSpecialtyPath, artistsStylePath } from "@/lib/shop-paths";

/**
 * One artist's profile (step 2a-2 of docs/PHASE2_PLAN.md): the page the artist shares. It
 * shows only what the artist's public record holds; an unknown or hidden artist is "not
 * found", the same answer for both. When the artist records cannot be read just now the
 * read throws, so the visitor (and a search engine) gets the site's error page and never
 * "this artist does not exist".
 */
export const dynamic = "force-dynamic";

const SITE = "https://thibut.com";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { requestLocale, locale, t } = await getSectionDictionary("shopping");
  const artist = await loadArtistProfileBySlug(slug);
  if (!artist) return { title: t.pageMeta.notFound, robots: { index: false } };
  const name = artistName(locale, artist);
  const title = fill(t.artists.profileMetaTitle, { name });
  const description = fill(t.artists.profileMetaDescription, { name });
  const path = artistProfilePath(artist.slug);
  return {
    title,
    description,
    alternates: sectionAlternates("shopping", requestLocale, path),
    openGraph: sectionCard("shopping", requestLocale, path, title, description),
  };
}

export default async function ArtistProfilePage({ params }: Props) {
  const { slug } = await params;
  const { requestLocale, locale, t } = await getSectionDictionary("shopping");
  const a = t.artists;
  const artist = await loadArtistProfileBySlug(slug);
  if (!artist) notFound();

  const name = artistName(locale, artist);
  const bio = artistBio(locale, artist);
  const place = artistPlace(artist);
  const designs = await listArtistDesigns(artist.id, locale);
  // The address this page is shared by: its own, in the language it was opened in.
  const pageUrl = `${SITE}${localePath(requestLocale, artistProfilePath(artist.slug))}`;
  const outside = [
    ...(artist.websiteUrl ? [{ label: a.website, url: artist.websiteUrl }] : []),
    ...artist.links,
  ];
  const data = personJsonLd({
    name,
    url: pageUrl,
    description: bio,
    image: artist.picturePath ? `${SITE}${artist.picturePath}` : null,
    sameAs: outside.map((link) => link.url),
  });

  return (
    <main className="min-h-screen bg-background text-on-background pb-16 md:pb-24">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-6 md:py-12">
        <Link
          href={ARTISTS_PATH}
          className="inline-flex items-center gap-2 min-h-11 font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-primary transition-colors motion-reduce:transition-none"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          {a.allArtists}
        </Link>

        <section className="grid grid-cols-1 md:grid-cols-[minmax(0,18rem)_1fr] gap-8 md:gap-12 mt-4 items-start">
          <ArtistPortrait picturePath={artist.picturePath} name={name} sizes="(max-width: 768px) 100vw, 18rem" />
          <div className="flex flex-col gap-4">
            <div>
              {/* Each style and specialty leads to the Artists page filtered by it. */}
              {artist.styles.length > 0 && (
                <ul data-artist-styles aria-label={a.stylesLabel} className="flex flex-wrap gap-x-3 gap-y-1 mb-2">
                  {artist.styles.map((value) => (
                    <li key={value.id}>
                      <Link
                        href={artistsStylePath(value.slug)}
                        className="font-label-caps text-label-caps uppercase text-secondary hover:underline"
                      >
                        {artListName(locale, value)}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <h1 className="font-headline-md text-headline-md text-primary">{name}</h1>
              {artist.specialties.length > 0 && (
                <ul data-artist-specialties aria-label={a.specialtiesLabel} className="flex flex-wrap gap-x-3 gap-y-1 mt-1">
                  {artist.specialties.map((value) => (
                    <li key={value.id}>
                      <Link
                        href={artistsSpecialtyPath(value.slug)}
                        className="font-body-md text-body-md text-on-surface-variant hover:underline"
                      >
                        {artListName(locale, value)}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {place && (
                <p className="font-body-md text-body-md text-on-surface-variant mt-1">{fill(a.basedIn, { place })}</p>
              )}
            </div>
            {bio && (
              <div>
                <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-2">{a.about}</h2>
                {/* Plain text: line breaks are kept, nothing in it is read as markup. */}
                <p className="font-body-md text-body-md text-on-surface whitespace-pre-line">{bio}</p>
              </div>
            )}
            {outside.length > 0 && (
              <div>
                <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-2">
                  {fill(a.linksHeading, { name })}
                </h2>
                <ul className="flex flex-wrap gap-x-6 gap-y-2">
                  {outside.map((link) => (
                    <li key={`${link.label}-${link.url}`}>
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener"
                        className="inline-flex items-center min-h-11 font-body-md text-body-md text-secondary underline"
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <CopyLinkButton
              url={pageUrl}
              label={a.copyLink}
              copied={a.linkCopied}
              failed={fill(a.copyFailed, { url: pageUrl })}
            />
            <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-5">
              <h2 className="font-label-caps text-label-caps uppercase text-secondary mb-2">{a.handMadeHeading}</h2>
              <p data-hand-made-statement className="font-body-md text-body-md text-on-surface">
                {fill(a.handMadeStatement, { name })}
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="artist-works" className="mt-12 md:mt-16">
          <h2 id="artist-works" className="font-headline-md text-headline-md text-primary mb-6">
            {fill(a.worksHeading, { name })}
          </h2>
          {designs.length === 0 ? (
            <p className="font-body-lg text-body-lg text-on-surface-variant">{fill(a.worksEmpty, { name })}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-gutter">
              {designs.map((design, index) => (
                <DesignCard key={design.id} design={design} preload={index === 0} locale={locale} />
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
