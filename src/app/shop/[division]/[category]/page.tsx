import { categoryPath, divisionPath } from "@/lib/shop-paths";
import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { DesignCard } from "@/components/catalog/DesignCard";
import { findTreeSubcategory } from "@/lib/catalog/categoryTree";
import {
  findCategoryRedirectPath,
  inLocale,
  loadCategoryTree,
} from "@/lib/catalog/categoryTreeLoader";
import { fill } from "@/i18n/dictionaries";
import { localePath } from "@/i18n/locale";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { isDivisionSlug } from "@/lib/catalog/divisions";
import {
  getCatalogDivision,
  listDivisionDesigns,
} from "@/lib/catalog/keepsakeCatalog";

interface Props {
  params: Promise<{ division: string; category: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { division, category } = await params;
  const { requestLocale, locale, t } = await getSectionDictionary("shopping");
  if (!isDivisionSlug(division)) {
    return { title: t.pageMeta.notFound, robots: { index: false } };
  }
  const found = (await getCatalogDivision(division, locale))?.categories.find(
    (c) => c.slug === category
  );
  if (!found) return { title: t.pageMeta.notFound, robots: { index: false } };
  return {
    title: `${found.name} — ThiBút`,
    alternates: sectionAlternates("shopping", requestLocale, categoryPath(division, category)),
    openGraph: sectionCard("shopping", requestLocale, categoryPath(division, category), `${found.name} — ThiBút`),
  };
}

export default async function CategoryPage({ params }: Props) {
  const { division: divisionSlug, category: categorySlug } = await params;
  if (!isDivisionSlug(divisionSlug)) notFound();

  const { requestLocale, locale, t } = await getSectionDictionary("shopping");
  const c = t.collection;
  const division = await getCatalogDivision(divisionSlug, locale);
  const category = division?.categories.find((c) => c.slug === categorySlug);
  if (!division || !category) {
    // An address a category used to have (changed or moved in admin) redirects for good.
    const movedTo = await findCategoryRedirectPath(divisionSlug, categorySlug);
    // The visitor stays in their language: a Vietnamese address moves to a Vietnamese address.
    if (movedTo && movedTo !== categoryPath(divisionSlug, categorySlug)) {
      permanentRedirect(localePath(requestLocale, movedTo));
    }
    // Hidden, deleted or never existed.
    notFound();
  }

  const [designs, englishTree] = await Promise.all([
    listDivisionDesigns(divisionSlug, categorySlug, locale),
    loadCategoryTree(),
  ]);
  const tree = await inLocale(englishTree, locale);
  const inputs = findTreeSubcategory(tree, divisionSlug, categorySlug)?.description ?? null;

  return (
    <main className="min-h-screen bg-background text-on-background pb-16 md:pb-24">
      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pt-6 md:pt-12 pb-8">
        <Link
          href={divisionPath(division.slug)}
          className="inline-flex items-center gap-2 min-h-11 font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-primary transition-colors motion-reduce:transition-none"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          {division.name}
        </Link>
        <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mt-2">
          {category.name}
        </h1>
        {inputs && (
          <p className="font-body-lg text-body-lg text-on-surface-variant mt-3 max-w-2xl">
            {fill(c.workFrom, { inputs: `${inputs.charAt(0).toLowerCase()}${inputs.slice(1)}` })}
          </p>
        )}
      </section>

      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop">
        {designs.length === 0 ? (
          <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-8 md:p-12 text-center flex flex-col items-center gap-4">
            <p className="font-body-lg text-body-lg text-on-surface-variant max-w-md">
              {fill(c.emptyCategory, { name: category.name })}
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
