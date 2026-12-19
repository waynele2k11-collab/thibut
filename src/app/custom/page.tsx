import { SHOP_PATH, designPath } from "@/lib/shop-paths";
import type { Metadata } from "next";
import Link from "@/i18n/Link";
import {
  ArrowRight,
  Check,
  CreditCard,
  Gem,
  ImageUp,
  PackageCheck,
  PenTool,
  ScanEye,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { RESIN_KEEPSAKE_PRODUCT_SLUG } from "@/lib/catalog/divisions";
import {
  getCatalogDesign,
  getKeepsakePriceTable,
} from "@/lib/catalog/keepsakeCatalog";
import { fill } from "@/i18n/dictionaries";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("shopping");
  return {
    title: t.pageMeta.customTitle,
    description: t.pageMeta.customDescription,
    alternates: sectionAlternates("shopping", requestLocale, "/custom"),
    openGraph: sectionCard("shopping", requestLocale, "/custom", t.pageMeta.customTitle, t.pageMeta.customDescription),
  };
}

// One icon per step of t.custom.steps, in order. The Quote and the Review step say what
// src/lib/custom-orders/customer-text.ts promises (tests/language-versions-l2.test.ts holds
// the English sentences to those constants).
const STEP_ICONS = [Gem, ImageUp, CreditCard, PenTool, ScanEye, PackageCheck] as const;

