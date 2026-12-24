/**
 * Batch B of docs/LANGUAGE_VERSIONS_CHECKLIST.md: the request path in Vietnamese.
 * Part 1: the forms and their refusals, the customer's sentences about deposits and approval,
 * photo uploads, the request remembering its language, and the "request" release switch
 * (held back as shipped). Part 2 (the private order page and the emails) is
 * tests/language-versions-b2.test.ts.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fill, getDictionary } from "@/i18n/dictionaries";
import { en } from "@/i18n/en";
import { RELEASED_VI_SECTIONS, VI_SECTIONS, isReleased, sectionAlternates, sectionLocale } from "@/i18n/release";
import { uploadCode, uploadCodeText, uploadRefusalText, uploadWords } from "@/i18n/uploadText";
import { vi } from "@/i18n/vi";
import * as englishText from "@/lib/custom-orders/customer-text";
import * as vietnameseText from "@/lib/custom-orders/customer-text.vi";
import { customerText, customerTextNames } from "@/lib/custom-orders/customer-words";
import { consentRecord, consentTextVersion, type ConsentChoice } from "@/lib/custom-orders/consent-text";
import { RECEIVED_PATH, receivedAddress } from "@/lib/custom-orders/form-state";
import { parsePersonalizeForm } from "@/lib/custom-orders/personalize-form";
import { NOTES_MAX, formWords, parseCustomRequestForm } from "@/lib/custom-orders/request-form";
import { siteLocaleOr } from "@/lib/custom-orders/request-locale";
import {
  REQUEST_LOCALE_MISSING_LOG,
  requestLocaleAccess,
  requestLocaleFailedLog,
  type RequestLocaleDb,
} from "@/lib/custom-orders/request-locale-access";
import { DEFAULT_CUSTOM_ORDER_SETTINGS } from "@/lib/custom-orders/settings";
import { formatLimits } from "@/lib/custom-orders/size";
import { DESIGN_REQUEST_STATUSES, DESIGN_STATUS_LABEL, ORDER_STATUS_LABEL, customerView } from "@/lib/custom-orders/status";
import { submitCustomRequest, type SubmitRequestDeps } from "@/lib/custom-orders/submit-request";
import { personalizeReceivedPath } from "@/lib/custom-orders/template-rules";
import { MAX_UPLOAD_FILE_LABEL } from "@/lib/custom-orders/upload-rules";
import { FakeCustomRequestStore, FakeNotifier, validForm } from "./helpers/custom-order-fakes";
import { englishWrittenIn } from "./written-english";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** The dictionary sections Batch B added. */
const SECTIONS = [
  "requestPage",
  "requestForm",
  "formErrors",
  "uploads",
  "personalizePage",
  "personalizeForm",
  "received",
  "privatePage",
  "requestEmails",
] as const;

function leaves(value: unknown, prefix: string): Array<[string, string]> {
  if (typeof value === "string") return [[prefix, value]];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => leaves(child, `${prefix}.${key}`));
}
const marks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
/** Words only a Vietnamese sentence has: a letter with a tone or vowel mark, or đ. */
const VIETNAMESE = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;

// ───────────────────────────────────────────────── the dictionaries

test("Batch B dictionaries: the same keys and marks, every sentence really Vietnamese, the customer addressed as bạn", () => {
  for (const section of SECTIONS) {
    const english = leaves(en[section], section);
    const vietnamese = new Map(leaves(vi[section], section));
    assert.deepEqual([...vietnamese.keys()].sort(), english.map(([key]) => key).sort(), section);
    for (const [key, sentence] of english) {
      const translated = vietnamese.get(key)!;
      assert.ok(sentence.trim() && translated.trim(), `${key} is empty`);
      assert.deepEqual(marks(translated), marks(sentence), `${key}: the {marks} differ`);
      assert.notEqual(translated, sentence, `${key} reads the same in both languages`);
      assert.equal(translated, translated.normalize("NFC"), `${key}: tone marks must be precomposed`);
      if (translated.replace(/\{\w+\}/g, "").split(/\s+/).length >= 3) {
        assert.match(translated, VIETNAMESE, `${key} does not look Vietnamese`);
      }
      assert.equal(/quý\s+vị|quý\s+khách/i.test(translated), false, `${key}: the customer is "bạn" (18 Dec 2026)`);
      if (/Thi Bút/.test(sentence)) assert.match(translated, /Thi Bút/, key);
    }
  }
});

// ───────────────────────────────────────────────── the customer's sentences (the promises)

/** Each function of customer-text.ts with arguments that reach every branch. */
const CALLS: Record<string, unknown[][]> = {
  depositRuleSentences: [[10], [25]],
  formPaymentSentences: [[true, 10], [false, 10]],
  formTermsEnding: [[true], [false]],
  customerHeadline: DESIGN_REQUEST_STATUSES.flatMap((status) => [[status, true], [status, false]]),
  changeDepositSentence: [[10, "$14.90", true], [10, "$14.90", false]],
  payDepositButtonLabel: [["$14.90"]],
  personalizedPayDepositButtonLabel: [["$14.90"]],
  payChangeDepositButtonLabel: [["$14.90"]],
  resumeChangePaymentButtonLabel: [["$14.90"]],
  payBalanceButtonLabel: [["$134.10"]],
  orderNumberSentence: [["TBO-A1B2C3D4"]],
  depositsCreditedSentence: [["$14.90"]],
  personalizedDepositSentences: [[10, "$14.90"]],
  personalizedFormPaymentSentences: [[false, 10, "$14.90"], [true, 10, "$14.90", true], [true, 10, "$14.90", false]],
  personalizedTermsText: [[true], [false]],
  photoSwapRuleSentence: [
    [{ freeSwaps: 1, maxSwaps: 3, charged: true, percent: 10, amount: "$14.90" }],
    [{ freeSwaps: 2, maxSwaps: 1, charged: false, percent: 10, amount: "" }],
    [{ freeSwaps: 0, maxSwaps: 3, charged: true, percent: 10, amount: "" }],
  ],
  photoSwapsLeftSentence: [[0], [1], [2]],
  personalizedHeadline: DESIGN_REQUEST_STATUSES.flatMap((status) => [
    [status, true, true],
    [status, true, false],
    [status, false, false],
  ]),
};
/** Sentences the shopping pages already show in Vietnamese with "bạn" (phase L2), reused here. */
const FROM_THE_SHOPPING_PAGES = new Set(["HOW_IT_WORKS_QUOTE_STEP", "HOW_IT_WORKS_REVIEW_STEP"]);

