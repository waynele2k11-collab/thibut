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
  ORDER_TIME_ZONE,
  orderDateText,
  orderStateText,
  payRefusalText,
} from "@/i18n/checkoutText";
import { en } from "@/i18n/en";
import { pageAlternates, pageCard } from "@/i18n/locale";
import {
  RELEASED_VI_SECTIONS,
  isReleased,
  sectionAlternates,
  sectionCard,
  sectionLocale,
} from "@/i18n/release";
import { fillRich } from "@/i18n/rich";
import { vi } from "@/i18n/vi";
import { BUY_NOW_REFUSED_FOR_TEMPLATE } from "@/lib/custom-orders/customer-text";
import { ITEM_UNAVAILABLE_MESSAGE } from "@/lib/catalog/fulfilmentMode";
import { englishWrittenIn } from "./written-english";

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
  assert.match(en.support.topics[3]!.body, /For Personalized and Custom orders .* Nothing is made until you approve it\./);
  assert.match(proofs!.body, /^Với đơn Cá nhân hóa và Thiết kế riêng, .* chỉ làm sản phẩm sau khi bạn đã duyệt\.$/);
  assert.match(status!.body, /đường dẫn riêng, gửi qua email/);
  // A-L9: Personalized orders have the private link too, and both languages say so.
  assert.match(en.support.topics[4]!.body, /^Each Personalized or Custom order has a private link/);
  assert.match(status!.body, /^Mỗi đơn Cá nhân hóa hoặc Thiết kế riêng có một đường dẫn riêng/);
  assert.match(en.orders.emptyBody, /A Personalized or Custom order has its own private link/);
  assert.match(vi.orders.emptyBody, /Đơn Cá nhân hóa và đơn Thiết kế riêng có đường dẫn riêng/);
  // A-M4: the private link is a key to the order. Support never asks for it by e-mail; it
  // asks for the request number and the e-mail address, and says to keep the link private.
  for (const body of [en.support.contactBody, vi.support.contactBody]) {
    assert.equal(/Include your order link|gửi kèm/.test(body), false);
  }
  assert.match(en.support.contactBody, /Include your request number and the email address you used\. Keep your order link private: anyone who has it can open your order\.$/);
  assert.match(vi.support.contactBody, /Xin ghi kèm mã yêu cầu và địa chỉ email bạn đã dùng\. Xin giữ kín đường dẫn đơn hàng: bất kỳ ai có đường dẫn đều mở được đơn hàng của bạn\.$/);
  // Shipping cost is shown before paying; no delivery time is promised in either language.
  assert.match(shipping!.body, /trước khi bạn trả tiền/);
  for (const topics of [en.support.topics, vi.support.topics]) {
    assert.equal(/\b\d+\s*(days?|weeks?|ngày|tuần)\b/i.test(topics.map((t) => t.body).join(" ")), false);
  }
  assert.ok(business!.body.includes(vi.header.businessPartners), "the page is named as the menu names it");
  // 18 Dec 2026 (founder): the shop addresses the customer as "bạn" everywhere, these pages too.
  for (const section of ["support", "orders", "checkout", "checkoutResult", "partners"] as const) {
    const text = leaves(vi[section], section).map(([, sentence]) => sentence).join(" ");
    assert.match(text, /\bbạn\b/i, section);
    assert.equal(/quý\s+khách|quý\s+vị/i.test(text), false, `${section} must not say the formal form`);
  }
  // One formal form only, anywhere on the site.
  assert.equal(/quý vị/i.test(JSON.stringify(vi)), false);
});

