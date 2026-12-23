import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { ArrowRight } from "lucide-react";
import { DesignCard } from "@/components/catalog/DesignCard";
import { ShopFilterBar } from "@/components/catalog/ShopFilterBar";
import { loadShopDiscoveryCatalog } from "@/lib/catalog/artworkAttributeStore";
import { inLocale, loadCategoryTree } from "@/lib/catalog/categoryTreeLoader";
import { listShopDesigns } from "@/lib/catalog/keepsakeCatalog";
import {
  computeShopFacets,
  filterShopDesigns,
  hasActiveShopFilters,
  parseShopFilters,
} from "@/lib/catalog/shopFilters";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import {
  SHOP_COUNTER_DISPLAY_PATH,
  SHOP_PATH,
  SHOP_WALL_ART_PATH,
  divisionPath,
} from "@/lib/shop-paths";

export const dynamic = "force-dynamic";

interface ShopPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * The shop's front page: collections, format shortcuts, multi-facet filters + bilingual search,
 * and every published rights-valid design (Wave 2 / Step 2a-3).
 *
 * SEO hygiene: filtered permutations always emit the unfiltered canonical (`/shop` or `/vi/shop`)
 * and `robots: { index: false, follow: true }` to prevent duplicate-index bloat.
 */
export async function generateMetadata({ searchParams }: ShopPageProps): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("shopping");
  const rawParams = await searchParams;
  const filters = parseShopFilters(rawParams);
  const filtered = hasActiveShopFilters(filters);
  return {
    title: t.shop.metaTitle,
    description: t.shop.metaDescription,
    alternates: sectionAlternates("shopping", requestLocale, SHOP_PATH),
    openGraph: sectionCard("shopping", requestLocale, SHOP_PATH, t.shop.metaTitle, t.shop.metaDescription),
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function ShopPage({ searchParams }: ShopPageProps) {
  const { locale, t } = await getSectionDictionary("shopping");
  const rawParams = await searchParams;
  const s = t.shop;
  const [designs, englishTree] = await Promise.all([listShopDesigns(locale), loadCategoryTree()]);
  // The collections shown are the visible divisions, in the order set in admin.
  const divisions = (await inLocale(englishTree, locale)).divisions;

  const filters = parseShopFilters(rawParams);
  const active = hasActiveShopFilters(filters);
  const catalog = await loadShopDiscoveryCatalog(locale, designs);
  const facets = computeShopFacets(catalog, filters, locale);
  const filteredItems = active ? filterShopDesigns(catalog, filters) : catalog;

  return (
    <main className="min-h-screen bg-background text-on-background pb-16 md:pb-24">
      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pt-8 md:pt-16 pb-8 text-center flex flex-col items-center gap-3">
        <p className="font-label-caps text-label-caps uppercase text-secondary">{s.eyebrow}</p>
        <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary">
          {s.title}
        </h1>
        <p className="font-body-lg text-body-lg text-on-surface-variant max-w-xl">{s.lead}</p>
        <nav aria-label={s.formatsHeading} className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href={SHOP_WALL_ART_PATH}
            className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border border-surface-variant bg-surface-container-lowest font-label-caps text-label-caps uppercase text-primary hover:border-outline transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            {s.wallArtLink}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
          <Link
            href={SHOP_COUNTER_DISPLAY_PATH}
            className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border border-surface-variant bg-surface-container-lowest font-label-caps text-label-caps uppercase text-primary hover:border-outline transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            {s.counterDisplayLink}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </nav>
      </section>

      {divisions.length > 0 && (
        <section
          aria-labelledby="shop-collections"
          className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop mb-10 md:mb-14"
        >
          <h2 id="shop-collections" className="font-headline-md text-headline-md text-primary mb-6">
            {s.collectionsHeading}
          </h2>
          <ul className="grid grid-cols-1 md:grid-cols-3 gap-gutter">
            {divisions.map((division) => (
              <li key={division.slug}>
                <Link
                  href={divisionPath(division.slug)}
                  className="group flex h-full flex-col justify-between gap-4 rounded-lg border border-surface-variant bg-surface-container-lowest p-6 hover:border-outline transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  <div>
                    <h3 className="font-headline-sm text-headline-sm text-primary mb-2">{division.name}</h3>
                    {division.description && (
                      <p className="font-body-md text-body-md text-on-surface-variant">{division.description}</p>
                    )}
                  </div>
                  <span className="inline-flex items-center font-label-caps text-label-caps uppercase text-primary">
                    {t.home.explore}
                    <ArrowRight
                      className="w-4 h-4 ml-1 group-hover:translate-x-1 transition-transform motion-reduce:transition-none motion-reduce:transform-none"
                      aria-hidden="true"
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section
        aria-labelledby="shop-designs"
        className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop space-y-6"
      >
        <h2 id="shop-designs" className="font-headline-md text-headline-md text-primary">
          {active ? s.filteredDesignsHeading : s.allDesignsHeading}
        </h2>

        {catalog.length > 0 && (
          <ShopFilterBar
            basePath={SHOP_PATH}
            locale={locale}
            filters={filters}
            facets={facets}
            totalMatching={filteredItems.length}
          />
        )}

        {filteredItems.length === 0 ? (
          <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-8 md:p-12 text-center flex flex-col items-center gap-4">
            <p className="font-body-lg text-body-lg text-on-surface-variant max-w-md">
              {active && catalog.length > 0 ? s.filteredEmpty : s.empty}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {active && catalog.length > 0 && (
                <Link
                  href={SHOP_PATH}
                  className="inline-flex items-center justify-center min-h-12 border border-outline text-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  {s.clearAllFilters}
                </Link>
              )}
              <Link
                href="/custom"
                className="inline-flex items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-8 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                {t.collection.startCustom}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-gutter">
            {filteredItems.map((item, index) => (
              <DesignCard key={item.design.id} design={item.design} preload={index === 0} locale={locale} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
