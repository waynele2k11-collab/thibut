/**
 * The two languages of the shop and every rule about addresses. Pure: no React, no Next.
 *
 * English pages keep their address (/personal). Vietnamese pages are the same address with
 * /vi in front (/vi/personal). src/proxy.ts shows the English route for a /vi address and
 * marks the request with LOCALE_HEADER; pages read it through src/i18n/server.ts.
 *
 * Plan: docs/LANGUAGE_VERSIONS_PLAN.md.
 */

import { ADMIN_BASE_PATH } from "@/lib/admin-path";

export const LOCALES = ["en", "vi"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

/** Request header set by the proxy on every request it handles. Never trusted from a client. */
export const LOCALE_HEADER = "x-thibut-locale";
/** Request header set by the proxy when the one-time "view in Vietnamese" line should show. */
export const SUGGEST_HEADER = "x-thibut-suggest-vi";
/** The visitor's remembered choice. Holds "en" or "vi" and nothing else. */
export const LOCALE_COOKIE = "thibut_locale";
/** Set once the suggestion line has been shown, so it is offered one time only. */
export const SUGGEST_SEEN_COOKIE = "thibut_locale_hint";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The name of each language, written in that language. */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", vi: "Tiếng Việt" };

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "vi";
}

export function otherLocale(locale: Locale): Locale {
  return locale === "vi" ? "en" : "vi";
}

/**
 * Areas that exist once, never under /vi: admin, API routes, framework files, stored
 * pictures and the private order link with its files.
 */
const ADMIN_ROOT = `/${ADMIN_BASE_PATH.split("/")[1]}`;
const UNPREFIXED_AREAS = [ADMIN_ROOT, "/api", "/_next", "/catalog-image", "/artist-picture", "/r"] as const;

function inArea(path: string, area: string): boolean {
  return path === area || path.startsWith(`${area}/`);
}

/** True for a path that must never carry a language prefix. */
export function isUnprefixedArea(path: string): boolean {
  return UNPREFIXED_AREAS.some((area) => inArea(path, area));
}

/** Splits a pathname into its language and the English address. "/vi/personal" -> vi, "/personal". */
export function stripLocale(pathname: string): { locale: Locale; path: string } {
  if (pathname === "/vi") return { locale: "vi", path: "/" };
  if (pathname.startsWith("/vi/")) return { locale: "vi", path: pathname.slice(3) || "/" };
  return { locale: "en", path: pathname || "/" };
}

/**
 * The address of an internal link in the given language. Anything that is not a plain
 * internal path (another site, mailto:, #anchor, a relative path) is returned unchanged, and
 * so is a path in an area that has no Vietnamese address.
 */
