import { CART_PATH, CHECKOUT_PATH, SHOP_PATH } from "@/lib/shop-paths";
import { onlinePaymentsOpen } from "@/lib/payments/gate";
import Image from "next/image";
import { CatalogThumb } from "@/components/catalog/CatalogThumb";
import Link from "@/i18n/Link";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import {
  ArrowRight,
  Minus,
  Pencil,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import prisma from "@/lib/prisma";
import { generateInstantSvgUri } from "@/lib/calligraphy/ClientCalligraphyRenderer";
import { DEFAULT_CALLIGRAPHY_FONT_FAMILY } from "@/lib/fonts/fontCatalog";
import {
  calculateFlatShippingMinor,
  formatUsdMinor,
} from "@/lib/pricing/quote";
import { adaptLegacyComposition } from "@/lib/print/types";
import {
  ANON_SESSION_COOKIE,
  verifyAnonSessionToken,
} from "@/lib/security/tokens";
import { DEFAULT_INK_HEX } from "@/lib/studio/inkPalette";
import { getSessionUser } from "@/lib/auth/session";
import {
  removeFromCartFormAction,
  updateCartItemQuantityFormAction,
} from "@/app/actions/cart";
import { sizeLabel } from "@/lib/catalog/sizeLabel";
import { localizedSizeName, sidesLabel } from "@/lib/catalog/sizeNames";
import { loadVariantDimensions } from "@/lib/catalog/variantDimensions";
import { DESIGN_REFERENCE, PRODUCT_REFERENCE } from "@/lib/catalog/vietnameseReference";
import { localizedName, type StoredVietnamese } from "@/lib/catalog/vietnameseText";
import { loadVietnameseText } from "@/lib/catalog/vietnameseTextStore";
import { fill } from "@/i18n/dictionaries";
import { sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("shopping");
  return {
    title: t.pageMeta.cartTitle,
    description: t.pageMeta.cartDescription,
    openGraph: sectionCard("shopping", requestLocale, CART_PATH, t.pageMeta.cartTitle, t.pageMeta.cartDescription),
    robots: { index: false, follow: false },
  };
}

const CART_ID_COOKIE = "tb_cart_id";

function extractInputPhrase(snapshot: unknown): string | null {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return null;
  }
  const rec = snapshot as Record<string, unknown>;
  if (typeof rec.text === "string" && rec.text.trim().length > 0) {
    return rec.text.trim();
  }
  if (typeof rec.inputText === "string" && rec.inputText.trim().length > 0) {
    return rec.inputText.trim();
  }
  return null;
}

function renderCartPreviewUri(
  styleSnapshot: unknown,
  fallbackPhrase: string
): string {
  try {
    if (styleSnapshot) {
      const comp = adaptLegacyComposition(styleSnapshot);
      const calLayer = comp.layers.find((l) => l.type === "calligraphy");
      const sealLayer = comp.layers.find((l) => l.type === "seal");
      return generateInstantSvgUri({
        text: calLayer?.text || fallbackPhrase || "Thi Bút",
        fontFamily: calLayer?.fontFamily || DEFAULT_CALLIGRAPHY_FONT_FAMILY,
        layout: calLayer?.layout || "VERTICAL",
        inkColor: calLayer?.colorHex || comp.color || DEFAULT_INK_HEX,
        hasSeal: Boolean(sealLayer),
        sealText: sealLayer?.sealText,
        sealFontFamily: sealLayer?.fontFamily,
      });
    }
  } catch {
    // Fallback to clean default calligraphy vector
  }
  return generateInstantSvgUri({
    text: fallbackPhrase || "Thi Bút",
    fontFamily: DEFAULT_CALLIGRAPHY_FONT_FAMILY,
    layout: "VERTICAL",
    inkColor: DEFAULT_INK_HEX,
    hasSeal: true,
  });
}

async function resolveCallerIds(): Promise<{
  userId: string | null;
  anonId: string | null;
  cookieCartId: string | undefined;
}> {
  const cookieStore = await cookies();
  const cookieCartId = cookieStore.get(CART_ID_COOKIE)?.value;
  const anonId = await verifyAnonSessionToken(
    cookieStore.get(ANON_SESSION_COOKIE)?.value
  );

  let userId: string | null = null;
  try {
    const sessionUser = await getSessionUser();
    if (sessionUser?.id) {
      userId = sessionUser.id;
    }
  } catch {
    userId = null;
  }

  return { userId, anonId, cookieCartId };
}

type ActiveCartWithItems = Prisma.CartGetPayload<{
  include: {
    items: {
      include: {
        design: true;
        catalogVariant: {
          include: { product: true };
        };
        personalizationVersion: true;
      };
    };
  };
}>;

