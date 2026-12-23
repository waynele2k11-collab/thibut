import { SHOP_PATH, artistProfilePath, categoryPath, designPath, divisionPath } from "@/lib/shop-paths";
import type { Metadata } from "next";
import { storedCatalogImage } from "@/lib/catalog/catalogImages";
import Link from "@/i18n/Link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { CatalogPicture } from "@/components/catalog/CatalogPicture";
import { ConceptRenderBadge } from "@/components/catalog/ConceptRenderBadge";
import { DesignPurchasePanel } from "@/components/catalog/DesignPurchasePanel";
import { orderMailto } from "@/lib/catalog/contact";
import { getCatalogDesign, listArtistDesigns } from "@/lib/catalog/keepsakeCatalog";
import { ArtistPortrait } from "@/components/artists/ArtistPortrait";
import { DesignCard } from "@/components/catalog/DesignCard";
import { artistBio, artworkJsonLd, jsonLdText } from "@/lib/artists/artist";
import { loadVisibleArtistBySlug } from "@/lib/artists/artistStore";
import { catalogImageVariantUrl } from "@/lib/catalog/catalogImages";
import { localePath } from "@/i18n/locale";
import { materialFinishLine } from "@/lib/catalog/materialFinish";
import { ARTWORK_IMAGE_KIND } from "@/lib/catalog/uploadedDesign";
import { loadMaterialFinish } from "@/lib/catalog/materialFinishStore";
import { localizedSizeName } from "@/lib/catalog/sizeNames";
import { startingPriceLine } from "@/lib/catalog/startingPrice";
import { fill } from "@/i18n/dictionaries";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { storefrontTemplateStanding } from "@/lib/custom-orders/template-offer";
import { designButtons, personalizePath, sampleNoteKind } from "@/lib/custom-orders/template-rules";
import { formatMinor } from "@/lib/money";
import { PLATFORM_CREATOR_SLUG } from "@/lib/catalog/divisions";
import { artistLiveCheckoutRefusal } from "@/lib/payments/artistRoyaltyGuard";
import { onlinePaymentsOpen, paymentsState } from "@/lib/payments/gate";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { requestLocale, locale, t } = await getSectionDictionary("shopping");
  const design = await getCatalogDesign(slug, locale);
  if (!design) return { title: t.pageMeta.notFound, robots: { index: false } };
  return {
    title: design.title,
    description: design.description ?? undefined,
    alternates: sectionAlternates("shopping", requestLocale, designPath(design.slug)),
    openGraph: sectionCard("shopping", requestLocale, designPath(design.slug), design.title, design.description),
  };
}

/** The site's own address, for structured data (the same one the sitemap writes). */
const SITE = "https://thibut.com";
/** How many other works "More from this artist" shows. */
const MORE_FROM_ARTIST = 3;

