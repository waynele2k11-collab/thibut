/**
 * A Personalized design whose own form is not open (its template is on but cannot be sold
 * just now) is shown as made to order: a starting price from the price list, the sizes, what
 * happens next, and one button that asks for it. Until 18 December 2026 that page said "This
 * design is being updated; please check back", with no price and no size, and the visitors
 * who had clicked through from a post about the salon counter sign met a dead end.
 * (No database, no browser.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fill } from "@/i18n/dictionaries";
import { en } from "@/i18n/en";
import { localePath } from "@/i18n/locale";
import { vi } from "@/i18n/vi";
import { lowestPriceLabel, lowestPriceMinor, startingPriceLine } from "@/lib/catalog/startingPrice";
import * as customerText from "@/lib/custom-orders/customer-text";
import { startingChoice } from "@/lib/custom-orders/request-start";

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const withoutComments = (source: string) =>
  source
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

/** Every sentence of a dictionary, with where it is. */
function sentences(node: unknown, where = ""): Array<[string, string]> {
  if (typeof node === "string") return [[where, node]];
  if (Array.isArray(node)) return node.flatMap((item, index) => sentences(item, `${where}[${index}]`));
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([key, value]) => sentences(value, where ? `${where}.${key}` : key));
  }
  return [];
}

const PAGE = "src/app/shop/design/[slug]/page.tsx";

test("the starting price is the lowest price in the price list, never a typed number", () => {
  // Today's list: $49, $79, $129, $249. Order does not matter, and it is exact (BigInt).
  assert.equal(lowestPriceMinor([7900n, 4900n, 24900n, 12900n]), 4900n);
  assert.equal(lowestPriceLabel([7900n, 4900n, 24900n, 12900n]), "$49.00");
  assert.equal(lowestPriceLabel([12900n]), "$129.00");
  // The founder changes the list: the line follows it.
  assert.equal(lowestPriceLabel([5900n, 8900n]), "$59.00");
  // A size with no price yet (0), a negative amount or a missing one is not a price to quote.
  assert.equal(lowestPriceLabel([0n, 4900n, null, undefined, -100n]), "$49.00");
  assert.equal(lowestPriceMinor([0n, null, undefined]), null);
  assert.equal(lowestPriceLabel([]), null);

  // The line, in both languages; with no price there is no number, and it says so.
  assert.equal(startingPriceLine(en.design, "$49.00"), "From $49.00");
  assert.equal(startingPriceLine(vi.design, "$49.00"), "Giá từ $49.00");
  assert.equal(startingPriceLine(en.design, null), "Price on request");
  assert.equal(startingPriceLine(vi.design, null), "Giá theo yêu cầu");
  assert.equal(startingPriceLine(vi.design, undefined), "Giá theo yêu cầu");
  assert.equal(fill(en.design.fromPrice, { price: "$49.00" }), "From $49.00");
  for (const words of [en.design, vi.design]) {
    assert.match(words.fromPrice, /\{price\}/);
    assert.equal(/\d/.test(words.fromPrice + words.priceOnRequest), false, "no number is written into the words");
  }
  const lib = read("src/lib/catalog/startingPrice.ts");
  assert.equal(/49|\$/.test(withoutComments(lib)), false, "no price in the code either");

  // The catalog hands the page that label, from the sizes the page lists and no others.
  const catalog = read("src/lib/catalog/keepsakeCatalog.ts");
  assert.match(catalog, /fromLabel: string \| null;\n\}/);
  assert.match(
    catalog,
    /const shownIds = new Set\(sizes\.map\(\(size\) => size\.variantId\)\);[\s\S]*?fromLabel: lowestPriceLabel\(\s+product\.variants\.filter\(\(variant\) => shownIds\.has\(variant\.id\)\)\.map\(\(variant\) => variant\.baseRetailMinor\)\s+\),/
  );
});

