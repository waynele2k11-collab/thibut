/**
 * English and Vietnamese versions, phase L1 (docs/LANGUAGE_VERSIONS_PLAN.md):
 * address rules, the proxy's decisions (including a forged language header), the two
 * dictionaries, and the wiring of the header, footer, home page and globe switch.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { fill, getDictionary } from "../src/i18n/dictionaries";
import { en } from "../src/i18n/en";
import { vi } from "../src/i18n/vi";
import {
  LOCALE_COOKIE,
  LOCALE_HEADER,
  LOCALE_NAMES,
  SUGGEST_HEADER,
  SUGGEST_SEEN_COOKIE,
  decideProxy,
  isUnprefixedArea,
  localePath,
  otherLocale,
  prefersVietnamese,
  safeQuery,
  shouldSuggestVietnamese,
  stripLocale,
  switchHref,
} from "../src/i18n/locale";
import { ADMIN_BASE_PATH } from "../src/lib/admin-path";
import nextConfig from "../next.config";
import { config as proxyConfig, proxy } from "../src/proxy";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");
const ORIGIN = "https://thibut.com";

function request(pathname: string, headers: Record<string, string> = {}) {
  return new NextRequest(`${ORIGIN}${pathname}`, { headers });
}
/** The value a page would read for a request header after the proxy. */
const seen = (response: Response, name: string) => response.headers.get(`x-middleware-request-${name}`);

test("addresses: /vi in front is Vietnamese; everything else is English", () => {
  assert.deepEqual(stripLocale("/"), { locale: "en", path: "/" });
  assert.deepEqual(stripLocale("/personal"), { locale: "en", path: "/personal" });
  assert.deepEqual(stripLocale("/vi"), { locale: "vi", path: "/" });
  assert.deepEqual(stripLocale("/vi/"), { locale: "vi", path: "/" });
  assert.deepEqual(stripLocale("/vi/personal/x"), { locale: "vi", path: "/personal/x" });
  // A word that only starts with "vi" is not the language prefix.
  assert.deepEqual(stripLocale("/video"), { locale: "en", path: "/video" });
  assert.deepEqual(stripLocale("/vietnam"), { locale: "en", path: "/vietnam" });
  assert.equal(otherLocale("en"), "vi");
  assert.equal(otherLocale("vi"), "en");
  assert.deepEqual(LOCALE_NAMES, { en: "English", vi: "Tiếng Việt" });
});

test("links: an internal link takes the page's language; nothing else is touched", () => {
  assert.equal(localePath("vi", "/"), "/vi");
  assert.equal(localePath("vi", "/cart"), "/vi/cart");
  assert.equal(localePath("vi", "/design/x?size=m#top"), "/vi/design/x?size=m#top");
  assert.equal(localePath("vi", "/?a=1"), "/vi?a=1");
  // Already Vietnamese: not prefixed twice. Back to English: the prefix comes off.
  assert.equal(localePath("vi", "/vi/cart"), "/vi/cart");
  assert.equal(localePath("en", "/vi/cart"), "/cart");
  assert.equal(localePath("en", "/vi"), "/");
  assert.equal(localePath("en", "/cart"), "/cart");
  for (const untouched of ["https://example.com/a", "//example.com/a", "mailto:a@b.c", "#top", "tel:1", "cart", ""]) {
    assert.equal(localePath("vi", untouched), untouched);
  }
  // Areas with one address only.
  for (const area of [ADMIN_BASE_PATH, `${ADMIN_BASE_PATH}/orders`, "/api/x", "/_next/static/a.js", "/catalog-image/a.webp", "/r/abc"]) {
    assert.equal(isUnprefixedArea(area), true, area);
    assert.equal(localePath("vi", area), area);
    assert.equal(localePath("vi", `/vi${area}`), area);
  }
  assert.equal(isUnprefixedArea("/rare"), false);
  assert.equal(isUnprefixedArea("/apiary"), false);
});