const numbersIn = (text: string) => (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/[.,]/g, "")).sort();

test("customer-text: the Vietnamese module carries exactly the same names as the English one", () => {
  assert.deepEqual(customerTextNames("vi"), customerTextNames("en"));
  const text = customerText("vi") as unknown as Record<string, unknown>;
  const english = customerText("en") as unknown as Record<string, unknown>;
  assert.equal(customerText(), customerText("en"));
  assert.equal(english.NO_PAYMENT_NOW, englishText.NO_PAYMENT_NOW, "English is customer-text.ts itself");
  for (const name of customerTextNames("en")) {
    assert.equal(typeof text[name], typeof english[name], name);
    if (typeof english[name] === "function") assert.ok(CALLS[name], `${name}: add its arguments to CALLS so both languages are compared`);
  }
  // The type check is what stops a missing name from compiling.
  assert.match(read("src/lib/custom-orders/customer-words.ts"), /const VIETNAMESE: CustomerText = vietnamese;/);
});

test("customer-text: every sentence and every branch exists in Vietnamese, with the same numbers and the same count of sentences", () => {
  const viText = vietnameseText as unknown as Record<string, unknown>;
  const enText = { ...englishText, DESIGN_STATUS_LABEL, ORDER_STATUS_LABEL } as unknown as Record<string, unknown>;
  const compare = (name: string, english: unknown, vietnamese: unknown): void => {
    if (typeof english === "number") return void assert.equal(vietnamese, english, name);
    if (typeof english === "string") {
      assert.equal(typeof vietnamese, "string", name);
      const translated = vietnamese as string;
      assert.ok(translated.trim(), `${name} is empty`);
      if (english !== "." && english !== "") {
        assert.notEqual(translated, english, `${name} reads the same in both languages`);
        assert.equal(translated, translated.normalize("NFC"), name);
        if (translated.split(/\s+/).length >= 3) assert.match(translated, VIETNAMESE, name);
        if (!FROM_THE_SHOPPING_PAGES.has(name.split(/[.(]/)[0]!)) {
          assert.equal(/quý\s+vị|quý\s+khách/i.test(translated), false, `${name}: "bạn" throughout (18 Dec 2026)`);
        }
      }
      // Percentages, amounts, counts and limits are the same figures in both languages.
      assert.deepEqual(numbersIn(translated), numbersIn(english), `${name}: the numbers differ\n${english}\n${translated}`);
      // A promise is not split or merged: the same number of sentences.
      const sentences = (text: string) => text.split(/(?<=[.!?…])\s+/).filter(Boolean).length;
      assert.equal(sentences(translated), sentences(english), `${name}: the sentences differ\n${english}\n${translated}`);
      return;
    }
    if (Array.isArray(english)) {
      assert.ok(Array.isArray(vietnamese), name);
      assert.equal((vietnamese as unknown[]).length, english.length, `${name}: a different number of sentences`);
      english.forEach((item, index) => compare(`${name}[${index}]`, item, (vietnamese as unknown[])[index]));
      return;
    }
    if (english && typeof english === "object") {
      assert.deepEqual(Object.keys(vietnamese as object).sort(), Object.keys(english).sort(), name);
      for (const key of Object.keys(english)) {
        compare(`${name}.${key}`, (english as Record<string, unknown>)[key], (vietnamese as Record<string, unknown>)[key]);
      }
    }
  };
  for (const name of customerTextNames("en")) {
    if (typeof enText[name] === "function") {
      for (const args of CALLS[name]!) {
        const call = `${name}(${JSON.stringify(args)})`;
        compare(
          call,
          (enText[name] as (...a: unknown[]) => unknown)(...args),
          (viText[name] as (...a: unknown[]) => unknown)(...args)
        );
      }
    } else {
      compare(name, enText[name], viText[name]);
    }
  }
});

test("customer-text: the page of every status reads in both languages, and the status words are translated", () => {
  const english = customerText("en");
  const vietnamese = customerText("vi");
  for (const status of DESIGN_REQUEST_STATUSES) {
    for (const active of [true, false]) {
      assert.equal(english.customerHeadline(status, active), englishText.customerHeadline(status, active));
      assert.match(vietnamese.customerHeadline(status, active), VIETNAMESE, status);
      assert.match(vietnamese.personalizedHeadline(status, active), VIETNAMESE, status);
    }
    // The English headline of a plain status is still status.ts's own.
    if (!["AWAITING_DEPOSIT", "CHANGE_AWAITING_DEPOSIT", "APPROVED"].includes(status)) {
      assert.equal(english.customerHeadline(status, false), customerView(status).headline);
    }
  }
  assert.deepEqual(Object.keys(vietnamese.DESIGN_STATUS_LABEL).sort(), Object.keys(DESIGN_STATUS_LABEL).sort());
  assert.deepEqual(Object.keys(vietnamese.ORDER_STATUS_LABEL).sort(), Object.keys(ORDER_STATUS_LABEL).sort());
  assert.equal(english.DESIGN_STATUS_LABEL, DESIGN_STATUS_LABEL);
  // The sentences the shopping pages already show are the same ones, not a second wording.
  assert.equal(vietnamese.PERSONALIZE_BUTTON, vi.design.personalizeButton);
  assert.equal(vietnamese.PERSONALIZE_PRICE_NOTE, vi.design.personalizePriceNote);
  assert.equal(vietnamese.BUY_NOW_REFUSED_FOR_TEMPLATE, vi.cartErrors.templateRefused);
  assert.equal(vietnamese.HOW_IT_WORKS_REVIEW_STEP, vi.custom.steps[4]![1]);
});

// ───────────────────────────────────────────────── validation

/** The English refusals exactly as they read before this batch, written out. */
const ENGLISH_AS_BEFORE: Record<string, string> = {
  checkFields: "Please check the marked fields.",
  notSaved: "We could not save your request just now. Please try again.",
  division: "Choose what the piece is for.",
  occasion: "Choose an occasion.",
  size: "Choose a size.",
  sizeUnavailable: "That size is not available. Choose another.",
  unit: "Choose inches or millimetres.",
  sizeNotANumber: "Type the width and the height as numbers, for example 5 and 7.",
  sizeTooSmall: "That size is smaller than we can make.",
  sizeTooLarge: "That size is larger than we can make.",
  sides: "Choose single-sided or double-sided.",
  namesTooLong: "Names is too long.",
  dateTooLong: "The date is too long.",
  verseChoice: "Choose a verse option.",
  verseFromList: "Choose a verse from the list.",
  wordingMissing: "Type your wording, or choose no text.",
  language: "Choose a language.",
  nameMissing: "Tell us your name.",
  emailInvalid: "Enter a valid email address.",
  phoneInvalid: "Enter a phone number, or leave it empty.",
  referencesOff: "References are not accepted at the moment.",
  uploadOff: "Photo upload is not available right now",
  imageExpired: "One of your images has expired. Please add it again.",
  imagesTooLarge: "Your images are larger than 30 MB in total. Remove one and try again.",
  consentRights: "Please confirm you have the right to use what you send.",
  consentPhoto: "Please agree to how your photos are used.",
  consentTerms: "Please agree to the terms and the deposit rule.",
};

test("validation: English reads exactly as before; every refusal has a Vietnamese sentence", () => {
  const english = formWords("en") as Record<string, string>;
  for (const [key, sentence] of Object.entries(ENGLISH_AS_BEFORE)) assert.equal(english[key], sentence, key);
  assert.equal(formWords(), formWords("en"));
  assert.equal(formWords("vi"), vi.formErrors);
  assert.equal(fill(english.notesAtMost!, { max: NOTES_MAX }), `Notes can be at most ${NOTES_MAX} characters.`);
  assert.equal(fill(english.photosAtMost!, { max: 5 }), "You can send at most 5 photos.");
  assert.equal(
    fill(english.sizeProblemWithLimits!, { problem: english.sizeTooSmall!, limits: formatLimits(DEFAULT_CUSTOM_ORDER_SETTINGS) }),
    `That size is smaller than we can make. We make ${formatLimits(DEFAULT_CUSTOM_ORDER_SETTINGS)}.`
  );
  assert.match(formatLimits(DEFAULT_CUSTOM_ORDER_SETTINGS, vi.requestForm.limitsTo), / in đến /);

  // The same form refused in both languages: the same fields, each in its own language.
  const bad = validForm({
    division: "nowhere",
    sides: "triple",
    customerName: "",
    email: "not-an-email",
    phone: "abc",
    consentRights: "",
    consentPhoto: "",
    consentTerms: "",
    notes: "x".repeat(NOTES_MAX + 1),
  });
  const inEnglish = parseCustomRequestForm(bad);
  const inVietnamese = parseCustomRequestForm(bad, undefined, "vi");
  assert.equal(inEnglish.ok, false);
  assert.equal(inVietnamese.ok, false);
  if (inEnglish.ok || inVietnamese.ok) return;
  assert.deepEqual(Object.keys(inVietnamese.fieldErrors).sort(), Object.keys(inEnglish.fieldErrors).sort());
  assert.deepEqual(inEnglish.fieldErrors, {
    division: "Choose what the piece is for.",
    sides: "Choose single-sided or double-sided.",
    notes: `Notes can be at most ${NOTES_MAX} characters.`,
    customerName: "Tell us your name.",
    email: "Enter a valid email address.",
    phone: "Enter a phone number, or leave it empty.",
    consentRights: "Please confirm you have the right to use what you send.",
    consentPhoto: "Please agree to how your photos are used.",
    consentTerms: "Please agree to the terms and the deposit rule.",
  });
  assert.deepEqual(inVietnamese.fieldErrors, {
    division: vi.formErrors.division,
    sides: vi.formErrors.sides,
    notes: fill(vi.formErrors.notesAtMost, { max: NOTES_MAX }),
    customerName: vi.formErrors.nameMissing,
    email: vi.formErrors.emailInvalid,
    phone: vi.formErrors.phoneInvalid,
    consentRights: vi.formErrors.consentRights,
    consentPhoto: vi.formErrors.consentPhoto,
    consentTerms: vi.formErrors.consentTerms,
  });
  // A check with no sentence of its own never reaches a Vietnamese page in English.
  const overlong = parseCustomRequestForm(validForm({ occasion: "x".repeat(200) }), undefined, "vi");
  assert.equal(overlong.ok, false);
  if (!overlong.ok) assert.equal(overlong.fieldErrors.occasion, vi.formErrors.fieldInvalid);
  // What is accepted is the same form in both languages, and nothing typed is translated.
  const good = validForm({ verseChoice: "typed", verseText: "Công cha như núi Thái Sơn" });
  assert.deepEqual(parseCustomRequestForm(good, undefined, "vi"), parseCustomRequestForm(good));

  // The Personalized form: the same.
  const personalize = {
    designSlug: "wedding-blessing",
    sizeChoice: "nope",
    notes: "",
    customerName: "",
    email: "x",
    phone: "",
    uploadSession: "",
    photoTickets: [],
    consentRights: "",
    consentPhoto: "",
    consentTerms: "",
  };
  const pEnglish = parsePersonalizeForm(personalize);
  const pVietnamese = parsePersonalizeForm(personalize, "vi");
  assert.equal(pEnglish.ok || pVietnamese.ok, false);
  if (pEnglish.ok || pVietnamese.ok) return;
  assert.deepEqual(pEnglish.fieldErrors, {
    sizeChoice: "Choose a size.",
    customerName: "Tell us your name.",
    email: "Enter a valid email address.",
    photoTickets: englishText.PERSONALIZE_PHOTO_REQUIRED,
    consentRights: englishText.PERSONALIZE_CONSENT_RIGHTS_NEEDED,
    consentPhoto: "Please agree to how your photos are used.",
    consentTerms: englishText.PERSONALIZE_TERMS_NEEDED,
  });
  assert.deepEqual(pVietnamese.fieldErrors, {
    sizeChoice: vi.formErrors.size,
    customerName: vi.formErrors.nameMissing,
    email: vi.formErrors.emailInvalid,
    photoTickets: vietnameseText.PERSONALIZE_PHOTO_REQUIRED,
    consentRights: vietnameseText.PERSONALIZE_CONSENT_RIGHTS_NEEDED,
    consentPhoto: vi.formErrors.consentPhoto,
    consentTerms: vietnameseText.PERSONALIZE_TERMS_NEEDED,
  });
});

test("validation: no refusal is written into the form code any more; it is read from the tables", () => {
  for (const file of [
    "src/lib/custom-orders/request-form.ts",
    "src/lib/custom-orders/personalize-form.ts",
    "src/lib/custom-orders/submit-request.ts",
    "src/lib/custom-orders/submit-personalized.ts",
    "src/app/custom/request/actions.ts",
    "src/app/shop/design/[slug]/personalize/actions.ts",
  ]) {
    assert.deepEqual(englishWrittenIn(read(file), file), [], file);
  }
});

// ───────────────────────────────────────────────── sending a request: language and consent

const START = new Date("2026-12-01T12:00:00Z");
/** What `decideConsent` hands the use case for a form that showed this wording. */
const ticked = (locale: "en" | "vi"): ConsentChoice => ({ locale, version: consentTextVersion(locale), basis: "form" });

function world() {
  const store = new FakeCustomRequestStore();
  const notifier = new FakeNotifier();
  const savedLocales: Array<[string, string]> = [];
  (store as FakeCustomRequestStore & { saveSiteLocale?: (id: string, locale: "en" | "vi") => Promise<void> }).saveSiteLocale =
    async (id, locale) => void savedLocales.push([id, locale]);
  const deps: SubmitRequestDeps = { store, notifier, now: () => START, ticketKey: null };
  return { store, notifier, deps, savedLocales };
}

test("submit: a form sent from /vi is refused in Vietnamese, and stores nothing that was typed in another language", async () => {
  const w = world();
  const refused = await submitCustomRequest(w.deps, validForm({ sizeChoice: "33333333-3333-4333-8333-333333333333" }), {
    clientHash: null,
    locale: "vi",
    siteLocale: "vi",
    consent: ticked("vi"),
  });
  assert.deepEqual(refused, {
    ok: false,
    fieldErrors: { sizeChoice: vi.formErrors.sizeUnavailable },
    formError: vi.formErrors.checkFields,
  });
  const tooSmall = await submitCustomRequest(
    w.deps,
    validForm({ sizeChoice: "other", otherWidth: "0.1", otherHeight: "0.1" }),
    { clientHash: null, locale: "vi", siteLocale: "vi", consent: ticked("vi") }
  );
  assert.equal(tooSmall.ok, false);
  if (!tooSmall.ok) {
    assert.equal(
      tooSmall.fieldErrors.otherWidth,
      fill(vi.formErrors.sizeProblemWithLimits, {
        problem: vi.formErrors.sizeTooSmall,
        limits: formatLimits(w.store.settings, vi.requestForm.limitsTo),
      })
    );
  }
  assert.equal(w.store.requests.length, 0);
  assert.deepEqual(w.savedLocales, []);
});

test("submit: the request's language is the wording that was ticked, never the address alone, and the event says so", async () => {
  // Released: the form was shown in Vietnamese on a /vi address.
  const w = world();
  const sent = await submitCustomRequest(w.deps, validForm({ language: "en" }), {
    clientHash: null,
    locale: "vi",
    siteLocale: "vi",
    consent: ticked("vi"),
  });
  assert.equal(sent.ok, true);
  if (!sent.ok) return;
  assert.deepEqual(w.savedLocales, [[sent.requestId, "vi"]]);
  const saved = w.store.requests[0]!;
  // The language on the piece is the customer's own choice and is not the request's language.
  assert.equal(saved.language, "en");
  const detail = saved.event.detail as Record<string, unknown>;
  assert.equal(detail.formAddressLocale, "vi");
  assert.equal(detail.consentLocale, "vi");
  assert.equal(detail.consentText, consentTextVersion("vi"));
  assert.equal(detail.consentBasis, "form");
  assert.equal("siteLocale" in detail, false, "the event names the address for what it is");
  assert.equal(w.notifier.sent[0]!.siteLocale, "vi");

  // Held back (as shipped): a /vi address, but the form showed English wording. The request
  // is an English request, stored as English, and its email is English (review B-M2).
  const held = world();
  const heldSent = await submitCustomRequest(held.deps, validForm(), {
    clientHash: null,
    locale: "en",
    siteLocale: "vi",
    consent: ticked("en"),
  });
  assert.equal(heldSent.ok, true);
  if (!heldSent.ok) return;
  assert.deepEqual(held.savedLocales, [[heldSent.requestId, "en"]]);
  const heldDetail = held.store.requests[0]!.event.detail as Record<string, unknown>;
  assert.equal(heldDetail.formAddressLocale, "vi");
  assert.equal(heldDetail.consentLocale, "en");
  assert.equal(heldDetail.consentText, consentTextVersion("en"));
  assert.equal(held.notifier.sent[0]!.siteLocale, "en");

  // A caller that gives no consent decision stores and records nothing about language, even
  // when it names an address (the older tests' case, and nothing is ever guessed).
  for (const context of [undefined, { clientHash: null, locale: "vi" as const, siteLocale: "vi" as const }]) {
    const plain = world();
    const plainSent = await submitCustomRequest(plain.deps, validForm(), context);
    assert.equal(plainSent.ok, true);
    assert.deepEqual(plain.savedLocales, []);
    const plainDetail = plain.store.requests[0]!.event.detail as object;
    for (const key of ["siteLocale", "formAddressLocale", "consentLocale", "consentText", "consentBasis"]) {
      assert.equal(key in plainDetail, false, key);
    }
    assert.equal("siteLocale" in plain.notifier.sent[0]!, false);
  }

  // A store without the method (written before it) still takes the request.
  const old = world();
  delete (old.store as { saveSiteLocale?: unknown }).saveSiteLocale;
  const oldSent = await submitCustomRequest(old.deps, validForm(), { clientHash: null, locale: "vi", siteLocale: "vi", consent: ticked("vi") });
  assert.equal(oldSent.ok, true);

  // A store that breaks its promise and throws (review B-L1): the request is kept, the
  // customer gets their answer, and the language is still in the event.
  const throwing = world();
  (throwing.store as { saveSiteLocale?: unknown }).saveSiteLocale = async () => {
    throw new Error("database says no");
  };
  const kept = await submitCustomRequest(throwing.deps, validForm(), { clientHash: null, locale: "vi", siteLocale: "vi", consent: ticked("vi") });
  assert.equal(kept.ok, true);
  assert.equal(throwing.store.requests.length, 1);
  assert.equal((throwing.store.requests[0]!.event.detail as Record<string, unknown>).consentLocale, "vi");
  assert.equal(throwing.notifier.sent.length, 1);

  assert.deepEqual(consentRecord("vi", undefined), {});
  // The language is stored after the request is written, never inside that write, and the
  // call is guarded in both use cases.
  for (const file of ["submit-request.ts", "submit-personalized.ts"]) {
    const useCase = withoutComments(read(`src/lib/custom-orders/${file}`));
    assert.ok(useCase.indexOf("deps.store.saveSiteLocale?.(") > useCase.indexOf("if (!created.ok) continue;"), file);
    assert.match(useCase, /if \(language\) \{\s*try \{\s*await deps\.store\.saveSiteLocale\?\.\(created\.id, language\);\s*\} catch \{/, file);
    assert.equal(useCase.split("saveSiteLocale").length, file === "submit-request.ts" ? 2 : 3, `${file}: one call`);
    assert.match(useCase, /\.\.\.consentRecord\(context\.siteLocale, context\.consent\),/, file);
  }
});

// ───────────────────────────────────────────────── the request's language in the database

test("migration 0012 adds one table and alters no other; the hand-typed names match the schema", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  // 0012 follows 0011 directly. It was the newest migration when written; 0013 (design help)
  // came after it and does not touch this table (tests/design-help.test.ts).
  assert.equal(migrations[migrations.indexOf("0011_vietnamese_text") + 1], "0012_request_locale");
  for (const later of migrations.slice(migrations.indexOf("0012_request_locale") + 1)) {
    assert.equal(/DesignRequestLocale/.test(read(`prisma/migrations/${later}/migration.sql`)), false, later);
  }
  const sql = read("prisma/migrations/0012_request_locale/migration.sql").replace(/^\s*--.*$/gm, "");
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]), ["DesignRequestLocale"]);
  // The only ALTER is the new table's own foreign key; nothing existing is touched.
  assert.deepEqual([...sql.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]), ["DesignRequestLocale"]);
  assert.equal(/DROP |UPDATE "|INSERT |DELETE FROM|ALTER COLUMN|ADD COLUMN/i.test(sql), false);
  assert.match(sql, /FOREIGN KEY \("requestId"\) REFERENCES "DesignRequest"\("id"\) ON DELETE CASCADE/);
  assert.match(sql, /CHECK \("locale" IN \('en', 'vi'\)\)/);
  const columns = [...sql.matchAll(/^\s+"(\w+)" [A-Z]/gm)].map((m) => m[1]);
  assert.deepEqual(columns, ["requestId", "locale", "createdAt"]);

  const schema = read("prisma/schema.prisma");
  const model = /model DesignRequestLocale \{([\s\S]*?)\n\}/.exec(schema);
  assert.ok(model);
  const fields = [...model[1].matchAll(/^\s+(\w+)\s+(\w+)/gm)].filter((m) => m[2] !== "DesignRequest").map((m) => m[1]);
  assert.deepEqual(fields, columns, "schema.prisma and the migration name the same columns");
  assert.match(model[1], /request\s+DesignRequest\s+@relation\(fields: \[requestId\], references: \[id\], onDelete: Cascade\)/);
  // The request table itself gained a relation only: no column.
  const request = /model DesignRequest \{([\s\S]*?)\n\}/.exec(schema)![1];
  assert.match(request, /siteLocale DesignRequestLocale\?/);
  assert.equal(/^\s+locale\s/m.test(request), false);

  const access = read("src/lib/custom-orders/request-locale-access.ts");
  assert.match(access, /designRequestLocale\?: \{/);
  for (const name of ["requestId", "locale", "requestNumber"]) assert.ok(access.includes(name), name);
  // The store is the only user of the table, and it is outside the request's own write.
  const store = withoutComments(read("src/lib/custom-orders/request-store.ts"));
  assert.ok(store.indexOf("async saveSiteLocale(") < store.indexOf("async createRequest("));
  assert.equal(/designRequestLocale/i.test(store), false, "request-store.ts never names the table");
  assert.equal(/designRequestLocale|siteLocale/.test(withoutComments(read("src/lib/custom-orders/workflow-store.ts"))), false);
});