test("About promises only what the shop already promises, and names no single material for every piece", () => {
  for (const about of [en.about, vi.about]) {
    assert.equal(about.steps.length, 4);
    assert.equal(about.checks.length, 3);
  }
  const english = leaves(en.about, "about").map(([, sentence]) => sentence).join(" ");
  // No absolute or new commitment: no "every ... check", no inspection, no checking of names,
  // dates or line breaks, no delivery time.
  assert.equal(/\bevery\b|\bcheck(ed|s)?\b|inspect|guarantee|before it ships|line breaks?|Names and dates/i.test(english), false);
  assert.equal(/kiểm tra|bảo đảm|cam kết|ngắt dòng/i.test(leaves(vi.about, "about").map(([, sentence]) => sentence).join(" ")), false);
  // The three statements the rest of the site already makes.
  assert.deepEqual(en.about.checks, [
    "Made to order",
    "Made one piece at a time",
    "Personalized and custom pieces are made only after you approve the design",
  ]);
  assert.match(en.about.principleBody, /On personalized and custom pieces, you see the design and approve it before we make it\.$/);
  assert.match(vi.about.principleBody, /Với sản phẩm cá nhân hóa và thiết kế riêng, bạn xem bản thiết kế và duyệt trước khi chúng tôi làm\.$/);
  // Wherever the product is named in a title or lead, it is a clear keepsake: not crystal, not
  // glass, and not resin alone (a piece is made in resin or acrylic, depending on the design).
  for (const text of [en.site.titleDefault, en.site.description, en.site.cardDescription, en.about.lead, en.about.metaDescription]) {
    assert.match(text, /clear keepsakes/i, text);
    assert.equal(/\bglass\b|crystal/i.test(text), false, text);
    if (/resin/i.test(text)) assert.match(text, /resin or acrylic/i, text);
  }
  for (const text of [vi.site.titleDefault, vi.site.description, vi.site.cardDescription, vi.about.lead, vi.about.metaDescription]) {
    assert.match(text, /kỷ vật trong suốt/i, text);
    assert.equal(/thủy tinh|kính|pha lê/i.test(text), false, text);
    if (/resin/i.test(text)) assert.match(text, /resin hoặc acrylic/i, text);
  }
  // A-L8: the brand name is drawn with its language marked, in both sentences that use it.
  const page = read("src/app/about/page.tsx");
  assert.match(page, /const brandName = <span lang="vi">Thi Bút<\/span>;/);
  assert.match(page, /fillRich\(a\.nameQuestion, \{ name: brandName \}\)/);
  assert.match(page, /fillRich\(a\.together, \{ name: brandName \}\)/);
  for (const about of [en.about, vi.about]) {
    assert.match(about.nameQuestion, /\{name\}/);
    assert.match(about.together, /\{name\}/);
  }
});

