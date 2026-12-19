import Link from "@/i18n/Link";
import { fill } from "@/i18n/dictionaries";
import { sectionLocale } from "@/i18n/release";
import { getLocaleDictionary } from "@/i18n/server";
import { inLocale, loadCategoryTree } from "@/lib/catalog/categoryTreeLoader";
import { Logo } from "@/components/layout/Logo";
import { ARTISTS_PATH, PARTNERS_PATH, SHOP_PATH, VERSES_PATH, divisionPath } from "@/lib/shop-paths";
import { anyArtistVisible } from "@/lib/artists/artistStore";

export async function Footer() {
  // Division links follow the Category table, like the header.
  const [englishTree, { locale, t }, showArtists] = await Promise.all([
    loadCategoryTree(),
    getLocaleDictionary(),
    anyArtistVisible(),
  ]);
  // Names of collections belong to the shopping section (src/i18n/release.ts).
  const tree = await inLocale(englishTree, sectionLocale("shopping", locale));
  const links = [
    { label: t.footer.shop, href: SHOP_PATH },
    ...tree.divisions.map((division) => ({ label: division.name, href: divisionPath(division.slug) })),
    // Offered only while at least one artist is shown, like the header's link.
    ...(showArtists ? [{ label: t.footer.artists, href: ARTISTS_PATH }] : []),
    { label: t.footer.customDesign, href: "/custom" },
    // Verses and Partners left the header on 19 December 2026 and are reached from here.
    { label: t.footer.verseLibrary, href: VERSES_PATH },
    { label: t.footer.howItWorks, href: "/how-it-works" },
    { label: t.footer.businessPartners, href: PARTNERS_PATH },
    { label: t.footer.legal, href: "/legal" },
    { label: t.footer.terms, href: "/terms" },
    { label: t.footer.support, href: "/support" },
  ];

  return (
    <footer className="bg-tertiary-container text-on-tertiary border-t border-outline/30 mt-auto">
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-16">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-8 pb-12 border-b border-outline/25">
          <div className="space-y-3 max-w-sm">
            <Link
              href="/"
              className="inline-flex text-on-tertiary hover:opacity-90 transition-opacity motion-reduce:transition-none"
            >
              <Logo size="small" />
            </Link>
            <p className="font-body-md text-body-md text-on-tertiary-container">
              {t.footer.tagline}
            </p>
          </div>

          <nav
            aria-label={t.footer.navLabel}
            className="flex flex-wrap gap-x-6 gap-y-3 font-label-caps text-label-caps uppercase text-on-tertiary-container"
          >
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="hover:text-on-tertiary transition-colors motion-reduce:transition-none relative after:content-[''] after:absolute after:bottom-[-4px] after:left-0 after:w-0 after:h-px after:bg-secondary hover:after:w-full after:transition-all motion-reduce:after:transition-none"
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row justify-between items-center gap-4 font-label-caps text-label-caps text-on-tertiary-container">
          <p>{fill(t.footer.rights, { year: new Date().getFullYear() })}</p>
          <p className="uppercase tracking-widest opacity-80">
            {t.footer.motto}
          </p>
        </div>
      </div>
    </footer>
  );
}
