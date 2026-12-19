/**
 * The shop's addresses (founder's decision, 19 December 2026; docs/PHASE2_PLAN.md, step 2a-1).
 *
 * Everything a customer shops in moved under /shop, and the Verse Library to /verses. Every
 * old address must redirect for good to its new one, in English and under /vi, with its
 * query string. The customer's private order link and the custom request path must not move.
 * /shop/<anything that is not a collection> is not a page. The sitemap lists published
 * designs only. (No database, no browser, no network.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import nextConfig from "../next.config";
import { en } from "@/i18n/en";
import { vi } from "@/i18n/vi";
import { decideProxy, localePath, pageAlternates } from "@/i18n/locale";
import { RESERVED_SEGMENTS } from "@/lib/catalog/categoryRules";
import { DIVISION_SLUGS } from "@/lib/catalog/divisions";
import { designEntries } from "@/lib/catalog/sitemapDesigns";
import { personalizePath, personalizeReceivedPath } from "@/lib/custom-orders/template-rules";
import {
  ARTISTS_PATH,
  CART_PATH,
  CHECKOUT_PATH,
  CHECKOUT_SUCCESS_PATH,
  LEGACY_SHOP_REDIRECTS,
  PARTNERS_PATH,
  SHOP_COLLECTION_SLUGS,
  SHOP_PATH,
  SHOP_RESERVED_SEGMENTS,
  VERSES_PATH,
  categoryPath,
  designPath,
  divisionPath,
  isShopCollectionSlug,
  movedShopPath,
} from "@/lib/shop-paths";

const ROOT = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
const exists = (file: string) => fs.existsSync(path.join(ROOT, file));
const withoutComments = (source: string) =>
  source
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

type Rule = { source: string; destination: string; permanent?: boolean };

/**
 * What next.config's redirects do with a path, for the two pattern forms this site uses:
 * ":name" is one segment and ":name*" is any number of segments (none included). The first
 * rule that matches wins, as in Next. Returns null when no rule matches.
 */
function follow(rules: readonly Rule[], pathname: string): { to: string; permanent: boolean } | null {
  for (const rule of rules) {
    const names: string[] = [];
    const pattern = rule.source
      .split("/")
      .map((part) => {
        if (part.startsWith(":") && part.endsWith("*")) {
          names.push(part.slice(1, -1));
          return "(?:/(.*))?";
        }
        if (part.startsWith(":")) {
          names.push(part.slice(1));
          return "/([^/]+)";
        }
        return part === "" ? "" : `/${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`;
      })
      .join("");
    const match = new RegExp(`^${pattern}/?$`).exec(pathname);
    if (!match) continue;
    let to = rule.destination;
    names.forEach((name, index) => {
      const value = match[index + 1] ?? "";
      to = to.replace(`/:${name}*`, value ? `/${value}` : "").replace(`:${name}`, value);
    });
    return { to, permanent: rule.permanent === true };
  }
  return null;
}

// ───────────────────────────────────────────────── the addresses themselves

test("addresses: the shop lives under /shop, verses at /verses, and one file names them all", () => {
  assert.equal(SHOP_PATH, "/shop");
  assert.equal(VERSES_PATH, "/verses");
  assert.equal(CART_PATH, "/shop/cart");
  assert.equal(CHECKOUT_PATH, "/shop/checkout");
  assert.equal(CHECKOUT_SUCCESS_PATH, "/shop/checkout/success");
  assert.equal(ARTISTS_PATH, "/artists");
  assert.equal(divisionPath("living"), "/shop/living");
  assert.equal(categoryPath("business", "business-signage"), "/shop/business/business-signage");
  assert.equal(designPath("salon-qr-counter-sign"), "/shop/design/salon-qr-counter-sign");
  assert.equal(personalizePath("a-b"), "/shop/design/a-b/personalize");
  assert.equal(personalizeReceivedPath("a-b"), "/shop/design/a-b/personalize/received");
  // The Vietnamese address is the same with /vi in front; the words stay English.
  assert.equal(localePath("vi", designPath("a-b")), "/vi/shop/design/a-b");
  assert.equal(localePath("vi", VERSES_PATH), "/vi/verses");
  assert.deepEqual(pageAlternates("vi", SHOP_PATH), {
    canonical: "/vi/shop",
    languages: { en: "/shop", vi: "/vi/shop", "x-default": "/shop" },
  });
  assert.deepEqual(decideProxy("/vi/shop/living/wall-art"), { kind: "rewrite", locale: "vi", path: "/shop/living/wall-art" });
  // The route files are where the addresses say.
  for (const file of [
    "src/app/shop/page.tsx",
    "src/app/shop/[division]/page.tsx",
    "src/app/shop/[division]/[category]/page.tsx",
    "src/app/shop/design/[slug]/page.tsx",
    "src/app/shop/design/[slug]/personalize/page.tsx",
    "src/app/shop/design/[slug]/personalize/received/page.tsx",
    "src/app/shop/cart/page.tsx",
    "src/app/shop/checkout/page.tsx",
    "src/app/shop/checkout/success/page.tsx",
    "src/app/verses/page.tsx",
  ]) {
    assert.ok(exists(file), file);
  }
  for (const gone of ["src/app/[division]", "src/app/design", "src/app/cart", "src/app/checkout", "src/app/verse-library"]) {
    assert.equal(exists(gone), false, `${gone} moved`);
  }
});

