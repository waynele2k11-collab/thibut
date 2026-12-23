import {
  ARTISTS_APPLY_PATH,
  ARTISTS_PATH,
  SHOP_COUNTER_DISPLAY_PATH,
  SHOP_PATH,
  SHOP_WALL_ART_PATH,
  artistProfilePath,
  designPath,
  divisionPath,
} from "@/lib/shop-paths";
import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { fillsLandscapeBox, storedCatalogImage } from "@/lib/catalog/catalogImages";
import { ArrowRight, ImageUp, PenTool, ScanEye } from "lucide-react";
import { CatalogPicture } from "@/components/catalog/CatalogPicture";
import { ConceptRenderBadge } from "@/components/catalog/ConceptRenderBadge";
import { DesignCard } from "@/components/catalog/DesignCard";
import { artistBio, artistName, artistPlace } from "@/lib/artists/artist";
import { loadVisibleArtists } from "@/lib/artists/artistStore";
import { inLocale, loadCategoryTree } from "@/lib/catalog/categoryTreeLoader";
import { listFeaturedDesigns } from "@/lib/catalog/keepsakeCatalog";
import { sectionLocale } from "@/i18n/release";
import { getLocaleDictionary } from "@/i18n/server";

/** Title and description in the page's language; each language names the other as its twin. */
export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = await getLocaleDictionary();
  return {
    title: { absolute: t.meta.homeTitle },
    description: t.meta.homeDescription,
    alternates: {
      canonical: locale === "vi" ? "/vi" : "/",
      languages: { en: "/", vi: "/vi", "x-default": "/" },
    },
    // A shared link shows the card of its own language and names the other one.
    openGraph: {
      title: t.meta.homeTitle,
      description: t.meta.homeDescription,
      url: locale === "vi" ? "/vi" : "/",
      siteName: "Thi Bút",
      locale: locale === "vi" ? "vi_VN" : "en_US",
      alternateLocale: locale === "vi" ? "en_US" : "vi_VN",
      type: "website",
    },
  };
}

const STEP_ICONS = [ImageUp, PenTool, ScanEye] as const;