test("the request's language: stored and read when the table is there; English, without throwing, when it is not", async () => {
  const lines: string[] = [];
  let time = 1_000_000;
  // A database with the table.
  const rows = new Map<string, string>();
  const working: RequestLocaleDb = {
    designRequestLocale: {
      async upsert({ where, create }) {
        rows.set(where.requestId, create.locale);
      },
      async findUnique({ where }) {
        const locale = rows.get(where.requestId);
        return locale ? { locale } : null;
      },
      async findFirst({ where }) {
        return where.request.requestNumber === "TBR-7K2M9QXD" && rows.has("r1") ? { locale: rows.get("r1")! } : null;
      },
    },
  };
  const good = requestLocaleAccess(() => working, (l) => lines.push(l), () => time);
  assert.equal(await good.load("r1"), "en", "no row is English");
  await good.save("r1", "vi");
  assert.equal(await good.load("r1"), "vi");
  assert.equal(await good.loadByNumber("TBR-7K2M9QXD"), "vi");
  assert.equal(await good.loadByNumber("TBR-22222222"), "en");
  rows.set("r2", "fr");
  assert.equal(await good.load("r2"), "en", "anything but vi is English");
  assert.equal(lines.length, 0);
  assert.equal(siteLocaleOr("VI"), "en");

  // A client generated before the table: nothing to call.
  const stale = requestLocaleAccess(() => ({}), (l) => lines.push(l), () => time);
  await stale.save("r1", "vi");
  assert.equal(await stale.load("r1"), "en");
  assert.equal(await stale.loadByNumber("TBR-7K2M9QXD"), "en");
  assert.deepEqual(lines, [REQUEST_LOCALE_MISSING_LOG], "said once, not three times");

  // A database without the table (P2021): the same, and said again only after a minute.
  const refuse = (code: string) => async () => {
    throw Object.assign(new Error("database says no"), { code });
  };
  const missing = requestLocaleAccess(
    () => ({ designRequestLocale: { upsert: refuse("P2021"), findUnique: refuse("P2021"), findFirst: refuse("P2022") } }),
    (l) => lines.push(l),
    () => time
  );
  lines.length = 0;
  await missing.save("r1", "vi");
  assert.equal(await missing.load("r1"), "en");
  assert.equal(await missing.loadByNumber("x"), "en");
  assert.deepEqual(lines, [REQUEST_LOCALE_MISSING_LOG]);
  time += 61_000;
  assert.equal(await missing.load("r1"), "en");
  assert.equal(lines.length, 2);

  // Any other failure: English too, said each time, with the code and nothing else.
  lines.length = 0;
  const broken = requestLocaleAccess(
    () => ({ designRequestLocale: { upsert: refuse("P1001"), findUnique: refuse("P1001"), findFirst: async () => { throw new Error("TBR-7K2M9QXD lan@example.com"); } } }),
    (l) => lines.push(l),
    () => time
  );
  await broken.save("r1", "vi");
  assert.equal(await broken.load("r1"), "en");
  assert.equal(await broken.loadByNumber("TBR-7K2M9QXD"), "en");
  assert.deepEqual(lines, [
    requestLocaleFailedLog("stored", "P1001"),
    requestLocaleFailedLog("read", "P1001"),
    requestLocaleFailedLog("read", "unknown"),
  ]);
  assert.equal(lines.join(" ").includes("lan@example.com"), false, "an error's own words are never logged");
});

