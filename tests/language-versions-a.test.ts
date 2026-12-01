/**
 * English and Vietnamese versions, Batch A of docs/LANGUAGE_VERSIONS_CHECKLIST.md: the
 * information pages (Support, About, Business Partners, Orders, checkout and its result),
 * the site's default title and shared-link card, and the note on Terms and Legal.
 * (No database, no browser.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  checkoutBackLabel,
  checkoutEmptyKey,
  checkoutEmptyText,
  checkoutSidesLabel,
  checkoutSizeBadge,
  orderStateText,
} from "@/i18n/checkoutText";
import { en } from "@/i18n/en";
import { pageAlternates } from "@/i18n/locale";
import {
  RELEASED_VI_SECTIONS,
  isReleased,
  sectionAlternates,
  sectionLocale,
} from "@/i18n/release";
import { fillRich } from "@/i18n/rich";
import { vi } from "@/i18n/vi";

const REPO_ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

/** The dictionary sections Batch A added. */
const SECTIONS = [
  "site",
  "thumb",
  "support",
  "about",
  "partners",
  "orders",
  "checkout",
  "checkoutResult",
  "legalPages",
] as const;

function leaves(value: unknown, prefix: string): Array<[string, string]> {
  if (typeof value === "string") return [[prefix, value]];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    leaves(child, `${prefix}.${key}`)
  );
}

test("Batch A dictionaries: the same keys and list lengths, the same marks, and no English left in Vietnamese", () => {
  const marks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  let count = 0;
  for (const section of SECTIONS) {
    const english = leaves(en[section], section);
    const vietnamese = new Map(leaves(vi[section], section));
    assert.deepEqual([...vietnamese.keys()].sort(), english.map(([key]) => key).sort(), section);
    for (const [key, sentence] of english) {
      const translated = vietnamese.get(key) ?? "";
      assert.ok(sentence.trim() && translated.trim(), `${key} is empty`);
      assert.deepEqual(marks(translated), marks(sentence), `${key}: the {marks} differ`);
      assert.notEqual(translated, sentence, `${key} reads the same in both languages`);
      assert.equal(translated, translated.normalize("NFC"), `${key}: tone marks must be precomposed`);
      count += 1;
    }
  }
  assert.ok(count > 150, `Batch A carries ${count} sentences`);
  // A Vietnamese sentence longer than a few words carries Vietnamese letters.
  const vietnameseLetter = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
  for (const section of SECTIONS) {
    for (const [key, sentence] of leaves(vi[section], section)) {
      if (sentence.split(/\s+/).length >= 4) assert.match(sentence, vietnameseLetter, key);
    }
  }
});

test("Support says the same things in both languages: the facts a customer relies on are all there", () => {
  assert.equal(en.support.topics.length, 7);
  assert.equal(vi.support.topics.length, 7);
  const [types, photos, verses, proofs, status, shipping, business] = vi.support.topics;
  // The three ways to order, by the names the shop uses elsewhere.
  for (const name of [vi.purchase.buyNow, "Cá nhân hóa", vi.footer.customDesign]) {
    assert.ok(types!.title.includes(name), name);
  }
  assert.match(types!.body, /báo giá trước/);
  // Photos: the same three formats and the same limit as the English (and as upload-rules.ts).
  for (const fact of ["JPEG", "PNG", "WebP", "4 MB"]) {
    assert.ok(en.support.topics[1]!.body.includes(fact), fact);
    assert.ok(photos!.body.includes(fact), fact);
  }
  assert.match(read("src/lib/custom-orders/upload-rules.ts"), /MAX_UPLOAD_FILE_BYTES = 4 \* 1024 \* 1024/);
  // The verse page is named as the header names it.
  assert.ok(verses!.body.includes(vi.header.verseLibrary));
  // Approval comes before making, for Personalized and Custom only: no more, no less.
  assert.match(en.support.topics[3]!.body, /For Personalized and Custom orders .* Nothing is cast until you approve it\./);
  assert.match(proofs!.body, /^Với đơn Cá nhân hóa và Thiết kế riêng, .* chỉ đúc sản phẩm sau khi quý khách đã duyệt\.$/);
  assert.match(status!.body, /đường dẫn riêng, gửi qua email/);
  // Shipping cost is shown before paying; no delivery time is promised in either language.
  assert.match(shipping!.body, /trước khi quý khách trả tiền/);
  for (const topics of [en.support.topics, vi.support.topics]) {
    assert.equal(/\b\d+\s*(days?|weeks?|ngày|tuần)\b/i.test(topics.map((t) => t.body).join(" ")), false);
  }
  assert.ok(business!.body.includes(vi.header.businessPartners), "the page is named as the menu names it");
  // The transactional pages address the customer as "quý khách".
  for (const section of ["support", "orders", "checkout", "checkoutResult"] as const) {
    const text = leaves(vi[section], section).map(([, sentence]) => sentence).join(" ");
    assert.match(text, /quý khách/i, section);
    assert.equal(/\bbạn\b/i.test(text), false, `${section} must not say "bạn"`);
  }
});