export default async function Home() {
  const { locale, t } = await getLocaleDictionary();
  const [featured, englishTree, visibleArtists] = await Promise.all([
    listFeaturedDesigns(6, sectionLocale("shopping", locale)),
    loadCategoryTree(),
    loadVisibleArtists().catch(() => []),
  ]);
  const spotlightArtists = visibleArtists.slice(0, 4);
  // Names of collections belong to the shopping section (src/i18n/release.ts).
  const tree = await inLocale(englishTree, sectionLocale("shopping", locale));
  const h = t.home;
  const steps = [
    { icon: STEP_ICONS[0], title: h.step1Title, body: h.step1Body },
    { icon: STEP_ICONS[1], title: h.step2Title, body: h.step2Body },
    { icon: STEP_ICONS[2], title: h.step3Title, body: h.step3Body },
  ];
  // The collections shown are the visible divisions, in the order set in admin.
  const divisions = tree.divisions;
  const hero = featured[0] ?? null;
  // A stored image (a Studio sample) bypasses the image optimizer and is shown whole.
  const heroStored = hero ? storedCatalogImage(hero.imageUrl) : null;

  return (
    <div className="bg-background text-on-background min-h-screen relative font-body-md">
      <div className="texture-overlay fixed inset-0 z-0" />

      <main className="relative z-10 pb-14 md:pb-section-gap">
        <section className="w-full border-b border-surface-variant">
          <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pt-6 md:pt-20 pb-12 md:pb-section-gap grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-12 items-center">
            {hero && (
              <Link
                href={designPath(hero.slug)}
                className="relative block aspect-[3/2] rounded-lg overflow-hidden border border-surface-variant bg-surface-container md:order-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                <CatalogPicture
                  src={hero.imageUrl}
                  alt={hero.title}
                  preload
                  sizes="(max-width: 768px) 100vw, 50vw"
                  className={heroStored && !fillsLandscapeBox(heroStored) ? "object-contain" : "object-cover"}
                />
                <ConceptRenderBadge imageKind={hero.imageKind} locale={locale} />
              </Link>
            )}

            <div className="text-center md:text-left">
              <p className="font-label-caps text-label-caps uppercase text-secondary mb-4">
                {h.eyebrow}
              </p>
              <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-4">
                {h.title}
              </h1>
              <p className="font-body-lg text-body-lg text-on-surface-variant mb-6">
                {h.lead}
              </p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center md:justify-start">
                <Link
                  href={SHOP_PATH}
                  className="inline-flex items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  {h.shopDesigns}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/custom"
                  className="inline-flex items-center justify-center min-h-12 border border-outline text-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  {h.customDesign}
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* With every collection hidden in admin, the heading and its empty grid are left
            out and the rest of the page (hero, featured designs, how it works) stands alone. */}
        {divisions.length > 0 && (
        <section
          aria-labelledby="home-divisions"
          className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pt-14 md:pt-section-gap"
        >
          <h2
            id="home-divisions"
            className="font-headline-md text-headline-md text-primary mb-7 md:mb-12"
          >
            {divisions.length === 3 ? h.threeCollections : h.ourCollections}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter">
            {divisions.map((division) => (
              <Link
                key={division.slug}
                href={divisionPath(division.slug)}
                className="group flex flex-col justify-between gap-6 rounded-lg border border-surface-variant bg-surface-container-lowest p-6 md:p-8 hover:border-outline transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                <div>
                  <p className="font-label-caps text-label-caps uppercase text-secondary mb-3">
                    ThiBút
                  </p>
                  <h3 className="font-headline-md text-headline-md text-primary mb-3">
                    {division.name}
                  </h3>
                  <p className="font-body-md text-body-md text-on-surface-variant">
                    {division.description}
                  </p>
                </div>
                <span className="inline-flex items-center font-label-caps text-label-caps uppercase text-primary">
                  {h.explore}
                  <ArrowRight
                    className="w-4 h-4 ml-1 group-hover:translate-x-1 transition-transform motion-reduce:transition-none motion-reduce:transform-none"
                    aria-hidden="true"
                  />
                </span>
              </Link>
            ))}
          </div>
        </section>
        )}

        {featured.length > 0 && (
          <section
            aria-labelledby="home-featured"
            className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-14 md:py-section-gap"
            id="explore"
          >
            <h2
              id="home-featured"
              className="font-headline-md text-headline-md text-primary mb-7 md:mb-12"
            >
              {h.featured}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-gutter">
              {featured.map((design) => (
                <DesignCard key={design.id} design={design} locale={locale} />
              ))}
            </div>
          </section>
        )}

        <section
          aria-labelledby="home-formats"
          className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pb-14 md:pb-section-gap"
        >
          <p className="font-label-caps text-label-caps uppercase text-secondary mb-2">
            {h.browseFormatsEyebrow}
          </p>
          <h2
            id="home-formats"
            className="font-headline-md text-headline-md text-primary mb-7 md:mb-10"
          >
            {h.browseFormatsHeading}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter">
            <Link
              href={SHOP_WALL_ART_PATH}
              className="group flex flex-col justify-between gap-4 rounded-lg border border-surface-variant bg-surface-container-lowest p-6 md:p-8 hover:border-outline transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            >
              <div>
                <h3 className="font-headline-sm text-headline-sm text-primary mb-2">
                  {h.wallArtTitle}
                </h3>
                <p className="font-body-md text-body-md text-on-surface-variant">
                  {h.wallArtBody}
                </p>
              </div>
              <span className="inline-flex items-center font-label-caps text-label-caps uppercase text-primary">
                {h.explore}
                <ArrowRight
                  className="w-4 h-4 ml-1 group-hover:translate-x-1 transition-transform motion-reduce:transition-none motion-reduce:transform-none"
                  aria-hidden="true"
                />
              </span>
            </Link>
            <Link
              href={SHOP_COUNTER_DISPLAY_PATH}
              className="group flex flex-col justify-between gap-4 rounded-lg border border-surface-variant bg-surface-container-lowest p-6 md:p-8 hover:border-outline transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            >
              <div>
                <h3 className="font-headline-sm text-headline-sm text-primary mb-2">
                  {h.counterDisplayTitle}
                </h3>
                <p className="font-body-md text-body-md text-on-surface-variant">
                  {h.counterDisplayBody}
                </p>
              </div>
              <span className="inline-flex items-center font-label-caps text-label-caps uppercase text-primary">
                {h.explore}
                <ArrowRight
                  className="w-4 h-4 ml-1 group-hover:translate-x-1 transition-transform motion-reduce:transition-none motion-reduce:transform-none"
                  aria-hidden="true"
                />
              </span>
            </Link>
          </div>
        </section>

        <section
          aria-labelledby="home-artists"
          className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pb-14 md:pb-section-gap"
        >
          <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-6 md:p-10 space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <p className="font-label-caps text-label-caps uppercase text-secondary">
                  {h.artistsEyebrow}
                </p>
                <h2
                  id="home-artists"
                  className="font-headline-md text-headline-md text-primary"
                >
                  {h.artistsHeading}
                </h2>
                <p className="font-body-md text-body-md text-on-surface-variant">
                  {h.artistsLead}
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link
                  href={ARTISTS_PATH}
                  className="inline-flex items-center justify-center gap-2 min-h-11 bg-primary text-on-primary px-6 py-2.5 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  {h.artistsAllCta}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  href={ARTISTS_APPLY_PATH}
                  className="inline-flex items-center justify-center min-h-11 border border-outline text-primary px-6 py-2.5 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  {h.artistsApplyCta}
                </Link>
              </div>
            </div>

            {spotlightArtists.length > 0 && (
              <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
                {spotlightArtists.map((artist) => {
                  const displayName = artistName(locale, artist);
                  const place = artistPlace(artist);
                  const bio = artistBio(locale, artist);
                  return (
                    <li key={artist.id}>
                      <Link
                        href={artistProfilePath(artist.slug)}
                        className="group flex h-full flex-col justify-between gap-3 rounded-lg border border-surface-variant bg-background p-5 hover:border-outline transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                      >
                        <div className="space-y-1.5">
                          <h3 className="font-headline-sm text-headline-sm text-primary group-hover:text-secondary transition-colors motion-reduce:transition-none">
                            {displayName}
                          </h3>
                          {place && (
                            <p className="font-label-caps text-label-caps uppercase text-on-surface-variant">
                              {place}
                            </p>
                          )}
                          {bio && (
                            <p className="font-body-md text-body-md text-on-surface-variant line-clamp-2">
                              {bio}
                            </p>
                          )}
                        </div>
                        <span className="inline-flex items-center font-label-caps text-label-caps uppercase text-primary">
                          {h.explore}
                          <ArrowRight
                            className="w-3.5 h-3.5 ml-1 group-hover:translate-x-1 transition-transform motion-reduce:transition-none motion-reduce:transform-none"
                            aria-hidden="true"
                          />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        <section className="bg-surface-container-low py-14 md:py-section-gap border-y border-surface-variant">
          <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop">
            <div className="text-center mb-10 md:mb-16">
              <h2 className="font-headline-md text-headline-md text-primary mb-4">
                {h.howItWorks}
              </h2>
              <p className="font-body-lg text-body-lg text-on-surface-variant max-w-2xl mx-auto">
                {h.howItWorksLead}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 md:gap-12 relative">
              <div className="hidden md:block absolute top-12 left-1/6 right-1/6 h-px bg-outline-variant z-0" />
              {steps.map((step) => {
                const Icon = step.icon;
                return (
                  <div
                    key={step.title}
                    className="relative z-10 flex flex-col items-center text-center"
                  >
                    <div className="w-24 h-24 rounded-full bg-background border border-surface-variant flex items-center justify-center mb-6">
                      <Icon className="w-8 h-8 text-secondary" aria-hidden="true" />
                    </div>
                    <h3 className="font-headline-sm text-headline-sm text-primary mb-3">
                      {step.title}
                    </h3>
                    <p className="font-body-md text-body-md text-on-surface-variant">
                      {step.body}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-center mt-10 md:mt-16">
              <Link
                href="/how-it-works"
                className="inline-flex items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                {h.fullProcess}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
