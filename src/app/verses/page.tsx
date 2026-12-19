import { VERSES_PATH } from "@/lib/shop-paths";
import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { LIBRARY_VERSES } from "@/lib/custom-orders/verses";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("shopping");
  return {
    title: t.pageMeta.verseTitle,
    description: t.pageMeta.verseDescription,
    alternates: sectionAlternates("shopping", requestLocale, VERSES_PATH),
    openGraph: sectionCard("shopping", requestLocale, VERSES_PATH, t.pageMeta.verseTitle, t.pageMeta.verseDescription),
  };
}

// The verses live in one shared list so the custom order form offers the same ones.
const VERSES = LIBRARY_VERSES;

export default async function VerseLibraryPage() {
  const { t } = await getSectionDictionary("shopping");
  const v = t.verse;
  const occasions: Readonly<Record<string, string>> = v.occasions;
  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-28">
        <header className="text-center max-w-3xl mx-auto mb-14 md:mb-20">
          <Badge variant="seal" className="mb-6">
            {v.badge}
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {v.title}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">
            {v.lead}
          </p>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter max-w-5xl mx-auto mb-16 md:mb-20">
          {VERSES.map((verse) => (
            <Card key={verse.id} className="p-6 md:p-8">
              <h2 className="font-label-caps text-label-caps uppercase text-secondary mb-4">
                {occasions[verse.id] ?? verse.occasion}
              </h2>
              <p
                lang="vi"
                className="font-headline-sm text-headline-sm text-primary mb-4"
              >
                {verse.vi.map((line) => (
                  <span key={line} className="block">
                    {line}
                  </span>
                ))}
              </p>
              {/* The Vietnamese line leads in both languages; the English wording follows. */}
              <p
                lang="en"
                className="font-body-md text-body-md text-on-surface-variant border-t border-surface-variant pt-4"
              >
                {verse.en}
              </p>
            </Card>
          ))}
        </div>

        <section className="text-center pt-10 border-t border-surface-variant max-w-xl mx-auto">
          <h2 className="font-headline-sm text-headline-sm text-primary mb-4">
            {v.ctaTitle}
          </h2>
          <p className="font-body-md text-body-md text-on-surface-variant mb-8">
            {v.ctaBody}
          </p>
          <Link
            href="/custom"
            className="inline-flex items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            {t.collection.startCustom}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </section>
      </div>
    </main>
  );
}
