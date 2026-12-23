import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { DesignCard } from "@/components/catalog/DesignCard";
import { ShopFilterBar } from "@/components/catalog/ShopFilterBar";
import { loadShopFormatDesigns } from "@/lib/catalog/artworkAttributeStore";
import {
  computeShopFacets,
  filterShopDesigns,
  hasActiveShopFilters,
  parseShopFilters,
} from "@/lib/catalog/shopFilters";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { SHOP_COUNTER_DISPLAY_PATH, SHOP_PATH, SHOP_WALL_ART_PATH } from "@/lib/shop-paths";

export const dynamic = "force-dynamic";

interface WallArtPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ searchParams }: WallArtPageProps): Promise<Metadata> {
  const [{ requestLocale, locale, t }, rawParams] = await Promise.all([
    getSectionDictionary("shopping"),
    searchParams,
  ]);
  const [catalog, filters] = [await loadShopFormatDesigns("wall-art", locale), parseShopFilters(rawParams)];
  const shouldNoIndex = catalog.length === 0 || hasActiveShopFilters(filters);
  return {
    title: t.shop.wallArtMetaTitle,
    description: t.shop.wallArtMetaDescription,
    alternates: sectionAlternates("shopping", requestLocale, SHOP_WALL_ART_PATH),
    openGraph: sectionCard(
      "shopping",
      requestLocale,
      SHOP_WALL_ART_PATH,
      t.shop.wallArtMetaTitle,
      t.shop.wallArtMetaDescription
    ),
    ...(shouldNoIndex ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function ShopWallArtPage({ searchParams }: WallArtPageProps) {
  const [{ locale, t }, rawParams] = await Promise.all([
    getSectionDictionary("shopping"),
    searchParams,
  ]);
  const s = t.shop;
  const catalog = await loadShopFormatDesigns("wall-art", locale);
  const filters = parseShopFilters(rawParams);
  const active = hasActiveShopFilters(filters);
  const facets = computeShopFacets(catalog, filters, locale);
  const filteredItems = active ? filterShopDesigns(catalog, filters) : catalog;

  return (
    <main className="min-h-screen bg-background text-on-background pb-16 md:pb-24">
      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pt-8 md:pt-14 pb-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href={SHOP_PATH}
            className="inline-flex items-center gap-2 min-h-11 font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-primary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            {s.backToShop}
          </Link>
          <Link
            href={SHOP_COUNTER_DISPLAY_PATH}
            className="inline-flex items-center gap-1.5 min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:text-primary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            {s.counterDisplayLink}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="text-center flex flex-col items-center gap-3">
          <p className="font-label-caps text-label-caps uppercase text-secondary">{s.wallArtEyebrow}</p>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary">
            {s.wallArtTitle}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant max-w-xl">{s.wallArtLead}</p>
        </div>
      </section>

      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop space-y-6">
        {catalog.length > 0 && (
          <ShopFilterBar
            basePath={SHOP_WALL_ART_PATH}
            locale={locale}
            filters={filters}
            facets={facets}
            totalMatching={filteredItems.length}
          />
        )}

        {filteredItems.length === 0 ? (
          <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-8 md:p-12 text-center flex flex-col items-center gap-4">
            <p className="font-body-lg text-body-lg text-on-surface-variant max-w-md">
              {active && catalog.length > 0 ? s.filteredEmpty : s.wallArtEmpty}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link
                href={active && catalog.length > 0 ? SHOP_WALL_ART_PATH : SHOP_PATH}
                className="inline-flex items-center justify-center min-h-12 border border-outline text-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                {active && catalog.length > 0 ? s.clearAllFilters : s.backToShop}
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
