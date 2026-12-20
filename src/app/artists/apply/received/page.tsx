import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { ArrowRight } from "lucide-react";
import { getSectionDictionary } from "@/i18n/server";
import { ARTISTS_PATH } from "@/lib/shop-paths";

/**
 * Where an artist lands after sending the application form. It says the same thing to
 * everyone and reads nothing: it cannot tell whether an application was stored, so it gives
 * nothing away. Search engines are asked not to list it.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("shopping");
  return { title: t.artistApply.receivedMetaTitle, robots: { index: false, follow: false } };
}

export default async function ArtistApplicationReceivedPage() {
  const { t } = await getSectionDictionary("shopping");
  const a = t.artistApply;
  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-2xl mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-24 text-center flex flex-col items-center gap-5">
        <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary">
          {a.receivedTitle}
        </h1>
        <p className="font-body-lg text-body-lg text-on-surface-variant">{a.receivedBody}</p>
        <p className="font-body-md text-body-md text-on-surface-variant">{a.notAccount}</p>
        <Link
          href={ARTISTS_PATH}
          className="inline-flex items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-8 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none"
        >
          {a.backToArtists}
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>
    </main>
  );
}
