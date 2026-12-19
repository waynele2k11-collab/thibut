import Link from "@/i18n/Link";
import { ScrollText, Search } from "lucide-react";
import { CartBadge } from "./CartBadge";
import { HeaderNavClient, type NavLinkItem } from "./HeaderNavClient";
import { LanguageSwitch } from "./LanguageSwitch";
import { ARTISTS_PATH, SHOP_PATH } from "@/lib/shop-paths";
import { anyArtistVisible } from "@/lib/artists/artistStore";
import { getLocaleDictionary } from "@/i18n/server";
import { Logo } from "@/components/layout/Logo";

export async function Header() {
  const [{ t }, showArtists] = await Promise.all([getLocaleDictionary(), anyArtistVisible()]);
  // Founder's decision, 19 December 2026 (docs/PHASE2_PLAN.md): the menu has three links (the
  // shop, the artists, how an order works). The collections are reached from the shop page
  // and the home page; the partners page and the verses are in the footer. Artists is offered only
  // while at least one artist is shown (asked once a minute; any failure means "not offered").
  const navLinks: readonly NavLinkItem[] = [
    { href: SHOP_PATH, label: t.header.shop },
    ...(showArtists ? [{ href: ARTISTS_PATH, label: t.header.artists }] : []),
    { href: "/how-it-works", label: t.header.howItWorks },
  ];
  const browseHref = SHOP_PATH;
  return (
    <header className="bg-background top-0 border-b border-surface-variant sticky z-50">
      <div className="flex justify-between items-center gap-6 w-full px-margin-mobile md:px-margin-desktop py-3 md:py-4 max-w-container-max mx-auto">
        <Link
          href="/"
          className="inline-flex text-primary shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary rounded"
        >
          <Logo />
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