test("switch: the same page in the other language, with only the safe part of the query", () => {
  assert.deepEqual(switchHref("/"), { locale: "vi", href: "/vi" });
  assert.deepEqual(switchHref("/vi"), { locale: "en", href: "/" });
  assert.deepEqual(switchHref("/design/a"), { locale: "vi", href: "/vi/design/a" });
  assert.deepEqual(switchHref("/vi/design/a", "?size=m"), { locale: "en", href: "/design/a?size=m" });
  assert.equal(safeQuery("?design=a&size=m"), "?design=a&size=m");
  assert.equal(safeQuery("design=a"), "?design=a");
  assert.equal(safeQuery(""), "");
  for (const secret of ["token", "session_id", "sessionId", "api_key", "code", "sig", "auth", "password", "clientSecret"]) {
    assert.equal(safeQuery(`?${secret}=x&size=m`), "?size=m", secret);
  }
  assert.equal(safeQuery(`?a=${"x".repeat(600)}`), "", "an over-long query is dropped whole");
  // Characters that could break out of an attribute are encoded, not copied.
  assert.equal(safeQuery('?q="><script>'), "?q=%22%3E%3Cscript%3E");
});

test("browser language: Vietnamese ahead of English, and only then", () => {
  assert.equal(prefersVietnamese("vi-VN,vi;q=0.9,en;q=0.8"), true);
  assert.equal(prefersVietnamese("vi"), true);
  assert.equal(prefersVietnamese("fr,vi;q=0.5"), true);
  assert.equal(prefersVietnamese("en-US,en;q=0.9,vi;q=0.8"), false);
  assert.equal(prefersVietnamese("en,vi"), false, "a tie stays English");
  assert.equal(prefersVietnamese("vi;q=0"), false);
  assert.equal(prefersVietnamese("vi;q=abc"), false);
  assert.equal(prefersVietnamese(""), false);
  assert.equal(prefersVietnamese(null), false);
  assert.equal(prefersVietnamese(`vi,${"x".repeat(500)}`), false);
});

test("suggestion: English customer pages only, never after a choice or a first showing", () => {
  const base = { locale: "en" as const, path: "/personal", acceptLanguage: "vi", choiceCookie: null, seenCookie: null };
  assert.equal(shouldSuggestVietnamese(base), true);
  assert.equal(shouldSuggestVietnamese({ ...base, locale: "vi" }), false);
  assert.equal(shouldSuggestVietnamese({ ...base, acceptLanguage: "en" }), false);
  assert.equal(shouldSuggestVietnamese({ ...base, choiceCookie: "en" }), false);
  assert.equal(shouldSuggestVietnamese({ ...base, choiceCookie: "vi" }), false);
  assert.equal(shouldSuggestVietnamese({ ...base, seenCookie: "1" }), false);
  for (const area of [ADMIN_BASE_PATH, "/api/x", "/r/abc"]) {
    assert.equal(shouldSuggestVietnamese({ ...base, path: area }), false, area);
  }
});

test("proxy decisions: rewrite customer pages, refuse admin and API under /vi, one address for the private link", () => {
  assert.deepEqual(decideProxy("/"), { kind: "pass", locale: "en", path: "/" });
  assert.deepEqual(decideProxy("/personal"), { kind: "pass", locale: "en", path: "/personal" });
  assert.deepEqual(decideProxy(ADMIN_BASE_PATH), { kind: "pass", locale: "en", path: ADMIN_BASE_PATH });
  assert.deepEqual(decideProxy("/vi"), { kind: "rewrite", locale: "vi", path: "/" });
  assert.deepEqual(decideProxy("/vi/personal/a"), { kind: "rewrite", locale: "vi", path: "/personal/a" });
  for (const refused of [`/vi${ADMIN_BASE_PATH}`, `/vi${ADMIN_BASE_PATH}/login`, "/vi/adm", "/vi/api/checkout", "/vi/_next/static/a.js", "/vi/catalog-image/a.webp", "/vi/vi", "/vi/vi/personal"]) {
    assert.deepEqual(decideProxy(refused), { kind: "notFound" }, refused);
  }
  assert.deepEqual(decideProxy("/vi/r/abc"), { kind: "redirect", path: "/r/abc" });
  assert.deepEqual(decideProxy("/vi/r/abc/files/1"), { kind: "redirect", path: "/r/abc/files/1" });
});

