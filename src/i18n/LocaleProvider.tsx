"use client";

import { createContext, useContext } from "react";
import { getDictionary, type Dictionary } from "./dictionaries";
import { DEFAULT_LOCALE, localePath, type Locale } from "./locale";

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

/** Set once in the root layout from the request's language. */
export function LocaleProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

/** The page's language. English outside the provider (the global error page). */
export function useLocale(): Locale {
  return useContext(LocaleContext);
}

export function useDictionary(): Dictionary {
  return getDictionary(useLocale());
}

/** Turns an internal address into the page's language: useLocalePath()("/cart"). */
export function useLocalePath(): (href: string) => string {
  const locale = useLocale();
  return (href) => localePath(locale, href);
}