// ───────────────────────────────────────────────── old addresses redirect for good

const OLD_TO_NEW: ReadonlyArray<readonly [string, string]> = [
  ["/personal", "/shop/personal"],
  ["/business", "/shop/business"],
  ["/living", "/shop/living"],
  ["/personal/weddings", "/shop/personal/weddings"],
  ["/living/ancestral-altars", "/shop/living/ancestral-altars"],
  ["/business/business-signage", "/shop/business/business-signage"],
  ["/design/salon-qr-counter-sign", "/shop/design/salon-qr-counter-sign"],
  ["/design/salon-qr-counter-sign/personalize", "/shop/design/salon-qr-counter-sign/personalize"],
  ["/design/salon-qr-counter-sign/personalize/received", "/shop/design/salon-qr-counter-sign/personalize/received"],
  ["/cart", "/shop/cart"],
  ["/checkout", "/shop/checkout"],
  ["/checkout/success", "/shop/checkout/success"],
  ["/verse-library", "/verses"],
];

test("redirects: every old address goes to its new one for good, in English and under /vi", async () => {
  const rules = (await nextConfig.redirects!()) as Rule[];
  for (const [from, to] of OLD_TO_NEW) {
    assert.deepEqual(follow(rules, from), { to, permanent: true }, from);
    assert.deepEqual(follow(rules, `/vi${from}`), { to: `/vi${to}`, permanent: true }, `/vi${from}`);
    // The helper in src agrees with the live rules.
    assert.equal(movedShopPath(from), to, from);
    // A redirect never lands on another redirect.
    assert.equal(follow(rules, to), null, `${to} is final`);
    assert.equal(follow(rules, `/vi${to}`), null, `/vi${to} is final`);
  }
  // The query string: Next carries the visitor's own query across a redirect whose
  // destination names none, so no destination here may carry one (it would replace it).
  for (const rule of rules) {
    assert.equal(/[?#]/.test(rule.destination), false, rule.source);
    assert.equal("has" in rule || "missing" in rule, false, `${rule.source}: applies to every request`);
  }
  // next.config.ts writes the list out; it must be the one in src/lib/shop-paths.ts.
  for (const moved of LEGACY_SHOP_REDIRECTS) {
    const english = rules.find((rule) => rule.source === moved.source);
    const vietnamese = rules.find((rule) => rule.source === `/vi${moved.source}`);
    assert.deepEqual(english, { ...moved, permanent: true }, moved.source);
    assert.deepEqual(vietnamese, { source: `/vi${moved.source}`, destination: `/vi${moved.destination}`, permanent: true }, moved.source);
  }
  const permanent = rules.filter((rule) => rule.permanent === true);
  assert.equal(permanent.length, LEGACY_SHOP_REDIRECTS.length * 2, "nothing else is redirected for good");
  // Paused pages that pointed at a moved address now point at the new one directly.
  assert.equal(follow(rules, "/gallery")?.to, "/shop/personal");
  assert.equal(follow(rules, "/vi/gallery/some-item")?.to, "/vi/shop/personal");
  assert.equal(follow(rules, "/cultural-guide")?.to, "/verses");
  // Since step 2a-2 /artists is the list of artist profiles: nothing redirects it any more.
  assert.equal(follow(rules, "/artists"), null);
  assert.equal(follow(rules, "/vi/artists"), null);
});

test("redirects: the private order link, the request path and every other page are left alone", async () => {
  const rules = (await nextConfig.redirects!()) as Rule[];
  const token = "T".repeat(43);
  for (const untouched of [
    "/",
    "/vi",
    `/r/${token}`,
    `/r/${token}/files/p1`,
    "/custom",
    "/custom/request",
    "/custom/request/received",
    "/vi/custom/request",
    "/orders",
    "/how-it-works",
    "/support",
    "/about",
    "/terms",
    "/legal",
    "/business-partners",
    "/verses",
    "/shop",
    "/shop/cart",
    "/shop/design/a-b",
    "/api/checkout",
    "/api/checkout/gallery",
    "/api/webhooks/stripe",
    "/adm/admin",
    "/adm/admin/catalog/designs",
    "/catalog-image/abc.webp",
    // Not an old address: one segment too many, or a word that only looks like one.
    "/personal/weddings/extra",
    "/personalized",
    "/cart/extra",
    "/living-room",
  ]) {
    assert.equal(follow(rules, untouched), null, untouched);
    assert.equal(movedShopPath(untouched), null, untouched);
  }
  // The private link is built in one place and still starts with /r/.
  assert.match(read("src/lib/custom-orders/token.ts"), /return `\/r\/\$\{token\}`;/);
  assert.equal(localePath("vi", `/r/${token}`), `/r/${token}`, "one address, no /vi form");
});

// ───────────────────────────────────────────────── /shop/<unknown> is not a page

test("/shop/<word>: only the three collections are pages; reserved words and unknown words are not found", () => {
  assert.deepEqual([...SHOP_COLLECTION_SLUGS], [...DIVISION_SLUGS]);
  for (const slug of DIVISION_SLUGS) assert.equal(isShopCollectionSlug(slug), true, slug);
  for (const word of ["style", "wall-art", "counter-display", "artists", "Personal", "", "no-such-collection"]) {
    assert.equal(isShopCollectionSlug(word), false, word);
  }
  // The collection page refuses anything that is not a collection before it reads anything.
  const division = withoutComments(read("src/app/shop/[division]/page.tsx"));
  assert.match(division, /const \{ division: divisionSlug \} = await params;\s+if \(!isDivisionSlug\(divisionSlug\)\) notFound\(\);/);
  const category = withoutComments(read("src/app/shop/[division]/[category]/page.tsx"));
  assert.match(category, /if \(!isDivisionSlug\(divisionSlug\)\) notFound\(\);/);
  // Under /shop there is one dynamic folder, and the only fixed folders are pages of today.
  // "style" is kept for /shop/style/<style> and has no folder yet, so it is not found.
  const folders = fs
    .readdirSync(path.join(ROOT, "src/app/shop"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  assert.deepEqual(folders, ["[division]", "cart", "checkout", "design"]);
  for (const word of SHOP_RESERVED_SEGMENTS) {
    assert.equal(isShopCollectionSlug(word), false, word);
    // No category can take a reserved word as its address either.
    assert.ok(RESERVED_SEGMENTS.includes(word), `${word} is reserved for categories`);
  }
  for (const word of ["shop", "verses", "verse-library", "partners", "artists"]) {
    assert.ok(RESERVED_SEGMENTS.includes(word), word);
  }
});

// ───────────────────────────────────────────────── the menu

test("menu: the header is Shop, (Artists), How It Works; Partners and Verses are in the footer", () => {
  const header = withoutComments(read("src/components/layout/Header.tsx"));
  assert.match(
    header,
    /const navLinks: readonly NavLinkItem\[\] = \[\s+\{ href: SHOP_PATH, label: t\.header\.shop \},\s+\.\.\.\(showArtists \? \[\{ href: ARTISTS_PATH, label: t\.header\.artists \}\] : \[\]\),\s+\{ href: "\/how-it-works", label: t\.header\.howItWorks \},\s+\];/
  );
  assert.equal(/verseLibrary|businessPartners|division/.test(header), false, "nothing else is in the header");
  // Search, orders, cart and the language switch stay.
  for (const kept of [/<Search /, /href="\/orders"/, /<CartBadge /, /<LanguageSwitch \/>/]) assert.match(header, kept);
  // The Artists link is offered only while an artist is shown (tests/artists.test.ts).
  assert.match(header, /const \[\{ t \}, showArtists\] = await Promise\.all\(\[getLocaleDictionary\(\), anyArtistVisible\(\)\]\);/);
  assert.equal(/SHOW_ARTISTS_LINK/.test(read("src/lib/shop-paths.ts")), false);
  // The phone menu draws the same list.
  assert.match(read("src/components/layout/HeaderNavClient.tsx"), /links\.map\(/);

  const footer = withoutComments(read("src/components/layout/Footer.tsx"));
  assert.match(footer, /\{ label: t\.footer\.shop, href: SHOP_PATH \},/);
  assert.match(footer, /\{ label: t\.footer\.verseLibrary, href: VERSES_PATH \},/);
  assert.match(footer, /\{ label: t\.footer\.businessPartners, href: PARTNERS_PATH \},/);
  assert.match(footer, /href: divisionPath\(division\.slug\)/);
  assert.equal(PARTNERS_PATH, "/business-partners");

  assert.equal(en.header.shop, "Shop");
  assert.equal(vi.header.shop, "Cửa hàng");
  assert.equal(en.header.artists, "Artists");
  assert.equal(vi.header.artists, "Nghệ sĩ");
  assert.equal(vi.header.howItWorks, "Quy trình");
  assert.equal(vi.footer.businessPartners, "Đối tác");
  assert.equal(vi.footer.verseLibrary, "Vườn thơ");
  // The Shop page is translated, and lists the collections above every design.
  for (const key of Object.keys(en.shop) as Array<keyof typeof en.shop>) {
    assert.ok(en.shop[key].trim() && vi.shop[key].trim(), key);
    assert.notEqual(en.shop[key], vi.shop[key], key);
  }
  const shop = withoutComments(read("src/app/shop/page.tsx"));
  assert.match(shop, /await getSectionDictionary\("shopping"\)/);
  assert.match(shop, /listShopDesigns\(locale\)/);
  assert.match(shop, /href=\{divisionPath\(division\.slug\)\}/);
  assert.ok(shop.indexOf("shop-collections") < shop.indexOf("shop-designs"), "collections first");
});

// ───────────────────────────────────────────────── nothing still links to an old address

test("links: no customer page, action, email or return address is written with an old address", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(rel);
    }
  };
  walk("src");
  // An old address written as a link, a pushed route, a revalidated path or a return address.
  // ("/api/checkout" is a service, not a page; the paused Studio's own files are not reachable.)
  const OLD =
    /(?:["'`(]|\}|=)\/(?:design\/|cart\b|checkout\b|verse-library\b|personal\b|business\b(?!-partners)|living\b)(?=["'`/?$)]|\s|$)/;
  const allowed = new Set([
    "src/lib/shop-paths.ts", // the list of old addresses itself
    "src/lib/catalog/categoryRules.ts", // reserved words
  ]);
  const offenders: string[] = [];
  for (const file of files) {
    if (allowed.has(file)) continue;
    const lines = withoutComments(read(file)).split("\n");
    lines.forEach((line, index) => {
      if (/api\/checkout/.test(line)) return;
      if (OLD.test(line)) offenders.push(`${file}:${index + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(offenders, []);
  // Nor is a collection or category address built by hand anywhere: one file builds them.
  const handBuilt = files.filter(
    (file) => !allowed.has(file) && /`\/\$\{[a-zA-Z.]*(division|Division|found\.slug)/.test(withoutComments(read(file)))
  );
  assert.deepEqual(handBuilt, []);

  // Stripe brings the buyer back to the new addresses.
  const checkout = read("src/lib/services/CheckoutService.ts");
  assert.equal((checkout.match(/`\$\{appBaseUrl\}\$\{CHECKOUT_SUCCESS_PATH\}\?session_id=\{CHECKOUT_SESSION_ID\}/g) ?? []).length, 3);
  assert.match(checkout, /const cancelUrl = `\$\{appBaseUrl\}\$\{CART_PATH\}`;/);
  assert.match(checkout, /const cancelUrl = `\$\{appBaseUrl\}\$\{CHECKOUT_PATH\}\?\$\{cancelParams\.toString\(\)\}`;/);
  // The cart is refreshed at its new address, and a category that changed its address in
  // admin is sent to the new form of it.
  assert.equal((read("src/app/actions/cart.ts").match(/revalidatePath\(CART_PATH\);/g) ?? []).length, 4);
  assert.match(read("src/lib/catalog/categoryTreeRead.ts"), /return categoryPath\(target\.division, subcategorySegment\(target\.division, target\.storedSlug\)\);/);
  // The cart and checkout are still never indexed.
  for (const file of ["src/app/shop/cart/page.tsx", "src/app/shop/checkout/page.tsx", "src/app/shop/checkout/success/page.tsx"]) {
    assert.match(read(file), /robots: \{ index: false, follow: false \}/, file);
  }
});

// ───────────────────────────────────────────────── the sitemap

test("sitemap: published designs only, each once, with a /vi twin only when it reads differently", () => {
  const english = [
    { slug: "tan-gia-dai-cat-blessing", title: "New Home Blessing" },
    { slug: "salon-qr-counter-sign", title: "Salon Counter Sign with QR Code" },
    { slug: "untranslated-piece", title: "Untranslated Piece" },
    { slug: "salon-qr-counter-sign", title: "Listed twice" },
    { slug: "../adm/admin", title: "Not a slug" },
    { slug: "Has Capitals", title: "Not a slug" },
  ];
  const vietnamese = [
    { slug: "tan-gia-dai-cat-blessing", title: "Lời chúc tân gia" },
    { slug: "salon-qr-counter-sign", title: "Bảng quầy tiệm có mã QR" },
    { slug: "untranslated-piece", title: "Untranslated Piece" },
  ];
  assert.deepEqual(designEntries(english, vietnamese), [
    { path: "/shop/design/tan-gia-dai-cat-blessing", hasVietnamese: true },
    { path: "/shop/design/salon-qr-counter-sign", hasVietnamese: true },
    { path: "/shop/design/untranslated-piece", hasVietnamese: false },
  ]);
  assert.deepEqual(designEntries([], vietnamese), [], "a design that is not in the shop's list is never added");
  assert.deepEqual(designEntries(english.slice(0, 1), []), [{ path: "/shop/design/tan-gia-dai-cat-blessing", hasVietnamese: false }]);

  // The sitemap is given the shop's own list, which is the public, listed, buyable designs:
  // the same rule as the home page's featured designs, so a hidden design, a design in a
  // hidden category, and an uploaded design with no size to buy are in neither.
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /listShopDesigns\('en'\),\s+listShopDesigns\('vi'\),/);
  assert.match(sitemap, /\.\.\.designEntries\(englishDesigns, vietnameseDesigns\)\.flatMap\(\(design\) =>\s+inBothLanguages\('shopping', design\.path, 'weekly', 0\.6, design\.hasVietnamese\)/);
  assert.match(sitemap, /\.catch\(\(\) => \[\[\], \[\]\]/, "a catalog that cannot be read leaves the other pages listed");
  const catalog = read("src/lib/catalog/keepsakeCatalog.ts");
  assert.match(catalog, /export async function listShopDesigns\(\s+locale: Locale = "en",\s+limit = SHOP_LIST_LIMIT\s+\): Promise<CatalogDesignSummary\[\]> \{\s+return listFeaturedDesigns\(limit, locale\);/);
  const featured = catalog.slice(catalog.indexOf("export async function listFeaturedDesigns("), catalog.indexOf("export const SHOP_LIST_LIMIT"));
  assert.match(featured, /where: \{ \.\.\.PUBLIC_DESIGN_WHERE, \.\.\.LISTED_CATEGORY_WHERE \},/);
  assert.match(featured, /return shownSummaries\(rows, text\);/);
  assert.match(catalog, /const PUBLIC_DESIGN_WHERE = \{[^}]*status: "PUBLISHED"[^}]*visibility: "PUBLIC"/);
  // Never listed: admin, services, the private link, the cart and checkout.
  for (const never of ["/adm", "/api", "/r/", "CART_PATH", "CHECKOUT_PATH", "/orders", "/custom/request"]) {
    assert.equal(sitemap.includes(never), false, never);
  }
  // Listed at their new addresses.
  for (const listed of ["SHOP_PATH", "VERSES_PATH", "divisionPath(division.slug)", "categoryPath(division.slug, sub.slug)", "'/how-it-works'", "'/support'", "'/custom'"]) {
    assert.ok(sitemap.includes(listed), listed);
  }
});