export function localePath(locale: Locale, href: string): string {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const cut = href.search(/[?#]/);
  const pathname = cut === -1 ? href : href.slice(0, cut);
  const rest = cut === -1 ? "" : href.slice(cut);
  const { path } = stripLocale(pathname);
  if (locale === "en" || isUnprefixedArea(path)) return `${path}${rest}`;
  return `${path === "/" ? "/vi" : `/vi${path}`}${rest}`;
}

/**
 * What a fully translated page tells search engines: its own address in its own language as
 * the canonical one, and its twin in the other language. `path` is the English address.
 * Used only by pages whose every sentence exists in both languages.
 */
export function pageAlternates(
  locale: Locale,
  path: string
): { canonical: string; languages: { en: string; vi: string; "x-default": string } } {
  const english = localePath("en", path);
  return {
    canonical: localePath(locale, path),
    languages: { en: english, vi: localePath("vi", path), "x-default": english },
  };
}

/**
 * The shared-link card (Open Graph) of one page: its own address, title and description, in
 * the language its text is written in. `twin` says the page exists in the other language
 * too. A page whose text is English under /vi (Terms, Legal) passes "en" and no twin, so the
 * card never claims Vietnamese content. A page's card replaces the site's default one whole.
 */
export function pageCard(
  locale: Locale,
  path: string,
  title: string,
  description?: string | null,
  twin = true
): {
  title: string;
  description?: string;
  url: string;
  siteName: string;
  locale: "vi_VN" | "en_US";
  alternateLocale?: "vi_VN" | "en_US";
  type: "website";
} {
  return {
    title,
    ...(description ? { description } : {}),
    url: localePath(locale, path),
    siteName: "Thi Bút",
    locale: locale === "vi" ? "vi_VN" : "en_US",
    ...(twin ? { alternateLocale: locale === "vi" ? ("en_US" as const) : ("vi_VN" as const) } : {}),
    type: "website",
  };
}

/** Query keys that may carry a secret; they are never copied onto the other language's link. */
const PRIVATE_QUERY_KEY = /token|session|secret|password|signature|apikey|(^|[_-])(key|code|sig|auth)([_-]|$)/i;
const MAX_QUERY_LENGTH = 512;

/** The part of a query string that is safe to carry to the same page in the other language. */
export function safeQuery(search: string): string {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  if (!raw || raw.length > MAX_QUERY_LENGTH) return "";
  const kept = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(raw)) {
    if (!PRIVATE_QUERY_KEY.test(key)) kept.append(key, value);
  }
  const text = kept.toString();
  return text ? `?${text}` : "";
}

/**
 * The same page in the other language, from the address the visitor is on. Null in an area
 * that has one address only (admin, the private order link): there is nothing to switch to.
 *
 * `drawn` is the language the page was drawn in, when the caller knows it. It normally equals
 * the address's language. It can differ after a form sent from a Vietnamese page lands on an
 * English address without a full page load (the header is still Vietnamese): the switch then
 * offers the other language than the one on screen, so the header and the globe always agree.
 */
export function switchHref(
  pathname: string,
  search = "",
  drawn?: Locale
): { locale: Locale; href: string } | null {
  const current = stripLocale(pathname);
  if (isUnprefixedArea(current.path)) return null;
  const target = otherLocale(drawn ?? current.locale);
  return { locale: target, href: `${localePath(target, current.path)}${safeQuery(search)}` };
}

/**
 * True when the browser's Accept-Language header puts Vietnamese ahead of English (or names
 * Vietnamese and not English). Malformed input is treated as "no preference".
 */
export function prefersVietnamese(acceptLanguage: string | null | undefined): boolean {
  if (!acceptLanguage || acceptLanguage.length > 400) return false;
  let vi = -1;
  let en = -1;
  for (const part of acceptLanguage.split(",")) {
    const [tag = "", ...params] = part.trim().toLowerCase().split(";");
    const base = tag.trim().split("-")[0];
    let q = 1;
    for (const param of params) {
      const match = /^\s*q\s*=(.*)$/.exec(param);
      // A weight that is not a number counts as "not wanted".
      if (match) q = /^\s*[0-9]+(\.[0-9]+)?\s*$/.test(match[1] ?? "") ? Number(match[1]) : 0;
    }
    if (!Number.isFinite(q) || q <= 0) continue;
    if (base === "vi") vi = Math.max(vi, q);
    if (base === "en") en = Math.max(en, q);
  }
  return vi > 0 && vi > en;
}

export type ProxyDecision =
  /** An English address, or an area without languages: pass on, marked English. */
  | { kind: "pass"; locale: "en"; path: string }
  /** A Vietnamese address: show the English route, marked Vietnamese. */
  | { kind: "rewrite"; locale: "vi"; path: string }
  /** /vi in front of the private order link: send to the one real address. */
  | { kind: "redirect"; path: string }
  /** /vi in front of admin, API, framework files or stored pictures: there is no such page. */
  | { kind: "notFound" };

/** File endings the proxy's first matcher rule leaves out; none is a Vietnamese page. */
const FILE_ENDING = /\.(?:svg|png|jpg|jpeg|gif|webp|ico|ttf|otf|woff|woff2|txt|xml|json|js|css|map)$/i;

/**
 * What the proxy does with a request path (as written in the request: still percent-encoded).
 *
 * A Vietnamese address is plain: lower-case letters, digits, "-" and "/" are all any customer
 * route uses (slugs are [a-z0-9-]). So under /vi anything written with a percent sign or a
 * backslash is refused outright, never decoded and compared: "/vi/%61dm/admin" must not be
 * rewritten to a path a router could later read as the admin area. The area test also ignores
 * letter case.
 */
export function decideProxy(pathname: string): ProxyDecision {
  const { locale, path } = stripLocale(pathname);
  if (locale === "en") return { kind: "pass", locale: "en", path };
  if (path.includes("%") || path.includes("\\")) return { kind: "notFound" };
  const lower = path.toLowerCase();
  // Admin, API, framework files, stored pictures; "/vi/vi/..." is not an address either.
  if (isUnprefixedArea(lower) && !inArea(lower, "/r")) return { kind: "notFound" };
  if (lower === "/vi" || lower.startsWith("/vi/")) return { kind: "notFound" };
  // The private order link has one address. "/R/..." is not it, and not a page.
  if (inArea(path, "/r")) return { kind: "redirect", path };
  if (inArea(lower, "/r")) return { kind: "notFound" };
  // Files and the robots / sitemap / icon routes exist once, at the root.
  if (FILE_ENDING.test(lower)) return { kind: "notFound" };
  return { kind: "rewrite", locale: "vi", path };
}

/** The customer's private order page itself: "/r/<one segment>". Its files are not pages. */
export function isPrivatePagePath(path: string): boolean {
  return /^\/r\/[^/]+\/?$/.test(path);
}

/**
 * The language the private order page is drawn in. It has one address and no /vi form, so
 * the language travels in the address as `?lang=vi` (the page itself adds it for a request
 * that was sent in Vietnamese: src/app/r/[token]/page.tsx). Only that exact value, only on
 * the page itself, and only while its section is released; anything else is English. The
 * value chooses wording and nothing more: it grants nothing and it is not stored.
 */
export function privatePageLocale(path: string, lang: string | null | undefined, released: boolean): Locale {
  return released && lang === "vi" && isPrivatePagePath(path) ? "vi" : "en";
}

/**
 * The language the proxy marks a request with, from what `decideProxy` answered. An English
 * address is English, except the private order page read with "?lang=vi" once its section
 * is released. `released` is a value so the released path can be tested while it is held.
 */
export function markedLocale(
  decision: Extract<ProxyDecision, { locale: Locale }>,
  lang: string | null | undefined,
  released: boolean
): Locale {
  return decision.kind === "pass" ? privatePageLocale(decision.path, lang, released) : decision.locale;
}

/** Whether the one-time suggestion line is offered on this request. */
export function shouldSuggestVietnamese(input: {
  locale: Locale;
  path: string;
  acceptLanguage: string | null | undefined;
  choiceCookie: string | null | undefined;
  seenCookie: string | null | undefined;
}): boolean {
  if (input.locale !== "en") return false;
  if (isUnprefixedArea(input.path)) return false;
  if (input.choiceCookie || input.seenCookie) return false;
  return prefersVietnamese(input.acceptLanguage);
}
