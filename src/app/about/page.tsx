import { SHOP_PATH } from "@/lib/shop-paths";
import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { ArrowRight, Check } from "lucide-react";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { fillRich } from "@/i18n/rich";
import { getSectionDictionary } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("info");
  return {
    title: t.about.metaTitle,
    description: t.about.metaDescription,
    alternates: sectionAlternates("info", requestLocale, "/about"),
    openGraph: sectionCard("info", requestLocale, "/about", t.about.metaTitle, t.about.metaDescription),
  };
}

export default async function AboutPage() {
  const { t } = await getSectionDictionary("info");
  const a = t.about;
  // The name is Vietnamese in an English sentence too; a screen reader is told so.
  const brandName = <span lang="vi">Thi Bút</span>;
  return (
    <main className="min-h-screen bg-background text-on-background selection:bg-secondary/20">
      <section className="pt-24 pb-20 px-margin-mobile md:px-margin-desktop text-center">
        <p className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-6">
          {a.eyebrow}
        </p>
        <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-on-background max-w-4xl mx-auto mb-8">
          {a.headingLine1} <br className="hidden md:block" />
          {a.headingLine2}
        </h1>
        <p className="font-body-lg text-body-lg text-on-surface-variant max-w-2xl mx-auto">
          {a.lead}
        </p>
      </section>

      <section className="py-24 bg-surface-container-low border-y border-surface-variant px-margin-mobile md:px-margin-desktop">
        <div className="max-w-container-max mx-auto grid grid-cols-1 md:grid-cols-2 gap-16 items-center">
          <div>
            <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-6">
              {fillRich(a.nameQuestion, { name: brandName })}
            </h2>
            <div className="space-y-8">
              <div>
                <p className="font-headline-md text-headline-md text-primary mb-2">
                  <span lang="vi">Thi</span> / <span lang="zh">詩</span>
                </p>
                <p className="font-body-lg text-body-lg text-on-surface-variant">{a.thi}</p>
              </div>
              <div className="h-px w-16 bg-outline-variant" />
              <div>
                <p className="font-headline-md text-headline-md text-primary mb-2">
                  <span lang="vi">Bút</span> / <span lang="zh">筆</span>
                </p>
                <p className="font-body-lg text-body-lg text-on-surface-variant">{a.but}</p>
              </div>
            </div>
            <p className="font-body-lg text-body-lg mt-12 text-on-surface">
              {fillRich(a.together, { name: brandName })}
            </p>
          </div>
          <div className="bg-surface-container-lowest border border-surface-variant rounded-lg flex items-center justify-center p-12">
            <div className="text-center">
              <span className="font-label-caps text-label-caps text-secondary uppercase tracking-[0.2em]">
                {a.wordsBecomeArt}
              </span>
              <p className="font-body-lg text-body-lg mt-6 max-w-sm text-on-surface-variant">
                {a.wordsBody}
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="py-24 px-margin-mobile md:px-margin-desktop">
        <div className="max-w-container-max mx-auto">
          <h2 className="font-label-caps text-label-caps uppercase text-center text-on-surface-variant mb-16">
            {a.howTitle}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-12">
            {a.steps.map((item, index) => (
              <div key={item.title} className="flex flex-col">
                <span className="font-headline-sm text-headline-sm text-secondary mb-4">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <h3 className="font-headline-sm text-headline-sm text-primary mb-3">
                  {item.title}
                </h3>
                <p className="font-body-md text-body-md text-on-surface-variant">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-24 bg-tertiary-container text-on-tertiary px-margin-mobile md:px-margin-desktop">
        <div className="max-w-container-max mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <h2 className="font-headline-md text-headline-md mb-6">{a.principleTitle}</h2>
            <p className="font-body-lg text-body-lg text-on-tertiary/85 mb-6">{a.principleLead}</p>
            <p className="font-body-md text-body-md text-on-tertiary-container mb-6">
              {a.principleBody}
            </p>
          </div>

          <div className="bg-on-tertiary/5 rounded-lg p-8 md:p-10 border border-on-tertiary/15">
            <h3 className="font-label-caps text-label-caps text-on-tertiary-container uppercase mb-8">
              {a.checksTitle}
            </h3>
            <ul className="space-y-5">
              {a.checks.map((check) => (
                <li key={check} className="flex items-start gap-3 font-headline-sm text-headline-sm">
                  <Check className="w-5 h-5 shrink-0 mt-1.5" aria-hidden="true" />
                  {check}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="py-24 bg-surface-container-low px-margin-mobile md:px-margin-desktop text-center border-t border-surface-variant">
        <h2 className="font-headline-md text-headline-md text-primary mb-10">{a.closing}</h2>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-6">
          <Link
            href="/custom"
            className="inline-flex items-center justify-center bg-primary text-on-primary px-8 py-4 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none"
          >
            {a.startCustom} <ArrowRight className="w-4 h-4 ml-2" aria-hidden="true" />
          </Link>
          <Link
            href={SHOP_PATH}
            className="inline-flex items-center justify-center text-on-surface font-label-caps text-label-caps uppercase hover:text-secondary transition-colors motion-reduce:transition-none"
          >
            {a.browse} <ArrowRight className="w-4 h-4 ml-2" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </main>
  );
}
