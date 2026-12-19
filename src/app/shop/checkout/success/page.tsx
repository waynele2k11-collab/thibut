import { CART_PATH, CHECKOUT_SUCCESS_PATH } from "@/lib/shop-paths";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "@/i18n/Link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  HelpCircle,
} from "lucide-react";
import prisma from "@/lib/prisma";
import { formatUsdMinor } from "@/lib/pricing/quote";
import {
  ANON_SESSION_COOKIE,
  signDownloadToken,
  verifyAnonSessionToken,
} from "@/lib/security/tokens";
import { stripe } from "@/lib/stripe";
import { isLiveSite, stripeKeyKind } from "@/lib/payments/online-payments";
import { getSessionUser } from "@/lib/auth/session";
import { orderStateText } from "@/i18n/checkoutText";
import { fill } from "@/i18n/dictionaries";
import { fillRich } from "@/i18n/rich";
import { sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("info");
  return {
    title: t.checkoutResult.metaTitle,
    description: t.checkoutResult.metaDescription,
    openGraph: sectionCard("info", requestLocale, CHECKOUT_SUCCESS_PATH, t.checkoutResult.metaTitle, t.checkoutResult.metaDescription),
    robots: { index: false, follow: false },
  };
}

interface SuccessSearchParams {
  session_id?: string;
  order?: string;
}