// ───────────────────────────────────────────────── the release switch

test("release: the request path is released (17 Dec 2026), and one word holds it back again", () => {
  assert.ok((VI_SECTIONS as readonly string[]).includes("request"));
  assert.equal((RELEASED_VI_SECTIONS as readonly string[]).includes("request"), true, "released on the founder's instruction");
  assert.equal(isReleased("request"), true);
  assert.equal(sectionLocale("request", "vi"), "vi");
  // Held (the word removed): English text under /vi, the English address as canonical.
  const held = RELEASED_VI_SECTIONS.filter((section) => section !== "request");
  assert.equal(sectionLocale("request", "vi", held), "en");
  assert.deepEqual(sectionAlternates("request", "vi", "/custom/request", held), { canonical: "/custom/request" });
  assert.equal(sectionLocale("shopping", "vi"), "vi", "the released sections are untouched");
  // Released: add the word.
  const released = [...held, "request"] as const;
  assert.equal(sectionLocale("request", "vi", released), "vi");
  assert.equal(sectionLocale("request", "en", released), "en");
  assert.deepEqual(sectionAlternates("request", "vi", "/custom/request", released).canonical, "/vi/custom/request");
  assert.match(read("src/i18n/release.ts"), /TO RELEASE THE REQUEST PATH: add "request" to RELEASED_VI_SECTIONS below\./);

  // Every page, form, action and email of the batch asks the "request" section.
  for (const file of [
    "src/app/custom/request/page.tsx",
    "src/app/custom/request/received/page.tsx",
    "src/app/shop/design/[slug]/personalize/page.tsx",
    "src/app/shop/design/[slug]/personalize/received/page.tsx",
  ]) {
    assert.match(read(file), /getSectionDictionary\("request"\)/, file);
  }
  for (const file of ["src/app/custom/request/actions.ts", "src/app/shop/design/[slug]/personalize/actions.ts"]) {
    const action = withoutComments(read(file));
    assert.match(action, /const siteLocale = await actionLocale\(\);\s*const locale = sectionLocale\("request", siteLocale\);/, file);
  }
  for (const file of ["CustomRequestForm.tsx", "PersonalizeForm.tsx", "PhotoTicketField.tsx"]) {
    assert.match(read(`src/components/custom/${file}`), /useSectionDictionary\("request"\)/, file);
  }
});

