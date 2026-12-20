import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { ArrowLeft } from "lucide-react";
import ArtistApplicationForm from "@/components/artists/ArtistApplicationForm";
import { Badge } from "@/components/ui/badge";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { applicationConsentVersion } from "@/lib/artists/applicationConsent";
import { artListName, type ArtLists } from "@/lib/artists/artLists";
import { applicationsAccepted } from "@/lib/artists/applicationSwitchRuntime";
import { loadArtListsStrict } from "@/lib/artists/artListStore";
import { issueUploadSession, uploadFileDeps } from "@/lib/custom-orders/runtime";
import { uploadsAvailable } from "@/lib/custom-orders/upload-file";
import { ARTISTS_APPLY_PATH, ARTISTS_PATH } from "@/lib/shop-paths";
import { submitArtistApplicationAction } from "./actions";

/**
 * "Apply as an artist" (stage A1 of the artist area, docs/PHASE2_PLAN.md): the public form a
 * Vietnamese artist fills in to ask to sell reproductions of their hand-drawn work. It is an
 * application, not an account: stored privately, read by the administrator, answered by
 * email. Nothing here promises a sale.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("shopping");
  const a = t.artistApply;
  return {
    title: a.metaTitle,
    description: a.metaDescription,
    alternates: sectionAlternates("shopping", requestLocale, ARTISTS_APPLY_PATH),
    openGraph: sectionCard("shopping", requestLocale, ARTISTS_APPLY_PATH, a.metaTitle, a.metaDescription),
  };
}

export default async function ArtistApplyPage() {
  const { locale, t } = await getSectionDictionary("shopping");
  const a = t.artistApply;
  // The styles and specialties the form offers: the visible values in admin right now. When
  // they are not there (migration 0023) or cannot be read, applications are not open.
  let lists: ArtLists | null = null;
  try {
    lists = await loadArtListsStrict();
  } catch {
    lists = null;
  }
  // And the administrator's switch (Admin, Artists, Applications): off means not open. The
  // action asks the same again when the form is sent.
  const open = lists !== null && lists.styles.length > 0 && (await applicationsAccepted());

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-3xl mx-auto px-margin-mobile md:px-margin-desktop py-10 md:py-16">
        <Link
          href={ARTISTS_PATH}
          className="inline-flex items-center gap-2 min-h-11 font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-primary transition-colors motion-reduce:transition-none"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          {t.artists.allArtists}
        </Link>
        <header className="text-center mt-4 mb-10">
          <Badge variant="seal" className="mb-6">
            {a.eyebrow}
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {a.title}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">{a.lead}</p>
          <p className="font-body-md text-body-md text-on-surface-variant mt-4">{a.notAccount}</p>
        </header>

        {open && lists ? (
          <ArtistApplicationForm
            action={submitArtistApplicationAction}
            t={a}
            honeypotLabel={t.requestForm.honeypot}
            styles={lists.styles.map((value) => ({ id: value.id, name: artListName(locale, value) }))}
            specialties={lists.specialties.map((value) => ({ id: value.id, name: artListName(locale, value) }))}
            uploadsAvailable={uploadsAvailable(uploadFileDeps())}
            uploadSession={issueUploadSession("application")}
            // What this page shows and the applicant ticks: sent back with the form.
            shownWording={{ locale, version: applicationConsentVersion(locale) }}
          />
        ) : (
          <p role="status" className="rounded-lg border border-surface-variant bg-surface-container-lowest p-8 text-center font-body-lg text-body-lg text-on-surface-variant">
            {a.closed}
          </p>
        )}
      </div>
    </main>
  );
}
