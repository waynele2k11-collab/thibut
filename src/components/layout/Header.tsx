import Link from "@/i18n/Link";
import { ScrollText, Search } from "lucide-react";
import { CartBadge } from "./CartBadge";
import { HeaderNavClient, type NavLinkItem } from "./HeaderNavClient";
import { LanguageSwitch } from "./LanguageSwitch";
import { inLocale, loadCategoryTree } from "@/lib/catalog/categoryTreeLoader";
import { sectionLocale } from "@/i18n/release";
import { getLocaleDictionary } from "@/i18n/server";

export async function Header() {
  // The division links follow the Category table: names, order and hidden divisions are
  // managed in admin (Catalog, Categories).
  const [englishTree, { locale, t }] = await Promise.all([loadCategoryTree(), getLocaleDictionary()]);
  // Division names come from the Category table; on a Vietnamese page each shows its
  // Vietnamese name when it has one (src/lib/catalog/vietnameseText.ts).
  // Names of collections belong to the shopping section (src/i18n/release.ts).
  const tree = await inLocale(englishTree, sectionLocale("shopping", locale));
  const navLinks: readonly NavLinkItem[] = [
    ...tree.divisions.map((division) => ({ href: `/${division.slug}`, label: division.name })),
    { href: "/verse-library", label: t.header.verseLibrary },
    { href: "/how-it-works", label: t.header.howItWorks },
    { href: "/business-partners", label: t.header.businessPartners },
  ];
  const browseHref = tree.divisions[0] ? `/${tree.divisions[0].slug}` : "/";
  return (
    <header className="bg-background top-0 border-b border-surface-variant sticky z-50">
      <div className="flex justify-between items-center gap-6 w-full px-margin-mobile md:px-margin-desktop py-3 md:py-4 max-w-container-max mx-auto">
        <Link
          href="/"
          className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary rounded"
        >
          Thi Bút
        </Link>

        <HeaderNavClient
          links={navLinks}
          actions={
            <>
              <div className="hidden md:flex items-center space-x-4">
                <Link
                  href={browseHref}
                  aria-label={t.header.browseDesigns}
                  className="p-1.5 rounded text-primary hover:text-secondary transition-colors duration-300 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  <Search className="w-5 h-5" aria-hidden="true" />
                </Link>
                <Link
                  href="/orders"
                  aria-label={t.header.ordersAria}
                  title={t.header.orders}
                  className="p-1.5 rounded text-primary hover:text-secondary transition-colors duration-300 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  <ScrollText className="w-5 h-5" aria-hidden="true" />
                </Link>
                <CartBadge className="p-1.5" />
                <LanguageSwitch />
              </div>
              <CartBadge className="md:hidden p-2" />
            </>
          }
        />
      </div>
    </header>
  );
}
