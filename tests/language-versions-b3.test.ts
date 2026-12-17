/**
 * Batch B of docs/LANGUAGE_VERSIONS_CHECKLIST.md, part 3: the fixes after the review
 * (docs/LANGUAGE_VERSIONS_B_REVIEW.md). What a request's record says about the wording its
 * customer ticked, the released paths run while the section is still held, the admin's view
 * of a request's language, and counting a page view once.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { en } from "@/i18n/en";
import { decideProxy, markedLocale } from "@/i18n/locale";
import { isReleased } from "@/i18n/release";
import { vi } from "@/i18n/vi";
import { privatePageAddress } from "@/app/r/[token]/result-codes";
import { consentLocaleFromEvent } from "@/lib/custom-orders/consent-event";
import {
  CONSENT_TEXT_RECORD,
  consentRecord,
  consentSentences,
  consentTextHash,
  consentTextVersion,
  decideConsent,
  readShownWording,
  reloadAndSendMessage,
} from "@/lib/custom-orders/consent-text";
import { customerText } from "@/lib/custom-orders/customer-words";
import { emailLocale } from "@/lib/custom-orders/emails";
import { CONSENT_VERSION_FIELD, SHOWN_LOCALE_FIELD } from "@/lib/custom-orders/form-state";
import {
  VIETNAMESE_CUSTOMER_NOTE,
  customerLanguageLabel,
  privatePageLanguage,
} from "@/lib/custom-orders/request-locale";
import {
  SUBMITTED_EVENT_TYPES,
  requestLocaleAccess,
  type RequestLocaleDb,
} from "@/lib/custom-orders/request-locale-access";
import { DESIGN_REQUEST_STATUSES, customerView, type DesignRequestStatus } from "@/lib/custom-orders/status";
import { buildToolRequestContext } from "@/lib/custom-orders/tool-context";
import { RECEIPT_TTL_MS } from "@/lib/custom-orders/upload-ticket";
import {
  VIEW_PASS_BUCKET_MS,
  VIEW_PASS_PARAM,
  VIEW_PASS_SLOT_MS,
  countPrivatePageView,
  deriveViewPassKey,
  issueViewPass,
  viewPassHolds,
  type ViewLimit,
} from "@/lib/custom-orders/view-pass";
import { requestDetail } from "./helpers/custom-order-workflow-fakes";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// ───────────────────────────────────────────────── which wording was ticked (B-M2, B-M3)

test("consent version: it is a fingerprint of the sentences, and a changed sentence fails here until the record is changed", () => {
  for (const locale of ["en", "vi"] as const) {
    assert.equal(
      consentTextHash(locale),
      CONSENT_TEXT_RECORD[locale].hash,
      `A consent, deposit or terms sentence changed in "${locale}". Read the change, then set CONSENT_TEXT_RECORD.${locale} in src/lib/custom-orders/consent-text.ts to { date: <today>, hash: "${consentTextHash(locale)}" }. A request records the version its customer ticked, so a version must never describe two wordings.`
    );
    assert.match(CONSENT_TEXT_RECORD[locale].date, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(CONSENT_TEXT_RECORD[locale].hash, /^[0-9a-f]{16}$/);
    assert.equal(consentTextVersion(locale), `${locale}@${CONSENT_TEXT_RECORD[locale].date}#${CONSENT_TEXT_RECORD[locale].hash}`);
    assert.ok(consentTextVersion(locale).length <= 64, "fits the hidden field");
  }
  assert.notEqual(CONSENT_TEXT_RECORD.en.hash, CONSENT_TEXT_RECORD.vi.hash);

  // The list holds what the two forms show in their consent area.
  for (const [locale, dictionary] of [["en", en], ["vi", vi]] as const) {
    const text = customerText(locale);
    const sentences = consentSentences(locale);
    for (const sentence of [
      dictionary.requestForm.consentRights,
      dictionary.requestForm.consentPhoto,
      dictionary.requestForm.termsSentence,
      dictionary.requestForm.termsLink,
      dictionary.personalizeForm.termsSentence,
      text.PERSONALIZE_CONSENT_RIGHTS,
      text.PERSONALIZE_CONSENT_PHOTO,
      text.FORM_NO_DEPOSIT_NOTE,
      text.DEPOSIT_REFUND_POLICY,
      text.NO_PAYMENT_NOW,
      text.PAYMENT_PENDING_MESSAGE,
      text.formTermsEnding(true),
      text.personalizedTermsText(true),
      text.personalizedTermsText(false),
      ...text.depositRuleSentences(7),
      ...text.personalizedFormPaymentSentences(true, 7, "{amount}", false),
    ]) {
      assert.ok(sentences.includes(sentence), `${locale}: ${sentence}`);
    }
  }
  // The sentence about the Terms being in English is part of the Vietnamese wording only,
  // because only a form that is not in English shows it.
  assert.ok(consentSentences("vi").includes(vi.requestForm.termsLanguageNote));
  assert.equal(consentSentences("en").includes(en.requestForm.termsLanguageNote), false);
  for (const file of ["CustomRequestForm.tsx", "PersonalizeForm.tsx"]) {
    const form = read(`src/components/custom/${file}`);
    assert.match(form, /\{shownWording\.locale !== "en" \? \(\s*<p [^>]*>\{(t|shared)\.termsLanguageNote\}<\/p>\s*\) : null\}/, file);
  }
  // Every tick box and consent sentence a form draws is either a dictionary key in the list
  // above or handed in by the page from customer-text (also in the list).
  const custom = read("src/components/custom/CustomRequestForm.tsx");
  assert.deepEqual(
    [...new Set([...custom.matchAll(/\bt\.(consent\w+|terms\w+)/g)].map((m) => m[1]))].sort(),
    ["consentPhoto", "consentRights", "termsLanguageNote", "termsLink", "termsSentence"]
  );
});

test("consent decision: the language recorded is the wording shown and ticked; anything else is refused, never guessed", () => {
  const current = (locale: "en" | "vi") => consentTextVersion(locale);
  const decide = (shownLocale: unknown, shownVersion: unknown, serverLocale: "en" | "vi") =>
    decideConsent({ shownLocale, shownVersion, serverLocale });

  // An English address, English wording.
  assert.deepEqual(decide("en", current("en"), "en"), { ok: true, locale: "en", version: current("en"), basis: "form" });
  // (Held, a /vi address: the server draws English, so this same case is the only one that
  // can be accepted, and the request is English: B-M2.)
  // Released, a /vi address, Vietnamese wording.
  assert.deepEqual(decide("vi", current("vi"), "vi"), { ok: true, locale: "vi", version: current("vi"), basis: "form" });
  // Released, a /vi address, but the page was opened before the release and showed English:
  // English is what was ticked, so English is recorded.
  assert.deepEqual(decide("en", current("en"), "vi"), { ok: true, locale: "en", version: current("en"), basis: "form" });
  // Vietnamese fields where the server does not draw Vietnamese (held, or an English
  // address): the server could not have shown it. Refused.
  assert.deepEqual(decide("vi", current("vi"), "en"), { ok: false });
  // A version that is not the current one: the wording changed since the page was drawn.
  assert.deepEqual(decide("en", "en@2020-01-01#0000000000000000", "en"), { ok: false });
  assert.deepEqual(decide("vi", current("en"), "vi"), { ok: false }, "the other language's version");
  assert.deepEqual(decide("vi", "vi@2026-12-01", "vi"), { ok: false }, "the first form of the version, without a fingerprint");
  // Not a language; one field without the other.
  for (const bad of ["VI", "fr", "en ", 1, ["vi"], {}, true]) assert.deepEqual(decide(bad, current("vi"), "vi"), { ok: false });
  assert.deepEqual(decide("en", "", "en"), { ok: false });
  assert.deepEqual(decide("", current("en"), "en"), { ok: false });
  // Both absent: English only where English is the only wording the server could have drawn.
  for (const absent of ["", undefined, null]) {
    assert.deepEqual(decide(absent, absent, "en"), { ok: true, locale: "en", version: current("en"), basis: "server" });
    assert.deepEqual(decide(absent, absent, "vi"), { ok: false });
  }

  // What the event then says, and that nothing is said without a decision.
  assert.deepEqual(consentRecord("vi", { locale: "en", version: current("en"), basis: "form" }), {
    formAddressLocale: "vi",
    consentLocale: "en",
    consentText: current("en"),
    consentBasis: "form",
  });
  assert.deepEqual(consentRecord("vi", undefined), {});
  assert.deepEqual(consentRecord(undefined, { locale: "en", version: current("en"), basis: "server" }), {
    consentLocale: "en",
    consentText: current("en"),
    consentBasis: "server",
  });

  // The two hidden fields, as read from a form.
  const form = new FormData();
  assert.deepEqual(readShownWording(form), { shownLocale: "", shownVersion: "" });
  form.set(SHOWN_LOCALE_FIELD, "vi");
  form.set(CONSENT_VERSION_FIELD, "x".repeat(200));
  assert.deepEqual(readShownWording(form), { shownLocale: "vi", shownVersion: "x".repeat(64) });
  form.set(SHOWN_LOCALE_FIELD, new Blob(["vi"]));
  assert.equal(readShownWording(form).shownLocale, "");

  // The refusal: English always; both languages for a /vi address.
  assert.equal(reloadAndSendMessage("en"), en.formErrors.reloadAndSend);
  assert.equal(reloadAndSendMessage("vi"), `${en.formErrors.reloadAndSend} ${vi.formErrors.reloadAndSend}`);
  assert.match(en.formErrors.reloadAndSend, /reload the page and send again/);
});

test("consent: both forms carry the two fields from the server, and both actions decide before anything is read or stored", () => {
  for (const file of ["src/app/custom/request/page.tsx", "src/app/design/[slug]/personalize/page.tsx"]) {
    const page = withoutComments(read(file));
    assert.match(page, /const \{ locale, t \} = await getSectionDictionary\("request"\);/, file);
    assert.match(page, /shownWording=\{\{ locale, version: consentTextVersion\(locale\) \}\}/, file);
  }
  for (const file of ["CustomRequestForm.tsx", "PersonalizeForm.tsx"]) {
    const form = read(`src/components/custom/${file}`);
    assert.match(form, /<input type="hidden" name=\{SHOWN_LOCALE_FIELD\} value=\{shownWording\.locale\} \/>/, file);
    assert.match(form, /<input type="hidden" name=\{CONSENT_VERSION_FIELD\} value=\{shownWording\.version\} \/>/, file);
    // A browser file never imports the module that hashes (node:crypto).
    assert.equal(/custom-orders\/consent-text"/.test(form), false, file);
  }
  for (const [file, submit, readRaw] of [
    ["src/app/custom/request/actions.ts", "submitCustomRequest(", "readCustomRequestFormData(formData)"],
    ["src/app/design/[slug]/personalize/actions.ts", "submitPersonalizedRequest(", "readPersonalizeFormData(formData, designSlug)"],
  ] as const) {
    const action = withoutComments(read(file));
    assert.match(
      action,
      /const consent = decideConsent\(\{ \.\.\.readShownWording\(formData\), serverLocale: locale \}\);\s*if \(!consent\.ok\) return refuse\(reloadAndSendMessage\(siteLocale\)\);/,
      file
    );
    const decidedAt = action.indexOf("const consent = decideConsent(");
    assert.ok(decidedAt > action.indexOf("honeypotTripped(formData)"), `${file}: a script is still answered first`);
    assert.ok(decidedAt < action.indexOf(readRaw), `${file}: before the form is read`);
    assert.ok(decidedAt < action.indexOf(submit), `${file}: before anything is stored`);
    // The server's own view of the address, never the form's word alone.
    assert.match(action, /const locale = sectionLocale\("request", siteLocale\);/, file);
  }
  // Held as shipped: the server draws English for every address, so a form can only ever
  // record English until the switch is flipped.
  assert.equal(isReleased("request"), false);
});

// ───────────────────────────────────────────────── the stored language (B-L2)

test("the stored language: a missing row falls back to the request's own submitted event and is written back; the admin can tell 'not recorded'", async () => {
  const lines: string[] = [];
  const rows = new Map<string, string>();
  const events: Array<{ requestId: string; requestNumber: string; type: string; detail: unknown }> = [
    { requestId: "r1", requestNumber: "TBR-AAAAAAAA", type: "QUOTE_SENT", detail: { consentLocale: "en" } },
    { requestId: "r1", requestNumber: "TBR-AAAAAAAA", type: "REQUEST_SUBMITTED", detail: { consentLocale: "vi", consentText: "vi@x" } },
    { requestId: "r2", requestNumber: "TBR-BBBBBBBB", type: "PERSONALIZED_SUBMITTED", detail: { consentText: "vi@2026-12-01", siteLocale: "en" } },
    { requestId: "r3", requestNumber: "TBR-CCCCCCCC", type: "REQUEST_SUBMITTED", detail: { photos: 1, siteLocale: "vi" } },
    { requestId: "r4", requestNumber: "TBR-DDDDDDDD", type: "REQUEST_SUBMITTED", detail: { consentLocale: "en" } },
  ];
  let eventReads = 0;
  const db: RequestLocaleDb = {
    designRequestLocale: {
      async upsert({ where, create }) {
        rows.set(where.requestId, create.locale);
      },
      async findUnique({ where }) {
        const locale = rows.get(where.requestId);
        return locale ? { locale } : null;
      },
      async findFirst() {
        return null;
      },
      async findMany({ where }) {
        return where.requestId.in.filter((id) => rows.has(id)).map((id) => ({ requestId: id, locale: rows.get(id)! }));
      },
    },
    designRequestEvent: {
      async findFirst({ where }) {
        eventReads++;
        const found = events.find(
          (event) =>
            where.type.in.includes(event.type) &&
            ("requestId" in where ? event.requestId === where.requestId : event.requestNumber === where.request.requestNumber)
        );
        return found ? { requestId: found.requestId, detail: found.detail } : null;
      },
    },
  };
  const access = requestLocaleAccess(() => db, (line) => lines.push(line));
  assert.deepEqual(SUBMITTED_EVENT_TYPES, ["REQUEST_SUBMITTED", "PERSONALIZED_SUBMITTED"]);

  // r1: no row. The submitted event says Vietnamese (a later event of another type is not asked).
  assert.equal(await access.find("r1"), "vi");
  assert.equal(rows.get("r1"), "vi", "the row is written back");
  assert.equal(eventReads, 1);
  assert.equal(await access.load("r1"), "vi");
  assert.equal(eventReads, 1, "the next read is the row alone");
  // r2: by number, from the first form of the record ("vi@<date>"). The address language
  // recorded beside it is not what decides.
  assert.equal(await access.loadByNumber("TBR-BBBBBBBB"), "vi");
  assert.equal(rows.get("r2"), "vi");
  // r3: an event that records no wording: nothing is known, and nothing is written. The
  // address a form came from is never read as the request's language.
  assert.equal(await access.find("r3"), null);
  assert.equal(await access.load("r3"), "en");
  assert.equal(rows.has("r3"), false);
  // r4: English recorded is English known, which is not the same as nothing recorded.
  assert.equal(await access.find("r4"), "en");
  // No event at all.
  assert.equal(await access.find("r9"), null);
  assert.equal(await access.loadByNumber("TBR-99999999"), "en");
  // The admin's list reads the rows only.
  assert.deepEqual([...(await access.findMany(["r1", "r2", "r3", "r9"])).entries()], [["r1", "vi"], ["r2", "vi"]]);
  assert.deepEqual([...(await access.findMany([])).entries()], []);
  assert.equal(lines.length, 0);

  // Nothing throws when the event table cannot be read, or the client has neither table.
  const broken = requestLocaleAccess(
    () => ({
      designRequestLocale: db.designRequestLocale,
      designRequestEvent: {
        async findFirst() {
          throw Object.assign(new Error("TBR-AAAAAAAA an@example.com"), { code: "P1001" });
        },
      },
    }),
    (line) => lines.push(line)
  );
  assert.equal(await broken.find("r7"), null);
  assert.equal(await broken.load("r7"), "en");
  assert.equal(lines.length, 2);
  assert.equal(lines.join(" ").includes("example.com"), false);
  const bare = requestLocaleAccess(() => ({}), () => undefined);
  assert.equal(await bare.find("r1"), null);
  assert.deepEqual([...(await bare.findMany(["r1"])).entries()], []);

  // The event's record, read on its own.
  assert.equal(consentLocaleFromEvent({ consentLocale: "vi" }), "vi");
  assert.equal(consentLocaleFromEvent({ consentLocale: "fr", consentText: "en@2026-12-01#abc" }), "en");
  assert.equal(consentLocaleFromEvent({ siteLocale: "vi", formAddressLocale: "vi" }), null);
  for (const nothing of [null, undefined, "vi", 3, []]) assert.equal(consentLocaleFromEvent(nothing), null);

  // The write-back is the access module's own single write; the store module never opens a
  // transaction, and the names typed by hand exist in the schema.
  const accessCode = withoutComments(read("src/lib/custom-orders/request-locale-access.ts"));
  assert.equal(/\$transaction/.test(accessCode + read("src/lib/custom-orders/request-locale-store.ts")), false);
  const schema = read("prisma/schema.prisma");
  const eventModel = /model DesignRequestEvent \{[\s\S]*?\n\}/.exec(schema)![0];
  for (const field of ["requestId ", "type ", "detail ", "createdAt ", "request "]) {
    assert.equal(eventModel.includes(`  ${field}`), true, field);
  }
});

// ───────────────────────────────────────────────── the admin sees the language (B-M1)

test("admin: the request's language is on the list, the request page, the quote editor and the tools' request panel", () => {
  assert.equal(customerLanguageLabel("vi"), "Vietnamese");
  assert.equal(customerLanguageLabel("en"), "English");
  assert.equal(customerLanguageLabel(null), "Not recorded");
  assert.equal(VIETNAMESE_CUSTOMER_NOTE, "This customer reads Vietnamese: type quote lines and messages in Vietnamese.");

  const PANEL = "src/app/adm/admin/(panel)/custom-orders";
  const list = read(`${PANEL}/page.tsx`);
  assert.match(list, /\["Reference", "Customer", "Customer language", "Tier", "Size", "Date", "Status"\]/);
  assert.match(list, /const languages = await findRequestSiteLocales\(rows\.map\(\(row\) => row\.id\)\);/);
  assert.match(list, /\{customerLanguageLabel\(languages\.get\(row\.id\) \?\? null\)\}/);
  assert.match(list, /colSpan=\{7\}/);

  const page = read(`${PANEL}/[id]/page.tsx`);
  assert.match(page, /const customerLocale = await findRequestSiteLocale\(detail\.id\);/);
  assert.match(page, /<Field label="Customer language">\{customerLanguageLabel\(customerLocale\)\}<\/Field>/);
  // The one line on the quote editor, inside the quote form, for a Vietnamese request only.
  assert.match(
    page,
    /<form action=\{saveQuoteAction\}[^>]*>\s*<input type="hidden" name="requestId" value=\{detail\.id\} \/>\s*\{customerLocale === "vi" && \(\s*<p role="note"[^>]*>\s*\{VIETNAMESE_CUSTOMER_NOTE\}\s*<\/p>\s*\)\}/
  );
  // The admin itself stays English: nothing here asks for a dictionary or a language.
  for (const code of [list, page]) assert.equal(/getSectionDictionary|getDictionary|customerText\(/.test(code), false);

  // The tools' request panel.
  const base = { catalogSizeMm: null, template: null };
  assert.equal(buildToolRequestContext(requestDetail(), { ...base, customerLocale: "vi" }).customerLanguage, "Vietnamese");
  assert.equal(buildToolRequestContext(requestDetail(), { ...base, customerLocale: "en" }).customerLanguage, "English");
  assert.equal(buildToolRequestContext(requestDetail(), { ...base, customerLocale: null }).customerLanguage, "Not recorded");
  assert.equal(buildToolRequestContext(requestDetail(), base).customerLanguage, "Not recorded");
  assert.match(read("src/lib/custom-orders/tool-context.server.ts"), /const customerLocale = await findRequestSiteLocale\(detail\.id\);/);
  assert.match(read("src/components/admin/RequestContextPanel.tsx"), /<Row label="Customer language">\{context\.customerLanguage\}<\/Row>/);
});

// ───────────────────────────────────────────────── the released paths, run while held (B-L9)

test("released path: the private page's language decision, the proxy's mark and the email's language, each run as released", async () => {
  // The private page.
  let reads = 0;
  const stored = (locale: "en" | "vi") => async () => {
    reads++;
    return locale;
  };
  // A Vietnamese request opened at its bare address: sent on to ?lang=vi, drawn English until then.
  assert.deepEqual(await privatePageLanguage({ released: true, drawn: "en", lang: undefined, loadStored: stored("vi") }), {
    locale: "en",
    move: "vi",
    keptLang: "",
  });
  // The request after the redirect: Vietnamese, no further move, and the forms keep it.
  assert.deepEqual(await privatePageLanguage({ released: true, drawn: "vi", lang: "vi", loadStored: stored("vi") }), {
    locale: "vi",
    move: null,
    keptLang: "vi",
  });
  // A Vietnamese request read in English for a visit: no move back, nothing stored.
  assert.deepEqual(await privatePageLanguage({ released: true, drawn: "en", lang: "en", loadStored: stored("vi") }), {
    locale: "en",
    move: null,
    keptLang: "en",
  });
  // An English request: bare address stays; ?lang=vi shows Vietnamese for the visit.
  assert.deepEqual(await privatePageLanguage({ released: true, drawn: "en", lang: undefined, loadStored: stored("en") }), {
    locale: "en",
    move: null,
    keptLang: "",
  });
  assert.deepEqual(await privatePageLanguage({ released: true, drawn: "vi", lang: ["vi", "en"], loadStored: stored("en") }), {
    locale: "vi",
    move: null,
    keptLang: "vi",
  });
  // A `lang` that is not a language is no language: the proxy drew English, and a Vietnamese
  // request is sent on once.
  assert.deepEqual(await privatePageLanguage({ released: true, drawn: "en", lang: "de", loadStored: stored("vi") }), {
    locale: "en",
    move: "vi",
    keptLang: "",
  });
  assert.equal(reads, 6);
  // Held: English whatever is asked or stored, no move, and the stored language is not even read.
  for (const lang of [undefined, "vi", "en"]) {
    assert.deepEqual(await privatePageLanguage({ released: false, drawn: "en", lang, loadStored: stored("vi") }), {
      locale: "en",
      move: null,
      keptLang: "",
    });
  }
  assert.equal(reads, 6);

  // The proxy's mark.
  const priv = decideProxy("/r/abc");
  const personal = decideProxy("/personal");
  const viPersonal = decideProxy("/vi/personal");
  assert.ok(priv.kind === "pass" && personal.kind === "pass" && viPersonal.kind === "rewrite");
  if (priv.kind !== "pass" || personal.kind !== "pass" || viPersonal.kind !== "rewrite") return;
  assert.equal(markedLocale(priv, "vi", true), "vi");
  assert.equal(markedLocale(priv, "vi", false), "en");
  assert.equal(markedLocale(priv, "en", true), "en");
  assert.equal(markedLocale(priv, null, true), "en");
  assert.equal(markedLocale(personal, "vi", true), "en", "?lang= means nothing on any other page");
  assert.equal(markedLocale(viPersonal, "en", true), "vi", "a /vi address is not changed by ?lang=");
  assert.equal(markedLocale(viPersonal, null, false), "vi");

  // The email's language.
  let lookups = 0;
  const lookUp = (answer: "en" | "vi") => async () => {
    lookups++;
    return answer;
  };
  const notice = { requestNumber: "TBR-7K2M9QXD" };
  assert.equal(await emailLocale({ ...notice, siteLocale: "vi" }, true, lookUp("en")), "vi");
  assert.equal(await emailLocale({ ...notice, siteLocale: "en" }, true, lookUp("vi")), "en");
  assert.equal(lookups, 0, "a notice that names the language is not looked up");
  assert.equal(await emailLocale(notice, true, lookUp("vi")), "vi");
  assert.equal(await emailLocale(notice, true, lookUp("en")), "en");
  assert.equal(
    await emailLocale(notice, true, async () => {
      throw new Error("no database");
    }),
    "en"
  );
  assert.equal(lookups, 2);
  // Held: English, and nothing is looked up.
  assert.equal(await emailLocale({ ...notice, siteLocale: "vi" }, false, lookUp("vi")), "en");
  assert.equal(await emailLocale(notice, false, lookUp("vi")), "en");
  assert.equal(lookups, 2);
  // As shipped (no arguments) it is held.
  assert.equal(await emailLocale({ ...notice, siteLocale: "vi" }), "en");
});

// ───────────────────────────────────────────────── one page view, one count (B-L4)

test("view limit: the language redirect and the request after it count once; nothing else is ever free", async () => {
  const key = deriveViewPassKey("s".repeat(40));
  const token = "T".repeat(43);
  const NOW = 1_800_000_000_000;
  const limiter = () => {
    const taken = new Map<string, number>();
    const consume = async (limit: ViewLimit) => {
      const id = `${limit.bucket}:${limit.key}`;
      const used = taken.get(id) ?? 0;
      if (used >= limit.limit) return false;
      taken.set(id, used + 1);
      return true;
    };
    return { taken, consume, views: (connection: string) => taken.get(`custom-request-link-view-ip:${connection}`) ?? 0 };
  };
  const view = (l: ReturnType<typeof limiter>, pass: unknown, connection = "1.1.1.1", now = NOW, withKey: Uint8Array | null = key, t = token) =>
    countPrivatePageView(
      {
        token: t,
        connection,
        pass,
        key: withKey,
        now,
        viewLimit: { bucket: "custom-request-link-view-ip", key: connection, limit: 120, windowMs: 3_600_000 },
      },
      l.consume
    );

  // A Vietnamese request at its bare address: counted, redirected with a pass, and the
  // request that follows is the same view.
  const a = limiter();
  assert.equal(await view(a, undefined), true);
  const pass = issueViewPass(token, "1.1.1.1", key, NOW);
  assert.match(pass, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(await view(a, pass, "1.1.1.1", NOW + 800), true);
  assert.equal(a.views("1.1.1.1"), 1, "one view, one count");
  // The pass again (a reload of the redirected address, or a replay): counted like any request.
  assert.equal(await view(a, pass, "1.1.1.1", NOW + 2_000), true);
  assert.equal(await view(a, [pass, pass], "1.1.1.1", NOW + 3_000), true);
  assert.equal(a.views("1.1.1.1"), 3);

  // Free requests never outnumber the counted ones that made a pass: within a minute every
  // redirect of one link to one connection carries the same pass, and it frees one request.
  const b = limiter();
  for (let i = 0; i < 10; i++) {
    await view(b, undefined);
    await view(b, issueViewPass(token, "1.1.1.1", key, NOW + i));
  }
  assert.equal(b.views("1.1.1.1"), 19, "10 bare requests, and 9 of the 10 that followed");

  // Nothing but a real pass is free: a made-up one, another link's, another connection's,
  // an old one, and any pass on a deployment without a server secret.
  const c = limiter();
  const cases: Array<[unknown, string, number, Uint8Array | null, string]> = [
    ["A".repeat(32), "1.1.1.1", NOW, key, token],
    [issueViewPass("U".repeat(43), "1.1.1.1", key, NOW), "1.1.1.1", NOW, key, token],
    [issueViewPass(token, "2.2.2.2", key, NOW), "1.1.1.1", NOW, key, token],
    [issueViewPass(token, "1.1.1.1", key, NOW), "1.1.1.1", NOW + 2 * VIEW_PASS_SLOT_MS, key, token],
    [issueViewPass(token, "1.1.1.1", deriveViewPassKey("x".repeat(40)), NOW), "1.1.1.1", NOW, key, token],
    [pass, "1.1.1.1", NOW, null, token],
    ["", "1.1.1.1", NOW, key, token],
    [42, "1.1.1.1", NOW, key, token],
  ];
  for (const [given, connection, now, withKey, t] of cases) assert.equal(await view(c, given, connection, now, withKey, t), true);
  assert.equal(c.views("1.1.1.1"), cases.length, "each one counted");

  // A guesser gains nothing: every wrong link is counted, with or without a made-up pass,
  // and the limit ends them exactly where it did.
  const d = limiter();
  let allowed = 0;
  for (let i = 0; i < 200; i++) if (await view(d, i % 2 ? "B".repeat(32) : undefined, "9.9.9.9", NOW, key, `guess-${i}`)) allowed++;
  assert.equal(allowed, 120);
  // And a connection over its limit is still refused when its pass has been used.
  assert.equal(await view(d, undefined, "9.9.9.9"), false);

  // A pass holds for the minute it was made in and the next, and the bucket outlives it.
  assert.equal(viewPassHolds(pass, token, "1.1.1.1", key, NOW + VIEW_PASS_SLOT_MS), true);
  assert.equal(viewPassHolds(pass, token, "1.1.1.1", key, NOW + 2 * VIEW_PASS_SLOT_MS), false);
  assert.ok(VIEW_PASS_BUCKET_MS > 2 * VIEW_PASS_SLOT_MS);
  assert.throws(() => deriveViewPassKey("short"));

  // The address: the pass rides only with a language, only in its exact shape, and no form
  // answer or language link ever carries one.
  assert.equal(VIEW_PASS_PARAM, "v");
  assert.equal(privatePageAddress("tok", { lang: "vi", pass }), `/r/tok?lang=vi&v=${pass}`);
  assert.equal(privatePageAddress("tok", { pass }), "/r/tok");
  assert.equal(privatePageAddress("tok", { lang: "vi", pass: "<script>" }), "/r/tok?lang=vi");
  assert.equal(privatePageAddress("tok", { lang: "vi", pass: null }), "/r/tok?lang=vi");
  const page = withoutComments(read("src/app/r/[token]/page.tsx"));
  assert.equal(page.split("issueViewPass(").length, 2, "made in one place: the redirect");
  for (const file of ["actions.ts", "swap-actions.ts"]) {
    assert.equal(/pass|view-pass/.test(withoutComments(read(`src/app/r/[token]/${file}`))), false, file);
  }
  // The pass is never logged, and the key is one of its own.
  assert.equal(/console\./.test(read("src/lib/custom-orders/view-pass.ts")), false);
  assert.match(read("src/lib/custom-orders/view-pass.ts"), /"private-page-language-redirect-pass"/);
});

// ───────────────────────────────────────────────── wording (B-L5, B-L6 and the review's questions)

test("wording: the status sentences follow status.ts, the link sentence tells the truth, and the agreed terms are used throughout", () => {
  // B-L6. The English each Vietnamese status sentence was translated from. When status.ts
  // changes one, this fails: re-translate the line in customer-text.vi.ts (STATUS_HEADLINE),
  // then change the English here.
  const translatedFrom: Record<Exclude<DesignRequestStatus, "APPROVED">, string> = {
    SUBMITTED: "Request received. We are preparing your quote.",
    AWAITING_DEPOSIT: "Your quote is ready. Design starts once the deposit is paid.",
    IN_DESIGN: "We are working on your design.",
    DESIGN_READY: "Your design is ready to review.",
    CHANGE_AWAITING_DEPOSIT: "Change requested. We start on it once the change deposit is paid.",
    PAID: "Payment received.",
    IN_PRODUCTION: "Your piece is being made.",
    SHIPPED: "Your piece is on its way.",
    DELIVERED: "Your piece was delivered.",
    DECLINED: "We cannot make this request.",
    CANCELLED: "This request was cancelled.",
    EXPIRED: "This request has closed.",
  };
  const english = customerText("en");
  const vietnamese = customerText("vi");
  const seen = new Set<string>();
  for (const status of DESIGN_REQUEST_STATUSES) {
    if (status === "APPROVED") continue;
    assert.equal(customerView(status).headline, translatedFrom[status], status);
    // With deposits active the page shows that sentence in English, and its twin in Vietnamese.
    assert.equal(english.customerHeadline(status, true), translatedFrom[status], status);
    const twin = vietnamese.customerHeadline(status, true);
    assert.ok(twin && twin !== translatedFrom[status], status);
    assert.equal(seen.has(twin), false, `${status}: a sentence of its own`);
    seen.add(twin);
  }
  assert.deepEqual(Object.keys(translatedFrom).sort(), DESIGN_REQUEST_STATUSES.filter((s) => s !== "APPROVED").sort());
  // APPROVED is answered before the table in both languages, so the table has no entry for it.
  for (const active of [true, false]) {
    assert.notEqual(english.customerHeadline("APPROVED", active), customerView("APPROVED").headline);
    assert.equal(vietnamese.customerHeadline("APPROVED", active), vietnamese.customerHeadline("APPROVED", !active));
  }
  const table = /const STATUS_HEADLINE: Record<Exclude<DesignRequestStatus, "APPROVED">, string> = \{([\s\S]*?)\n\};/.exec(
    read("src/lib/custom-orders/customer-text.vi.ts")
  )![1];
  assert.equal(/APPROVED/.test(table), false);

  // B-L5. The link is shown for as long as the receipt lives, and the sentence says so.
  const minutes = RECEIPT_TTL_MS / 60_000;
  assert.equal(minutes, 15);
  for (const sentence of [en.received.saveLink, english.PERSONALIZED_RECEIVED_SAVE_LINK]) {
    assert.match(sentence, new RegExp(`^Save this link now: it is shown here only for the next ${minutes} minutes\\. `));
  }
  for (const sentence of [vi.received.saveLink, vietnamese.PERSONALIZED_RECEIVED_SAVE_LINK]) {
    assert.match(sentence, new RegExp(`^Xin lưu đường dẫn này ngay: nó chỉ hiện ở đây trong ${minutes} phút tới\\. `));
  }
  for (const all of [JSON.stringify(en), JSON.stringify(vi), read("src/lib/custom-orders/customer-text.ts"), read("src/lib/custom-orders/customer-text.vi.ts")]) {
    assert.equal(/shown here once|hiện ở đây một lần/.test(all), false);
  }

  // One word for the sides of a piece, on the design page, the form and the private page.
  assert.deepEqual([vi.purchase.sides, vi.requestForm.sides, vi.privatePage.sides], ["Số mặt có hình", "Số mặt có hình", "Số mặt có hình"]);
  assert.equal(/mặt in\b/.test(JSON.stringify(vi) + read("src/lib/custom-orders/customer-text.vi.ts")), false);
  // The deposit rule keeps "would fall under" as a condition, in the same words as the
  // sentence shown beside a change.
  const rule = vietnamese.depositRuleSentences(10)[5]!;
  assert.match(rule, /cho đến khi số tiền còn phải trả sẽ xuống dưới \d+% giá trị báo giá\./);
  assert.match(vietnamese.changeDepositSentence(10, "$5.00", false), /số tiền còn phải trả sẽ xuống dưới \d+% giá trị báo giá\./);
  assert.match(english.depositRuleSentences(10)[5]!, /would fall under/);
  // The Terms are in English: a Vietnamese form says so, as "quý khách" wording allows.
  assert.match(vi.requestForm.termsLanguageNote, /tiếng Anh/);
});