test("proxy: a Vietnamese address shows the English route, marked Vietnamese, and remembers the choice", async () => {
  const response = await proxy(request("/vi/personal?size=m"));
  assert.equal(response.headers.get("x-middleware-rewrite"), `${ORIGIN}/personal?size=m`);
  assert.equal(seen(response, LOCALE_HEADER), "vi");
  assert.ok(response.headers.get("Content-Security-Policy"), "security headers are kept on a rewrite");
  assert.ok(seen(response, "x-nonce"), "the page still gets its nonce");
  const cookie = response.headers.get("set-cookie") ?? "";
  assert.match(cookie, new RegExp(`^${LOCALE_COOKIE}=vi;`));
  assert.match(cookie, /Max-Age=31536000/);
  assert.match(cookie, /SameSite=lax/i);
  assert.equal(/HttpOnly/i.test(cookie), false, "the switch reads and writes it in the browser");

  const home = await proxy(request("/vi"));
  assert.equal(home.headers.get("x-middleware-rewrite"), `${ORIGIN}/`);

  const again = await proxy(request("/vi", { cookie: `${LOCALE_COOKIE}=vi` }));
  assert.equal(again.headers.get("set-cookie"), null, "not set again once remembered");
});

test("proxy: an English address is passed on as English and is never redirected by the cookie or the browser", async () => {
  const response = await proxy(request("/personal", { cookie: `${LOCALE_COOKIE}=vi`, "accept-language": "vi" }));
  assert.equal(response.headers.get("x-middleware-rewrite"), null);
  assert.equal(response.headers.get("location"), null);
  assert.equal(response.headers.get("x-middleware-next"), "1");
  assert.equal(seen(response, LOCALE_HEADER), "en");
  assert.equal(response.headers.get("set-cookie"), null);
  assert.ok(response.headers.get("Content-Security-Policy"));
});

test("proxy: a language or suggestion header sent by the browser is replaced, on every area", async () => {
  const forged = { [LOCALE_HEADER]: "vi", [SUGGEST_HEADER]: "1" };
  for (const pathname of ["/", "/personal", ADMIN_BASE_PATH, `${ADMIN_BASE_PATH}/orders`, "/r/abc", "/cart"]) {
    const response = await proxy(request(pathname, forged));
    assert.equal(seen(response, LOCALE_HEADER), "en", pathname);
    assert.equal(seen(response, SUGGEST_HEADER), null, `${pathname}: the forged suggestion is removed`);
    const overridden = response.headers.get("x-middleware-override-headers") ?? "";
    assert.equal(overridden.split(",").includes(SUGGEST_HEADER), false, pathname);
    assert.equal(overridden.split(",").includes(LOCALE_HEADER), true, pathname);
  }
  // Forged "en" on a Vietnamese address does not make it English.
  const vietnamese = await proxy(request("/vi/cart", { [LOCALE_HEADER]: "en" }));
  assert.equal(seen(vietnamese, LOCALE_HEADER), "vi");
});

test("proxy: admin and API have no /vi address; the private link has one address", async () => {
  for (const pathname of [`/vi${ADMIN_BASE_PATH}`, `/vi${ADMIN_BASE_PATH}/login`, "/vi/api/admin/custom-orders/1/files/2", "/vi/catalog-image/a.webp"]) {
    const response = await proxy(request(pathname));
    assert.equal(response.status, 404, pathname);
    assert.equal(response.headers.get("x-middleware-rewrite"), null, pathname);
    assert.equal(response.headers.get("x-middleware-next"), null, pathname);
  }
  const link = await proxy(request("/vi/r/abc?swap=ok"));
  assert.equal(link.status, 307);
  assert.equal(link.headers.get("location"), `${ORIGIN}/r/abc?swap=ok`);
});

test("proxy: the one-time line is asked for only when the browser prefers Vietnamese and nothing is stored", async () => {
  const asks = async (pathname: string, headers: Record<string, string>) =>
    seen(await proxy(request(pathname, headers)), SUGGEST_HEADER);
  assert.equal(await asks("/", { "accept-language": "vi-VN,vi;q=0.9,en;q=0.8" }), "1");
  assert.equal(await asks("/", { "accept-language": "en-US,en;q=0.9" }), null);
  assert.equal(await asks("/", { "accept-language": "vi", cookie: `${LOCALE_COOKIE}=en` }), null);
  assert.equal(await asks("/", { "accept-language": "vi", cookie: `${SUGGEST_SEEN_COOKIE}=1` }), null);
  assert.equal(await asks("/vi", { "accept-language": "vi" }), null);
  assert.equal(await asks(ADMIN_BASE_PATH, { "accept-language": "vi" }), null);
  assert.equal(await asks("/r/abc", { "accept-language": "vi" }), null);
});

