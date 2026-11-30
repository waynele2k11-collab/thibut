"use client";

import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Globe } from "lucide-react";
import { getDictionary } from "@/i18n/dictionaries";
import { useLocale } from "@/i18n/LocaleProvider";
import {
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_NAMES,
  switchHref,
  type Locale,
} from "@/i18n/locale";

const subscribeToNothing = () => () => {};

/** Remembers the visitor's language on this device for a year. Holds "en" or "vi" only. */
export function rememberLocale(locale: Locale) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
}

/**
 * The globe: a plain link to the same page in the other language, named in that language.
 * It is an <a>, not a router link: the header and <html lang> are drawn once per page load,
 * so changing language must load the page afresh. Works without JavaScript; with it, the
 * choice is remembered and the safe part of the query string is carried over.
 */
export function LanguageSwitch({ className = "" }: { className?: string }) {
  const pathname = usePathname() ?? "/";
  // The query string is known only in the browser; the server's drawing has none.
  const search = useSyncExternalStore(
    subscribeToNothing,
    () => window.location.search,
    () => ""
  );

  // The language on screen (see switchHref: it can differ from the address after a form).
  const target = switchHref(pathname, search, useLocale());
  // Admin and the private order link have one address: no switch there.
  if (!target) return null;
  const label = getDictionary(target.locale).language.switchLabel;
  return (
    <a
      href={target.href}
      hrefLang={target.locale}
      lang={target.locale}
      aria-label={label}
      onClick={() => rememberLocale(target.locale)}
      className={`inline-flex items-center gap-2 min-h-11 min-w-11 px-2 rounded font-label-caps text-label-caps uppercase text-primary hover:text-secondary transition-colors duration-300 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${className}`}
    >
      <Globe className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span>{LOCALE_NAMES[target.locale]}</span>
    </a>
  );
}
