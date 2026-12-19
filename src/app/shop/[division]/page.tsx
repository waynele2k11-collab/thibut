import { categoryPath, divisionPath } from "@/lib/shop-paths";
import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { DesignCard } from "@/components/catalog/DesignCard";
import { findTreeDivision } from "@/lib/catalog/categoryTree";
import { inLocale, loadCategoryTree } from "@/lib/catalog/categoryTreeLoader";
import { fill } from "@/i18n/dictionaries";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { isDivisionSlug } from "@/lib/catalog/divisions";
import {
  getCatalogDivision,
  listDivisionDesigns,
} from "@/lib/catalog/keepsakeCatalog";

interface Props {
  params: Promise<{ division: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { division } = await params;
  // Names and taglines come from the Category table (edited in admin, Catalog, Categories).
  const { requestLocale, locale, t } = await getSectionDictionary("shopping");
  const found = findTreeDivision(await inLocale(await loadCategoryTree(), locale), division);
  if (!found) return { title: t.pageMeta.notFound, robots: { index: false } };
  return {
    title: fill(t.pageMeta.divisionTitle, { name: found.name }),
    ...(found.description ? { description: found.description } : {}),
    alternates: sectionAlternates("shopping", requestLocale, divisionPath(found.slug)),
    openGraph: sectionCard("shopping", requestLocale, divisionPath(found.slug), fill(t.pageMeta.divisionTitle, { name: found.name }), found.description),
  };
}

export default async function DivisionPage({ params }: Props) {
  const { division: divisionSlug } = await params;
  if (!isDivisionSlug(divisionSlug)) notFound();

  const { locale, t } = await getSectionDictionary("shopping");
  const c = t.collection;
  const [division, designs, englishTree] = await Promise.all([
    getCatalogDivision(divisionSlug, locale),
    listDivisionDesigns(divisionSlug, undefined, locale),
    loadCategoryTree(),
  ]);
  const tree = await inLocale(englishTree, locale);
  // A hidden division has no page.
  if (!division) notFound();
  const tagline = findTreeDivision(tree, divisionSlug)?.description ?? null;
  // Shoppers see only categories that have a design; an empty one stays reachable by its link.
  const stockedCategories = division.categories.filter((category) => category.designCount > 0);

  return (
    <main className="min-h-screen bg-background text-on-background pb-16 md:pb-24">
      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pt-8 md:pt-16 pb-8 text-center flex flex-col items-center gap-3">
        <p className="font-label-caps text-label-caps uppercase text-secondary">
          ThiBút {division.name}
        </p>
        <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary">
          {division.name}
        </h1>
        {tagline && (
          <p className="font-body-lg text-body-lg text-on-surface-variant max-w-xl">
            {tagline}
          </p>
        )}
      </section>

      {stockedCategories.length > 1 && (
        <section
          aria-labelledby="division-categories"
          className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop mb-10 md:mb-16"
        >
          <h2 id="division-categories" className="sr-only">
            {c.categoriesHeading}
          </h2>
          <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {stockedCategories.map((category) => (
              <li key={category.id}>
                <Link
                  href={categoryPath(division.slug, category.slug)}
                  className="flex h-full min-h-16 items-center justify-between gap-2 rounded-lg border border-surface-variant bg-surface-container-lowest px-4 py-3 hover:border-outline transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  <span className="font-body-md text-body-md text-on-surface">
                    {category.name}
                  </span>
                  <span className="font-label-caps text-label-caps text-on-surface-variant shrink-0">
                    {category.designCount}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section
        aria-labelledby="division-designs"
        className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop"
      >
        <h2
          id="division-designs"
          className="font-headline-md text-headline-md text-primary mb-6"
        >
          {c.designsHeading}
        </h2>
        {designs.length === 0 ? (
          <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-8 md:p-12 text-center flex flex-col items-center gap-4">
            <p className="font-body-lg text-body-lg text-on-surface-variant max-w-md">
              {fill(c.emptyDivision, { name: division.name })}
            </p>
            <Link
              href="/custom"
              className="inline-flex items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-8 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none"
            >
              {c.startCustom}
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
