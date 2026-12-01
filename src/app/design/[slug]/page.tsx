import type { Metadata } from "next";
import { storedCatalogImage } from "@/lib/catalog/catalogImages";
import Link from "@/i18n/Link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { CatalogPicture } from "@/components/catalog/CatalogPicture";
import { ConceptRenderBadge } from "@/components/catalog/ConceptRenderBadge";
import { DesignPurchasePanel } from "@/components/catalog/DesignPurchasePanel";
import { orderMailto } from "@/lib/catalog/contact";
import { getCatalogDesign } from "@/lib/catalog/keepsakeCatalog";
import {
  CUSTOM_DESIGN_BUTTON,
  DESIGN_BEING_UPDATED,
  PERSONALIZE_BUTTON,
  PERSONALIZE_BUTTONS_NOTE,
  PERSONALIZE_PRICE_NOTE,
} from "@/lib/custom-orders/customer-text";
import { storefrontTemplateStanding } from "@/lib/custom-orders/template-offer";
import { designButtons, personalizePath } from "@/lib/custom-orders/template-rules";
import { formatMinor } from "@/lib/money";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const design = await getCatalogDesign(slug);
  if (!design) return { title: "Not Found", robots: { index: false } };
  return {
    title: design.title,
    description: design.description ?? undefined,
    alternates: { canonical: `/design/${design.slug}` },
  };
}

export default async function DesignPage({ params }: Props) {
  const { slug } = await params;
  const design = await getCatalogDesign(slug);
  if (!design) notFound();

  const buyable = design.products.find((product) => product.status === "ACTIVE");
  const quoteOnly = design.products.find(
    (product) => product.status === "QUOTE_ONLY"
  );
  const customHref = `/custom?design=${encodeURIComponent(design.slug)}`;
  // Decided here, on the server: a design with an active Personalized template offers
  // "Personalize" (in the sizes that can be sold) and "Custom design", and never Buy Now.
  // While nothing about the template can be sold, or it cannot be read, the page says the
  // design is being updated and offers Custom Design alone. The cart refuses it throughout.
  const standing = await storefrontTemplateStanding(design.slug);
  const offer = standing.state === "offer" ? standing.offer : null;
  const buttons = designButtons({
    buyable: Boolean(buyable),
    hasActiveTemplate: standing.state !== "none",
    sellable: standing.state === "offer",
  });
  const customRequestHref = `/custom/request?design=${encodeURIComponent(design.slug)}`;
  const QUIET_LINK =
    "inline-flex w-full items-center justify-center min-h-12 border border-outline text-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";
  const backHref = design.division
    ? design.category
      ? `/${design.division.slug}/${design.category.slug}`
      : `/${design.division.slug}`
    : "/";

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-6 md:py-12">
        <Link
          href={backHref}
          className="inline-flex items-center gap-2 min-h-11 font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-primary transition-colors motion-reduce:transition-none"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          {design.category?.name ?? design.division?.name ?? "Home"}
        </Link>

        <div className="grid grid-cols-1 lg:grid-cols-2 lg:grid-rows-[auto_1fr] gap-x-12 gap-y-5 lg:gap-y-4 mt-4 items-start">
          {/* Title first on a phone; beside the picture on a wide screen. */}
          <header className="lg:col-start-2 lg:row-start-1">
            {design.categoryName && (
              <p className="font-label-caps text-label-caps uppercase text-secondary mb-3">
                {design.division ? `${design.division.name} · ` : ""}
                {design.categoryName}
              </p>
            )}
            <h1 className="font-headline-md text-headline-md text-primary">
              {design.title}
            </h1>
          </header>

          <div className="flex flex-col gap-3 lg:col-start-1 lg:row-start-1 lg:row-span-2">
            {design.imageUrls.map((url, index) => {
              // A stored image (a Studio sample) is shown whole, in its own proportions.
              const stored = storedCatalogImage(url);
              return (
              <div
                key={url}
                className={`relative rounded-lg overflow-hidden border border-surface-variant bg-surface-container ${
                  stored ? "" : "aspect-[3/2]"
                }`}
                style={stored ? { aspectRatio: `${stored.width} / ${stored.height}` } : undefined}
              >
                <CatalogPicture
                  src={url}
                  alt={
                    index === 0
                      ? design.title
                      : `${design.title}, alternate view ${index + 1}`
                  }
                  preload={index === 0}
                  sizes="(max-width: 1024px) 100vw, 50vw"
                  className={stored ? "object-contain" : "object-cover"}
                />
                <ConceptRenderBadge imageKind={design.imageKind} />
              </div>
              );
            })}
            {design.imageKind === "CONCEPT_RENDER" && (
              <p className="font-body-md text-sm text-on-surface-variant">
                Concept render, not a photo of a finished piece. Each piece is cast by
                hand, so yours will vary.
              </p>
            )}
          </div>

          <div className="lg:col-start-2 lg:row-start-2 lg:sticky lg:top-28">
            {design.description && (
              <p className="font-body-md text-body-md text-on-surface-variant mb-6">
                {design.description}
              </p>
            )}
            {buyable && (
              <p className="font-body-md text-body-md text-on-surface mb-6">
                {buyable.name}
                {buyable.description ? ` — ${buyable.description}` : ""}
              </p>
            )}

            {buttons.personalize && offer ? (
              <div className="border-t border-surface-variant pt-5 flex flex-col gap-5">
                <ul className="flex flex-col gap-1">
                  {offer.sizes.map((size) => (
                    <li
                      key={size.variantId}
                      className="flex items-baseline justify-between gap-3 font-body-md text-body-md text-on-surface"
                    >
                      <span>{size.label}</span>
                      <span>{formatMinor(size.priceMinor)}</span>
                    </li>
                  ))}
                </ul>
                <p className="font-body-md text-body-md text-on-surface-variant">{PERSONALIZE_PRICE_NOTE}</p>
                <div className="flex flex-col gap-3">
                  <Link
                    href={personalizePath(design.slug)}
                    className="inline-flex w-full items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  >
                    {PERSONALIZE_BUTTON}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                  <Link href={customRequestHref} className={QUIET_LINK}>
                    {CUSTOM_DESIGN_BUTTON}
                  </Link>
                </div>
                <p className="font-body-md text-body-md text-on-surface-variant">{PERSONALIZE_BUTTONS_NOTE}</p>
              </div>
            ) : standing.state !== "none" ? (
              <div className="border-t border-surface-variant pt-5 flex flex-col gap-3">
                <p className="font-body-md text-body-md text-on-surface-variant">{DESIGN_BEING_UPDATED}</p>
                <Link href={customRequestHref} className={QUIET_LINK}>
                  {CUSTOM_DESIGN_BUTTON}
                </Link>
              </div>
            ) : buttons.buyNow && buyable ? (
              <DesignPurchasePanel
                designId={design.id}
                designTitle={design.title}
                product={buyable}
                customHref={customHref}
              />
            ) : (
              <div className="border-t border-surface-variant pt-5 flex flex-col gap-3">
                <p className="font-body-md text-body-md text-on-surface-variant">
                  {quoteOnly
                    ? "This piece is made to your dimensions and priced by quotation."
                    : "This design is not available to buy online yet."}
                </p>
                <a
                  href={orderMailto(`Quote request — ${design.title}`)}
                  className="inline-flex w-full items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  Request a Quote
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
