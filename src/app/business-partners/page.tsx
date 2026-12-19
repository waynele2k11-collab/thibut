import { divisionPath } from "@/lib/shop-paths";
import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { ArrowRight, Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { orderMailto } from "@/lib/catalog/contact";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("info");
  return {
    title: t.partners.metaTitle,
    description: t.partners.metaDescription,
    alternates: sectionAlternates("info", requestLocale, "/business-partners"),
    openGraph: sectionCard("info", requestLocale, "/business-partners", t.partners.metaTitle, t.partners.metaDescription),
  };
}

// The e-mail's subject stays English in both languages, so the founder can sort her inbox.
const ENQUIRY_SUBJECT = "Business Partner Enquiry";

export default async function BusinessPartnersPage() {
  const { t } = await getSectionDictionary("info");
  const p = t.partners;
  const enquiry = orderMailto(ENQUIRY_SUBJECT);
  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-28">
        <header className="text-center max-w-3xl mx-auto mb-14 md:mb-20">
          <Badge variant="seal" className="mb-6">
            {p.badge}
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {p.title}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant mb-8">
            {p.lead}
          </p>
          <a
            href={enquiry}
            className="inline-flex items-center justify-center gap-2 min-h-12 w-full sm:w-auto bg-primary text-on-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            {p.contact}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </a>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter max-w-5xl mx-auto mb-12">
          <Card className="p-6 md:p-8">
            <h2 className="font-headline-sm text-headline-sm text-primary mb-5">
              {p.whoTitle}
            </h2>
            <ul className="space-y-3">
              {p.who.map((partner) => (
                <li
                  key={partner}
                  className="flex items-start gap-3 font-body-md text-body-md text-on-surface"
                >
                  <Check
                    className="w-5 h-5 text-secondary shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  {partner}
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-6 md:p-8">
            <h2 className="font-headline-sm text-headline-sm text-primary mb-5">
              {p.whatTitle}
            </h2>
            <ul className="space-y-3">
              {p.what.map((use) => (
                <li
                  key={use}
                  className="flex items-start gap-3 font-body-md text-body-md text-on-surface"
                >
                  <Check
                    className="w-5 h-5 text-secondary shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  {use}
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <p className="font-body-md text-body-md text-on-surface-variant text-center max-w-2xl mx-auto mb-8">
          {p.plannedNote}
        </p>
        <div className="flex justify-center">
          <Link
            href={divisionPath("business")}
            className="inline-flex items-center justify-center gap-2 min-h-12 border border-outline text-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            {p.browse}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </main>
  );
}