test("checkout words: a refusal is said in the page's language, and never as an English sentence on a Vietnamese page", () => {
  const loader = read("src/app/shop/checkout/checkoutLoader.ts").replace(/\s+/g, " ");
  // The English wording is exactly what the loader returns, so the lookup cannot drift.
  for (const [key, pair] of Object.entries(en.checkout.empty)) {
    assert.ok(loader.includes(`title: "${pair.title}"`), `${key}: the loader's title`);
    assert.ok(loader.includes(`"${pair.message}"`), `${key}: the loader's message`);
    assert.equal(checkoutEmptyKey(pair.title), key);
  }
  // A-M5, the other way round: every refusal the loader can return is either worded in the
  // dictionary or named here as one of the paused Studio's (which get the general sentence).
  const STUDIO_ONLY_TITLES = [
    "Personalization Session Not Found",
    "Unauthorized Session",
    "Product Variant Required",
  ];
  const refusals = [...loader.matchAll(/status: "empty", title: "([^"]+)", message:\s*(?:"([^"]+)"|([^,]+?)\s*,?\s*\})/g)];
  assert.ok(refusals.length >= 8, `found ${refusals.length} refusals in the loader`);
  assert.equal(refusals.length, (loader.match(/status: "empty",/g) ?? []).length, "every refusal was read");
  const loaderTitles = [...new Set(refusals.map((m) => m[1]!))];
  for (const title of loaderTitles) {
    assert.ok(
      checkoutEmptyKey(title) !== null || STUDIO_ONLY_TITLES.includes(title),
      `the loader refuses with "${title}", which has no Vietnamese wording and is not a named Studio refusal`
    );
  }
  for (const title of STUDIO_ONLY_TITLES) assert.ok(loaderTitles.includes(title), `${title} is still in the loader`);
  // A fixed message under a worded title is the dictionary's message for that title. A
  // message that is not a fixed sentence (a pricing check's own words, A-L1) is allowed only
  // under these two titles, where the Vietnamese page shows the title's standing message.
  for (const [, title, fixed] of refusals) {
    const key = checkoutEmptyKey(title!);
    if (!key) continue;
    if (fixed) assert.equal(fixed, en.checkout.empty[key].message, title);
    else assert.ok(["itemUnavailable", "pricing"].includes(key), `${title} has a message that is not a fixed sentence`);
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

test("A-M1: the Pay button says why, in Vietnamese, for every answer the payment route can give", () => {
  const route = read("src/app/api/checkout/route.ts");
  const service = read("src/lib/services/CheckoutService.ts");
  // The statuses the route and the service can answer with (they are not changed here).
  const statuses = new Set<number>();
  for (const m of route.matchAll(/status: (\d{3})/g)) statuses.add(Number(m[1]));
  for (const m of service.matchAll(/new CheckoutHttpError\(\s*(\d{3})/g)) statuses.add(Number(m[1]));
  for (const expected of [400, 409, 429, 500, 503]) assert.ok(statuses.has(expected), `status ${expected}`);
  // The two fixed "cannot be bought" sentences are the ones the lookup knows.
  assert.equal(en.checkout.refusals.itemUnavailable, ITEM_UNAVAILABLE_MESSAGE);
  assert.equal(en.cartErrors.templateRefused, BUY_NOW_REFUSED_FOR_TEMPLATE);
  assert.match(service, /throw new CheckoutHttpError\(409, ITEM_UNAVAILABLE_MESSAGE\);/);
  assert.match(route, /\{ error: "Payment service is not configured" \},\s*\{ status: 503 \}/);

  // English page: exactly as before. The route's sentence, or the general one without it.
  assert.equal(payRefusalText(409, ITEM_UNAVAILABLE_MESSAGE, "en"), ITEM_UNAVAILABLE_MESSAGE);
  assert.equal(payRefusalText(503, "Payment service is not configured", "en"), "Payment service is not configured");
  assert.equal(payRefusalText(500, null, "en"), en.checkout.payFailed);

  // Vietnamese page: one sentence per reason, and none of them is English.
  const said = new Map<number, string>();
  for (const status of [...statuses].sort()) said.set(status, payRefusalText(status, "Some English sentence.", "vi"));
  assert.equal(said.get(429), vi.checkout.refusals.tooMany);
  assert.equal(said.get(503), vi.checkout.refusals.notOpen);
  for (const status of [400, 401, 403, 404, 409, 500]) {
    if (statuses.has(status)) assert.equal(said.get(status), vi.checkout.payFailed, `status ${status}`);
  }
  for (const sentence of said.values()) assert.equal(sentence.includes("Some English sentence."), false);
  // 409 with a fixed sentence: the reason and the way forward.
  assert.equal(payRefusalText(409, ITEM_UNAVAILABLE_MESSAGE, "vi"), vi.checkout.refusals.itemUnavailable);
  assert.equal(payRefusalText(409, BUY_NOW_REFUSED_FOR_TEMPLATE, "vi"), vi.cartErrors.templateRefused);
  assert.match(vi.cartErrors.templateRefused, /Cá nhân hóa với ảnh của bạn/);
  assert.match(vi.checkout.refusals.itemUnavailable, /quay lại giỏ hàng/);
  // 409 with another sentence (a cart already checked out): the general one.
  assert.equal(payRefusalText(409, "Cart has already been checked out", "vi"), vi.checkout.payFailed);
  // Too many attempts: wait. Payments not set up: do not say "try again"; say how to reach us.
  assert.match(vi.checkout.refusals.tooMany, /chờ một lát/);
  assert.equal(/thử lại/.test(vi.checkout.refusals.notOpen), false);
  assert.match(vi.checkout.refusals.notOpen, /Thanh toán trực tuyến chưa mở\..*support@thibut\.com/);
  assert.equal(/try again/i.test(en.checkout.refusals.notOpen), false);
  // No answer body at all (a proxy error page): still a sentence.
  assert.equal(payRefusalText(502, null, "vi"), vi.checkout.payFailed);
  // A-L2: the general "cannot check out" page does not send a Studio row to a cart it does not have.
  assert.equal(/cart/i.test(en.checkout.emptyGenericBody), false);
  assert.equal(/giỏ hàng/.test(vi.checkout.emptyGenericBody), false);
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
  // A-L5: a code is looked up among the wording's own entries only.
  assert.equal(orderStateText("constructor", "status", "vi"), "constructor");
  assert.equal(orderStateText("toString", "fulfilment", "en"), "toString");
  // A-L4: "fulfilled" is not said as "delivered"; only DELIVERED says so.
  assert.equal(vi.orders.status.FULFILLED, "Đã hoàn tất");
  const delivered = Object.entries({ ...vi.orders.status, ...vi.orders.fulfilment }).filter(([, word]) => /Đã giao/.test(word));
  assert.deepEqual(delivered.map(([code]) => code), ["DELIVERED"]);
});

test("A-L3: an order's date is the date in the business's time zone, written out in full in Vietnamese", () => {
  assert.equal(ORDER_TIME_ZONE, "America/Chicago");
  // 03:30 UTC on 2 Dec is the evening of 1 Dec in Chicago.
  const placed = new Date("2026-12-02T03:30:00Z");
  assert.equal(orderDateText(placed, "en"), "Dec 1, 2026");
  assert.equal(orderDateText(placed, "vi"), "1 tháng 12, 2026");
  assert.equal(/thg/.test(orderDateText(placed, "vi")), false);
  const orders = read("src/app/orders/page.tsx");
  assert.match(orders, /fill\(o\.placed, \{ date: orderDateText\(order\.createdAt, locale\) \}\)/);
  assert.equal(/new Intl\.DateTimeFormat/.test(orders), false, "the page formats dates in one place");
});

test("A-M2: every translated page has its own shared-link card; the default card claims no address", () => {
  assert.deepEqual(pageCard("vi", "/support", "Hỗ trợ", "Mô tả"), {
    title: "Hỗ trợ",
    description: "Mô tả",
    url: "/vi/support",
    siteName: "Thi Bút",
    locale: "vi_VN",
    alternateLocale: "en_US",
    type: "website",
  });
  assert.deepEqual(pageCard("en", "/support", "Support", null), {
    title: "Support",
    url: "/support",
    siteName: "Thi Bút",
    locale: "en_US",
    alternateLocale: "vi_VN",
    type: "website",
  });
  // A page whose text is English under /vi: an English card at the English address, no twin.
  assert.deepEqual(pageCard("en", "/terms", "Terms of Service", "The rules.", false), {
    title: "Terms of Service",
    description: "The rules.",
    url: "/terms",
    siteName: "Thi Bút",
    locale: "en_US",
    type: "website",
  });
  assert.deepEqual(sectionCard("info", "vi", "/support", "Hỗ trợ"), pageCard("vi", "/support", "Hỗ trợ"));
  // Held back: the English card, exactly as for a page with no Vietnamese version.
  assert.deepEqual(
    sectionCard("info", "vi", "/support", "Support", "Help.", ["foundation", "shopping"]),
    pageCard("en", "/support", "Support", "Help.", false)
  );

  // The default card: English, and no address of its own.
  const layout = read("src/app/layout.tsx");
  const card = /openGraph: \{([^}]*)\}/.exec(layout)?.[1] ?? "";
  assert.match(card, /title: en\.site\.titleDefault,/);
  assert.match(card, /locale: "en_US",/);
  assert.equal(/\burl:/.test(card), false, "the default card must not name an address");
  // A-L11: the organisation's logo is a file that exists.
  assert.match(layout, /logo: "https:\/\/thibut\.com\/thibut-logo\.png",/);
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "public/thibut-logo.png")));

  // Every page the checklist marks Done sets a card of its own (the home page writes its own).
  const withSectionCard: Array<[string, string]> = [
    ["src/app/shop/[division]/page.tsx", "shopping"],
    ["src/app/shop/[division]/[category]/page.tsx", "shopping"],
    ["src/app/shop/design/[slug]/page.tsx", "shopping"],
    ["src/app/verses/page.tsx", "shopping"],
    ["src/app/how-it-works/page.tsx", "shopping"],
    ["src/app/custom/page.tsx", "shopping"],
    ["src/app/shop/cart/page.tsx", "shopping"],
    ["src/app/support/page.tsx", "info"],
    ["src/app/about/page.tsx", "info"],
    ["src/app/business-partners/page.tsx", "info"],
    ["src/app/orders/page.tsx", "info"],
    ["src/app/shop/checkout/page.tsx", "info"],
    ["src/app/shop/checkout/success/page.tsx", "info"],
  ];
  for (const [file, section] of withSectionCard) {
    assert.ok(read(file).includes(`openGraph: sectionCard("${section}", requestLocale, `), file);
  }
  assert.match(read("src/app/page.tsx"), /openGraph: \{\s+title: t\.meta\.homeTitle,/);
  // A-L7: Terms and Legal are English under /vi, and their cards say so.
  for (const key of ["terms", "legal"]) {
    assert.ok(
      read(`src/app/${key}/page.tsx`).includes(
        `openGraph: pageCard("en", "/${key}", en.legalPages.${key}Title, en.legalPages.${key}Description, false),`
      ),
      key
    );
  }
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

/**
 * Every customer file docs/LANGUAGE_VERSIONS_CHECKLIST.md marks Done (rows 1 to 18). Terms
 * and Legal are not here: their text stays English on purpose.
 */
const TRANSLATED_FILES = [
  // L1: the frame, the home page and the error pages.
  "src/app/layout.tsx",
  "src/components/layout/Header.tsx",
  "src/components/layout/HeaderNavClient.tsx",
  "src/components/layout/Footer.tsx",
  "src/components/layout/LanguageSwitch.tsx",
  "src/components/layout/LanguageSuggestion.tsx",
  "src/components/layout/CartBadge.tsx",
  "src/app/page.tsx",
  "src/app/not-found.tsx",
  "src/app/error.tsx",
  "src/app/global-error.tsx",
  // L2: the shopping pages.
  "src/components/catalog/DesignCard.tsx",
  "src/components/catalog/ConceptRenderBadge.tsx",
  "src/components/catalog/DesignPurchasePanel.tsx",
  "src/components/catalog/CatalogPicture.tsx",
  "src/components/catalog/CatalogThumb.tsx",
  "src/app/shop/[division]/page.tsx",
  "src/app/shop/[division]/[category]/page.tsx",
  "src/app/shop/design/[slug]/page.tsx",
  "src/app/verses/page.tsx",
  "src/app/how-it-works/page.tsx",
  "src/app/custom/page.tsx",
  "src/app/shop/cart/page.tsx",
  // Batch A: the information pages.
  "src/app/support/page.tsx",
  "src/app/about/page.tsx",
  "src/app/business-partners/page.tsx",
  "src/app/orders/page.tsx",
  "src/app/orders/loading.tsx",
  "src/app/shop/checkout/page.tsx",
  "src/app/shop/checkout/loading.tsx",
  "src/app/shop/checkout/CheckoutViews.tsx",
  "src/app/shop/checkout/CheckoutButton.tsx",
  "src/app/shop/checkout/success/page.tsx",
] as const;

/**
 * Written text that is right in both languages. Anything else found in a translated file is
 * a sentence a Vietnamese visitor would read in English.
 */
const SAME_IN_BOTH_LANGUAGES = new Set([
  // The brand name, and its two halves on the About page.
  "Thi Bút",
  "ThiBút",
  "Thi",
  // The subject of the e-mail the founder receives; she sorts her inbox by it.
  "Business Partner Enquiry",
]);

test("guard: text written straight into a translated file, where the parser can see it (tags, spoken attributes, quoted wording)", () => {
  // What it finds (tests/written-english.ts says what it cannot).
  const finds = (source: string) => englishWrittenIn(source);
  assert.deepEqual(finds(`const a = <p>Need help with your order?</p>;`), ["Need help with your order?"]);
  // Beside an expression, with punctuation, with an entity, one word only.
  assert.deepEqual(finds(`const a = <p>Tracking number: {x}</p>;`), ["Tracking number:"]);
  assert.deepEqual(finds(`const a = <p>Need help? Email us (any time); we reply.</p>;`), ["Need help? Email us (any time); we reply."]);
  assert.deepEqual(finds(`const a = <p>Order History &amp; Library</p>;`), ["Order History Library"]);
  assert.deepEqual(finds(`const a = <b>Total</b>;`), ["Total"]);
  // Spoken attributes, of any length; and in an expression.
  assert.deepEqual(finds(`const a = <button aria-label="Close" title="x" />;`), ["Close"]);
  assert.deepEqual(finds(`const a = <img alt={\`Photo of \${name}\`} placeholder='Your name' />;`), ["Photo of …", "Your name"]);
  // Quoted wording: double, single, backtick, with a variable, lower case, two capitalised words.
  assert.deepEqual(finds(`const x = "Unable to initiate checkout. Please try again.";`), ["Unable to initiate checkout. Please try again."]);
  assert.deepEqual(finds(`const x = 'please wait a moment';`), ["please wait a moment"]);
  assert.deepEqual(finds("const x = `Order ${n} is waiting for payment`;"), ["Order … is waiting for payment"]);
  assert.deepEqual(finds(`const x = { label: "Return Home" };`), ["Return Home"]);
  // What it leaves alone.
  assert.deepEqual(finds(`const a = <p className="font-body-md text-body-md uppercase">{t.lead}</p>;`), []);
  assert.deepEqual(finds(`const c = "inline-flex w-full items-center justify-center min-h-12 rounded";`), []);
  assert.deepEqual(finds(`console.error("Failed to load the orders page", error);`), []);
  assert.deepEqual(finds(`// A sentence in a comment is not text.\n/* Nor is this one here. */\nconst a = 1;`), []);
  assert.deepEqual(finds(`import x from "@/lib/some module name";\nconst k = { "Some Key Name": 1 };\ntype T = "one two three";`), []);
  assert.deepEqual(finds(`"use client";\nconst href = "/checkout/success?order=1";\nconst w = "single";`), []);

  for (const file of TRANSLATED_FILES) {
    const source = read(file);
    assert.deepEqual(
      englishWrittenIn(source, file).filter((text) => !SAME_IN_BOTH_LANGUAGES.has(text)),
      [],
      `${file} has text written in that a Vietnamese visitor would read in English`
    );
    // The global error page replaces the layout, so it has no language provider and builds
    // its own address (tests/language-versions.test.ts covers it).
    if (file !== "src/app/global-error.tsx") {
      assert.equal(/from "next\/link"/.test(source), false, `${file} keeps the visitor's language on links`);
    }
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
  for (const file of ["src/app/orders/page.tsx", "src/app/shop/checkout/page.tsx", "src/app/shop/checkout/success/page.tsx"]) {
    assert.match(read(file), /robots: \{ index: false, follow: false \}/, file);
  }
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /\.\.\.inBothLanguages\('info', '\/business-partners', 'monthly', 0\.6\),/);
  assert.match(sitemap, /\.\.\.inBothLanguages\('info', '\/support', 'monthly', 0\.5\),/);

  // The site's defaults no longer describe the old calligraphy studio, in either language.
  const layout = read("src/app/layout.tsx");
  assert.match(layout, /export async function generateMetadata\(\): Promise<Metadata>/);
  assert.match(layout, /default: t\.site\.titleDefault,/);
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

test("checkout: only words changed; the request, the totals and who may see an order are as they were", () => {
  const button = read("src/app/shop/checkout/CheckoutButton.tsx");
  assert.match(button, /const pageLocale = sectionLocale\("info", useLocale\(\)\);/);
  assert.match(button, /setErrorMessage\(payRefusalText\(res\.status, serverSentence, pageLocale\)\);/);
  // The request it sends is what it was: the same address, method and body.
  assert.match(button, /fetch\("\/api\/checkout", \{\s+method: "POST",\s+headers: \{ "Content-Type": "application\/json" \},\s+body: JSON\.stringify\(payload\),/);
  const page = read("src/app/shop/checkout/page.tsx");
  // Names and badges are changed on a copy for display; the totals are summed from the same quotes.
  assert.match(page, /const lines = loadedLines\.map\(\(line\) => \{/);
  assert.match(page, /for \(const line of lines\) \{\s+artworkTotalMinor \+= line\.quote\.artworkMinor;/);
  assert.match(page, /checkoutPayload=\{checkoutPayload\}/);
  // The loader gained one display-only field and nothing else reads it.
  const loader = read("src/app/shop/checkout/checkoutLoader.ts");
  assert.match(loader, /catalogRefs\?: \{ designId: string; designSlug: string; productId: string; productSlug: string \};/);
  for (const file of ["src/app/api/checkout/route.ts", "src/lib/services/CheckoutService.ts", "src/app/actions/cart.ts"]) {
    assert.equal(read(file).includes("catalogRefs"), false, file);
  }
  // The result page still decides who may see an order before it shows anything.
  const result = read("src/app/shop/checkout/success/page.tsx");
  assert.ok(result.indexOf("const ownsOrder = Boolean(") < result.indexOf("if (dbOrder && !ownsOrder) {"));
  // The e2e smoke test looks for this heading in English.
  assert.equal(en.checkoutResult.confirmedTitle, "Payment Confirmed");
});