export default async function CustomKeepsakePage({
  searchParams,
}: {
  searchParams: Promise<{ design?: string }>;
}) {
  const { design: designSlug } = await searchParams;
  const { locale, t } = await getSectionDictionary("shopping");
  const c = t.custom;
  const [priceTable, inspiration] = await Promise.all([
    getKeepsakePriceTable(RESIN_KEEPSAKE_PRODUCT_SLUG, locale),
    designSlug ? getCatalogDesign(designSlug, locale) : Promise.resolve(null),
  ]);
  const FORMATS = [
    {
      name: c.singleName,
      price: "1×" as string | null,
      priceNote: c.singlePriceNote,
      summary: c.singleSummary,
      points: c.singlePoints,
    },
    {
      name: c.doubleName,
      price: null,
      priceNote: c.doublePriceNote,
      summary: c.doubleSummary,
      points: c.doublePoints,
    },
  ];
  const STEPS = c.steps.map(([title, description], index) => ({
    num: String(index + 1).padStart(2, "0"),
    title,
    description,
    icon: STEP_ICONS[index] ?? Gem,
  }));
  // The form looks the reference up again on the server; only its public slug travels.
  const requestHref = inspiration
    ? `/custom/request?ref=${encodeURIComponent(inspiration.slug)}`
    : "/custom/request";
  const fromLabel = priceTable?.sizes[0]?.singleLabel ?? null;

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-28">
        <header className="text-center max-w-3xl mx-auto mb-16 md:mb-20">
          <Badge variant="seal" className="mb-6">
            {t.how.badge}
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {c.title}
          </h1>
          <p className="font-headline-sm text-headline-sm text-secondary italic mb-6">
            {c.tagline}
          </p>
          {fromLabel && (
            <p className="font-label-caps text-label-caps uppercase text-on-surface mb-6">
              {fill(t.card.from, { price: fromLabel })}
            </p>
          )}
          {inspiration && (
            <p className="font-body-md text-body-md text-on-surface mb-6">
              {c.startingFrom}{" "}
              <Link
                href={designPath(inspiration.slug)}
                className="underline underline-offset-4 hover:text-secondary"
              >
                {inspiration.title}
              </Link>
            </p>
          )}
          <p className="font-body-lg text-body-lg text-on-surface-variant mb-8">
            {c.lead}
          </p>
          <Link
            href={requestHref}
            className="inline-flex items-center justify-center gap-2 min-h-12 w-full sm:w-auto bg-primary text-on-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            {c.startOrder}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
          <p className="mt-4">
            <Link
              href={SHOP_PATH}
              className="inline-flex items-center justify-center min-h-11 px-4 font-label-caps text-label-caps uppercase text-secondary hover:text-primary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary rounded"
            >
              {c.seeSamples}
            </Link>
          </p>
        </header>

        <section
          aria-labelledby="custom-formats"
          className="max-w-5xl mx-auto mb-16 md:mb-20"
        >
          <h2
            id="custom-formats"
            className="font-headline-md text-headline-md text-primary text-center mb-8"
          >
            {c.formatsTitle}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter">
            {FORMATS.map((format) => (
              <Card key={format.name} className="p-8 flex flex-col">
                <div className="flex items-start justify-between gap-4 mb-4">
                  <div>
                    <h3 className="font-headline-sm text-headline-sm text-primary">
                      {format.name}
                    </h3>
                    <p className="font-body-md text-body-md text-on-surface-variant mt-1">
                      {format.summary}
                    </p>
                  </div>
                  <p className="font-display-lg-mobile text-display-lg-mobile text-secondary shrink-0">
                    {format.price ?? priceTable?.multiplierLabel ?? "—"}
                  </p>
                </div>
                <p className="font-label-caps text-label-caps uppercase text-on-surface-variant pb-4 mb-4 border-b border-surface-variant leading-normal">
                  {format.priceNote}
                </p>
                <ul className="space-y-3">
                  {format.points.map((point) => (
                    <li
                      key={point}
                      className="flex items-start gap-3 font-body-md text-body-md text-on-surface"
                    >
                      <Check
                        className="w-5 h-5 text-secondary shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      {point}
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
            <span className="font-label-caps text-label-caps uppercase text-on-surface-variant w-full sm:w-auto text-center sm:mr-2">
              {c.madeFor}
            </span>
            {c.occasions.map((occasion) => (
              <Badge key={occasion} variant="outline">
                {occasion}
              </Badge>
            ))}
          </div>
        </section>

        {priceTable && (
        <section
          aria-labelledby="custom-pricing"
          className="max-w-3xl mx-auto mb-16 md:mb-20"
        >
          <h2
            id="custom-pricing"
            className="font-headline-md text-headline-md text-primary text-center mb-8"
          >
            {c.pricingTitle}
          </h2>
          <Card className="p-0 overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low border-b border-surface-variant">
                  <th
                    scope="col"
                    className="px-4 md:px-8 py-4 font-label-caps text-label-caps uppercase text-on-surface-variant"
                  >
                    {c.colSize}
                  </th>
                  <th
                    scope="col"
                    className="px-4 md:px-8 py-4 font-label-caps text-label-caps uppercase text-on-surface-variant text-right leading-normal"
                  >
                    {c.singleName}
                  </th>
                  <th
                    scope="col"
                    className="px-4 md:px-8 py-4 font-label-caps text-label-caps uppercase text-on-surface-variant text-right leading-normal"
                  >
                    {c.doubleName}
                  </th>
                </tr>
              </thead>
              <tbody>
                {priceTable.sizes.map((size) => (
                  <tr
                    key={size.variantId}
                    className="border-b border-surface-variant last:border-b-0"
                  >
                    <th
                      scope="row"
                      className="px-4 md:px-8 py-5 font-body-md text-body-md text-on-surface font-normal whitespace-nowrap"
                    >
                      {size.size}
                      {size.dimensions && (
                        <span className="block text-on-surface-variant">{size.dimensions}</span>
                      )}
                    </th>
                    <td className="px-4 md:px-8 py-5 font-headline-sm text-headline-sm text-primary text-right">
                      {size.singleLabel}
                    </td>
                    <td className="px-4 md:px-8 py-5 font-headline-sm text-headline-sm text-primary text-right">
                      {size.doubleLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <p className="font-body-md text-body-md text-on-surface-variant text-center mt-4">
            {c.pricingNote}
          </p>
        </section>
        )}

        <section
          aria-labelledby="custom-steps"
          className="max-w-5xl mx-auto mb-16 md:mb-20"
        >
          <h2
            id="custom-steps"
            className="font-headline-md text-headline-md text-primary text-center mb-8"
          >
            {c.stepsTitle}
          </h2>
          <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter">
            {STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <li key={step.num} className="flex">
                  <Card className="p-8 w-full">
                    <div className="flex justify-between items-center mb-6">
                      <span className="font-label-caps text-label-caps text-secondary">
                        {step.num}
                      </span>
                      <div className="w-10 h-10 rounded-full bg-surface-container-low border border-surface-variant flex items-center justify-center text-primary">
                        <Icon className="w-5 h-5" aria-hidden="true" />
                      </div>
                    </div>
                    <h3 className="font-headline-sm text-headline-sm text-primary mb-3">
                      {step.title}
                    </h3>
                    <p className="font-body-md text-body-md text-on-surface-variant">
                      {step.description}
                    </p>
                  </Card>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="text-center pt-10 border-t border-surface-variant max-w-xl mx-auto">
          <h2 className="font-headline-sm text-headline-sm text-primary mb-4">
            {c.readyTitle}
          </h2>
          <p className="font-body-md text-body-md text-on-surface-variant mb-8">
            {c.readyBody}
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
            <Link
              href={requestHref}
              className="inline-flex items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            >
              {c.startOrder}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/support"
              className="inline-flex items-center justify-center min-h-12 border border-outline text-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            >
              {c.ask}
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