export default async function DesignPage({ params }: Props) {
  const { slug } = await params;
  const { requestLocale, locale, t } = await getSectionDictionary("shopping");
  const d = t.design;
  const design = await getCatalogDesign(slug, locale);
  if (!design) notFound();

  const buyable = design.products.find((product) => product.status === "ACTIVE");
  const quoteOnly = design.products.find(
    (product) => product.status === "QUOTE_ONLY"
  );
  const customHref = `/custom?design=${encodeURIComponent(design.slug)}`;
  // Decided here, on the server: a design with an active Personalized template offers
  // "Personalize" (in the sizes that can be sold) and "Custom design", and never Buy Now.
  // While nothing about the template can be sold, or it cannot be read, the page shows the
  // design as made to order: a starting price, the sizes, what happens next, and one button
  // that asks for it (18 December 2026; it used to say "being updated, check back", which
  // sent away the visitors who had come for this design). The cart refuses it throughout.
  const standing = await storefrontTemplateStanding(design.slug);
  const offer = standing.state === "offer" ? standing.offer : null;
  const buttons = designButtons({
    buyable: Boolean(buyable),
    hasActiveTemplate: standing.state !== "none",
    sellable: standing.state === "offer",
  });
  const customRequestHref = `/custom/request?design=${encodeURIComponent(design.slug)}`;
  // What happens after "Request this design": the customer's details, then the quote and the
  // approval steps exactly as the Custom Design page promises them (one wording of each).
  const nextSteps = [d.sendDetailsStep, t.custom.steps[2], t.custom.steps[4]];
  const PRIMARY_LINK =
    "inline-flex w-full items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";
  // A design made from an uploaded image (admin, Catalog, Buy Now) is sold as it is: the page
  // offers Buy Now alone with a note saying so, and no Custom Design or Personalize entry.
  const soldAsIs = design.imageKind === ARTWORK_IMAGE_KIND;
  const paymentsOpen = await onlinePaymentsOpen();
  // Interim LIVE-mode guard (R2 / W1-M3): while no RoyaltyPolicyVersion exists, an artist's
  // design cannot be paid for in LIVE mode, so show the request-this-design flow instead of
  // a Buy Now dead-end.
  const artistLiveBlocked =
    paymentsOpen && design.artist
      ? await paymentsState()
          .then((state) =>
            Boolean(
              state.decision.open &&
                artistLiveCheckoutRefusal({
                  paymentsMode: state.mode,
                  creatorSlug: design.artist ? design.artist.slug : PLATFORM_CREATOR_SLUG,
                  licensePriceMinor: 0n,
                })
            )
          )
          .catch(() => false)
      : false;
  // How this design is made: one of three ways, chosen per design in admin. Read on its own
  // (table DesignMaterial, migration 0020); with no choice, or when it cannot be read, the
  // line says the material and finish are confirmed before the piece is made.
  const material = materialFinishLine(d, (await loadMaterialFinish([design.id])).get(design.id) ?? null);
  // The note under the sample pictures promises approval only where this page offers a path
  // with that step; a design sold as shown is told only that it is made to order.
  const sampleNote =
    sampleNoteKind({
      personalizeOffered: buttons.personalize && offer !== null,
      hasActiveTemplate: standing.state !== "none",
    }) === "withApproval"
      ? d.renderNote
      : d.renderNoteMadeToOrder;
  // A template's sizes arrive as "Small · 4 × 4 in (10 × 10 cm)"; the size word is shown in
  // the page's language and the measurements stay as they are.
  const sizeRowLabel = (size: { name: string; label: string }) =>
    size.label.startsWith(size.name)
      ? `${localizedSizeName(size.name, locale)}${size.label.slice(size.name.length)}`
      : size.label;
  const QUIET_LINK =
    "inline-flex w-full items-center justify-center min-h-12 border border-outline text-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";
  // Who made it, when the design belongs to an artist the shop shows (step 2a-2 of
  // docs/PHASE2_PLAN.md). The shop's own designs have none of this and look as before.
  const a = t.artists;
  const byArtist = design.artist;
  const [artistProfile, artistWorks] = byArtist
    ? await Promise.all([loadVisibleArtistBySlug(byArtist.slug), listArtistDesigns(byArtist.id, locale, MORE_FROM_ARTIST + 1)])
    : [null, []];
  const moreFromArtist = artistWorks.filter((other) => other.id !== design.id).slice(0, MORE_FROM_ARTIST);
  const artistAbout = artistProfile ? artistBio(locale, artistProfile) : null;
  // Structured data only for an artist's design: the work and who created it. It names no
  // price, stock or review, so it can never promise an offer the page does not make.
  const artworkData = byArtist
    ? artworkJsonLd({
        name: design.title,
        url: `${SITE}${localePath(requestLocale, designPath(design.slug))}`,
        description: design.description,
        image: design.imageUrl ? `${SITE}${catalogImageVariantUrl(design.imageUrl, 1600)}` : null,
        creator: {
          name: byArtist.name,
          url: `${SITE}${localePath(requestLocale, artistProfilePath(byArtist.slug))}`,
        },
      })
    : null;
  const backHref = design.division
    ? design.category
      ? categoryPath(design.division.slug, design.category.slug)
      : divisionPath(design.division.slug)
    : SHOP_PATH;

  return (
    <main className="min-h-screen bg-background text-on-background">
      {artworkData && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(artworkData) }} />
      )}
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-6 md:py-12">
        <Link
          href={backHref}
          className="inline-flex items-center gap-2 min-h-11 font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-primary transition-colors motion-reduce:transition-none"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          {design.category?.name ?? design.division?.name ?? d.home}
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
            {byArtist && (
              <div data-design-artist className="mt-3 flex flex-col gap-1">
                <Link
                  href={artistProfilePath(byArtist.slug)}
                  className="inline-flex items-center min-h-11 font-body-lg text-body-lg text-secondary underline self-start"
                >
                  {fill(a.by, { name: byArtist.name })}
                </Link>
                {byArtist.handMade && (
                  <p data-hand-made className="font-label-caps text-label-caps uppercase text-secondary">
                    {a.handMadeMark}
                  </p>
                )}
                {/* The work's styles and specialties, from the two lists managed in admin. */}
                {byArtist.styles.length > 0 && (
                  <p data-design-styles className="font-body-md text-body-md text-on-surface-variant">
                    {a.stylesLabel}: {byArtist.styles.join(" · ")}
                  </p>
                )}
                {byArtist.specialties.length > 0 && (
                  <p data-design-specialties className="font-body-md text-body-md text-on-surface-variant">
                    {a.specialtiesLabel}: {byArtist.specialties.join(" · ")}
                  </p>
                )}
              </div>
            )}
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
                      : fill(d.alternateView, { title: design.title, number: index + 1 })
                  }
                  preload={index === 0}
                  sizes="(max-width: 1024px) 100vw, 50vw"
                  className={stored ? "object-contain" : "object-cover"}
                />
                <ConceptRenderBadge imageKind={design.imageKind} locale={locale} />
              </div>
              );
            })}
            {design.imageKind === "CONCEPT_RENDER" && (
              <p className="font-body-md text-sm text-on-surface-variant">
                {sampleNote}
              </p>
            )}
            {design.imageKind === "ARTWORK" && (
              <p className="font-body-md text-sm text-on-surface-variant">
                {d.artworkNote}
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
            <p className="font-body-md text-body-md text-on-surface mb-6">
              <span className="text-on-surface-variant">{material.label}: </span>
              {material.text}
            </p>
            {byArtist?.handMade && (
              <p className="font-body-md text-body-md text-on-surface-variant mb-6">{a.handMadeNote}</p>
            )}

            {buttons.personalize && offer ? (
              <div className="border-t border-surface-variant pt-5 flex flex-col gap-5">
                <ul className="flex flex-col gap-1">
                  {offer.sizes.map((size) => (
                    <li
                      key={size.variantId}
                      className="flex items-baseline justify-between gap-3 font-body-md text-body-md text-on-surface"
                    >
                      <span>{sizeRowLabel(size)}</span>
                      <span>{formatMinor(size.priceMinor)}</span>
                    </li>
                  ))}
                </ul>
                <p className="font-body-md text-body-md text-on-surface-variant">{d.personalizePriceNote}</p>
                <div className="flex flex-col gap-3">
                  <Link
                    href={personalizePath(design.slug)}
                    className="inline-flex w-full items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  >
                    {d.personalizeButton}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                  <Link href={customRequestHref} className={QUIET_LINK}>
                    {d.customDesignButton}
                  </Link>
                </div>
                <p className="font-body-md text-body-md text-on-surface-variant">{d.personalizeButtonsNote}</p>
              </div>
            ) : standing.state !== "none" ? (
              // Made to order: this design's own form is not open, so it is asked for. The
              // price is the lowest in the price list, and the sizes are there to read.
              <div data-made-to-order className="border-t border-surface-variant pt-5 flex flex-col gap-5">
                <div>
                  <p className="font-label-caps text-label-caps uppercase text-secondary">{d.madeToOrderTitle}</p>
                  <p data-starting-price className="font-headline-sm text-headline-sm text-primary mt-1">
                    {startingPriceLine(d, buyable?.fromLabel)}
                  </p>
                </div>
                {buyable && buyable.sizes.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <ul className="flex flex-col gap-1">
                      {buyable.sizes.map((size) => (
                        <li
                          key={size.variantId}
                          className="flex items-baseline justify-between gap-3 font-body-md text-body-md text-on-surface"
                        >
                          <span>{sizeRowLabel({ name: size.size, label: size.label })}</span>
                          <span>{size.singleLabel}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="font-body-md text-sm text-on-surface-variant">{d.listPriceNote}</p>
                  </div>
                )}
                <div className="flex flex-col gap-2">
                  <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant">{d.nextStepsTitle}</h2>
                  <ol className="flex flex-col gap-3">
                    {nextSteps.map(([title, body], index) => (
                      <li key={title} className="font-body-md text-body-md text-on-surface-variant">
                        <span className="text-on-surface">
                          {index + 1}. {title}
                        </span>
                        <br />
                        {body}
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="flex flex-col gap-3">
                  <Link href={customRequestHref} className={PRIMARY_LINK}>
                    {d.requestThisDesign}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                  <p className="font-body-md text-body-md text-on-surface-variant">{d.requestFreeNote}</p>
                </div>
              </div>
            ) : buttons.buyNow && buyable && !paymentsOpen ? (
              // Online payments are switched off (admin, Finance, Online payments): the design
              // cannot be bought or put in the cart; it can be asked for. Its sizes and prices
              // stay on the page, to read: they are known, so the customer is not left to ask.
              <div className="border-t border-surface-variant pt-5 flex flex-col gap-5">
                <ul className="flex flex-col gap-2">
                  {buyable.sizes.map((size) => (
                    <li key={size.variantId} className="flex flex-col gap-0.5 font-body-md text-body-md text-on-surface">
                      <span>{sizeRowLabel({ name: size.size, label: size.label })}</span>
                      <span className="text-on-surface-variant">
                        {t.sizes.singleSided}: {size.singleLabel} · {t.sizes.doubleSided}: {size.doubleLabel}
                      </span>
                    </li>
                  ))}
                </ul>
                {soldAsIs && (
                  <p data-sold-as-is className="font-body-md text-body-md text-on-surface">
                    {t.purchase.asIsNote}
                  </p>
                )}
                <p className="font-body-md text-body-md text-on-surface-variant">{d.paymentsClosedNote}</p>
                <Link
                  href={customRequestHref}
                  className="inline-flex w-full items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  {d.requestThisDesign}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            ) : buttons.buyNow && buyable && artistLiveBlocked ? (
              <div className="border-t border-surface-variant pt-5 flex flex-col gap-5">
                <ul className="flex flex-col gap-2">
                  {buyable.sizes.map((size) => (
                    <li key={size.variantId} className="flex flex-col gap-0.5 font-body-md text-body-md text-on-surface">
                      <span>{sizeRowLabel({ name: size.size, label: size.label })}</span>
                      <span className="text-on-surface-variant">
                        {t.sizes.singleSided}: {size.singleLabel} · {t.sizes.doubleSided}: {size.doubleLabel}
                      </span>
                    </li>
                  ))}
                </ul>
                {soldAsIs && (
                  <p data-sold-as-is className="font-body-md text-body-md text-on-surface">
                    {t.purchase.asIsNote}
                  </p>
                )}
                <p className="font-body-md text-body-md text-on-surface-variant">{t.cartErrors.artistLiveBlocked}</p>
                <Link
                  href={customRequestHref}
                  className="inline-flex w-full items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  {d.requestThisDesign}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            ) : buttons.buyNow && buyable ? (
              <DesignPurchasePanel
                designId={design.id}
                designTitle={design.title}
                product={buyable}
                customHref={customHref}
                // An uploaded artwork is sold as it is: Buy Now alone, with the "as is" note.
                soldAsIs={soldAsIs}
              />
            ) : (
              <div className="border-t border-surface-variant pt-5 flex flex-col gap-3">
                <p className="font-body-md text-body-md text-on-surface-variant">
                  {quoteOnly ? d.quoteOnly : d.notOnline}
                </p>
                <a
                  // The subject is for the studio: always English, with the stored title and the
                  // design's address, so the design can be found whatever language the page was in.
                  href={orderMailto(`Quote request — ${design.englishTitle} (${design.slug})`)}
                  className="inline-flex w-full items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  {d.requestQuote}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </a>
              </div>
            )}
          </div>
        </div>

        {byArtist && (
          <section
            aria-labelledby="about-the-artist"
            data-artist-card
            className="mt-12 md:mt-16 rounded-lg border border-surface-variant bg-surface-container-lowest p-6 grid grid-cols-1 sm:grid-cols-[8rem_1fr] gap-6 items-start"
          >
            <ArtistPortrait picturePath={artistProfile?.picturePath ?? null} name={byArtist.name} sizes="8rem" />
            <div className="flex flex-col gap-3">
              <h2 id="about-the-artist" className="font-label-caps text-label-caps uppercase text-secondary">
                {a.aboutCardTitle}
              </h2>
              <p className="font-headline-sm text-headline-sm text-primary">{byArtist.name}</p>
              {artistAbout && (
                <p className="font-body-md text-body-md text-on-surface-variant whitespace-pre-line line-clamp-6">
                  {artistAbout}
                </p>
              )}
              <Link
                href={artistProfilePath(byArtist.slug)}
                className="inline-flex items-center gap-2 min-h-11 font-label-caps text-label-caps uppercase text-primary hover:text-secondary self-start"
              >
                {fill(a.viewProfile, { name: byArtist.name })}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </section>
        )}

        {byArtist && moreFromArtist.length > 0 && (
          <section aria-labelledby="more-from-artist" className="mt-12 md:mt-16">
            <h2 id="more-from-artist" className="font-headline-md text-headline-md text-primary mb-6">
              {fill(a.moreFrom, { name: byArtist.name })}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-gutter">
              {moreFromArtist.map((other) => (
                <DesignCard key={other.id} design={other} locale={locale} />
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
