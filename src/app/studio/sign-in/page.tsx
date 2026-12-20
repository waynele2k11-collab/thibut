import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "@/i18n/Link";
import StudioSignInForm from "@/components/artists/studio/StudioSignInForm";
import { localePath } from "@/i18n/locale";
import { getSectionDictionary } from "@/i18n/server";
import { STUDIO_PATH, isStudioConfigured } from "@/lib/artists/studio";
import { getArtistIdentity } from "@/lib/artists/studioSession";
import { studioTablesState } from "@/lib/artists/studioStore";
import { ARTISTS_APPLY_PATH } from "@/lib/shop-paths";
import { requestStudioCodeAction, verifyStudioCodeAction } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("shopping");
  return { title: t.studio.signInMetaTitle, robots: { index: false, follow: false } };
}

/**
 * The studio's sign-in page: an invited artist types their address, receives a one-time
 * code, types it. There is no sign-up here and nothing on this page says whether an address
 * has studio access. When the studio's secret or its tables are missing, the page says the
 * studio is not open and shows no form.
 */
export default async function StudioSignInPage() {
  const { requestLocale, t } = await getSectionDictionary("shopping");
  const s = t.studio;
  const identity = isStudioConfigured() ? await getArtistIdentity() : ({ status: "closed" } as const);
  if (identity.status === "signed-in") redirect(localePath(requestLocale, STUDIO_PATH));
  // Closed too while the studio's tables are not there: no form that could never work.
  const open = identity.status !== "closed" && (await studioTablesState()) !== "missing";

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-xl mx-auto px-margin-mobile md:px-margin-desktop py-10 md:py-16 space-y-8">
        <header className="text-center space-y-4">
          <p className="font-label-caps text-label-caps uppercase text-secondary">{s.signInEyebrow}</p>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary">{s.signInTitle}</h1>
          {open && <p className="font-body-lg text-body-lg text-on-surface-variant">{s.signInLead}</p>}
        </header>
        {open ? (
          <StudioSignInForm requestCode={requestStudioCodeAction} verifyCode={verifyStudioCodeAction} t={s} />
        ) : (
          <p role="status" className="rounded-lg border border-surface-variant bg-surface-container-lowest p-8 text-center font-body-lg text-body-lg text-on-surface-variant">
            {s.closed}
          </p>
        )}
        <p className="text-center">
          <Link href={ARTISTS_APPLY_PATH} className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline">
            {s.notInvited}
          </Link>
        </p>
      </div>
    </main>
  );
}
