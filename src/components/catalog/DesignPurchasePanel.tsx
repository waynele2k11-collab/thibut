"use client";

import { CART_PATH } from "@/lib/shop-paths";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import Link from "@/i18n/Link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { addCatalogItemToCartAction } from "@/app/actions/cart";
import type { CatalogProductOption } from "@/lib/catalog/keepsakeCatalog";
import { fill } from "@/i18n/dictionaries";
import { useLocalePath, useSectionDictionary } from "@/i18n/LocaleProvider";

const OPTION_BASE =
  "min-h-11 px-3 py-2 rounded border font-label-caps text-label-caps uppercase leading-normal transition-colors motion-reduce:transition-none cursor-pointer flex flex-col items-center justify-center text-center gap-1 peer-focus-visible:ring-2 peer-focus-visible:ring-secondary";
const OPTION_ON = "border-primary bg-primary text-on-primary";
const OPTION_OFF =
  "border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-high";

type Sides = "single" | "double";

export function DesignPurchasePanel({
  designId,
  designTitle,
  product,
  customHref,
  soldAsIs = false,
}: {
  designId: string;
  designTitle: string;
  product: CatalogProductOption;
  customHref: string;
  /**
   * A design made from an uploaded image (admin, Catalog, Buy Now): sold as it is. The page
   * then offers Buy Now alone, says so directly under the button, and shows no link to
   * Custom Design. Every other design is drawn as before.
   */
  soldAsIs?: boolean;
}) {
  const groupId = useId();
  const router = useRouter();
  const t = useSectionDictionary("shopping");
  const p = t.purchase;
  const toLocalePath = useLocalePath();
  const [variantId, setVariantId] = useState(
    product.sizes[Math.min(1, product.sizes.length - 1)]?.variantId ?? ""
  );
  const [sides, setSides] = useState<Sides>("single");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  // Phones: a bar with the price and Buy Now stays in reach until the main button scrolls into view.
  const buyButtonRef = useRef<HTMLButtonElement>(null);
  const [buttonBelowScreen, setButtonBelowScreen] = useState(false);
  useEffect(() => {
    const button = buyButtonRef.current;
    if (!button || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      setButtonBelowScreen(!entry.isIntersecting && entry.boundingClientRect.top > 0);
    });
    observer.observe(button);
    return () => observer.disconnect();
  }, []);

  const size =
    product.sizes.find((option) => option.variantId === variantId) ??
    product.sizes[0];
  if (!size) return null;
  const priceLabel = sides === "double" ? size.doubleLabel : size.singleLabel;

  const handleBuyNow = () => {
    setError(null);
    startTransition(async () => {
      const result = await addCatalogItemToCartAction({
        designId,
        variantId: size.variantId,
        sides,
        quantity: 1,
      });
      if (!result.success) {
        // The server answers in the page's language (src/i18n/cartErrors.ts).
        setError(result.error ?? p.addFailed);
        return;
      }
      window.dispatchEvent(
        new CustomEvent("thibut-cart-refresh", { detail: { count: result.count } })
      );
      router.push(toLocalePath(CART_PATH));
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <fieldset>
        <legend className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-2">
          {p.size}
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {product.sizes.map((option) => (
            <label key={option.variantId} className="relative">
              <input
                type="radio"
                name={`${groupId}-size`}
                value={option.variantId}
                checked={size.variantId === option.variantId}
                onChange={() => setVariantId(option.variantId)}
                className="peer sr-only"
              />
              <span
                className={`${OPTION_BASE} ${
                  size.variantId === option.variantId ? OPTION_ON : OPTION_OFF
                }`}
              >
                <span>{option.size}</span>
                {option.dimensions && (
                  <span className="normal-case tracking-normal font-body-md text-body-md text-center">
                    {option.dimensions}
                  </span>
                )}
                <span className="normal-case tracking-normal font-body-md text-body-md">
                  {sides === "double" ? option.doubleLabel : option.singleLabel}
                </span>
                {option.fitNote && (
                  <span className="normal-case tracking-normal font-body-md text-sm text-center">
                    {option.fitNote === "trimmed" ? p.sizeTrimmed : p.sizeMargin}
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-2">
          {p.sides}
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["single", p.singleSided],
              ["double", p.doubleSided],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="relative">
              <input
                type="radio"
                name={`${groupId}-sides`}
                value={value}
                checked={sides === value}
                onChange={() => setSides(value)}
                className="peer sr-only"
              />
              <span
                className={`${OPTION_BASE} ${sides === value ? OPTION_ON : OPTION_OFF}`}
              >
                {label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="border-t border-surface-variant pt-5">
        <div
          aria-live="polite"
          className="flex items-baseline justify-between gap-3"
        >
          <span className="font-body-md text-body-md text-on-surface-variant">
            {size.label} · {sides === "double" ? t.sizes.doubleSided : t.sizes.singleSided}
          </span>
          <span className="font-headline-md text-headline-md text-primary">
            {priceLabel}
          </span>
        </div>
        <p className="font-body-md text-body-md text-on-surface-variant mt-1">
          {p.shippingNote}
        </p>

        {error && (
          <p
            role="alert"
            className="mt-4 rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md"
          >
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-3">
          <button
            ref={buyButtonRef}
            type="button"
            onClick={handleBuyNow}
            disabled={isPending}
            aria-label={fill(p.buyAria, { title: designTitle, price: priceLabel })}
            className="inline-flex w-full items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary disabled:opacity-60 disabled:cursor-not-allowed transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            {isPending ? (
              <Loader2
                className="w-4 h-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : null}
            {isPending ? p.adding : p.buyNow}
            {!isPending && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
          </button>
          {soldAsIs ? (
            <p data-sold-as-is className="font-body-md text-body-md text-on-surface">
              {p.asIsNote}
              {/* On a size of another shape the artwork is trimmed or has a margin: said per size above. */}
              {product.sizes.some((option) => option.fitNote) ? ` ${p.asIsFitNote}` : ""}
            </p>
          ) : (
            <Link
              href={customHref}
              className="inline-flex w-full items-center justify-center min-h-12 border border-outline text-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            >
              {p.customWithPhotos}
            </Link>
          )}
        </div>
        {!soldAsIs && (
          <p className="font-body-md text-body-md text-on-surface-variant mt-4">
            {/* "Exactly as shown" only while every size on offer shows the whole artwork. */}
            {product.sizes.some((option) => option.fitNote === "trimmed") ? p.noteArtworkTrimmed : p.note}
          </p>
        )}
      </div>

      {buttonBelowScreen && (
        <div className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-surface-variant bg-background/95 backdrop-blur px-margin-mobile pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-headline-sm text-headline-sm text-primary">{priceLabel}</p>
            <p className="font-body-md text-sm text-on-surface-variant truncate">
              {size.size} · {sides === "double" ? t.sizes.doubleSided : t.sizes.singleSided}
            </p>
          </div>
          <button
            type="button"
            onClick={handleBuyNow}
            disabled={isPending}
            className="inline-flex shrink-0 items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            {isPending ? p.adding : p.buyNow}
            {!isPending && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
          </button>
        </div>
      )}
    </div>
  );
}