export default async function CartPage() {
  const { userId, anonId, cookieCartId } = await resolveCallerIds();
  const { locale, t } = await getSectionDictionary("shopping");
  const c = t.cart;
  const paymentsOpen = await onlinePaymentsOpen();

  let activeCart: ActiveCartWithItems | null = null;

  if (userId || anonId) {
    try {
      if (cookieCartId) {
        const candidate = await prisma.cart.findUnique({
          where: { id: cookieCartId },
          include: {
            items: {
              orderBy: { createdAt: "asc" },
              include: {
                design: true,
                catalogVariant: {
                  include: { product: true },
                },
                personalizationVersion: true,
              },
            },
          },
        });
        if (candidate && candidate.status === "ACTIVE") {
          const matchesUser = Boolean(userId && candidate.userId === userId);
          const matchesAnon = Boolean(
            !userId && anonId && candidate.anonymousSessionId === anonId
          );
          if (matchesUser || matchesAnon) {
            activeCart = candidate;
          }
        }
      }

      if (!activeCart) {
        activeCart = await prisma.cart.findFirst({
          where: userId
            ? { userId, status: "ACTIVE" }
            : { anonymousSessionId: anonId, status: "ACTIVE" },
          orderBy: { updatedAt: "desc" },
          include: {
            items: {
              orderBy: { createdAt: "asc" },
              include: {
                design: true,
                catalogVariant: {
                  include: { product: true },
                },
                personalizationVersion: true,
              },
            },
          },
        });
      }
    } catch {
      activeCart = null;
    }
  }

  const cartItems = activeCart?.items ?? [];
  // The artwork / personalization / product breakdown only applies to Studio items.
  const hasPersonalizedItems = cartItems.some(
    (item) => item.personalizationVersionId !== null
  );

  if (!activeCart || cartItems.length === 0) {
    return (
      <div className="min-h-screen bg-background text-on-background flex flex-col items-center justify-center px-margin-mobile md:px-margin-desktop py-16">
        <div className="w-20 h-20 rounded-lg bg-surface-container-low border border-surface-variant flex items-center justify-center mb-6">
          <ShoppingBag className="w-8 h-8 text-on-surface-variant" aria-hidden="true" />
        </div>
        <h1 className="font-headline-md text-headline-md text-primary mb-2">
          {c.emptyTitle}
        </h1>
        <p className="font-body-md text-body-md text-on-surface-variant mb-8 text-center max-w-md">
          {c.emptyBody}
        </p>
        <Link
          href={SHOP_PATH}
          className="inline-flex items-center gap-2 bg-primary text-on-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors duration-300 motion-reduce:transition-none"
        >
          {c.browse} <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
        <div className="mt-5 flex items-center gap-6">
          <Link
            href="/custom"
            className="font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-primary underline underline-offset-4"
          >
            {c.customDesign}
          </Link>
          <Link
            href="/orders"
            className="font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-primary underline underline-offset-4"
          >
            {c.pastOrders}
          </Link>
        </div>
      </div>
    );
  }

  let artworkTotalMinor = 0n;
  let personalizationTotalMinor = 0n;
  let productTotalMinor = 0n;
  let subtotalMinor = 0n;
  let totalUnits = 0;

  for (const item of cartItems) {
    const qty = BigInt(item.quantity);
    artworkTotalMinor += item.unitArtworkMinor * qty;
    personalizationTotalMinor += item.unitPersonalizationMinor * qty;
    productTotalMinor += item.unitProductMinor * qty;
    const unitMinor =
      item.unitArtworkMinor +
      item.unitPersonalizationMinor +
      item.unitProductMinor;
    subtotalMinor += unitMinor * qty;
    totalUnits += item.quantity;
  }

  // Real sizes for the rows below, read on their own so the cart query is unchanged. Display
  // only: no price here depends on them.
  const variantDimensions = await loadVariantDimensions(
    cartItems.map((item) => item.catalogVariant.id)
  );
  // Vietnamese wording for the rows, also read on its own and only on a Vietnamese page.
  // What is stored in the cart and on the order stays as it is.
  const noText: ReadonlyMap<string, StoredVietnamese> = new Map();
  const [designText, productText] =
    locale === "vi"
      ? await Promise.all([
          loadVietnameseText("DESIGN", cartItems.map((item) => item.design.id)),
          loadVietnameseText("PRODUCT", cartItems.map((item) => item.catalogVariant.product.id)),
        ])
      : [noText, noText];

  const estimatedUsShippingMinor = calculateFlatShippingMinor({
    countryCode: "US",
    physicalQuantity: totalUnits,
  });
  const estimatedGrandTotalMinor = subtotalMinor + estimatedUsShippingMinor;

  return (
    <div className="min-h-screen bg-background text-on-background">
      <div className="max-w-4xl mx-auto px-margin-mobile md:px-margin-desktop pt-14 pb-28">
        <header className="border-b border-surface-variant pb-6 mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display-lg-mobile md:font-headline-md text-display-lg-mobile md:text-headline-md text-primary">
              {c.title}
            </h1>
            <p className="font-body-md text-body-md text-on-surface-variant mt-1">
              {fill(totalUnits === 1 ? c.countOne : c.countMany, { count: totalUnits })}
            </p>
          </div>
          <Link
            href={SHOP_PATH}
            className="font-label-caps text-label-caps uppercase text-secondary hover:underline"
          >
            {c.addAnother}
          </Link>
        </header>

        <div className="flex flex-col gap-4 mb-8">
          {cartItems.map((item) => {
            const unitMinor =
              item.unitArtworkMinor +
              item.unitPersonalizationMinor +
              item.unitProductMinor;
            const lineTotalMinor = unitMinor * BigInt(item.quantity);
            const customPhrase = extractInputPhrase(
              item.personalizationVersion?.inputSnapshot
            );
            const designTitle = localizedName(
              locale,
              item.design.title,
              designText.get(item.design.id),
              DESIGN_REFERENCE.get(item.design.slug)
            );
            const product = item.catalogVariant.product;
            const productName = localizedName(
              locale,
              product.name,
              productText.get(product.id),
              PRODUCT_REFERENCE.get(product.slug)
            );
            const itemTitle = customPhrase ? `“${customPhrase}”` : designTitle;
            // Buy Now catalog items carry unchanged artwork and no personalization version.
            const catalogImageUrl = item.personalizationVersion
              ? null
              : (item.design.catalogImageUrls[0] ?? null);
            const isSideMultiplier =
              item.catalogVariant.product.sidePricing === "MULTIPLIER";
            const optionLabel = isSideMultiplier
              ? sidesLabel(item.placement === "both" ? "double" : "single", locale)
              : fill(c.placement, { placement: item.placement.replace(/_/g, " ") });
            const previewSvgUri =
              catalogImageUrl ??
              renderCartPreviewUri(
                item.personalizationVersion?.styleSnapshot,
                customPhrase || item.design.title
              );
            const studioSessionId = item.personalizationVersion?.sessionId;
            const variantParts = [
              productName,
              item.catalogVariant.color,
              item.catalogVariant.size
                ? fill(c.sizePrefix, {
                    size: sizeLabel(
                      localizedSizeName(item.catalogVariant.size, locale),
                      variantDimensions.get(item.catalogVariant.id)
                    ),
                  })
                : null,
            ].filter((part): part is string => Boolean(part));

            return (
              <article
                key={item.id}
                className="flex flex-col sm:flex-row gap-4 p-5 bg-surface-container-lowest border border-surface-variant rounded-lg"
              >
                <div
                  className={`w-20 h-20 rounded-lg bg-surface-container-low border border-surface-variant flex items-center justify-center shrink-0 overflow-hidden ${
                    catalogImageUrl ? "" : "p-2"
                  }`}
                >
                  {catalogImageUrl ? (
                    <span className="relative block w-full h-full">
                      <CatalogThumb src={catalogImageUrl} alt={itemTitle} sizes="80px" />
                    </span>
                  ) : (
                    <Image
                      src={previewSvgUri}
                      alt={itemTitle}
                      width={72}
                      height={72}
                      unoptimized
                      className="w-full h-full object-contain"
                    />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-headline-sm text-lg text-primary break-words">
                        {itemTitle}
                      </h2>
                      <p className="font-body-md text-sm text-on-surface-variant mt-0.5">
                        {variantParts.join(" · ")}
                      </p>
                      <p className="font-label-caps text-[11px] uppercase text-on-surface-variant mt-1.5">
                        {fill(c.unit, { option: optionLabel, price: formatUsdMinor(unitMinor) })}
                      </p>
                    </div>
                    <p className="font-headline-sm text-lg text-primary shrink-0">
                      {formatUsdMinor(lineTotalMinor)}
                    </p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-surface-variant flex flex-wrap items-center justify-between gap-3">
                    <div className="inline-flex items-center rounded-lg border border-outline-variant bg-surface-container-low">
                      <form action={updateCartItemQuantityFormAction}>
                        <input type="hidden" name="cartItemId" value={item.id} />
                        <input
                          type="hidden"
                          name="quantity"
                          value={String(Math.max(0, item.quantity - 1))}
                        />
                        <button
                          type="submit"
                          aria-label={fill(c.decrease, { title: itemTitle })}
                          className="min-h-9 min-w-9 flex items-center justify-center text-on-surface-variant hover:text-primary cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </form>

                      <span className="px-3 font-body-md text-sm font-medium text-on-background">
                        {item.quantity}
                      </span>

                      <form action={updateCartItemQuantityFormAction}>
                        <input type="hidden" name="cartItemId" value={item.id} />
                        <input
                          type="hidden"
                          name="quantity"
                          value={String(Math.min(100, item.quantity + 1))}
                        />
                        <button
                          type="submit"
                          aria-label={fill(c.increase, { title: itemTitle })}
                          className="min-h-9 min-w-9 flex items-center justify-center text-on-surface-variant hover:text-primary cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </form>
                    </div>

                    <div className="flex items-center gap-4">
                      {studioSessionId && (
                        <Link
                          href={`/create/${encodeURIComponent(studioSessionId)}`}
                          className="inline-flex items-center gap-1.5 font-label-caps text-[11px] uppercase text-on-surface-variant hover:text-primary"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{c.editInStudio}</span>
                        </Link>
                      )}

                      <form action={removeFromCartFormAction}>
                        <input type="hidden" name="cartItemId" value={item.id} />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 font-label-caps text-[11px] uppercase text-on-surface-variant hover:text-secondary transition-colors cursor-pointer"
                          aria-label={fill(c.removeAria, { title: itemTitle })}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{c.remove}</span>
                        </button>
                      </form>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <section className="bg-surface-container-lowest border border-surface-variant rounded-lg p-6 flex flex-col gap-3 mb-6">
          {hasPersonalizedItems && (
            <>
            <div className="flex justify-between items-center text-sm">
              <span className="text-on-surface-variant">
                {c.productBlanks}
              </span>
              <span className="text-on-background">
                {formatUsdMinor(productTotalMinor)}
              </span>
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-on-surface-variant">
                {c.personalization}
              </span>
              <span className="text-on-background">
                {formatUsdMinor(personalizationTotalMinor)}
              </span>
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-on-surface-variant">
                {c.licence}
              </span>
              <span className="text-on-background">
                {formatUsdMinor(artworkTotalMinor)}
              </span>
            </div>
            </>
          )}
          <div className="flex justify-between items-center text-sm pt-2 border-t border-surface-variant">
            <span className="text-on-surface-variant">{c.subtotal}</span>
            <span className="font-medium text-primary">
              {formatUsdMinor(subtotalMinor)}
            </span>
          </div>
          <div className="flex justify-between items-center text-sm">
            <span className="text-on-surface-variant">
              {c.shipping}
            </span>
            <span className="text-on-surface-variant">
              {formatUsdMinor(estimatedUsShippingMinor)}
            </span>
          </div>
          <div className="h-px bg-surface-variant my-1" />
          <div className="flex justify-between items-center">
            <span className="font-headline-sm text-headline-sm text-primary">
              {c.total}
            </span>
            <span className="font-headline-sm text-headline-sm text-secondary">
              {formatUsdMinor(estimatedGrandTotalMinor)}
            </span>
          </div>
        </section>

        {paymentsOpen ? (
          <>
            <Link
              href={`${CHECKOUT_PATH}?cartId=${encodeURIComponent(activeCart.id)}`}
              className="w-full bg-secondary text-on-secondary py-4 rounded-lg font-label-caps text-label-caps uppercase hover:opacity-95 transition-opacity motion-reduce:transition-none flex items-center justify-center gap-2"
            >
              {c.checkout}{" "}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <div className="flex items-center justify-center gap-2 text-on-surface-variant mt-4">
              <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
              <span className="font-label-caps text-label-caps uppercase">
                {c.secure}
              </span>
            </div>
          </>
        ) : (
          // Online payments are switched off (admin, Finance, Online payments): no checkout.
          <div className="flex flex-col gap-4">
            <p role="status" className="font-body-md text-body-md text-on-surface-variant border border-surface-variant rounded-lg p-4">
              {c.paymentsClosed}
            </p>
            <Link
              href="/custom"
              className="w-full bg-secondary text-on-secondary py-4 rounded-lg font-label-caps text-label-caps uppercase hover:opacity-95 transition-opacity motion-reduce:transition-none flex items-center justify-center gap-2"
            >
              {c.requestInstead}{" "}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
