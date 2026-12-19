/**
 * Batch B of docs/LANGUAGE_VERSIONS_CHECKLIST.md, part 2: the customer's private order page
 * in the request's language, and the emails to the customer. Part 1 (forms, refusals, the
 * sentences themselves, the stored language, the release switch) is
 * tests/language-versions-b.test.ts.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { en } from "@/i18n/en";
import { LOCALE_HEADER, isPrivatePagePath, privatePageLocale } from "@/i18n/locale";
import { RELEASED_VI_SECTIONS, isReleased } from "@/i18n/release";
import { vi } from "@/i18n/vi";
import { privatePageAddress, resultText } from "@/app/r/[token]/result-codes";
import * as englishText from "@/lib/custom-orders/customer-text";
import { customerText } from "@/lib/custom-orders/customer-words";
import {
  CUSTOMER_EMAIL_TEXT,
  FOUNDER_EMAIL_TEXT,
  customerEmailHtml,
  customerEmailPlain,
  customerEmailWords,
} from "@/lib/custom-orders/emails";
import { langParam, privatePageRedirect } from "@/lib/custom-orders/request-locale";
import type { CustomerEmailKind } from "@/lib/custom-orders/workflow-ports";
import { proxy } from "@/proxy";
import { englishWrittenIn } from "./written-english";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
/** Words only a Vietnamese sentence has: a letter with a tone or vowel mark, or đ. */
const VIETNAMESE = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;

// ───────────────────────────────────────────────── the private order page's language

const ORIGIN = "https://thibut.com";
const seen = (response: Response, name: string) => response.headers.get(`x-middleware-request-${name}`);

