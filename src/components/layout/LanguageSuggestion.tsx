"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { getDictionary } from "@/i18n/dictionaries";
import {
  LOCALE_COOKIE_MAX_AGE,
  SUGGEST_SEEN_COOKIE,
  switchHref,
} from "@/i18n/locale";
import { rememberLocale } from "./LanguageSwitch";

/**
 * One small line above the header, offered once to a visitor whose browser asks for
 * Vietnamese and who has not chosen a language. The server decides whether to draw it
 * (src/proxy.ts), so it is part of the first drawing and nothing moves when the page loads.
 * Showing it sets a marker, so later pages do not offer it again.
 */
export function LanguageSuggestion() {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${SUGGEST_SEEN_COOKIE}=1; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  }, []);
  if (!open) return null;

  const t = getDictionary("vi").language;
  // Not on admin or the private order link (one address only), and never on a Vietnamese page.
  const target = switchHref(pathname);
  if (!target || target.locale !== "vi") return null;
  return (
    <aside
      lang="vi"
      aria-label={t.regionLabel}
      className="bg-surface-container-low border-b border-surface-variant"
    >
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop flex items-center justify-between gap-3">
        <a
          href={target.href}
          hrefLang="vi"
          onClick={() => rememberLocale("vi")}
          className="inline-flex items-center min-h-11 font-body-md text-sm text-primary underline underline-offset-4 hover:text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary rounded"
        >
          {t.switchLabel}
        </a>
        <button
          type="button"
          aria-label={t.dismiss}
          onClick={() => {
            rememberLocale("en");
            setOpen(false);
            // The button is about to go: hand the keyboard to the first link of the header.
            document.querySelector<HTMLElement>("header a")?.focus();
          }}
          className="inline-flex items-center justify-center min-h-11 min-w-11 rounded text-on-surface-variant hover:text-primary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
