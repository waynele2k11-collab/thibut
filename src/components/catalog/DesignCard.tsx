import { designPath } from "@/lib/shop-paths";
import Link from "@/i18n/Link";
import { fill, getDictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locale";
import { fillsLandscapeBox, storedCatalogImage } from "@/lib/catalog/catalogImages";
import type { CatalogDesignSummary } from "@/lib/catalog/keepsakeCatalog";
import { CatalogPicture } from "./CatalogPicture";
import { ConceptRenderBadge } from "./ConceptRenderBadge";

export function DesignCard({
  design,
  preload = false,
  locale = "en",
}: {
  design: CatalogDesignSummary;
  preload?: boolean;
  /** Language of the card's own words. A page passes it once all of that page is translated. */
  locale?: Locale;
}) {
  const dictionary = getDictionary(locale);
  const t = dictionary.card;
  const a = dictionary.artists;
  // A stored image (a Studio sample) is film-shaped: square, portrait or landscape. The card
  // stays one shape, and a picture that is not 3:2 is shown whole on the card's neutral ground
  // rather than cropped. The shop's own 3:2 pictures look as they always did.
  const stored = storedCatalogImage(design.imageUrl);
  const whole = stored !== null && !fillsLandscapeBox(stored);
  return (
    <Link
      href={designPath(design.slug)}
      className="group flex flex-col rounded-lg border border-surface-variant bg-surface-container-lowest overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
    >
      <div className="relative aspect-[3/2] bg-surface-container overflow-hidden">
        <CatalogPicture
          src={design.imageUrl}
          alt={design.title}
          preload={preload}
          sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 33vw"
          className={`${whole ? "object-contain" : "object-cover"} transition-transform duration-700 group-hover:scale-105 motion-reduce:transition-none motion-reduce:transform-none`}
        />
        <ConceptRenderBadge imageKind={design.imageKind} locale={locale} />
      </div>
      <div className="flex flex-col gap-1 p-4 md:p-5">
        {design.categoryName && (
          <p className="font-label-caps text-label-caps uppercase text-secondary">
            {design.categoryName}
          </p>
        )}
        <h3 className="font-headline-sm text-headline-sm text-primary">
          {design.title}
        </h3>
        {design.artist && (
          // Who made it. The whole card is one link to the design, so the name is plain
          // text here; the design's own page links to the artist's profile.
          <p data-design-artist className="font-body-md text-body-md text-on-surface">
            {fill(a.by, { name: design.artist.name })}
            {design.artist.handMade && (
              <span data-hand-made className="block font-label-caps text-label-caps uppercase text-secondary mt-0.5">
                {a.handMadeMark}
              </span>
            )}
          </p>
        )}
        <p className="font-body-md text-body-md text-on-surface-variant">
          {design.fromLabel ? fill(t.from, { price: design.fromLabel }) : t.byQuotation}
        </p>
      </div>
    </Link>
  );
}