test("checkout words: a refusal is said in the page's language, and never as an English sentence on a Vietnamese page", () => {
  const loader = read("src/app/checkout/checkoutLoader.ts").replace(/\s+/g, " ");
  // The English wording is exactly what the loader returns, so the lookup cannot drift.
  for (const [key, pair] of Object.entries(en.checkout.empty)) {
    assert.ok(loader.includes(`title: "${pair.title}"`), `${key}: the loader's title`);
    assert.ok(loader.includes(`"${pair.message}"`), `${key}: the loader's message`);
    assert.equal(checkoutEmptyKey(pair.title), key);
  }
  assert.ok(loader.includes(`backLabel: "${en.checkout.backToCart}"`));
  assert.ok(loader.includes(`backLabel: "${en.checkout.returnToStudio}"`));

  const empty = en.checkout.empty.cartEmpty;
  // English: unchanged, whatever the loader said.
  assert.deepEqual(checkoutEmptyText(empty.title, empty.message, "en"), empty);
  assert.deepEqual(checkoutEmptyText("Something New", "A new sentence.", "en"), {
    title: "Something New",
    message: "A new sentence.",
  });
  // Vietnamese: the known wording.
  assert.deepEqual(checkoutEmptyText(empty.title, empty.message, "vi"), vi.checkout.empty.cartEmpty);
  // A known title with a pricing check's own English sentence: the standing Vietnamese message.
  assert.deepEqual(
    checkoutEmptyText(en.checkout.empty.itemUnavailable.title, "Quantity must be between 1 and 10.", "vi"),
    vi.checkout.empty.itemUnavailable
  );
  // An unknown refusal (the paused Studio's): the general Vietnamese sentence, not English.
  assert.deepEqual(checkoutEmptyText("Personalization Session Not Found", "We could not locate…", "vi"), {
    title: vi.checkout.emptyGenericTitle,
    message: vi.checkout.emptyGenericBody,
  });
  assert.equal(checkoutEmptyKey("Personalization Session Not Found"), null);

  assert.equal(checkoutBackLabel("Back to Cart", "vi"), "Quay lại giỏ hàng");
  assert.equal(checkoutBackLabel("Back to Cart", "en"), "Back to Cart");
  assert.equal(checkoutBackLabel("Somewhere Else", "vi"), "Somewhere Else");
  assert.equal(checkoutSidesLabel("Single-sided", "vi"), vi.sizes.singleSided);
  assert.equal(checkoutSidesLabel("Double-sided", "vi"), vi.sizes.doubleSided);
  assert.equal(checkoutSidesLabel("Front Center", "vi"), "Front Center");
  // The size's name is translated; the measurements are left exactly as they are.
  assert.equal(checkoutSizeBadge("Medium · 4 × 6 in (10 × 15 cm)", "en"), "Medium · 4 × 6 in (10 × 15 cm)");
  assert.equal(
    checkoutSizeBadge("Medium · 4 × 6 in (10 × 15 cm)", "vi"),
    `${vi.sizes.medium} · 4 × 6 in (10 × 15 cm)`
  );
  assert.equal(checkoutSizeBadge("Extra Large", "vi"), vi.sizes.extraLarge);
  assert.ok(!checkoutSizeBadge("Extra Large · 8 × 10 in", "vi").startsWith(vi.sizes.large));
  assert.equal(checkoutSizeBadge("SKU-123", "vi"), "SKU-123");
  assert.equal(checkoutSizeBadge("Largest", "vi"), "Largest");
});

test("order states: every code the database can store has wording in both languages; an unknown code is shown plainly", () => {
  const schema = read("prisma/schema.prisma");
  const codes = (name: string) =>
    (new RegExp(`enum ${name} \\{([^}]*)\\}`).exec(schema)?.[1] ?? "").trim().split(/\s+/);
  assert.deepEqual(Object.keys(en.orders.status).sort(), codes("OrderStatus").sort());
  assert.deepEqual(Object.keys(en.orders.fulfilment).sort(), codes("FulfillmentStatus").sort());
  assert.equal(orderStateText("IN_PRODUCTION", "fulfilment", "en"), "In production");
  assert.equal(orderStateText("IN_PRODUCTION", "fulfilment", "vi"), "Đang sản xuất");
  assert.equal(orderStateText("PARTIALLY_REFUNDED", "status", "vi"), "Đã hoàn tiền một phần");
  assert.equal(orderStateText("SOME_NEW_CODE", "status", "vi"), "SOME NEW CODE");
});

