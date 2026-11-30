import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "@/i18n/Link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { HELD_REQUEST_NOTE } from "@/lib/custom-orders/customer-text";
import { RECEIPT_COOKIE } from "@/lib/custom-orders/form-state";
import { receiptKey } from "@/lib/custom-orders/runtime";
import { customerLinkPath } from "@/lib/custom-orders/token";
import { openReceipt } from "@/lib/custom-orders/upload-ticket";

export const metadata: Metadata = {
  title: "Request received",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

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
            Thank You
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            Request Received
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">
            We read every request ourselves and reply with a quote. No design work starts,
            and nothing is charged, before you agree to the quote.
          </p>
        </header>

        {receipt && linkPath ? (
          <Card className="p-6 md:p-8">
            <p className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-2">
              Your reference number
            </p>
            <p className="font-headline-md text-headline-md text-primary mb-6">
              {receipt.requestNumber}
            </p>
            {receipt.emailed ? (
              <p className="font-body-md text-body-md text-on-surface-variant">
                We have sent a private link to your email address. It opens your quote, your
                design and the status of your order, so please do not share or forward it.
              </p>
            ) : (
              <>
                <p className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-2">
                  Your private link
                </p>
                <p className="font-body-md text-body-md text-on-surface break-all mb-4">
                  <Link href={linkPath} className="underline underline-offset-4 hover:text-secondary">
                    {origin}
                    {linkPath}
                  </Link>
                </p>
                <p className="font-body-md text-body-md text-on-surface-variant mb-2">
                  Save this link now: it is shown here once. It opens your quote, your design
                  and the status of your order, so please do not share or forward it.
                </p>
                <p className="font-body-md text-body-md text-on-surface-variant">
                  We will write to the email address you gave when your quote is ready.
                </p>
              </>
            )}
          </Card>
        ) : receipt?.held ? (
          <Card className="p-6 md:p-8">
            <p className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-2">
              Your reference number
            </p>
            <p className="font-headline-md text-headline-md text-primary mb-6">
              {receipt.requestNumber}
            </p>
            <p className="font-body-md text-body-md text-on-surface-variant">{HELD_REQUEST_NOTE}</p>
          </Card>
        ) : (
          <Card className="p-6 md:p-8 text-center">
            <p className="font-body-md text-body-md text-on-surface">
              Your request is with us. We will write to the email address you gave when your
              quote is ready.
            </p>
          </Card>
        )}

        <p className="text-center mt-10">
          <Link
            href="/"
            className="inline-flex items-center justify-center min-h-12 border border-outline text-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none"
          >
            Back to Thi Bút
          </Link>
        </p>
      </div>
    </main>
  );
}
