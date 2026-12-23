// The frame of every signed-in studio page: who is signed in, the studio's sections and
// "Sign out". Drawn on the server. It is not a security boundary: each page calls
// requireArtist() itself before it reads anything.
import Link from "@/i18n/Link";
import { fill, type Dictionary } from "@/i18n/dictionaries";
import { STUDIO_ACCOUNT_PATH, STUDIO_PATH, STUDIO_PROFILE_PATH, STUDIO_WORKS_PATH } from "@/lib/artists/studio";
import { signOutStudioAction } from "@/app/studio/actions";

const TAB =
  "inline-flex items-center min-h-11 px-4 rounded border border-outline-variant font-label-caps text-label-caps uppercase text-on-surface hover:bg-surface-container-high transition-colors motion-reduce:transition-none";

export type StudioSection = "overview" | "profile" | "works" | "account";

export function StudioFrame({
  t,
  name,
  current,
  children,
}: {
  t: Dictionary["studio"];
  /** The artist's own name, as they are greeted. */
  name: string;
  current: StudioSection;
  children: React.ReactNode;
}) {
  // Only sections that exist. Earnings and payouts are added when they are built.
  const sections: Array<{ key: StudioSection; href: string; label: string }> = [
    { key: "overview", href: STUDIO_PATH, label: t.navOverview },
    { key: "profile", href: STUDIO_PROFILE_PATH, label: t.navProfile },
    { key: "works", href: STUDIO_WORKS_PATH, label: t.navWorks },
    { key: "account", href: STUDIO_ACCOUNT_PATH, label: t.navAccount },
  ];
  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-4xl mx-auto px-margin-mobile md:px-margin-desktop py-10 md:py-14 space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-label-caps text-label-caps uppercase text-secondary">{t.signInTitle}</p>
            <p className="font-body-md text-body-md text-on-surface-variant">{fill(t.signedInAs, { name })}</p>
          </div>
          <form action={signOutStudioAction}>
            <button type="submit" className={`${TAB} cursor-pointer`}>
              {t.signOut}
            </button>
          </form>
        </header>
        <nav aria-label={t.navLabel} className="flex flex-wrap gap-2">
          {sections.map((section) => (
            <Link
              key={section.key}
              href={section.href}
              aria-current={section.key === current ? "page" : undefined}
              className={`${TAB} ${section.key === current ? "bg-primary text-on-primary! border-primary hover:bg-primary" : ""}`}
            >
              {section.label}
            </Link>
          ))}
        </nav>
        {children}
      </div>
    </main>
  );
}