test("fillRich puts elements into a sentence wherever that language places them", () => {
  const html = (template: string) =>
    renderToStaticMarkup(
      createElement("p", null, fillRich(template, { order: createElement("strong", null, "TB-1"), status: "PAID" }))
    );
  assert.equal(html("Order {order} has status {status}."), "<p>Order <strong>TB-1</strong> has status PAID.</p>");
  assert.equal(html("{status}: đơn hàng {order}"), "<p>PAID: đơn hàng <strong>TB-1</strong></p>");
  assert.equal(html("No marks, and {unknown} stays."), "<p>No marks, and {unknown} stays.</p>");
});

test("release: one word holds the information pages back", () => {
  assert.ok(isReleased("info"));
  assert.ok(RELEASED_VI_SECTIONS.includes("info"));
  assert.equal(sectionLocale("info", "vi"), "vi");
  assert.deepEqual(sectionAlternates("info", "vi", "/support"), pageAlternates("vi", "/support"));
  const held = ["foundation", "shopping"] as const;
  assert.equal(sectionLocale("info", "vi", held), "en");
  assert.deepEqual(sectionAlternates("info", "vi", "/support", held), { canonical: "/support" });
  // Holding it back does not touch the shopping pages.
  assert.equal(sectionLocale("shopping", "vi", held), "vi");
});

/** The customer page files Batch A translated in full. */
const TRANSLATED_FILES = [
  "src/app/support/page.tsx",
  "src/app/about/page.tsx",
  "src/app/business-partners/page.tsx",
  "src/app/orders/page.tsx",
  "src/app/checkout/page.tsx",
  "src/app/checkout/CheckoutViews.tsx",
  "src/app/checkout/CheckoutButton.tsx",
  "src/app/checkout/success/page.tsx",
] as const;

/**
 * English sentences written into a file. It finds (a) text between tags with two or more
 * words, and (b) quoted text of three or more words that starts with a capital letter.
 * It cannot find a single English word, a sentence built from pieces, text that arrives from
 * another file (the loader's refusals, the database), or a sentence starting in lower case.
 */