export default async function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<SuccessSearchParams>;
}) {
  const { session_id, order: orderNumberParam } = await searchParams;
  // On-screen words only. Who may see an order, and what it stores, are decided below as before.
  const { locale, t } = await getSectionDictionary("info");
  const r = t.checkoutResult;
  const cleanSessionId = session_id?.trim() || undefined;
  const cleanOrderNumber = orderNumberParam?.trim() || undefined;

  const cookieStore = await cookies();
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

  const dbOrder =
    cleanSessionId || cleanOrderNumber
      ? await prisma.order.findFirst({
          where: {
            ...(cleanSessionId && cleanOrderNumber
              ? {
                  OR: [
                    { stripeCheckoutSessionId: cleanSessionId },
                    { orderNumber: cleanOrderNumber },
                  ],
                }
              : cleanSessionId
                ? { stripeCheckoutSessionId: cleanSessionId }
                : { orderNumber: cleanOrderNumber }),
          },
          include: {
            items: {
              include: {
                snapshot: true,
                licenseGrant: true,
              },
            },
          },
        })
      : null;

  // Proof that this visitor may see the order: the signed-in buyer, the signed guest cookie
  // that placed it, or the Stripe checkout session id (known only to the payer). An order
  // number on its own proves nothing, so it shows nothing.
  const ownsOrder = Boolean(
    dbOrder &&
      ((userId && dbOrder.buyerId === userId) ||
        (!dbOrder.buyerId && anonId && dbOrder.anonymousSessionId === anonId) ||
        (cleanSessionId && dbOrder.stripeCheckoutSessionId === cleanSessionId))
  );

  if (dbOrder && !ownsOrder) {
    return (
      <div className="bg-background text-on-background min-h-screen flex flex-col font-body-md antialiased items-center justify-center">
        <main className="max-w-lg w-full px-margin-mobile py-16 flex flex-col items-center text-center gap-6">
          <div className="w-16 h-16 bg-surface-container-low border border-surface-variant rounded-lg flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8 text-on-surface-variant" aria-hidden="true" />
          </div>
          <h1 className="font-display-lg-mobile md:font-headline-md text-display-lg-mobile md:text-headline-md text-on-background">
            {r.thankYou}
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            {r.thankYouBody}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
            <Link
              href="/orders"
              className="border border-outline-variant text-on-background px-6 py-3.5 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none"
            >
              {r.myOrders}
            </Link>
            <Link
              href="/"
              className="bg-primary text-on-primary px-6 py-3.5 rounded font-label-caps text-label-caps uppercase hover:bg-surface-tint transition-colors motion-reduce:transition-none inline-flex items-center gap-2"
            >
              {r.home} <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </main>
      </div>
    );
  }

  let stripePaymentStatus: string | null = null;
  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim();
  if (
    dbOrder &&
    dbOrder.status === "PENDING_PAYMENT" &&
    cleanSessionId &&
    stripeSecret &&
    stripeSecret !== "sk_test_placeholder" &&
    // A live key is never used off the live site (src/lib/payments/online-payments.ts).
    !(stripeKeyKind(stripeSecret) === "live" && !isLiveSite())
  ) {
    try {
      const retrieved = await stripe.checkout.sessions.retrieve(cleanSessionId);
      stripePaymentStatus = retrieved.payment_status ?? null;
    } catch {
      stripePaymentStatus = null;
    }
  }

  if (!dbOrder) {
    return (
      <div className="bg-background text-on-background min-h-screen flex flex-col font-body-md antialiased items-center justify-center">
        <main className="max-w-lg w-full px-margin-mobile py-16 flex flex-col items-center text-center gap-6">
          <div className="w-16 h-16 bg-surface-container-low border border-surface-variant rounded-lg flex items-center justify-center">
            <HelpCircle className="w-8 h-8 text-on-surface-variant" aria-hidden="true" />
          </div>
          <h1 className="font-display-lg-mobile md:font-headline-md text-display-lg-mobile md:text-headline-md text-on-background">
            {r.notFoundTitle}
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            {r.notFoundBody}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
            <Link
              href="/orders"
              className="border border-outline-variant text-on-background px-6 py-3.5 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-low transition-colors"
            >
              {r.myOrders}
            </Link>
            <Link
              href="/"
              className="bg-primary text-on-primary px-6 py-3.5 rounded font-label-caps text-label-caps uppercase hover:bg-surface-tint transition-colors flex items-center gap-2"
            >
              {r.home} <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const isCancelledOrRefunded =
    dbOrder.status === "CANCELLED" ||
    dbOrder.status === "REFUNDED" ||
    dbOrder.paymentStatus === "FAILED" ||
    dbOrder.paymentStatus === "CANCELLED" ||
    dbOrder.paymentStatus === "REFUNDED";

  const isConfirmedPaid =
    !isCancelledOrRefunded &&
    (dbOrder.paymentStatus === "SUCCEEDED" ||
      dbOrder.paymentStatus === "PARTIALLY_REFUNDED" ||
      dbOrder.paymentStatus === "DISPUTED" ||
      dbOrder.status === "PAID" ||
      dbOrder.status === "PARTIALLY_REFUNDED" ||
      dbOrder.status === "PROCESSING" ||
      dbOrder.status === "PARTIALLY_FULFILLED" ||
      dbOrder.status === "FULFILLED" ||
      dbOrder.status === "COMPLETED");

  if (isCancelledOrRefunded) {
    return (
      <div className="bg-background text-on-background min-h-screen flex flex-col font-body-md antialiased items-center justify-center">
        <main className="max-w-lg w-full px-margin-mobile py-16 flex flex-col items-center text-center gap-6">
          <div className="w-16 h-16 bg-error-container border border-error rounded-lg flex items-center justify-center">
            <AlertCircle className="w-8 h-8 text-error" aria-hidden="true" />
          </div>
          <h1 className="font-display-lg-mobile md:font-headline-md text-display-lg-mobile md:text-headline-md text-on-background">
            {r.notCompletedTitle}
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            {fillRich(r.notCompletedBody, {
              order: <strong>{dbOrder.orderNumber}</strong>,
              status: (
                <span className="uppercase font-medium text-on-background">
                  {orderStateText(dbOrder.status, "status", locale)}
                </span>
              ),
            })}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
            <Link
              href={CART_PATH}
              className="bg-primary text-on-primary px-6 py-3.5 rounded font-label-caps text-label-caps uppercase hover:bg-surface-tint transition-colors"
            >
              {r.returnToCart}
            </Link>
            <Link
              href="/custom"
              className="border border-outline-variant text-on-background px-6 py-3.5 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-low transition-colors"
            >
              {r.customKeepsakes}
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (isConfirmedPaid) {
    const digitalDownloads: Array<{
      itemId: string;
      title: string;
      href: string;
    }> = [];

    if (ownsOrder) {
      for (const item of dbOrder.items) {
        const isDigitalEligible =
          (!item.catalogVariantId ||
            item.licenseGrant?.licenseType === "PERSONAL_DIGITAL") &&
          !item.licenseGrant?.revokedAt;
        if (isDigitalEligible && item.personalizationVersionId) {
          try {
            const token = await signDownloadToken({
              orderId: dbOrder.id,
              orderItemId: item.id,
            });
            digitalDownloads.push({
              itemId: item.id,
              title: item.snapshot?.designTitle ?? r.digitalFallback,
              href: `/api/download?token=${encodeURIComponent(token)}`,
            });
          } catch {
            // Skip signing if DOWNLOAD_TOKEN_SECRET is unset in minimal dev env
          }
        }
      }
    }

    return (
      <div className="bg-background text-on-background min-h-screen flex flex-col font-body-md antialiased items-center justify-center">
        <main className="max-w-xl w-full px-margin-mobile py-16 flex flex-col items-center text-center gap-6">
          <div className="w-16 h-16 bg-surface-container-low border border-surface-variant rounded-lg flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8 text-primary" aria-hidden="true" />
          </div>

          <h1 className="font-display-lg-mobile md:font-display-lg text-display-lg-mobile md:text-display-lg text-on-background">
            {r.confirmedTitle}
          </h1>

          <p className="font-body-md text-body-md text-on-surface-variant">
            {fillRich(r.confirmedBody, {
              order: <strong>{dbOrder.orderNumber}</strong>,
              total: formatUsdMinor(dbOrder.totalMinor),
            })}
          </p>

          {digitalDownloads.length > 0 && (
            <section className="w-full border border-secondary/35 bg-surface-container-lowest p-5 rounded-lg text-left space-y-3">
              <p className="font-label-caps text-label-caps uppercase text-secondary">
                {r.downloadReady}
              </p>
              {digitalDownloads.map((dl) => (
                <a
                  key={dl.itemId}
                  href={dl.href}
                  className="w-full min-h-12 px-5 py-3 rounded bg-secondary text-on-secondary hover:opacity-95 font-label-caps text-label-caps uppercase flex items-center justify-between gap-3 transition-opacity motion-reduce:transition-none"
                >
                  <span className="truncate">{fill(r.downloadItem, { title: dl.title })}</span>
                  <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                </a>
              ))}
            </section>
          )}

          <section className="w-full border border-surface-variant bg-surface-container-lowest p-6 rounded-lg text-left flex flex-col gap-3">
            <div className="flex justify-between items-center border-b border-surface-variant pb-3">
              <span className="font-label-caps text-[11px] uppercase text-on-surface-variant">
                {r.orderReference}
              </span>
              <span className="font-body-md text-body-md text-on-background font-medium">
                {dbOrder.orderNumber}
              </span>
            </div>
            {dbOrder.items.map((item) => (
              <div
                key={item.id}
                className="flex justify-between items-center text-sm"
              >
                <span className="text-on-surface-variant">
                  {item.snapshot?.designTitle ?? r.itemFallback} ×{" "}
                  {item.quantity}
                </span>
                <span className="text-on-background font-medium">
                  {formatUsdMinor(item.totalMinor)}
                </span>
              </div>
            ))}
            <div className="flex justify-between items-center border-t border-surface-variant pt-3">
              <span className="font-headline-sm text-base text-on-background">
                {r.totalPaid}
              </span>
              <span className="font-headline-sm text-base text-secondary">
                {formatUsdMinor(dbOrder.totalMinor)}
              </span>
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-center gap-3 mt-2">
            <Link
              href="/orders"
              className="border border-outline-variant text-on-background px-6 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-low transition-colors"
            >
              {r.history}
            </Link>
            <Link
              href="/"
              className="bg-primary text-on-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-surface-tint transition-colors duration-300 flex items-center gap-2"
            >
              {r.continue} <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="bg-background text-on-background min-h-screen flex flex-col font-body-md antialiased items-center justify-center">
      <main className="max-w-xl w-full px-margin-mobile py-16 flex flex-col items-center text-center gap-6">
        <div className="w-16 h-16 bg-surface-container-low border border-surface-variant rounded-lg flex items-center justify-center">
          <Clock className="w-8 h-8 text-secondary" aria-hidden="true" />
        </div>

        <h1 className="font-display-lg-mobile md:font-headline-md text-display-lg-mobile md:text-headline-md text-on-background">
          {r.confirmingTitle}
        </h1>

        <p className="font-body-md text-body-md text-on-surface-variant">
          {fill(stripePaymentStatus === "paid" ? r.confirmingPaid : r.confirmingWaiting, {
            order: dbOrder.orderNumber,
            total: formatUsdMinor(dbOrder.totalMinor),
          })}
        </p>

        <section className="w-full border border-surface-variant bg-surface-container-lowest p-5 rounded-lg text-left flex flex-col gap-2">
          <div className="flex justify-between items-center">
            <span className="font-label-caps text-[11px] uppercase text-on-surface-variant">
              {r.orderStatus}
            </span>
            <span className="font-label-caps text-[11px] uppercase text-secondary">
              {r.pendingSettlement}
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="font-label-caps text-[11px] uppercase text-on-surface-variant">
              {r.orderNumber}
            </span>
            <span className="font-body-md text-body-md text-on-background">
              {dbOrder.orderNumber}
            </span>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
          <Link
            href={`${CHECKOUT_SUCCESS_PATH}?${new URLSearchParams({
              ...(cleanSessionId ? { session_id: cleanSessionId } : {}),
              order: dbOrder.orderNumber,
            }).toString()}`}
            className="bg-primary text-on-primary px-6 py-3.5 rounded font-label-caps text-label-caps uppercase hover:bg-surface-tint transition-colors"
          >
            {r.refresh}
          </Link>
          <Link
            href="/"
            className="border border-outline-variant text-on-background px-6 py-3.5 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-low transition-colors flex items-center gap-2"
          >
            {r.home} <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      </main>
    </div>
  );
}
