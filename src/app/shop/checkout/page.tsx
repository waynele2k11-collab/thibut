import { CHECKOUT_PATH } from "@/lib/shop-paths";
import { onlinePaymentsOpen } from "@/lib/payments/gate";
import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { ArrowLeft } from "lucide-react";
import {
  loadCheckoutViewData,
  type CheckoutSearchParams,
} from "./checkoutLoader";
import {
  checkoutBackLabel,
  checkoutEmptyText,
  checkoutSidesLabel,
  checkoutSizeBadge,
} from "@/i18n/checkoutText";
import { sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { DESIGN_REFERENCE, PRODUCT_REFERENCE } from "@/lib/catalog/vietnameseReference";
import { localizedName, type StoredVietnamese } from "@/lib/catalog/vietnameseText";
import { loadVietnameseText } from "@/lib/catalog/vietnameseTextStore";
import {
  CheckoutLineCard,
  EmptyCheckoutView,
  FrozenLicenseCard,
  OrderSummaryCard,
} from "./CheckoutViews";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("info");
  return {
    title: t.checkout.metaTitle,
    description: t.checkout.lead,
    openGraph: sectionCard("info", requestLocale, CHECKOUT_PATH, t.checkout.metaTitle, t.checkout.lead),
    robots: { index: false, follow: false },
  };
}

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<CheckoutSearchParams>;
}) {
  const params = await searchParams;
  // On-screen words only: the loader, the prices and what the order stores are unchanged.
  const { locale, t } = await getSectionDictionary("info");
  const c = t.checkout;

  // While the admin has online payments switched off (or the Stripe key here does not match
  // the switch) there is nothing to check out: say so before anything is loaded. The payment
  // route refuses on its own as well.
  if (!(await onlinePaymentsOpen())) {
    return <EmptyCheckoutView title={c.paymentsClosedTitle} message={c.refusals.notOpen} t={c} />;
  }

  const loaded = await loadCheckoutViewData(params);

  if (loaded.status === "empty") {
    const said = checkoutEmptyText(loaded.title, loaded.message, locale);
    return <EmptyCheckoutView title={said.title} message={said.message} t={c} />;
  }

  const {
    lines: loadedLines,
    shippingMinor: orderShippingMinor,
    licenseDisplay,
    checkoutPayload,
    backHref,
    backLabel,
  } = loaded;

  // Vietnamese names for Buy Now rows, read on their own and only on a Vietnamese page.
  const noText: ReadonlyMap<string, StoredVietnamese> = new Map();
  const refs = loadedLines.flatMap((line) => (line.catalogRefs ? [line.catalogRefs] : []));
  const [designText, productText] =
    locale === "vi" && refs.length > 0
      ? await Promise.all([
          loadVietnameseText("DESIGN", refs.map((ref) => ref.designId)),
          loadVietnameseText("PRODUCT", refs.map((ref) => ref.productId)),
        ])
      : [noText, noText];
  const lines = loadedLines.map((line) => {
    const ref = line.catalogRefs;
    if (!ref) return line;
    return {
      ...line,
      designTitle: localizedName(
        locale,
        line.designTitle,
        designText.get(ref.designId),
        DESIGN_REFERENCE.get(ref.designSlug)
      ),
      productTitle: localizedName(
        locale,
        line.productTitle,
        productText.get(ref.productId),
        PRODUCT_REFERENCE.get(ref.productSlug)
      ),
      variantBadge: checkoutSizeBadge(line.variantBadge, locale),
      placementLabel: checkoutSidesLabel(line.placementLabel, locale),
    };
  });

  let artworkTotalMinor = 0n;
  let personalizationTotalMinor = 0n;
  let productTotalMinor = 0n;
  let taxTotalMinor = 0n;
  let subtotalMinor = 0n;

  for (const line of lines) {
    artworkTotalMinor += line.quote.artworkMinor;
    personalizationTotalMinor += line.quote.personalizationMinor;
    productTotalMinor += line.quote.productMinor;
    taxTotalMinor += line.quote.taxMinor;
    subtotalMinor += line.quote.subtotalMinor;
  }

  const shippingTotalMinor = orderShippingMinor;
  const grandTotalMinor = subtotalMinor + shippingTotalMinor + taxTotalMinor;

  const allDigital = lines.every((l) => l.isDigital);

  return (
    <div className="bg-background text-on-background min-h-screen flex flex-col font-body-md antialiased">
      <main className="grow w-full max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-12 flex flex-col gap-10">
        <header className="border-b border-surface-variant pb-6 flex flex-col gap-3">
          <Link
            href={backHref}
            className="inline-flex items-center gap-2 font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-on-background transition-colors motion-reduce:transition-none w-fit"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{checkoutBackLabel(backLabel, locale)}</span>
          </Link>
          <h1 className="font-display-lg-mobile md:font-display-lg text-display-lg-mobile md:text-display-lg text-on-background">
            {c.title}
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            {c.lead}
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-7 flex flex-col gap-8">
            {lines.map((line) => (
              <CheckoutLineCard key={line.id} line={line} t={c} />
            ))}

            {licenseDisplay && (
              <FrozenLicenseCard licenseDisplay={licenseDisplay} t={c} />
            )}
          </div>

          <div className="lg:col-span-5 flex flex-col gap-6 lg:sticky lg:top-8">
            <OrderSummaryCard
              artworkTotalMinor={artworkTotalMinor}
              personalizationTotalMinor={personalizationTotalMinor}
              productTotalMinor={productTotalMinor}
              shippingTotalMinor={shippingTotalMinor}
              taxTotalMinor={taxTotalMinor}
              grandTotalMinor={grandTotalMinor}
              allDigital={allDigital}
              checkoutPayload={checkoutPayload}
              t={c}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
