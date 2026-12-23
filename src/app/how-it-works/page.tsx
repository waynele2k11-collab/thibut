import { SHOP_PATH } from "@/lib/shop-paths";
import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { onlinePaymentsOpen } from "@/lib/payments/gate";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("shopping");
  return {
    title: t.pageMeta.howTitle,
    description: t.pageMeta.howDescription,
    alternates: sectionAlternates("shopping", requestLocale, "/how-it-works"),
    openGraph: sectionCard("shopping", requestLocale, "/how-it-works", t.pageMeta.howTitle, t.pageMeta.howDescription),
  };
}

export default async function HowItWorksPage() {
  const { t } = await getSectionDictionary("shopping");
  const h = t.how;
  // While online payments are off, the ready-made card says how to order by request and
  // never promises "add to cart and pay" (the same switch the design pages and cart follow).
  const paymentsOpen = await onlinePaymentsOpen();
  // The two ways to order. The addresses are the same in both languages; the link keeps /vi.
  const MODELS = [
    {
      name: paymentsOpen ? h.buyName : h.buyNameClosed,
      summary: h.buySummary,
      steps: paymentsOpen ? h.buySteps : h.buyStepsClosed,
      note: paymentsOpen ? h.buyNote : h.buyNoteClosed,
      href: SHOP_PATH,
      cta: h.buyCta,
    },
    {
      name: h.customName,
      summary: h.customSummary,
      steps: h.customSteps,
      note: h.customNote,
      href: "/custom",
      cta: h.customCta,
    },
  ];
  const STAGES = h.stages;
  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-28">
        <header className="text-center max-w-3xl mx-auto mb-14 md:mb-20">
          <Badge variant="seal" className="mb-6">
            {h.badge}
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {h.title}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">
            {h.lead}
          </p>
        </header>

        <section
          aria-label={h.waysAria}
          className="grid grid-cols-1 md:grid-cols-2 gap-gutter max-w-5xl mx-auto mb-16 md:mb-20"
        >
          {MODELS.map((model) => (
            <Card key={model.name} className="p-6 md:p-8 flex flex-col">
              <h2 className="font-headline-md text-headline-md text-primary mb-2">
                {model.name}
              </h2>
              <p className="font-body-md text-body-md text-on-surface-variant mb-6">
                {model.summary}
              </p>
              <ol className="space-y-3 mb-6">
                {model.steps.map((step, index) => (
                  <li
                    key={step}
                    className="flex items-start gap-3 font-body-md text-body-md text-on-surface"
                  >
                    <span className="font-label-caps text-label-caps text-secondary pt-1.5 w-5 shrink-0">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
              <p className="font-body-md text-body-md text-on-surface-variant border-t border-surface-variant pt-4 mb-6">
                {model.note}
              </p>
              <Link
                href={model.href}
                className="mt-auto inline-flex items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-6 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                {model.cta}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </Card>
          ))}
        </section>

        <section aria-labelledby="order-stages" className="max-w-3xl mx-auto">
          <h2
            id="order-stages"
            className="font-headline-md text-headline-md text-primary text-center mb-8"
          >
            {h.stagesTitle}
          </h2>
          <ol className="border border-surface-variant rounded-lg bg-surface-container-lowest divide-y divide-surface-variant">
            {STAGES.map(([stage, action], index) => (
              <li key={stage} className="flex items-start gap-4 p-4 md:p-5">
                <span className="font-label-caps text-label-caps text-secondary pt-1.5 w-6 shrink-0">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3 className="font-headline-sm text-headline-sm text-primary">
                    {stage}
                  </h3>
                  <p className="font-body-md text-body-md text-on-surface-variant mt-1">
                    {action}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <p className="font-body-md text-body-md text-on-surface-variant text-center mt-6">
            {h.stagesNote}
          </p>
        </section>
      </div>
    </main>
  );
}
