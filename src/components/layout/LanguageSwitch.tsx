"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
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

/** Remembers the visitor's language on this device for a year. Holds "en" or "vi" only. */
export function rememberLocale(locale: Locale) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
}

/**
 * The globe: a plain link to the same page in the other language, named in that language.
 * It is an <a>, not a router link: the header and <html lang> are drawn once per page load,
 * so changing language must load the page afresh. Works without JavaScript.
 *
 * The safe part of the query string is carried over (`safeQuery` drops anything that looks
 * like a secret), so a link such as /custom/request?design=… keeps its design in the other
 * language. The query is read with useSearchParams, which the server knows when it draws a
 * page for a request and which follows in-page navigation; a page drawn ahead of time shows
 * the plain link until the browser fills the query in (the Suspense fallback).
 */
export function LanguageSwitch({ className = "" }: { className?: string }) {
  return (
    <Suspense fallback={<SwitchLink className={className} search="" />}>
      <SwitchLinkWithQuery className={className} />
    </Suspense>
  );
}

function SwitchLinkWithQuery({ className }: { className: string }) {
  const query = useSearchParams()?.toString() ?? "";
  return <SwitchLink className={className} search={query ? `?${query}` : ""} />;
}

function SwitchLink({ className, search }: { className: string; search: string }) {
  const pathname = usePathname() ?? "/";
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