// ───────────────────────────────────────────────── the "received" pages and their receipt

test("received: a form sent from /vi lands on /vi, and the receipt is readable at that one address only", () => {
  assert.equal(receivedAddress(RECEIVED_PATH, "en"), "/custom/request/received");
  assert.equal(receivedAddress(RECEIVED_PATH, "vi"), "/vi/custom/request/received");
  const personalize = personalizeReceivedPath("wedding-blessing");
  assert.equal(receivedAddress(personalize, "vi"), `/vi${personalize}`);

  for (const [file, cookie, received] of [
    ["src/app/custom/request/actions.ts", "RECEIPT_COOKIE", "RECEIVED_PATH"],
    ["src/app/shop/design/[slug]/personalize/actions.ts", "PERSONALIZE_RECEIPT_COOKIE", "receivedPath"],
  ] as const) {
    const action = withoutComments(read(file));
    // One cookie, whose path is exactly the address the visitor is sent to (review B-L5): a
    // cookie path is a prefix match, and that address is a prefix of no other page.
    assert.match(
      action,
      new RegExp(`cookieStore\\.set\\(${cookie}, sealed, \\{\\s*httpOnly: true,\\s*secure: process\\.env\\.NODE_ENV === "production",\\s*sameSite: "lax",\\s*path: received,\\s*maxAge: Math\\.floor\\(RECEIPT_TTL_MS / 1000\\),\\s*\\}\\);`),
      file
    );
    assert.equal(action.split("cookieStore.set(").length, 2, `${file}: one cookie`);
    // The address the visitor lands on keeps the language of the address they sent from,
    // whether or not the wording is released; the honeypot answer does the same.
    assert.match(action, new RegExp(`const received = receivedAddress\\(${received}, siteLocale\\);`), file);
    assert.equal(action.split("redirect(received);").length, 3, `${file}: both redirects`);
    assert.equal(/redirect\((RECEIVED_PATH|receivedPath)\)/.test(action), false, file);
    assert.equal(/redirect\([^)]*(token|requestNumber)/.test(action), false, file);
  }
});

