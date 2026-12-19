/**
 * The Vietnamese shop's voice (founder's decision, 18 December 2026): the customer is "bạn"
 * everywhere, never "quý khách". Before that day transactional pages said "quý khách" and
 * browsing pages "bạn"; a customer following one order met both.
 *
 * Also here: a stored copy of the earlier reviewed wording is brought up to date by the fill
 * (and only that copy), and the consent wording got a new version without touching what an
 * earlier request recorded.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { en } from "@/i18n/en";
import { vi } from "@/i18n/vi";
import { DESIGN_REFERENCE, CATEGORY_REFERENCE, PRODUCT_REFERENCE } from "@/lib/catalog/vietnameseReference";
import { SUPERSEDED_DESIGN_VIETNAMESE } from "@/lib/catalog/vietnameseSuperseded";
import { planVietnameseFill, type StoredVietnamese } from "@/lib/catalog/vietnameseText";
import { CONSENT_TEXT_RECORD, consentSentences, consentTextHash, consentTextVersion, decideConsent } from "@/lib/custom-orders/consent-text";
import { consentLocaleFromEvent } from "@/lib/custom-orders/consent-event";
import { customerText } from "@/lib/custom-orders/customer-words";
import { blockCaption } from "@/lib/keepsake-editor/block-view";

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const FORMAL = /quý\s+khách|quý\s+vị|kính\s+(chào|gửi|mời|thưa)|trân\s+trọng/i;

function leaves(value: unknown, at: string): [string, string][] {
  if (typeof value === "string") return [[at, value]];
  if (Array.isArray(value)) return value.flatMap((item, index) => leaves(item, `${at}[${index}]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) => leaves(item, `${at}.${key}`));
  }
  return [];
}

test("voice: no customer sentence in the dictionary uses the formal form, and the transactional pages say bạn", () => {
  const sentences = leaves(vi, "vi");
  assert.ok(sentences.length > 500, "the whole dictionary is read");
  for (const [key, sentence] of sentences) assert.equal(FORMAL.test(sentence), false, `${key}: ${sentence}`);
  // The surfaces that said "quý khách" before now address the customer directly.
  for (const section of ["cart", "checkout", "checkoutResult", "orders", "support", "requestPage", "requestForm", "received", "privatePage", "requestEmails"] as const) {
    const text = leaves(vi[section], section).map(([, sentence]) => sentence).join(" ");
    assert.match(text, /\bbạn\b/i, section);
  }
  assert.equal(vi.requestEmails.greeting, "Chào bạn,");
  assert.equal(vi.requestEmails.greetingNamed, "Chào {name},");
  assert.equal(vi.checkoutResult.thankYou, "Cảm ơn bạn");
});

test("voice: the files that hold Vietnamese customer text have no formal form left, comments included", () => {
  for (const file of [
    "src/i18n/vi.ts",
    "src/i18n/checkoutText.ts",
    "src/i18n/uploadText.ts",
    "src/i18n/cartErrors.ts",
    "src/lib/custom-orders/customer-text.vi.ts",
    "src/lib/custom-orders/emails.ts",
    "src/lib/custom-orders/verses.ts",
    "src/lib/catalog/vietnameseReference.ts",
    "src/lib/keepsake-editor/block-view.ts",
  ]) {
    const source = read(file).replace(/Never "quý khách"\./, "");
    assert.equal(FORMAL.test(source), false, file);
  }
  for (const reference of [CATEGORY_REFERENCE, PRODUCT_REFERENCE, DESIGN_REFERENCE]) {
    for (const [slug, text] of reference) {
      assert.equal(FORMAL.test(`${text.name.vietnamese} ${text.description?.vietnamese ?? ""}`), false, slug);
    }
  }
  assert.deepEqual(blockCaption("sample", "vi"), ["Mẫu tham khảo.", "Sản phẩm của bạn được làm với ảnh của chính bạn."]);
});

test("voice: every customer-text sentence, in each of its states, says bạn and keeps its promise", () => {
  const text = customerText("vi");
  const english = customerText("en");
  const spoken: string[] = [];
  for (const [name, value] of Object.entries(text)) {
    if (typeof value === "string") spoken.push(value);
    else if (Array.isArray(value)) spoken.push(...leaves(value, name).map(([, sentence]) => sentence));
    else if (value && typeof value === "object") spoken.push(...leaves(value, name).map(([, sentence]) => sentence));
  }
  spoken.push(
    ...text.depositRuleSentences(10),
    ...text.personalizedFormPaymentSentences(true, 10, "$5.00", true),
    ...text.personalizedFormPaymentSentences(true, 10, "$5.00", false),
    ...text.personalizedFormPaymentSentences(false, 10, "$5.00", false),
    text.changeDepositSentence(10, "$5.00", true),
    text.changeDepositSentence(10, "$5.00", false),
    text.formTermsEnding(true),
    text.formTermsEnding(false),
    text.personalizedTermsText(true),
    text.personalizedTermsText(false),
    ...consentSentences("vi")
  );
  assert.ok(spoken.length > 60);
  for (const sentence of spoken) assert.equal(FORMAL.test(sentence), false, sentence);

  // The promises say what they said: only the form of address moved.
  assert.equal(text.DEPOSIT_REFUND_POLICY, "Nếu chúng tôi không thể giao bản thiết kế, tiền đặt cọc của bạn được hoàn lại.");
  const rule = text.depositRuleSentences(10);
  assert.equal(rule.length, english.depositRuleSentences(10).length);
  assert.equal(rule[0], "Việc thiết kế bắt đầu sau khi bạn đặt cọc 10% trên báo giá.");
  assert.equal(rule[1], "Tiền đặt cọc được tính vào giá cuối cùng của bạn.");
  assert.equal(rule[2], "Nếu bạn quyết định không tiếp tục sau khi công việc đã bắt đầu, tiền đặt cọc không được hoàn lại.");
  assert.match(text.PERSONALIZE_BUTTONS_NOTE, /đúng như hình/);
  assert.match(vi.received.requestLead, /không có khoản nào bị tính, trước khi bạn đồng ý với báo giá\.$/);
  assert.match(vi.requestPage.lead, /không sản xuất gì cho đến khi bạn duyệt bản thiết kế\.$/);
  assert.match(vi.design.renderNote, /bạn duyệt trước khi chúng tôi làm\.$/);
  assert.equal(vi.formErrors.consentRights, "Vui lòng xác nhận bạn có quyền sử dụng những gì đã gửi.");
  assert.equal(vi.formErrors.consentPhoto, "Vui lòng đồng ý với cách ảnh của bạn được sử dụng.");
  // English is untouched by this change.
  assert.match(en.requestPage.lead, /nothing is made until you approve the design\.$/);
});

function stored(description: string | null, descriptionFor: string | null, name: string | null = null, nameFor: string | null = null): StoredVietnamese {
  return { name, nameFor, description, descriptionFor };
}

test("stored text: an untouched copy of the earlier wording is brought up to date; anything a person typed is left alone", () => {
  const slug = "salon-qr-counter-sign";
  const reference = DESIGN_REFERENCE.get(slug)!;
  const superseded = SUPERSEDED_DESIGN_VIETNAMESE.get(slug)!;
  const earlier = superseded.description![0]!;
  const current = reference.description!.vietnamese;
  assert.match(earlier, /quý khách/);
  assert.equal(FORMAL.test(current), false);
  // The earlier wording differs from the current one only in the form of address.
  assert.equal(earlier.replaceAll("quý khách", "bạn"), current);

  const english = { name: reference.name.english, description: reference.description!.english };
  const base = { kind: "DESIGN" as const, label: slug, english, reference, superseded };
  const full = (description: string, descriptionFor: string) => stored(description, descriptionFor, reference.name.vietnamese, english.name);
  const plan = planVietnameseFill([
    { ...base, rowId: "untouched", stored: full(earlier, english.description) },
    { ...base, rowId: "spaced", stored: full(`  ${earlier}  `, english.description) },
    { ...base, rowId: "edited", stored: full(earlier.replace("Đế đèn", "Chân đèn"), english.description) },
    { ...base, rowId: "current", stored: full(current, english.description) },
    { ...base, rowId: "for-older-english", stored: full(earlier, "An older English description.") },
    { ...base, rowId: "english-changed", english: { ...english, description: "Rewritten by the founder." }, stored: full(earlier, english.description) },
    { ...base, rowId: "no-list", superseded: null, stored: full(earlier, english.description) },
    { ...base, rowId: "empty", stored: null },
  ]);
  assert.deepEqual(
    plan.map((write) => [write.rowId, write.filled, write.replaced, write.change.description?.text ?? null]),
    [
      ["untouched", [], ["description"], current],
      ["spaced", [], ["description"], current],
      ["empty", ["name", "description"], [], current],
    ]
  );
  // The English it is written for goes with it, and the name is not in the change.
  assert.deepEqual(plan[0]!.change, { description: { text: current, english: english.description } });
  // A second run finds the current wording and does nothing.
  assert.deepEqual(planVietnameseFill([{ ...base, rowId: "again", stored: full(current, english.description) }]), []);

  // Every design whose description changed has its earlier wording listed, and only those.
  assert.equal(SUPERSEDED_DESIGN_VIETNAMESE.size, 8);
  for (const [design, list] of SUPERSEDED_DESIGN_VIETNAMESE) {
    const now = DESIGN_REFERENCE.get(design)?.description?.vietnamese;
    assert.ok(now, design);
    for (const wording of list.description ?? []) {
      assert.notEqual(wording, now, design);
      assert.equal(wording.replaceAll("quý khách", "bạn"), now, design);
    }
  }
  assert.match(read("src/lib/catalog/vietnameseFill.ts"), /superseded: SUPERSEDED_DESIGN_VIETNAMESE\.get\(row\.slug\) \?\? null,/);
  assert.match(read("scripts/fill-vietnamese-text.ts"), /update earlier wording: \$\{write\.replaced\.join\(", "\)\}/);
});

test("consent wording: a new Vietnamese version, English unchanged, and an earlier request's record still reads", () => {
  assert.equal(CONSENT_TEXT_RECORD.vi.date, "2026-12-18");
  assert.equal(CONSENT_TEXT_RECORD.vi.hash, consentTextHash("vi"));
  assert.notEqual(CONSENT_TEXT_RECORD.vi.hash, "f691da0fe540ec49", "a version is never reused");
  assert.equal(CONSENT_TEXT_RECORD.en.date, "2026-12-01");
  assert.equal(CONSENT_TEXT_RECORD.en.hash, "b3032bd13fa3fe3a");
  // A form drawn before the change carries the old version: it is asked to reload, never guessed.
  const before = "vi@2026-12-01#f691da0fe540ec49";
  assert.deepEqual(decideConsent({ shownLocale: "vi", shownVersion: before, serverLocale: "vi" }), { ok: false });
  assert.deepEqual(decideConsent({ shownLocale: "vi", shownVersion: consentTextVersion("vi"), serverLocale: "vi" }), {
    ok: true,
    locale: "vi",
    version: consentTextVersion("vi"),
    basis: "form",
  });
  // A request recorded under the old version keeps it, and its language is still read from it.
  assert.equal(consentLocaleFromEvent({ consentLocale: "vi", consentText: before }), "vi");
  assert.equal(consentLocaleFromEvent({ consentText: before }), "vi");
});
