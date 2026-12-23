import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { DesignCard } from "@/components/catalog/DesignCard";
import { ShopFilterBar } from "@/components/catalog/ShopFilterBar";
import { loadArtListsStrict } from "@/lib/artists/artListStore";
import { artListName, isValidArtListSlug } from "@/lib/artists/artLists";
import { loadShopDiscoveryCatalog } from "@/lib/catalog/artworkAttributeStore";
import {
  computeShopFacets,
  filterShopDesigns,
  hasActiveShopFilters,
  parseShopFilters,
} from "@/lib/catalog/shopFilters";
import { fill } from "@/i18n/dictionaries";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { SHOP_PATH, shopStylePath } from "@/lib/shop-paths";

export const dynamic = "force-dynamic";

interface StylePageProps {
  params: Promise<{ style: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function resolveVisibleStyle(slug: string) {
  if (!isValidArtListSlug(slug)) return null;
  // Strict read so a transient DB outage surfaces as 500 instead of turning an indexed style
  // page into a false 404 (audit W2-M1). Returns null only when migration 0023 is absent or
  // the slug is unknown/hidden.
  const lists = await loadArtListsStrict();
  if (!lists) return null;
  return lists.styles.find((item) => item.slug === slug) ?? null;
}

export async function generateMetadata({ params, searchParams }: StylePageProps): Promise<Metadata> {
  const [{ style: styleSlug }, rawParams, { requestLocale, locale, t }] = await Promise.all([
    params,
    searchParams,
    getSectionDictionary("shopping"),
  ]);
  const styleEntry = await resolveVisibleStyle(styleSlug);
  if (!styleEntry) return { title: t.pageMeta.notFound, robots: { index: false } };

  const styleName = artListName(locale, styleEntry);
  const title = fill(t.shop.styleMetaTitle, { name: styleName });
  const description = fill(t.shop.styleMetaDescription, { name: styleName });
  const canonicalPath = shopStylePath(styleEntry.slug);

  const catalog = await loadShopDiscoveryCatalog(locale);
  const matchingStyle = catalog.filter((item) => item.styleSlugs.some((s) => s.slug === styleEntry.slug));
  const subFilters = parseShopFilters({ ...rawParams, style: undefined });
  const shouldNoIndex = matchingStyle.length === 0 || hasActiveShopFilters(subFilters) || Boolean(rawParams.style);

  return {
    title,
    description,
    alternates: sectionAlternates("shopping", requestLocale, canonicalPath),
    openGraph: sectionCard("shopping", requestLocale, canonicalPath, title, description),
    ...(shouldNoIndex ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function ShopStylePage({ params, searchParams }: StylePageProps) {
  const [{ style: styleSlug }, rawParams, { locale, t }] = await Promise.all([
    params,
    searchParams,
    getSectionDictionary("shopping"),
  ]);
  const styleEntry = await resolveVisibleStyle(styleSlug);
  if (!styleEntry) notFound();

  const s = t.shop;
  const styleName = artListName(locale, styleEntry);
  const basePath = shopStylePath(styleEntry.slug);
  const catalog = await loadShopDiscoveryCatalog(locale);
  const styleCatalog = catalog.filter((item) => item.styleSlugs.some((st) => st.slug === styleEntry.slug));
  const subFilters = parseShopFilters({ ...rawParams, style: undefined });
  const active = hasActiveShopFilters(subFilters);
  const facets = computeShopFacets(styleCatalog, subFilters, locale);
  const filteredItems = active ? filterShopDesigns(styleCatalog, subFilters) : styleCatalog;

  return (
    <main className="min-h-screen bg-background text-on-background pb-16 md:pb-24">
      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pt-8 md:pt-14 pb-8 space-y-4">
        <Link
          href={SHOP_PATH}
          className="inline-flex items-center gap-2 min-h-11 font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-primary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          {s.backToShop}
        </Link>
        <div className="text-center flex flex-col items-center gap-3">
          <p className="font-label-caps text-label-caps uppercase text-secondary">{s.styleEyebrow}</p>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary">
            {fill(s.styleTitle, { name: styleName })}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant max-w-xl">
            {fill(s.styleLead, { name: styleName })}
          </p>
        </div>
      </section>

      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop space-y-6">
        {styleCatalog.length > 0 && (
          <ShopFilterBar
            basePath={basePath}
            locale={locale}
            filters={subFilters}
            facets={facets}
            totalMatching={filteredItems.length}
            omitFacets={["styles"]}
          />
        )}

        {filteredItems.length === 0 ? (
          <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-8 md:p-12 text-center flex flex-col items-center gap-4">
            <p className="font-body-lg text-body-lg text-on-surface-variant max-w-md">
              {active && styleCatalog.length > 0
                ? s.filteredEmpty
                : fill(s.styleEmpty, { name: styleName })}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link
                href={active && styleCatalog.length > 0 ? basePath : SHOP_PATH}
                className="inline-flex items-center justify-center min-h-12 border border-outline text-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                {active && styleCatalog.length > 0 ? s.clearAllFilters : s.backToShop}
              </Link>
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