// ───────────────────────────────────────────────── uploads

test("uploads: every refusal the route can answer has a code, and the browser says it in the page's language", () => {
  // Every sentence the upload path can answer with, read from the code itself.
  const sources = [
    "src/lib/custom-orders/upload-rules.ts",
    "src/lib/custom-orders/upload-file.ts",
    "src/app/api/custom-requests/uploads/route.ts",
  ].map((file) => withoutComments(read(file)));
  const sentences = new Set<string>();
  for (const source of sources) {
    for (const m of source.matchAll(/message:\s*"([^"]+)"/g)) sentences.add(m[1]!);
    for (const m of source.matchAll(/\{ error: "([^"]+)" \}/g)) sentences.add(m[1]!);
    for (const m of source.matchAll(/(?:const|export const) [A-Z_]+ =\s*\n?\s*"([^"]{12,})"/g)) sentences.add(m[1]!);
    for (const m of source.matchAll(/`(Each image must be \$\{MAX_UPLOAD_FILE_LABEL\} or smaller\.)`/g)) {
      sentences.add(m[1]!.replace("${MAX_UPLOAD_FILE_LABEL}", MAX_UPLOAD_FILE_LABEL));
    }
  }
  assert.ok(sentences.size >= 12, [...sentences].join(" | "));
  const codes = new Set<string>();
  for (const sentence of sentences) {
    const code = uploadCode(sentence);
    assert.ok(code, `no code for the upload refusal: ${sentence}`);
    codes.add(code);
    assert.equal(uploadCodeText(code, "en"), sentence, "English reads exactly as the route says it");
    assert.match(uploadCodeText(code, "vi"), VIETNAMESE);
  }
  assert.deepEqual([...codes].sort(), Object.keys(en.uploads.codes).sort(), "no code without a sentence in the code");
  assert.equal(uploadCode("Something the route never says."), null);
  assert.equal(uploadCodeText("too-large", "en"), `Each image must be ${MAX_UPLOAD_FILE_LABEL} or smaller.`);

  const english = uploadWords("en");
  const vietnamese = uploadWords("vi");
  assert.equal(english.tooLargeToShrink, `That image is larger than ${MAX_UPLOAD_FILE_LABEL} and could not be made smaller here. Save a smaller copy and try again.`);
  assert.equal(english.connection, "That image could not be uploaded. Check your connection and try again.");
  // The code decides; without one, English shows the route's sentence and Vietnamese never does.
  assert.equal(uploadRefusalText({ code: "heic", error: "x" }, vietnamese), vietnamese.codes.heic);
  assert.equal(uploadRefusalText({ code: "heic", error: "x" }, english), english.codes.heic);
  assert.equal(uploadRefusalText({ error: "A new English sentence." }, english), "A new English sentence.");
  assert.equal(uploadRefusalText({ error: "A new English sentence." }, vietnamese), vietnamese.failed);
  assert.equal(uploadRefusalText({ code: "constructor" }, vietnamese), vietnamese.failed);
  assert.equal(uploadRefusalText({}, english), english.failed);

  const route = withoutComments(read("src/app/api/custom-requests/uploads/route.ts"));
  assert.match(route, /const code = typeof body\.error === "string" \? uploadCode\(body\.error\) : null;/);
  const sender = withoutComments(read("src/components/custom/upload-image.ts"));
  assert.match(sender, /return uploadRefusalText\(record, words\);/);
  assert.deepEqual(englishWrittenIn(read("src/components/custom/upload-image.ts"), "upload-image.ts"), []);
});

// ───────────────────────────────────────────────── nothing written in

/** Files this batch finished: every sentence a customer reads in them comes from a table. */
const FINISHED_FILES = [
  "src/app/custom/request/page.tsx",
  "src/app/custom/request/received/page.tsx",
  "src/app/shop/design/[slug]/personalize/page.tsx",
  "src/app/shop/design/[slug]/personalize/received/page.tsx",
  "src/components/custom/CustomRequestForm.tsx",
  "src/components/custom/PersonalizeForm.tsx",
  "src/components/custom/PhotoTicketField.tsx",
] as const;

test("guard: no English sentence is written into the request path's pages and forms (tests/written-english.ts says what it can see)", () => {
  for (const file of FINISHED_FILES) {
    assert.deepEqual(englishWrittenIn(read(file), file), [], `${file} has text a Vietnamese visitor would read in English`);
  }
  // The pages ask the dictionaries; the promises come through customer-words.ts.
  for (const file of FINISHED_FILES.filter((f) => f.endsWith("page.tsx"))) {
    const source = read(file);
    assert.match(source, /from "@\/lib\/custom-orders\/customer-words"/, file);
    assert.equal(/from "@\/lib\/custom-orders\/customer-text"/.test(source), false, `${file}: one language only`);
  }
  // Nothing in this batch touches payments, checkout, pricing or the ledger.
  for (const file of [
    ...FINISHED_FILES,
    "src/i18n/uploadText.ts",
    "src/lib/custom-orders/customer-text.vi.ts",
    "src/lib/custom-orders/customer-words.ts",
    "src/lib/custom-orders/request-locale.ts",
    "src/lib/custom-orders/request-locale-access.ts",
    "src/lib/custom-orders/request-locale-store.ts",
    "src/lib/catalog/designTitles.ts",
  ]) {
    assert.equal(/from\s+"[^"]*(stripe|checkout|ledger|pricing|PaymentService|OrderService)[^"]*"/i.test(withoutComments(read(file))), false, file);
  }
});

test("the dictionary's English for the request path is the wording customer pages had before", () => {
  // Spot checks of sentences that are promises, written out so a change shows up here.
  assert.equal(en.received.requestLead, "We read every request ourselves and reply with a quote. No design work starts, and nothing is charged, before you agree to the quote.");
  assert.equal(en.requestForm.consentRights, "I have the right to use the photos, logos, words and reference images I send. Thi Bút may decline a request.");
  assert.equal(en.requestForm.consentPhoto, "Thi Bút may use my photos to design and make this order only. They are not used for marketing.");
  assert.equal(en.requestForm.referenceNote, "We create an original design inspired by your reference. It will not be an exact copy.");
  assert.equal(en.privatePage.approveNote, "Approving means the names, dates and wording are right. We make the piece from the approved design.");
  assert.equal(en.privatePage.privateNote, "This page is private to you. Please do not share or forward its address.");
  assert.equal(en.requestPage.lead, "Tell us what you have in mind. We reply with a quote, and nothing is made until you approve the design.");
  assert.equal(fill(en.requestForm.termsSentence, { terms: en.requestForm.termsLink, ending: englishText.formTermsEnding(true) }), "I agree to the terms (opens in a new tab), including the deposit rule above.");
  assert.equal(fill(en.personalizeForm.termsSentence, { price: englishText.personalizedTermsText(false), terms: en.requestForm.termsLink }), "I agree to the fixed price for the size I chose. I agree to the terms (opens in a new tab).");
  assert.equal(getDictionary("vi").requestForm.submit, "Gửi yêu cầu của tôi");
});
