import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { FileText, Scale, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { en } from "@/i18n/en";
import { pageCard } from "@/i18n/locale";
import { getSectionDictionary } from "@/i18n/server";

// The text of this page stays in English (decision D5 in docs/LANGUAGE_VERSIONS_PLAN.md): the
// English address is the canonical one in both languages. A Vietnamese page gets a
// Vietnamese title and one note saying which text applies.
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("info");
  return {
    title: t.legalPages.legalTitle,
    description: t.legalPages.legalDescription,
    alternates: { canonical: "/legal" },
    // The card describes the English text at the English address, whatever the request's language.
    openGraph: pageCard("en", "/legal", en.legalPages.legalTitle, en.legalPages.legalDescription, false),
  };
}

export default async function LegalPage() {
  const { locale, t } = await getSectionDictionary("info");
  return (
    // The body is English on a Vietnamese page too, and says so to a screen reader.
    <main
      lang={locale === "vi" ? "en" : undefined}
      className="min-h-screen bg-background text-on-background"
    >
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-20 md:py-28">
        {locale === "vi" && (
          <p
            lang="vi"
            className="max-w-3xl mx-auto mb-10 rounded border border-outline-variant bg-surface-container-low px-5 py-4 text-center font-body-md text-body-md text-on-surface"
          >
            {t.legalPages.englishApplies}
          </p>
        )}
        <div className="text-center max-w-3xl mx-auto mb-20">
          <Badge variant="seal" className="mb-6 gap-1.5">
            <Scale className="w-3.5 h-3.5" aria-hidden="true" />
            Compliance &amp; Integrity
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            Legal
          </h1>
          <p className="font-headline-sm text-headline-sm text-secondary italic mb-6">
            Create with respect.
          </p>
          <p className="font-body-lg text-body-lg text-on-surface-variant">
            Thi Bút supports personal creativity while respecting intellectual property, trademarks, copyrights, cultural works, and artist rights.
          </p>
        </div>

        <div className="max-w-4xl mx-auto space-y-8 mb-20">
          <Card className="p-8 md:p-10">
            <h2 className="font-headline-sm text-headline-sm text-primary mb-4 flex items-center gap-3">
              <ShieldAlert className="w-6 h-6 text-secondary" aria-hidden="true" />
              User Responsibilities &amp; Uploaded Content
            </h2>
            <p className="font-body-md text-body-md text-on-surface-variant mb-4">
              Users are strictly responsible for having all necessary rights, licenses, permissions, or clearances for any images, text, brand logos, custom artwork, or other source materials they upload to the studio or ask Thi Bút to reproduce.
            </p>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Thi Bút maintains automated moderation pipelines and human auditing to verify that uploaded content does not infringe on third-party copyrights or trademark registrations.
            </p>
          </Card>

          <Card className="p-8 md:p-10">
            <h2 className="font-headline-sm text-headline-sm text-primary mb-4 flex items-center gap-3">
              <FileText className="w-6 h-6 text-secondary" aria-hidden="true" />
              Content Moderation &amp; Enforcement
            </h2>
            <p className="font-body-md text-body-md text-on-surface-variant mb-4">
              Thi Bút reserves the right to restrict, review, reject, or permanently remove any design, order, or user account that appears to violate applicable intellectual property laws, trademark rights, cultural sacredness policies, or our platform guidelines.
            </p>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Orders flagged for trademark infringement or prohibited content will be canceled and refunded in accordance with our fulfillment policies.
            </p>
          </Card>

          <Card className="p-8 md:p-10">
            <h2 className="font-headline-sm text-headline-sm text-primary mb-4 flex items-center gap-3">
              <Scale className="w-6 h-6 text-secondary" aria-hidden="true" />
              DMCA &amp; Rights Holder Inquiries
            </h2>
            <p className="font-body-md text-body-md text-on-surface-variant mb-4">
              If you are a copyright owner, artist, or trademark holder and believe that content hosted on or produced through Thi Bút infringes upon your rights, please submit a detailed takedown notification to our legal department.
            </p>
            <p className="font-label-caps text-label-caps text-secondary">
              Direct Inquiries: legal@thibut.com
            </p>
          </Card>
        </div>

        <div className="text-center pt-8 border-t border-surface-variant max-w-xl mx-auto">
          <p className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-4">
            Related Policies
          </p>
          <div className="flex justify-center gap-6 font-label-caps text-label-caps uppercase">
            <Link
              href="/terms"
              className="text-primary hover:text-secondary transition-colors motion-reduce:transition-none underline"
            >
              Terms of Service →
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