test("private page: one address; its language is the request's, changed for a visit by ?lang= and never stored from it", async () => {
  assert.equal(isPrivatePagePath("/r/abc"), true);
  assert.equal(isPrivatePagePath("/r/abc/"), true);
  assert.equal(isPrivatePagePath("/r/abc/files/p1"), false, "its files are not pages");
  assert.equal(isPrivatePagePath("/r"), false);
  assert.equal(isPrivatePagePath("/rx/abc"), false);
  assert.equal(isPrivatePagePath("/personal"), false);
  // Only the exact value, only on the page, only when released.
  assert.equal(privatePageLocale("/r/abc", "vi", true), "vi");
  assert.equal(privatePageLocale("/r/abc", "vi", false), "en");
  assert.equal(privatePageLocale("/r/abc", "VI", true), "en");
  assert.equal(privatePageLocale("/r/abc", null, true), "en");
  assert.equal(privatePageLocale("/r/abc/files/p1", "vi", true), "en");
  assert.equal(privatePageLocale("/personal", "vi", true), "en", "?lang= means nothing anywhere else");
  assert.equal(privatePageLocale("/adm/admin", "vi", true), "en");

  // As shipped (released 17 Dec 2026): the proxy marks the page from ?lang= only, and it
  // still strips a forged mark.
  for (const [address, marked] of [["/r/abc", "en"], ["/r/abc?lang=vi", "vi"], ["/r/abc?lang=en", "en"]] as const) {
    const response = await proxy(new NextRequest(`${ORIGIN}${address}`, { headers: { [LOCALE_HEADER]: "vi" } }));
    assert.equal(seen(response, LOCALE_HEADER), marked, address);
    assert.equal(response.headers.get("x-middleware-rewrite"), null, address);
    assert.equal(response.headers.get("set-cookie"), null, `${address}: the language cookie is not set from a private page`);
  }
  // ?lang= on any other page is ignored by the proxy.
  assert.equal(seen(await proxy(new NextRequest(`${ORIGIN}/personal?lang=vi`)), LOCALE_HEADER), "en");
  // /vi in front of the private link still goes to its one address.
  const moved = await proxy(new NextRequest(`${ORIGIN}/vi/r/abc?lang=vi`));
  assert.equal(moved.status, 307);
  assert.equal(moved.headers.get("location"), `${ORIGIN}/r/abc?lang=vi`);

  // When the page sends the browser to ?lang=: only with no lang yet, only when released.
  const redirect = privatePageRedirect;
  assert.equal(redirect({ stored: "vi", asked: null, drawn: "en", released: true }), "vi", "a Vietnamese request opens in Vietnamese");
  assert.equal(redirect({ stored: "en", asked: null, drawn: "en", released: true }), null);
  assert.equal(redirect({ stored: "vi", asked: "en", drawn: "en", released: true }), null, "read in English for this visit");
  assert.equal(redirect({ stored: "vi", asked: "vi", drawn: "vi", released: true }), null);
  assert.equal(redirect({ stored: "vi", asked: "vi", drawn: "en", released: true }), null, "never twice: no loop");
  assert.equal(redirect({ stored: "vi", asked: null, drawn: "en", released: false }), null, "held: nothing moves");
  assert.equal(langParam("vi"), "vi");
  assert.equal(langParam(["en", "vi"]), "en");
  assert.equal(langParam("fr"), null);
  assert.equal(langParam(undefined), null);

  // The address after it: the same private path, a language, and at most one fixed code.
  assert.equal(privatePageAddress("tok"), "/r/tok");
  assert.equal(privatePageAddress("tok", { lang: "vi" }), "/r/tok?lang=vi");
  assert.equal(privatePageAddress("tok", { lang: "vi", done: "approved" }), "/r/tok?done=approved&lang=vi");
  assert.equal(privatePageAddress("tok", { lang: "de", done: "x y", problem: "busy" }), "/r/tok?problem=busy");

  const page = withoutComments(read("src/app/r/[token]/page.tsx"));
  // The request is found before anything about language is decided, and a redirect only
  // ever goes to this same address.
  assert.ok(page.indexOf("if (!detail) notFound();") < page.indexOf("privatePageLanguage("));
  assert.match(page, /privatePageLanguage\(\{\s*released,\s*drawn,\s*lang,\s*loadStored: \(\) => loadRequestSiteLocale\(detail\.id\),\s*\}\);/);
  assert.match(page, /const released = isReleased\("request"\);/);
  assert.match(
    page,
    /if \(move\) \{\s*redirect\(\s*privatePageAddress\(token, \{\s*lang: move,\s*done,\s*problem,\s*pass: passKey \? issueViewPass\(token, connection, passKey, viewAt\) : null,\s*\}\)\s*\);\s*\}/
  );
  assert.equal([...page.matchAll(/\bredirect\(/g)].length, 1);
  // What is shown is the document's language: <main lang> and the sentences agree.
  assert.match(page, /const \{ requestLocale: drawn, t: dictionary \} = await getSectionDictionary\("request"\);/);
  assert.match(page, /const \{ locale, move, keptLang \} = await privatePageLanguage\(/);
  assert.equal([...page.matchAll(/<main lang=\{locale\}/g)].length, 2);
  assert.match(page, /const text = customerText\(locale\);/);
  assert.match(page, /customerPageModel\(detail, settings, payments, text\)/);
  // The link to the other language: only when released, a plain link, no referrer, and the
  // language is never written anywhere but the address.
  assert.match(page, /\{released && \(/);
  assert.match(page, /href=\{privatePageAddress\(token, \{ lang: other \}\)\}\s*lang=\{other\}\s*hrefLang=\{other\}\s*referrerPolicy="no-referrer"/);
  assert.equal(/saveRequestSiteLocale|saveSiteLocale/.test(page), false, "reading a page never changes the stored language");
  for (const file of ["actions.ts", "swap-actions.ts"]) {
    const action = withoutComments(read(`src/app/r/[token]/${file}`));
    assert.equal(/saveRequestSiteLocale|saveSiteLocale|console\./.test(action), false, file);
    assert.match(action, /redirect\(privatePageAddress\(token, \{ \[kind\]: code, lang \}\)\)/, file);
  }
  // No globe from the header on this page (phase L1), and nothing new logs the address.
  assert.equal(/LanguageSwitch/.test(page), false);
});

// ───────────────────────────────────────────────── emails

const KINDS: CustomerEmailKind[] = [
  "REQUEST_RECEIVED",
  "QUOTE_READY",
  "DESIGN_READY",
  "CHANGE_RECEIVED",
  "UNPAID_REMINDER",
  "PERSONALIZED_RECEIVED",
  "PHOTO_SWAP_RECEIVED",
  "PERSONALIZED_UNPAID_REMINDER",
];

test("emails: every kind in both languages, the one private link in each, every value escaped", () => {
  const link = "https://thibut.com/r/tok_en-ABC";
  assert.deepEqual(Object.keys(CUSTOMER_EMAIL_TEXT).sort(), [...KINDS].sort());
  for (const kind of KINDS) {
    const english = customerEmailWords(kind, "en");
    const vietnamese = customerEmailWords(kind, "vi");
    assert.equal(english, CUSTOMER_EMAIL_TEXT[kind], `${kind}: English is unchanged`);
    assert.equal(customerEmailWords(kind), english);
    for (const part of ["subject", "heading", "body", "button"] as const) {
      assert.notEqual(vietnamese[part], english[part], `${kind}.${part}`);
      assert.match(vietnamese[part], VIETNAMESE, `${kind}.${part}`);
      assert.equal(/quý\s+vị|quý\s+khách|kính\s+chào/i.test(vietnamese[part]), false, `${kind}.${part}: the customer is "bạn" (18 Dec 2026)`);
    }
    if (/Thi Bút/.test(english.subject)) assert.match(vietnamese.subject, /Thi Bút/, kind);
    for (const locale of ["en", "vi"] as const) {
      const words = customerEmailWords(kind, locale);
      const html = customerEmailHtml(kind, "TBR-7K2M9QXD", "Lan <b>&", link, locale);
      const plain = customerEmailPlain(kind, "TBR-7K2M9QXD", "Lan <b>&", link, locale);
      assert.match(html, new RegExp(`<div lang="${locale}" `));
      assert.equal([...html.matchAll(/href="([^"]+)"/g)].length, 1, "one link");
      assert.ok(html.includes(`href="${link}"`), `${kind} ${locale}: the private address, as given`);
      assert.equal(/lang=(en|vi)(?!")/.test(html.replace(`<div lang="${locale}"`, "")), false, "no language is added to the link");
      assert.ok(html.includes("Lan &lt;b&gt;&amp;") && !html.includes("<b>"), "the name is escaped");
      assert.ok(html.includes(words.heading.replace(/&/g, "&amp;")) || html.includes(words.heading));
      assert.ok(html.includes("TBR-7K2M9QXD"));
      assert.ok(plain.includes(words.heading) && plain.includes(words.body) && plain.includes(`${words.button}: ${link}`));
      assert.ok(plain.includes("Lan <b>&") && plain.includes("TBR-7K2M9QXD"));
      assert.equal(plain.split(link).length, 2, "the link once");
      const note = ["PERSONALIZED_RECEIVED", "PHOTO_SWAP_RECEIVED", "PERSONALIZED_UNPAID_REMINDER"].includes(kind)
        ? customerText(locale).PERSONALIZED_EMAIL_PRIVATE_LINK_NOTE
        : customerText(locale).EMAIL_PRIVATE_LINK_NOTE;
      assert.ok(plain.includes(note), `${kind} ${locale}: the "do not forward" line`);
    }
    const noName = customerEmailPlain(kind, "TBR-7K2M9QXD", null, link, "vi");
    assert.ok(noName.includes(vi.requestEmails.greeting));
  }
  assert.ok(customerEmailHtml("QUOTE_READY", "TBR-7K2M9QXD", "Lan", link).includes("<p>Hello Lan,</p>"), "English greeting as before");
  assert.ok(customerEmailHtml("QUOTE_READY", "TBR-7K2M9QXD", null, link).includes("<p>Hello,</p>"));
  assert.ok(customerEmailHtml("QUOTE_READY", "TBR-7K2M9QXD", null, link).includes("<p>Reference: TBR-7K2M9QXD</p>"));
  // The English sentences of the custom kinds are written once, in the English dictionary.
  assert.equal(CUSTOMER_EMAIL_TEXT.QUOTE_READY, en.requestEmails.QUOTE_READY);
  assert.equal(CUSTOMER_EMAIL_TEXT.QUOTE_READY.subject, "Your Thi Bút quote is ready");
  assert.equal(CUSTOMER_EMAIL_TEXT.REQUEST_RECEIVED.subject, "We received your Thi Bút custom request");
  // Emails to the founder stay English, and the customer's language never reaches a log.
  const emails = read("src/lib/custom-orders/emails.ts");
  assert.match(emails, /NEW_REQUEST: "A new custom request arrived"/);
  assert.match(emails, /subject: customerEmailWords\(kind, locale\)\.subject,/);
  assert.match(emails, /text: customerEmailPlain\(/);
  assert.match(emails, /const link = `\$\{base\}\$\{customerLinkPath\(notice\.token\)\}`;/);
  // The database client is not pulled in by building an email's text.
  assert.equal(/^import .*request-locale-store/m.test(emails), false);
});

// ───────────────────────────────────────────────── the release switch, and nothing written in

test("release: the private page, the emails and the proxy all ask the same switch, and it is released", () => {
  assert.equal((RELEASED_VI_SECTIONS as readonly string[]).includes("request"), true);
  assert.equal(isReleased("request"), true);
  assert.match(read("src/app/r/[token]/page.tsx"), /getSectionDictionary\("request"\)/);
  const emails = withoutComments(read("src/lib/custom-orders/emails.ts"));
  assert.match(emails, /released: boolean = isReleased\("request"\),/);
  assert.match(emails, /if \(!released\) return "en";/);
  // The proxy asks too, so the private page cannot be drawn Vietnamese while held.
  assert.match(read("src/proxy.ts"), /markedLocale\(decision, request\.nextUrl\.searchParams\.get\("lang"\), isReleased\("request"\)\)/);
});

test("the result codes of the private page resolve in the page's language, by a table's own entries only", () => {
  const english = customerText("en");
  const vietnamese = customerText("vi");
  assert.deepEqual(resultText(vietnamese, "accepted", undefined), { doneText: vietnamese.CUSTOMER_DONE_TEXT.accepted, problemText: null });
  assert.deepEqual(resultText(vietnamese, undefined, ["busy", "x"]), { doneText: null, problemText: vietnamese.CUSTOMER_PROBLEM_TEXT.busy });
  assert.deepEqual(resultText(english, "photo-swapped", "swap-limit"), {
    doneText: englishText.PERSONALIZED_DONE_TEXT["photo-swapped"],
    problemText: englishText.PHOTO_SWAP_CAP_REACHED,
  });
  assert.deepEqual(resultText(english, "constructor", "toString"), { doneText: null, problemText: null });
});

/**
 * Written text that no customer reads: the beginnings of the workflow's English refusals,
 * by which the two action files choose a result code. The page then shows that code's
 * sentence in its own language.
 */
const MATCHED_NOT_SHOWN = new Set(["This was already answered", "Please accept the revised quote", "Tell us what to change"]);

test("guard: no English sentence is written into the private page, its actions or the emails to a customer", () => {
  for (const file of ["src/app/r/[token]/page.tsx", "src/app/r/[token]/result-codes.ts", "src/components/custom/PhotoSwapForm.tsx"]) {
    assert.deepEqual(englishWrittenIn(read(file), file), [], `${file} has text a Vietnamese visitor would read in English`);
  }
  for (const file of ["src/app/r/[token]/actions.ts", "src/app/r/[token]/swap-actions.ts"]) {
    assert.deepEqual(englishWrittenIn(read(file), file).filter((text) => !MATCHED_NOT_SHOWN.has(text)), [], file);
  }
  // The emails file keeps English only for the founder and for the admin's notices.
  const founderOnly = new Set<string>(Object.values(FOUNDER_EMAIL_TEXT));
  const emails = englishWrittenIn(read("src/lib/custom-orders/emails.ts"), "emails.ts").filter((text) => !founderOnly.has(text));
  for (const text of emails) {
    assert.match(text, /^Email is |^Request … |Sign in to the admin/, `emails.ts: "${text}" would reach a customer in English`);
  }
  const page = read("src/app/r/[token]/page.tsx");
  assert.match(page, /from "@\/lib\/custom-orders\/customer-words"/);
  assert.equal(/from "@\/lib\/custom-orders\/customer-text"/.test(page), false, "one language only");
  assert.equal(/from\s+"[^"]*(stripe|checkout|ledger|pricing|PaymentService|OrderService)[^"]*"/i.test(withoutComments(page)), false);
  assert.equal(en.privatePage.title, "Your Request");
  assert.notEqual(vi.privatePage.title, en.privatePage.title);
});