test("the page: starting price, sizes with prices, three steps, one request button; never 'check back'", () => {
  const page = read(PAGE);
  const from = page.indexOf('standing.state !== "none" ? (');
  const to = page.indexOf("buttons.buyNow && buyable && !paymentsOpen ?");
  assert.ok(from > 0 && to > from);
  const block = page.slice(from, to);

  // (a) the starting price, computed
  assert.match(block, /\{d\.madeToOrderTitle\}/);
  assert.match(block, /<p data-starting-price[^>]*>\s+\{startingPriceLine\(d, buyable\?\.fromLabel\)\}/);
  // (b) the sizes the product offers, to read: name with real dimensions, and its price
  assert.match(block, /\{buyable && buyable\.sizes\.length > 0 && \(/);
  assert.match(block, /<span>\{sizeRowLabel\(\{ name: size\.size, label: size\.label \}\)\}<\/span>\s+<span>\{size\.singleLabel\}<\/span>/);
  assert.match(block, /\{d\.listPriceNote\}/);
  assert.equal(/<input|<select|<button|onClick/.test(block), false, "read-only: nothing to choose and nothing to buy here");
  // (c) what happens next: the customer's details, then the Custom Design page's own quote
  // and approval steps, so each promise is written once
  assert.match(page, /const nextSteps = \[d\.sendDetailsStep, t\.custom\.steps\[2\], t\.custom\.steps\[4\]\];/);
  assert.match(block, /\{d\.nextStepsTitle\}/);
  assert.match(block, /\{nextSteps\.map\(\(\[title, body\], index\) => \(/);
  assert.deepEqual(en.custom.steps[2], [customerText.HOW_IT_WORKS_QUOTE_STEP.title, customerText.HOW_IT_WORKS_QUOTE_STEP.description]);
  assert.equal(en.custom.steps[4][1], customerText.HOW_IT_WORKS_REVIEW_STEP);
  assert.match(en.custom.steps[4][1], /Nothing is produced until you approve\.$/);
  assert.match(vi.custom.steps[4][1], /Chúng tôi không sản xuất gì cho đến khi bạn duyệt\.$/);
  assert.match(vi.custom.steps[2][1], /trước khi bạn trả bất kỳ khoản nào/);
  // (d) one button, to the request form with this design; and it is free to ask
  assert.equal((block.match(/<Link /g) ?? []).length, 1);
  assert.match(block, /<Link href=\{customRequestHref\} className=\{PRIMARY_LINK\}>\s+\{d\.requestThisDesign\}/);
  assert.match(block, /\{d\.requestFreeNote\}/);
  assert.equal(en.design.requestThisDesign, "Request This Design");
  assert.equal(vi.design.requestThisDesign, "Yêu cầu mẫu này");
  // The link keeps the visitor's language: the page's Link is the shop's own, which puts /vi
  // in front on a Vietnamese page and leaves the design's name in the address alone.
  assert.match(page, /^import Link from "@\/i18n\/Link";$/m);
  assert.match(page, /const customRequestHref = `\/custom\/request\?design=\$\{encodeURIComponent\(design\.slug\)\}`;/);
  assert.equal(localePath("vi", "/custom/request?design=salon-qr-counter-sign"), "/vi/custom/request?design=salon-qr-counter-sign");
  assert.equal(localePath("en", "/custom/request?design=salon-qr-counter-sign"), "/custom/request?design=salon-qr-counter-sign");

  // The reference-picture note and the material line stay on the page, above the block.
  assert.ok(page.indexOf("{sampleNote}") > 0 && page.indexOf("{material.label}: </span>") < from);

  // The old sentence is gone, and nothing a customer can read tells them to come back later.
  assert.equal(/beingUpdated/.test(page), false);
  const comeBack = /check back|come back|being updated|quay lại sau|đang được cập nhật|trở lại sau/i;
  for (const [where, sentence] of [...sentences(en), ...sentences(vi)]) {
    assert.equal(comeBack.test(sentence), false, `${where}: ${sentence}`);
  }
  assert.equal("beingUpdated" in en.design, false);
  assert.equal("beingUpdated" in vi.design, false);
  for (const file of ["src/lib/custom-orders/customer-text.ts", "src/lib/custom-orders/customer-text.vi.ts"]) {
    assert.equal(/BEING_UPDATED|being updated|đang được cập nhật/.test(read(file)), false, file);
  }
});

test("the new sentences promise nothing new, and both languages have every one of them", () => {
  const keys = ["madeToOrderTitle", "fromPrice", "priceOnRequest", "listPriceNote", "nextStepsTitle", "sendDetailsStep", "requestFreeNote"] as const;
  for (const key of keys) {
    for (const [name, words] of [["en", en.design], ["vi", vi.design]] as const) {
      const value = words[key];
      const texts = typeof value === "string" ? [value] : value;
      assert.ok(texts.length > 0, `${name}.${key}`);
      for (const text of texts) assert.ok(text.trim().length > 0, `${name}.${key}`);
    }
  }
  assert.equal(en.design.sendDetailsStep.length, 2);
  assert.equal(vi.design.sendDetailsStep.length, 2);
  // None of them speaks of a deposit, a refund, a delivery date or a guarantee: those are
  // said by the quote step and by the request form, in their one wording.
  const own = keys.flatMap((key) => [en.design[key], vi.design[key]]).flat();
  for (const sentence of own) {
    assert.equal(/deposit|refund|guarantee|days|within|đặt cọc|hoàn tiền|bảo đảm|cam kết|trong vòng|ngày/i.test(sentence), false, sentence);
  }
  // The price shown is the list price; the quote is what confirms the customer's own.
  assert.match(en.design.listPriceNote, /Your quote confirms the price for your piece\.$/);
  assert.match(vi.design.listPriceNote, /Báo giá sẽ xác nhận giá cho sản phẩm của bạn\.$/);
  assert.match(en.design.requestFreeNote, /^Asking is free\./);
  assert.match(vi.design.requestFreeNote, /^Gửi yêu cầu không mất phí\./);
});

test("the request form, opened from a design: it says which design, and starts on that design's collection and occasion", () => {
  const divisions = [
    { slug: "personal", occasions: ["wedding", "parents-family"] },
    { slug: "business", occasions: ["grand-opening", "business-signage"] },
    { slug: "living", occasions: ["feng-shui"] },
  ];
  // The salon counter sign: Business, Business Signage (not the form's first choice, Personal, Wedding).
  assert.deepEqual(startingChoice(divisions, "business", "business-signage"), { division: "business", occasion: "business-signage" });
  // A category the form does not offer (hidden, or renamed since): the collection, its first occasion.
  assert.deepEqual(startingChoice(divisions, "business", "retired-category"), { division: "business", occasion: null });
  assert.deepEqual(startingChoice(divisions, "business", null), { division: "business", occasion: null });
  // A collection the form does not offer, or no design: the form's usual start.
  assert.deepEqual(startingChoice(divisions, "altar", "ancestral-altars"), { division: null, occasion: null });
  assert.deepEqual(startingChoice(divisions, null, "wedding"), { division: null, occasion: null });
  assert.deepEqual(startingChoice([], "business", "grand-opening"), { division: null, occasion: null });

  const page = read("src/app/custom/request/page.tsx");
  // Which design: its picture and its name in the page's language, above the form.
  const shownAt = page.indexOf("{preselectedDesign && (");
  assert.ok(shownAt > 0 && shownAt < page.indexOf("<CustomRequestForm"));
  assert.match(page, /<section\s+data-chosen-design/);
  assert.match(page, /<CatalogThumb src=\{preselectedDesign\.imageUrl\} alt="" sizes="80px" \/>/);
  assert.match(page, /\{designTitles\.get\(preselectedDesign\.id\) \?\? preselectedDesign\.title\}/);
  assert.match(page, /\{t\.requestPage\.chosenDesignLabel\}/);
  assert.match(page, /\{t\.requestPage\.chosenDesignNote\}/);
  for (const words of [en.requestPage, vi.requestPage]) {
    assert.ok(words.chosenDesignLabel.trim() && words.chosenDesignNote.trim());
  }
  assert.equal(/quý\s+khách/i.test(vi.requestPage.chosenDesignLabel + vi.requestPage.chosenDesignNote), false);
  // Only a public design found by its name in the address is ever shown (as before).
  assert.match(page, /wantedSlug \? customRequestStore\.findPublicDesignsBySlugs\(\[wantedSlug\]\) : Promise\.resolve\(\[\]\)/);
  // The start: from the design's own collection and category; a failed look-up changes nothing.
  assert.match(page, /await getCatalogDesign\(preselectedDesign\.slug, locale\)\.catch\(\(\) => null\)/);
  assert.match(page, /startDivisionSlug=\{start\.division\}\s+startOccasionSlug=\{start\.occasion\}/);
  const form = read("src/components/custom/CustomRequestForm.tsx");
  assert.match(form, /useState\(echoed\("division", startDivisionSlug \?\? divisions\[0\]\?\.slug \?\? ""\)\)/);
  assert.match(form, /\(division === startDivisionSlug \? startOccasionSlug : null\) \?\? occasions\[0\]\?\.slug \?\? OTHER_OCCASION/);
  // It is only where the fields start: what the form posts, and what the server checks, is unchanged.
  assert.equal(/startDivisionSlug|startOccasionSlug/.test(read("src/app/custom/request/actions.ts")), false);
});