function englishWrittenIn(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  const found: string[] = [];
  for (const match of code.matchAll(/>\s*([^<>{}=;()]*[A-Za-z][^<>{}=;()]*)\s*</g)) {
    const text = match[1]!.replace(/\s+/g, " ").trim();
    if (/[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(text) && !/&&|\|\||\?\s|=>/.test(text)) found.push(text);
  }
  for (const match of code.matchAll(/"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\$]|\\.)*)`/g)) {
    const text = (match[1] ?? match[2] ?? "").replace(/\s+/g, " ").trim();
    if (/^[A-Z][a-z]+(\s+[A-Za-z&'’-]+){2,}/.test(text)) found.push(text);
  }
  return found;
}

test("guard: no English sentence is written into a Batch A page again", () => {
  // The guard does find a sentence when there is one.
  assert.deepEqual(englishWrittenIn(`<p>Need help with your order?</p>`), ["Need help with your order?"]);
  assert.deepEqual(englishWrittenIn(`const x = "Unable to initiate checkout. Please try again.";`), [
    "Unable to initiate checkout. Please try again.",
  ]);
  assert.deepEqual(englishWrittenIn(`<p className="font-body-md text-body-md">{t.lead}</p>`), []);
  // Kept in English on purpose: the subject of the e-mail the founder receives.
  const allowed = new Set(["Business Partner Enquiry"]);
  for (const file of TRANSLATED_FILES) {
    const source = read(file);
    assert.deepEqual(englishWrittenIn(source).filter((text) => !allowed.has(text)), [], file);
    assert.match(source, /getSectionDictionary\("info"\)|useSectionDictionary\("info"\)|Dictionary\["checkout"\]/, `${file} reads the info section`);
    assert.equal(/from "next\/link"/.test(source), false, `${file} keeps the visitor's language on links`);
    assert.equal(/export const metadata\b/.test(source), false, `${file}: the title follows the language`);
  }
});

test("wiring: titles, search-engine addresses and the sitemap follow the language", () => {
  for (const [file, address] of [
    ["src/app/support/page.tsx", "/support"],
    ["src/app/about/page.tsx", "/about"],
    ["src/app/business-partners/page.tsx", "/business-partners"],
  ] as const) {
    assert.ok(read(file).includes(`alternates: sectionAlternates("info", requestLocale, "${address}"),`), file);
  }
  // Orders, checkout and its result are never indexed, in either language.
  for (const file of ["src/app/orders/page.tsx", "src/app/checkout/page.tsx", "src/app/checkout/success/page.tsx"]) {
    assert.match(read(file), /robots: \{ index: false, follow: false \}/, file);
  }
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /\.\.\.inBothLanguages\('info', '\/business-partners', 'monthly', 0\.6\),/);
  assert.match(sitemap, /\.\.\.inBothLanguages\('info', '\/support', 'monthly', 0\.5\),/);

  // The site's defaults no longer describe the old calligraphy studio, in either language.
  const layout = read("src/app/layout.tsx");
  assert.match(layout, /export async function generateMetadata\(\): Promise<Metadata>/);
  assert.match(layout, /default: t\.site\.titleDefault,/);
  assert.match(layout, /locale: locale === "vi" \? "vi_VN" : "en_US",/);
  assert.match(layout, /description: siteWords\.site\.organization,/);
  assert.equal(/Asian|Apparel|Japanese|Korean|creative studio/i.test(layout), false);
  for (const text of leaves(en.site, "site").map(([, sentence]) => sentence)) {
    assert.equal(/Asian|Apparel|Japanese|Korean|Chinese/i.test(text), false, text);
  }
  // A page that sets no canonical of its own no longer claims to be the home page.
  assert.equal(/canonical/.test(layout.replace(/\/\*[\s\S]*?\*\//g, "")), false);
});

test("Terms and Legal stay English (decision D5): English canonical, a Vietnamese note, English marked for screen readers", () => {
  for (const [file, key] of [
    ["src/app/terms/page.tsx", "terms"],
    ["src/app/legal/page.tsx", "legal"],
  ] as const) {
    const source = read(file);
    assert.ok(source.includes(`alternates: { canonical: "/${key}" },`), `${file}: the English address is the canonical one`);
    assert.equal(/sectionAlternates|pageAlternates/.test(source), false, `${file} has no Vietnamese twin`);
    assert.match(source, /\{locale === "vi" && \(\s*<p\s+lang="vi"[\s\S]*?\{t\.legalPages\.englishApplies\}/, file);
    assert.match(source, /lang=\{locale === "vi" \? "en" : undefined\}/, file);
  }
  assert.match(vi.legalPages.englishApplies, /Bản tiếng Anh là bản có hiệu lực áp dụng/);
  // Neither page is listed under /vi.
  const sitemap = read("src/app/sitemap.ts");
  assert.equal(sitemap.includes("'/terms'") || sitemap.includes("'/legal'"), false);
});

test("checkout: only words changed; the Pay button never shows the payment route's English on a Vietnamese page", () => {
  const button = read("src/app/checkout/CheckoutButton.tsx");
  assert.match(button, /const showsServerSentence = sectionLocale\("info", useLocale\(\)\) === "en";/);
  assert.match(button, /showsServerSentence && parsedObj && typeof parsedObj\.error === "string"\s+\? parsedObj\.error\s+: t\.payFailed;/);
  // The request it sends is what it was: the same address, method and body.
  assert.match(button, /fetch\("\/api\/checkout", \{\s+method: "POST",\s+headers: \{ "Content-Type": "application\/json" \},\s+body: JSON\.stringify\(payload\),/);
  const page = read("src/app/checkout/page.tsx");
  // Names and badges are changed on a copy for display; the totals are summed from the same quotes.
  assert.match(page, /const lines = loadedLines\.map\(\(line\) => \{/);
  assert.match(page, /for \(const line of lines\) \{\s+artworkTotalMinor \+= line\.quote\.artworkMinor;/);
  assert.match(page, /checkoutPayload=\{checkoutPayload\}/);
  // The loader gained one display-only field and nothing else reads it.
  const loader = read("src/app/checkout/checkoutLoader.ts");
  assert.match(loader, /catalogRefs\?: \{ designId: string; designSlug: string; productId: string; productSlug: string \};/);
  for (const file of ["src/app/api/checkout/route.ts", "src/lib/services/CheckoutService.ts", "src/app/actions/cart.ts"]) {
    assert.equal(read(file).includes("catalogRefs"), false, file);
  }
  // The result page still decides who may see an order before it shows anything.
  const result = read("src/app/checkout/success/page.tsx");
  assert.ok(result.indexOf("const ownsOrder = Boolean(") < result.indexOf("if (dbOrder && !ownsOrder) {"));
  // The e2e smoke test looks for this heading in English.
  assert.equal(en.checkoutResult.confirmedTitle, "Payment Confirmed");
});