test("proxy matcher: the old rule is unchanged and Vietnamese addresses are always handled", () => {
  const [first, ...rest] = proxyConfig.matcher;
  assert.equal(typeof first, "object");
  assert.deepEqual((first as { missing: unknown[] }).missing, [
    { type: "header", key: "next-router-prefetch" },
    { type: "header", key: "purpose", value: "prefetch" },
  ]);
  assert.deepEqual(rest, [
    "/vi",
    "/vi/:path*",
    // A forged mark makes the proxy run (and replace it) even where the first rule would skip.
    { source: "/:path*", has: [{ type: "header", key: LOCALE_HEADER }] },
    { source: "/:path*", has: [{ type: "header", key: SUGGEST_HEADER }] },
  ]);
});

function keysOf(value: unknown, prefix = ""): string[] {
  if (typeof value === "string") return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    keysOf(child, prefix ? `${prefix}.${key}` : key)
  );
}
function at(dictionary: unknown, key: string): string {
  return key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], dictionary) as string;
}

test("dictionaries: the same keys, no empty sentence, the same marks, and Vietnamese is really Vietnamese", () => {
  const keys = keysOf(en);
  assert.deepEqual(keysOf(vi).sort(), [...keys].sort());
  assert.ok(keys.length > 50);
  assert.equal(getDictionary("en"), en);
  assert.equal(getDictionary("vi"), vi);
  const marks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const key of keys) {
    const english = at(en, key);
    const vietnamese = at(vi, key);
    assert.ok(english.trim() && vietnamese.trim(), `${key} is empty`);
    assert.deepEqual(marks(vietnamese), marks(english), `${key}: the {marks} differ`);
    assert.equal(vietnamese, vietnamese.normalize("NFC"), `${key}: tone marks must be precomposed (NFC)`);
  }
  // Only these may read the same in both languages.
  const same = keys.filter((key) => at(en, key) === at(vi, key));
  assert.deepEqual(same, []);
  // The switch is named in the language it leads to.
  assert.equal(en.language.switchLabel, "View this page in English");
  assert.equal(vi.language.switchLabel, "Xem trang này bằng tiếng Việt");
  // The brand name is never translated.
  for (const key of keys) {
    if (/Thi ?Bút/.test(at(en, key))) assert.match(at(vi, key), /Thi ?Bút/, key);
  }
  assert.equal(fill(vi.card.from, { price: "$49.00" }), "Từ $49.00");
  assert.equal(fill(en.header.cartAria, { count: 2 }), "Cart (2 items)");
  assert.equal(fill("{a} {b}", { a: "x" }), "x {b}");
});

