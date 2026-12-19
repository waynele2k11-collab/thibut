import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { ArrowRight } from "lucide-react";
import { DesignCard } from "@/components/catalog/DesignCard";
import { inLocale, loadCategoryTree } from "@/lib/catalog/categoryTreeLoader";
import { listShopDesigns } from "@/lib/catalog/keepsakeCatalog";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { SHOP_PATH, divisionPath } from "@/lib/shop-paths";

/**
 * The shop's front page: the collections, then every design a shopper can open, newest
 * first. Step 2a-1 of docs/PHASE2_PLAN.md: the addresses move first; filters (product type,
 * art style, artist, shape, colour) are added to this page in later steps.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("shopping");
  return {
    title: t.shop.metaTitle,
    description: t.shop.metaDescription,
    alternates: sectionAlternates("shopping", requestLocale, SHOP_PATH),
    openGraph: sectionCard("shopping", requestLocale, SHOP_PATH, t.shop.metaTitle, t.shop.metaDescription),
  };
}

export default async function ShopPage() {
  const { locale, t } = await getSectionDictionary("shopping");
  const s = t.shop;
  const [designs, englishTree] = await Promise.all([listShopDesigns(locale), loadCategoryTree()]);
  // The collections shown are the visible divisions, in the order set in admin.
  const divisions = (await inLocale(englishTree, locale)).divisions;

  return (
    <main className="min-h-screen bg-background text-on-background pb-16 md:pb-24">
      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pt-8 md:pt-16 pb-8 text-center flex flex-col items-center gap-3">
        <p className="font-label-caps text-label-caps uppercase text-secondary">{s.eyebrow}</p>
        <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary">
          {s.title}
        </h1>
        <p className="font-body-lg text-body-lg text-on-surface-variant max-w-xl">{s.lead}</p>
      </section>

      {divisions.length > 0 && (
        <section
          aria-labelledby="shop-collections"
          className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop mb-10 md:mb-16"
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
        className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop"
      >
        <h2 id="shop-designs" className="font-headline-md text-headline-md text-primary mb-6">
          {s.allDesignsHeading}
        </h2>
        {designs.length === 0 ? (
          <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-8 md:p-12 text-center flex flex-col items-center gap-4">
            <p className="font-body-lg text-body-lg text-on-surface-variant max-w-md">{s.empty}</p>
            <Link
              href="/custom"
              className="inline-flex items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-8 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none"
            >
              {t.collection.startCustom}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-gutter">
            {designs.map((design, index) => (
              <DesignCard key={design.id} design={design} preload={index === 0} locale={locale} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
