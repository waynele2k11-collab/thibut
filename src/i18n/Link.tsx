"use client";

import NextLink from "next/link";
import type { ComponentProps } from "react";
import { useLocale } from "./LocaleProvider";
import { localePath } from "./locale";

/**
 * next/link that keeps the visitor in their language: on a Vietnamese page "/cart" becomes
 * "/vi/cart". Other sites, mailto:, anchors and areas without a Vietnamese address (admin,
 * API, the private order link) are left as written. Customer pages import this in place of
 * next/link; the language switch itself is a plain <a>, because changing language needs a
 * full page load (the header and <html lang> are drawn once per load).
 */
export default function Link({ href, ...rest }: ComponentProps<typeof NextLink>) {
  const locale = useLocale();
  return <NextLink href={typeof href === "string" ? localePath(locale, href) : href} {...rest} />;
}
