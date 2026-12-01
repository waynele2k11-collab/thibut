import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "@/i18n/Link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { getSectionDictionary } from "@/i18n/server";
import { customerText } from "@/lib/custom-orders/customer-words";
import { RECEIPT_COOKIE } from "@/lib/custom-orders/form-state";
import { receiptKey } from "@/lib/custom-orders/runtime";
import { customerLinkPath } from "@/lib/custom-orders/token";
import { openReceipt } from "@/lib/custom-orders/upload-ticket";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("request");
  return {
    title: t.received.requestMetaTitle,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export const dynamic = "force-dynamic";

/** The site's own address as the visitor reached it, for showing the private link in full. */
async function siteOrigin(): Promise<string> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  if (!/^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(host)) return "";
  const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1");
  return `${isLocal ? "http" : "https"}://${host}`;
}

export default async function CustomRequestReceivedPage() {
  // In the page's language while the "request" section is released (src/i18n/release.ts).
  const { locale, t: dictionary } = await getSectionDictionary("request");
  const t = dictionary.received;
  const text = customerText(locale);
  const cookieStore = await cookies();
  const key = receiptKey();
  const receipt = key
    ? openReceipt(cookieStore.get(RECEIPT_COOKIE)?.value, key, new Date())
    : null;
  // The link is shown on screen only when no email could carry it.
  const linkPath = receipt?.token ? customerLinkPath(receipt.token) : null;
  const origin = receipt && linkPath && !receipt.emailed ? await siteOrigin() : "";

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-2xl mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-24">
        <header className="text-center mb-10">
          <Badge variant="seal" className="mb-6">
            {t.badge}
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {t.requestTitle}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">
            {t.requestLead}
          </p>
        </header>

        {receipt && linkPath ? (
          <Card className="p-6 md:p-8">
            <p className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-2">
              {t.referenceNumber}
            </p>
            <p className="font-headline-md text-headline-md text-primary mb-6">
              {receipt.requestNumber}
            </p>
            {receipt.emailed ? (
              <p className="font-body-md text-body-md text-on-surface-variant">
                {t.emailed}
              </p>
            ) : (
              <>
                <p className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-2">
                  {t.privateLink}
                </p>
                <p className="font-body-md text-body-md text-on-surface break-all mb-4">
                  <Link href={linkPath} className="underline underline-offset-4 hover:text-secondary">
                    {origin}
                    {linkPath}
                  </Link>
                </p>
                <p className="font-body-md text-body-md text-on-surface-variant mb-2">
                  {t.saveLink}
                </p>
                <p className="font-body-md text-body-md text-on-surface-variant">
                  {t.willWrite}
                </p>
              </>
            )}
          </Card>
        ) : receipt?.held ? (
          <Card className="p-6 md:p-8">
            <p className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-2">
              {t.referenceNumber}
            </p>
            <p className="font-headline-md text-headline-md text-primary mb-6">
              {receipt.requestNumber}
            </p>
            <p className="font-body-md text-body-md text-on-surface-variant">{text.HELD_REQUEST_NOTE}</p>
          </Card>
        ) : (
          <Card className="p-6 md:p-8 text-center">
            <p className="font-body-md text-body-md text-on-surface">
              {t.noReceipt}
            </p>
          </Card>
        )}

        <p className="text-center mt-10">
          <Link
            href="/"
            className="inline-flex items-center justify-center min-h-12 border border-outline text-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none"
          >
            {t.back}
          </Link>
        </p>
      </div>
    </main>
  );
}