test("type check: a missing Vietnamese sentence cannot compile", () => {
  assert.match(read("src/i18n/vi.ts"), /export const vi: Dictionary = \{/);
  assert.match(read("src/i18n/en.ts"), /export type Dictionary = typeof en;/);
});

test("wiring: the page's language comes from the proxy's mark, and <html lang> follows it", () => {
  const server = read("src/i18n/server.ts");
  assert.match(server, /import "server-only";/);
  assert.match(server, /\.get\(LOCALE_HEADER\) === "vi" \? "vi" : "en"/);
  const layout = read("src/app/layout.tsx");
  assert.match(layout, /const locale = await getLocale\(\);/);
  assert.match(layout, /lang=\{locale\}/);
  assert.equal(/lang="en"/.test(layout), false);
  assert.match(layout, /<LocaleProvider locale=\{locale\}>/);
  assert.match(layout, /\{suggest && <LanguageSuggestion \/>\}/);
  // Body text carries Vietnamese letters.
  assert.match(read("src/fonts/index.ts"), /fontInter = Inter\(\{[^}]*subsets: \["latin", "vietnamese"\]/);
  assert.match(read("src/app/globals.css"), /html:lang\(vi\) \.text-label-caps \{ line-height: 1\.35; \}/);
});

test("wiring: header, footer and home page take their words from the dictionaries and keep the visitor's language", () => {
  for (const rel of [
    "src/components/layout/Header.tsx",
    "src/components/layout/Footer.tsx",
    "src/components/layout/HeaderNavClient.tsx",
    "src/components/layout/CartBadge.tsx",
    "src/app/page.tsx",
    "src/app/not-found.tsx",
    "src/app/error.tsx",
    "src/components/catalog/DesignCard.tsx",
  ]) {
    const source = read(rel);
    assert.match(source, /import Link from "@\/i18n\/Link";/, `${rel} uses the language-keeping link`);
    assert.equal(/from "next\/link"/.test(source), false, rel);
  }
  // No English sentence is left written in the translated components.
  const leftovers = /Verse Library|How It Works|Business Partners|Featured Designs|Shop Designs|Three Collections|All rights reserved|Return Home|Try Again|Close menu/;
  for (const rel of ["src/components/layout/Header.tsx", "src/components/layout/Footer.tsx", "src/app/page.tsx", "src/app/not-found.tsx", "src/app/error.tsx", "src/app/global-error.tsx"]) {
    assert.equal(leftovers.test(read(rel)), false, `${rel} still has an English sentence written in`);
  }
  const link = read("src/i18n/Link.tsx");
  assert.match(link, /typeof href === "string" \? localePath\(locale, href\) : href/);
  // Untranslated customer pages keep the visitor in /vi too.
  for (const rel of ["src/app/[division]/page.tsx", "src/app/design/[slug]/page.tsx", "src/app/cart/page.tsx", "src/app/custom/page.tsx", "src/app/verse-library/page.tsx"]) {
    assert.match(read(rel), /import Link from "@\/i18n\/Link";/, rel);
  }
  assert.match(read("src/components/catalog/DesignPurchasePanel.tsx"), /router\.push\(toLocalePath\("\/cart"\)\)/);
  // Admin never uses it.
  assert.equal(/@\/i18n\/Link/.test(read("src/components/auth/AdminCodeForm.tsx")), false);
});

test("globe switch: a plain link named in the other language, in the header and the phone menu", () => {
  const source = read("src/components/layout/LanguageSwitch.tsx");
  assert.match(source, /<Globe /);
  assert.match(source, /<a\s+href=\{target\.href\}\s+hrefLang=\{target\.locale\}\s+lang=\{target\.locale\}\s+aria-label=\{label\}/);
  assert.equal(/next\/link|i18n\/Link/.test(source), false, "changing language loads the page afresh");
  assert.match(source, /min-h-11 min-w-11/);
  assert.match(source, /LOCALE_NAMES\[target\.locale\]/);
  assert.match(read("src/components/layout/Header.tsx"), /<LanguageSwitch \/>/);
  assert.match(read("src/components/layout/HeaderNavClient.tsx"), /<LanguageSwitch className="w-full px-4" \/>/);
  const line = read("src/components/layout/LanguageSuggestion.tsx");
  assert.match(line, /SUGGEST_SEEN_COOKIE/);
  assert.match(line, /rememberLocale\("en"\)/);
});

test("search engines: the home page names its twin; only the home pair is in the sitemap", async () => {
  const home = read("src/app/page.tsx");
  assert.match(home, /canonical: locale === "vi" \? "\/vi" : "\/"/);
  assert.match(home, /languages: \{ en: "\/", vi: "\/vi", "x-default": "\/" \}/);
  const sitemap = read("src/app/sitemap.ts");
  assert.equal((sitemap.match(/url: `\$\{baseUrl\}\/vi/g) ?? []).length, 1);
  assert.match(sitemap, /url: `\$\{baseUrl\}\/vi`,/);
});

test("paused pages redirect under /vi as well, and stay in /vi", async () => {
  const rules = await nextConfig.redirects!();
  const find = (source: string) => rules.find((rule) => rule.source === source);
  assert.equal(find("/artists")?.destination, "/");
  assert.equal(find("/vi/artists")?.destination, "/vi");
  assert.equal(find("/vi/licensing")?.destination, "/vi/terms");
  assert.equal(find("/vi/cultural-guide")?.destination, "/vi/verse-library");
  assert.equal(find("/vi/studio/:path*")?.destination, "/vi/custom");
  assert.equal(rules.length % 2, 0);
  assert.equal(rules.every((rule) => rule.permanent === false), true);
});
