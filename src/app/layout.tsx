import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import "./globals.css";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { ConditionalFooter } from "@/components/layout/ConditionalFooter";
import { AntiScrapeProtection } from "@/components/security/AntiScrapeProtection";
import { LanguageSuggestion } from "@/components/layout/LanguageSuggestion";
import { en } from "@/i18n/en";
import { LocaleProvider } from "@/i18n/LocaleProvider";
import { getLocale, getSectionDictionary, suggestVietnamese } from "@/i18n/server";
import {
  fontInter,
  fontPlayfair,
  fontNotoSansJp,
  fontNotoSerifJp,
} from "@/fonts/index";

/**
 * What a page says about itself when it sets nothing of its own: the site's title pattern,
 * description and shared-link card, in the request's language. No default canonical: a page
 * without one of its own must not claim to be the home page.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("info");
  return {
    title: {
      template: "%s | Thi Bút",
      default: t.site.titleDefault,
    },
    description: t.site.description,
    metadataBase: new URL("https://thibut.com"),
    // The card of a page that sets none of its own: no address (so it never claims to be
    // the home page) and English, because such a page's text is English in both languages.
    // Every translated page sets its own card (pageCard in src/i18n/locale.ts).
    openGraph: {
      title: en.site.titleDefault,
      description: en.site.cardDescription,
      siteName: "Thi Bút",
      locale: "en_US",
      type: "website",
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await connection();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // English or Vietnamese, as marked by src/proxy.ts for a /vi address.
  const locale = await getLocale();
  const suggest = await suggestVietnamese();
  const { t: siteWords } = await getSectionDictionary("info");

  return (
    <html
      lang={locale}
      className={`${fontInter.variable} ${fontPlayfair.variable} ${fontNotoSansJp.variable} ${fontNotoSerifJp.variable} h-full antialiased`}
    >
      <head>
        <script
          nonce={nonce}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "Organization",
                  "@id": "https://thibut.com/#organization",
                  name: "Thi Bút",
                  url: "https://thibut.com",
                  logo: "https://thibut.com/thibut-logo.png",
                  description: siteWords.site.organization,
                },
                {
                  "@type": "WebSite",
                  "@id": "https://thibut.com/#website",
                  url: "https://thibut.com",
                  name: "Thi Bút",
                  publisher: {
                    "@id": "https://thibut.com/#organization",
                  },
                },
              ],
            }),
          }}
        />
      </head>
      <body className="min-h-full flex flex-col selection:bg-secondary/30">
        <AntiScrapeProtection />
        <LocaleProvider locale={locale}>
          {suggest && <LanguageSuggestion />}
          <Header />
          <div className="flex-1 flex flex-col">{children}</div>
          <ConditionalFooter>
            <Footer />
          </ConditionalFooter>
        </LocaleProvider>
      </body>
    </html>
  );
}
