/**
 * Stage A1 of the artist area (docs/PHASE2_PLAN.md): the public artist application form at
 * /artists/apply and the admin queue (Admin, Artists, Applications). An application is not
 * an account: it is stored privately, answered by email, and becomes a HIDDEN artist only
 * when the administrator approves it. Nothing an applicant sent is public or goes to an AI
 * service. The lists the form offers are in tests/art-lists.test.ts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as nodeModule from "node:module";
import { en } from "@/i18n/en";
import { vi } from "@/i18n/vi";
import {
  APPLICATION_MAX_SAMPLES,
  APPLICATION_SAMPLE_FOLDER,
  APPLICATION_STATUSES,
  APPLICATION_UPLOAD_PURPOSE,
  MAX_APPLICATIONS_PER_ADDRESS_PER_HOUR,
  MAX_APPLICATIONS_PER_DAY,
  MAX_APPLICATIONS_PER_EMAIL_PER_DAY,
  applicantConfirmationVersion,
  echoApplicationValues,
  parseApplication,
  readApplicationForm,
  type RawApplication,
} from "@/lib/artists/application";
import {
  APPLICATION_CONSENT_RECORD,
  applicationConsentHash,
  applicationConsentSentences,
  applicationConsentVersion,
} from "@/lib/artists/applicationConsent";
import {
  submitArtistApplication,
  type ApplicationStorePort,
  type NewApplication,
  type SubmitApplicationDeps,
} from "@/lib/artists/applicationSubmit";
import type { ArtLists } from "@/lib/artists/artLists";
import { decideConsent } from "@/lib/custom-orders/consent-text";
import { HONEYPOT_FIELD } from "@/lib/custom-orders/request-form";
import {
  deriveUploadTicketKey,
  newUploadSession,
  sealUploadSession,
  sealUploadTicket,
  type UploadTicketPayload,
} from "@/lib/custom-orders/upload-ticket";

const REPO_ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

const NOW = new Date("2026-12-20T10:00:00Z");
const LISTS: ArtLists = {
  styles: [
    { id: "style-calligraphy", slug: "calligraphy", nameEn: "Calligraphy", nameVi: "Thư pháp" },
    { id: "style-painting", slug: "painting", nameEn: "Painting", nameVi: "Tranh" },
  ],
  specialties: [{ id: "specialty-wall-art", slug: "wall-art", nameEn: "Wall art", nameVi: "Tranh treo tường" }],
};
const WORDS = en.artistApply;
const KEY = deriveUploadTicketKey("a-test-secret-of-at-least-thirty-two-characters");
const SESSION = newUploadSession(NOW);
const SEALED_SESSION = sealUploadSession(SESSION, KEY);
const SAMPLE = (n: number) => `https://store.blob.vercel-storage.com/${APPLICATION_SAMPLE_FOLDER}/sample-${n}.webp`;

function ticket(n: number, over: Partial<UploadTicketPayload> = {}): string {
  return sealUploadTicket(
    {
      sessionId: SESSION.sessionId,
      purpose: APPLICATION_UPLOAD_PURPOSE,
      objectKey: SAMPLE(n),
      mimeType: "image/webp",
      sha256: String(n).repeat(64).slice(0, 64),
      width: 1200,
      height: 900,
      sizeBytes: 200_000,
      expiresAt: NOW.getTime() + 60_000,
      ...over,
    },
    KEY
  );
}

function raw(over: Partial<RawApplication> = {}): RawApplication {
  return {
    name: "  Nguyễn   Văn Đức ",
    email: " Duc@Example.com ",
    city: "Huế",
    country: "Vietnam",
    bio: "I write Vietnamese calligraphy by hand,\r\nwith brush and ink.",
    websiteUrl: "https://example.com/duc",
    links: ["https://facebook.com/duc", "", "https://facebook.com/duc", "", ""],
    styleIds: ["style-calligraphy", "made-up"],
    specialtyIds: ["specialty-wall-art"],
    tickets: [],
    uploadSession: SEALED_SESSION,
    consentHand: true,
    consentRights: true,
    consentTranslate: true,
    ...over,
  };
}

// ── The form's rules ─────────────────────────────────────────────────────────────────────────

test("the application form: plain text within limits, https links only, a listed style, some work to look at, and all three confirmations", () => {
  const good = parseApplication(raw(), LISTS, WORDS);
  assert.ok(good.ok);
  assert.deepEqual(good.input, {
    name: "Nguyễn Văn Đức",
    email: "duc@example.com",
    city: "Huế",
    country: "Vietnam",
    bio: "I write Vietnamese calligraphy by hand,\nwith brush and ink.",
    websiteUrl: "https://example.com/duc",
    links: ["https://facebook.com/duc"],
    // Only values that are in the visible lists right now; a made-up id is dropped.
    styleIds: ["style-calligraphy"],
    specialtyIds: ["specialty-wall-art"],
    tickets: [],
    uploadSession: SEALED_SESSION,
  });
  const refused = (over: Partial<RawApplication>, field: string, message: string) => {
    const result = parseApplication(raw(over), LISTS, WORDS);
    assert.equal(result.ok, false, JSON.stringify(over).slice(0, 80));
    assert.equal(!result.ok ? (result.errors as Record<string, string>)[field] : "", message, field);
  };
  refused({ name: "D" }, "name", WORDS.errName);
  refused({ name: "x".repeat(81) }, "name", WORDS.errName);
  for (const email of ["", "duc", "duc@example", "a b@example.com", "duc@example.com, x@example.com", `${"x".repeat(250)}@example.com`]) {
    refused({ email }, "email", WORDS.errEmail);
  }
  refused({ city: "x".repeat(61) }, "place", WORDS.errPlace);
  refused({ styleIds: [] }, "styles", WORDS.errStyles);
  refused({ styleIds: ["made-up"] }, "styles", WORDS.errStyles);
  // A style hidden in admin since the page was drawn is not in the lists any more.
  assert.equal(parseApplication(raw({ styleIds: ["style-painting"] }), { ...LISTS, styles: [LISTS.styles[0]!] }, WORDS).ok, false);
  refused({ bio: "Too short." }, "bio", WORDS.errBio);
  refused({ bio: "x".repeat(2001) }, "bio", WORDS.errBio);
  for (const websiteUrl of ["http://example.com", "example.com", "javascript:alert(1)", "https://user:pw@example.com"]) {
    refused({ websiteUrl }, "websiteUrl", WORDS.errWebsite);
  }
  refused({ links: ["https://a.example", "ftp://b.example", "", "", ""] }, "links", WORDS.errLinks);
  // Something to look at: a picture or an address.
  refused({ websiteUrl: "", links: ["", "", "", "", ""], tickets: [] }, "samples", WORDS.errWork);
  assert.equal(parseApplication(raw({ websiteUrl: "", links: [], tickets: ["sealed"] }), LISTS, WORDS).ok, true);
  refused({ tickets: Array.from({ length: APPLICATION_MAX_SAMPLES + 1 }, (_, n) => `t${n}`) }, "samples", "Add at most 5 sample pictures.");
  for (const box of ["consentHand", "consentRights", "consentTranslate"] as const) refused({ [box]: false }, "consent", WORDS.errConsent);
  assert.equal(APPLICATION_MAX_SAMPLES, 5);

  // Reading the form: every field is cut to a safe length, ticks are only ticks, and at most
  // one ticket more than allowed is even looked at.
  const form = new FormData();
  form.set("name", "x".repeat(900));
  form.set("email", "duc@example.com");
  form.set("style_style-calligraphy", "on");
  form.set("style_style-painting", "maybe");
  form.set("specialty_specialty-wall-art", "on");
  form.set("link2", "https://b.example");
  form.set("consentHand", "on");
  form.set("consentRights", "yes");
  for (let n = 0; n < 9; n += 1) form.append("photoTicket", `t${n}`);
  form.append("photoTicket", new Blob(["x"]), "x.txt");
  const readBack = readApplicationForm(form);
  assert.equal(readBack.name.length, 400);
  assert.deepEqual([readBack.styleIds, readBack.specialtyIds], [["style-calligraphy"], ["specialty-wall-art"]]);
  assert.deepEqual(readBack.links, ["", "https://b.example", "", "", ""]);
  assert.deepEqual([readBack.consentHand, readBack.consentRights, readBack.consentTranslate], [true, false, false]);
  assert.equal(readBack.tickets.length, APPLICATION_MAX_SAMPLES + 1);
  // A refused send shows the typed text again, and never the tickets or the ticks as text.
  assert.deepEqual(Object.keys(echoApplicationValues(form)).sort(), ["email", "link2", "name"]);
});

// ── Sending, run ─────────────────────────────────────────────────────────────────────────────

function ports(over: Partial<{ fromAddress: number; fromEmail: number; today: number; reused: boolean }> = {}) {
  const stored: NewApplication[] = [];
  const emailed: Array<{ email: string; name: string; locale: string }> = [];
  const asked: string[] = [];
  const store: ApplicationStorePort = {
    async countSince() {
      asked.push("day");
      return over.today ?? 0;
    },
    async countForClientSince(clientHash, since) {
      asked.push(`address:${clientHash}:${NOW.getTime() - since.getTime()}`);
      return over.fromAddress ?? 0;
    },
    async countForEmailSince(email, since) {
      asked.push(`email:${email}:${NOW.getTime() - since.getTime()}`);
      return over.fromEmail ?? 0;
    },
    async create(record) {
      if (over.reused) return { ok: false, reason: "file-reused" };
      stored.push(record);
      return { ok: true };
    },
  };
  let n = 0;
  const deps: SubmitApplicationDeps = {
    store,
    notifier: {
      async received(notice) {
        emailed.push(notice);
        return { emailedApplicant: true };
      },
    },
    now: () => NOW,
    ticketKey: KEY,
    lists: LISTS,
    newId: () => `id-${(n += 1)}`,
  };
  return { deps, stored, emailed, asked };
}
const CONTEXT = {
  clientHash: "hash-of-the-address",
  consent: { locale: "vi" as const, version: applicationConsentVersion("vi"), sentences: applicationConsentSentences("vi") },
};

test("sending, run: stored with the applicant's language and the wording they ticked, pictures by sealed ticket only, then the emails", async () => {
  const world = ports();
  const result = await submitArtistApplication(world.deps, raw({ tickets: [ticket(1), ticket(2)] }), CONTEXT, WORDS);
  assert.deepEqual(result, { ok: true, applicationId: "id-1", emailedApplicant: true });
  assert.equal(world.stored.length, 1);
  const saved = world.stored[0]!;
  assert.deepEqual(
    { ...saved, images: saved.images.map((image) => [image.id, image.objectKey, image.position, image.mimeType]) },
    {
      id: "id-1",
      name: "Nguyễn Văn Đức",
      email: "duc@example.com",
      city: "Huế",
      country: "Vietnam",
      bio: "I write Vietnamese calligraphy by hand,\nwith brush and ink.",
      websiteUrl: "https://example.com/duc",
      links: ["https://facebook.com/duc"],
      styleIds: ["style-calligraphy"],
      specialtyIds: ["specialty-wall-art"],
      locale: "vi",
      consentVersion: applicationConsentVersion("vi"),
      consentSentences: applicationConsentSentences("vi"),
      consentAt: NOW,
      clientHash: "hash-of-the-address",
      createdAt: NOW,
      // Where each picture is kept comes from its sealed ticket, never from the form.
      images: [
        ["id-2", SAMPLE(1), 0, "image/webp"],
        ["id-3", SAMPLE(2), 1, "image/webp"],
      ],
    }
  );
  assert.deepEqual(world.emailed, [{ email: "duc@example.com", name: "Nguyễn Văn Đức", locale: "vi" }]);
  // The caps are counted only for a complete, valid form: per address an hour, per email and in all a day.
  assert.deepEqual(world.asked, ["address:hash-of-the-address:3600000", "email:duc@example.com:86400000", "day"]);

  // A ticket that is forged, expired, for another purpose, from another visit to the form,
  // or used twice: nothing is stored, nothing is counted, and no email goes out.
  const other = newUploadSession(NOW);
  for (const [why, tickets, session] of [
    ["forged", ["not-a-ticket"], undefined],
    ["expired", [ticket(1, { expiresAt: NOW.getTime() - 1 })], undefined],
    ["a reference file's ticket", [ticket(1, { purpose: "REFERENCE" })], undefined],
    ["another visit's ticket", [ticket(1, { sessionId: other.sessionId })], undefined],
    ["the same picture twice", [ticket(1), ticket(1)], undefined],
    ["no session", [ticket(1)], ""],
    ["another visit's session", [ticket(1)], sealUploadSession(other, KEY)],
  ] as Array<[string, string[], string | undefined]>) {
    const refusedWorld = ports();
    const refused = await submitArtistApplication(refusedWorld.deps, raw({ tickets, ...(session === undefined ? {} : { uploadSession: session }) }), CONTEXT, WORDS);
    assert.deepEqual(refused, { ok: false, errors: { samples: WORDS.errSamples }, formError: WORDS.errCheck }, why);
    assert.deepEqual([refusedWorld.stored.length, refusedWorld.emailed.length, refusedWorld.asked.length], [0, 0, 0], why);
  }
  // Tickets cannot be checked on this deployment: pictures are refused, links alone still work.
  const noKey = ports();
  noKey.deps.ticketKey = null;
  assert.equal((await submitArtistApplication(noKey.deps, raw({ tickets: [ticket(1)] }), CONTEXT, WORDS)).ok, false);
  assert.equal((await submitArtistApplication(noKey.deps, raw(), CONTEXT, WORDS)).ok, true);
  // A picture that already belongs to something else: nothing is stored and no email goes out.
  const reused = ports({ reused: true });
  assert.deepEqual(await submitArtistApplication(reused.deps, raw({ tickets: [ticket(1)] }), CONTEXT, WORDS), { ok: false, errors: { samples: WORDS.errSamples }, formError: WORDS.errCheck });
  assert.equal(reused.emailed.length, 0);
  // An invalid form is answered before anything is counted or opened.
  const invalid = ports();
  const answer = await submitArtistApplication(invalid.deps, raw({ email: "nope" }), CONTEXT, WORDS);
  assert.deepEqual(answer, { ok: false, errors: { email: WORDS.errEmail }, formError: WORDS.errCheck });
  assert.equal(invalid.asked.length, 0);
});

test("the caps, run: three an hour from one address, two a day for one email, forty a day in all; the answer never says which email is known", async () => {
  assert.deepEqual([MAX_APPLICATIONS_PER_ADDRESS_PER_HOUR, MAX_APPLICATIONS_PER_EMAIL_PER_DAY, MAX_APPLICATIONS_PER_DAY], [3, 2, 40]);
  const answerOf = async (over: Parameters<typeof ports>[0], context = CONTEXT) => {
    const world = ports(over);
    const result = await submitArtistApplication(world.deps, raw(), context, WORDS);
    assert.deepEqual([world.stored.length, world.emailed.length], result.ok ? [1, 1] : [0, 0]);
    return result;
  };
  assert.equal((await answerOf({ fromAddress: 2, fromEmail: 1, today: 39 })).ok, true);
  assert.deepEqual(await answerOf({ fromAddress: 3 }), { ok: false, errors: {}, formError: WORDS.errTooMany });
  // The email cap and the daily cap answer with the same sentence, and with no field marked:
  // the answer does not tell whether this address has applied before.
  const byEmail = await answerOf({ fromEmail: 2 });
  const byDay = await answerOf({ today: 40 });
  assert.deepEqual(byEmail, { ok: false, errors: {}, formError: WORDS.errRefused });
  assert.deepEqual(byDay, byEmail);
  assert.equal(/already|before|exists|đã đăng ký/i.test(`${en.artistApply.errRefused} ${vi.artistApply.errRefused}`), false);
  // Without a hash of the sender's address that cap cannot be counted (the action closes the
  // form in production then); the other two still apply.
  const world = ports({ fromAddress: 99 });
  assert.equal((await submitArtistApplication(world.deps, raw(), { ...CONTEXT, clientHash: null }, WORDS)).ok, true);
  assert.equal(world.asked.some((line) => line.startsWith("address:")), false);
  assert.equal(world.stored[0]?.clientHash, null);
});

// ── The wording an applicant agrees to ───────────────────────────────────────────────────────

test("the confirmation: three sentences and what an application is, versioned per language; a changed sentence is a new version", () => {
  for (const locale of ["en", "vi"] as const) {
    const t = (locale === "en" ? en : vi).artistApply;
    assert.deepEqual(applicationConsentSentences(locale), [t.consentHand, t.consentRights, t.consentTranslate, t.notAccount]);
    // WHEN THIS FAILS: a sentence above changed. Put the new hash and today's date in
    // APPLICATION_CONSENT_RECORD (src/lib/artists/applicationConsent.ts).
    assert.equal(APPLICATION_CONSENT_RECORD[locale].hash, applicationConsentHash(locale), `${locale}: the recorded hash is the wording's`);
    assert.equal(applicationConsentVersion(locale), `${locale}@${APPLICATION_CONSENT_RECORD[locale].date}#${applicationConsentHash(locale)}`);
  }
  assert.notEqual(applicationConsentVersion("en"), applicationConsentVersion("vi"));
  // What the three boxes say, in both languages: drawn by hand and no AI; rights held and a
  // non-exclusive licence; automated translation, checked by a person.
  assert.match(en.artistApply.consentHand, /drawn by hand by me, on paper or on a tablet\. None of it is generated by AI\.$/);
  assert.match(vi.artistApply.consentHand, /do chính tôi vẽ tay, trên giấy hoặc trên máy tính bảng\. Không có tác phẩm nào do AI tạo ra\.$/);
  assert.match(en.artistApply.consentRights, /I hold the rights[\s\S]+non-exclusively and keep the rights myself\.$/);
  assert.match(vi.artistApply.consentRights, /cấp phép không độc quyền cho Thi Bút và vẫn giữ bản quyền\.$/);
  assert.match(en.artistApply.consentTranslate, /automated translation tool on my titles, descriptions and bio, and that a person checks the result before it is published\.$/);
  assert.match(vi.artistApply.consentTranslate, /công cụ dịch tự động cho tên tác phẩm, mô tả và tiểu sử của tôi, và có người kiểm tra bản dịch trước khi đăng\.$/);
  // An application, not an account; answered by email; no sale is promised.
  assert.equal(en.artistApply.notAccount, "This is an application, not an account. We read every application ourselves and reply by email. We cannot promise that your work will sell.");
  assert.match(vi.artistApply.notAccount, /Đây là đơn đăng ký, chưa phải tài khoản\.[\s\S]+trả lời qua email\.[\s\S]+không thể hứa rằng tác phẩm của bạn sẽ bán được\.$/);
  // The form's own rule, with the application's versions: the language of the wording the
  // page drew is what gets recorded, and anything else is refused, never guessed.
  const decide = (shownLocale: unknown, shownVersion: unknown, serverLocale: "en" | "vi") =>
    decideConsent({ shownLocale, shownVersion, serverLocale }, applicationConsentVersion);
  assert.deepEqual(decide("vi", applicationConsentVersion("vi"), "vi"), { ok: true, locale: "vi", version: applicationConsentVersion("vi"), basis: "form" });
  assert.deepEqual(decide("en", applicationConsentVersion("en"), "vi"), { ok: true, locale: "en", version: applicationConsentVersion("en"), basis: "form" });
  assert.deepEqual(decide("vi", applicationConsentVersion("vi"), "en"), { ok: false });
  assert.deepEqual(decide("vi", applicationConsentVersion("en"), "vi"), { ok: false });
  assert.deepEqual(decide("en", "en@2020-01-01#0000000000000000", "en"), { ok: false }, "an older wording");
  // On approval the artist's recorded confirmation says whose it was and which wording.
  assert.equal(applicantConfirmationVersion("vi@2026-12-20#abc"), "applicant:vi@2026-12-20#abc");
});

test("the public action: rate limit, honeypot, wording, lists, then the use case; it stores an application only and logs nothing typed", () => {
  const action = withoutComments(read("src/app/artists/apply/actions.ts"));
  assert.match(action, /^"use server";/);
  const order = [
    'bucket: "artist-application-try-ip",',
    "if (honeypotTripped(formData)) {",
    "const consent = decideConsent({ ...readShownWording(formData), serverLocale: locale }, applicationConsentVersion);",
    "lists = await loadArtListsStrict();",
    "const clientHash = clientHashFor(clientIp);",
    "result = await submitArtistApplication(",
    "redirect(received);",
  ].map((needle) => action.lastIndexOf(needle));
  assert.ok(order.every((at) => at > 0), JSON.stringify(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "in this order");
  // The form's own tick boxes are required: the server never fills the confirmation in.
  assert.match(action, /if \(!consent\.ok \|\| consent\.basis !== "form"\) return refuse\(reloadAndSendMessage\(siteLocale\)\);/);
  // A script that fills the hidden field is answered like anyone else and nothing is stored.
  assert.match(action, /if \(honeypotTripped\(formData\)\) \{\s+redirect\(received\);\s+\}/);
  assert.equal(HONEYPOT_FIELD, "website");
  // Applications are not open without the lists, and in production not without the address cap.
  assert.match(action, /if \(!lists \|\| lists\.styles\.length === 0\) return refuse\(t\.closed\);/);
  assert.match(action, /if \(!clientHash && process\.env\.NODE_ENV === "production"\) return refuse\(t\.errRefused\);/);
  // The log line of a failure names the error's kind and nothing the applicant typed.
  assert.match(action, /console\.error\("\[ArtistApplication\] Submission failed:", error instanceof Error \? error\.name : "UnknownError"\);/);
  assert.equal((action.match(/console\./g) ?? []).length, 1);
  // It is a public action and asks for no session; it creates no artist and no user.
  assert.equal(/requireAdmin|assertAdminApi|createArtist|user\.create|cookies\(/.test(action), false);
  // The form: the same hidden fields and upload field as the custom request form.
  const form = read("src/components/artists/ArtistApplicationForm.tsx");
  assert.match(form, /name=\{HONEYPOT_FIELD\} type="text" tabIndex=\{-1\} autoComplete="off"/);
  assert.match(form, /<input type="hidden" name=\{SHOWN_LOCALE_FIELD\} value=\{shownWording\.locale\} \/>/);
  assert.match(form, /<input type="hidden" name=\{CONSENT_VERSION_FIELD\} value=\{shownWording\.version\} \/>/);
  assert.match(form, /<PhotoTicketField/);
  for (const box of ["consentHand", "consentRights", "consentTranslate"]) assert.ok(form.includes(`["${box}", t.${box}],`), box);
  // The pages: the form page is listed in both languages; the "received" page says nothing
  // about the applicant (no receipt is read) and is not listed.
  const page = withoutComments(read("src/app/artists/apply/page.tsx"));
  assert.match(page, /alternates: sectionAlternates\("shopping", requestLocale, ARTISTS_APPLY_PATH\),/);
  assert.match(page, /shownWording=\{\{ locale, version: applicationConsentVersion\(locale\) \}\}/);
  assert.match(page, /\{a\.notAccount\}/);
  assert.match(page, /const open = lists !== null && lists\.styles\.length > 0;/);
  const received = withoutComments(read("src/app/artists/apply/received/page.tsx"));
  assert.match(received, /robots: \{ index: false, follow: false \}/);
  assert.equal(/cookies\(|searchParams|prisma|email/i.test(received), false);
});

test("no AI and no public file: nothing of an application reaches an AI service or a public address", () => {
  const files = [
    "src/app/artists/apply/actions.ts",
    "src/app/artists/apply/page.tsx",
    "src/app/artists/apply/received/page.tsx",
    "src/components/artists/ArtistApplicationForm.tsx",
    "src/lib/artists/application.ts",
    "src/lib/artists/applicationAdmin.ts",
    "src/lib/artists/applicationConsent.ts",
    "src/lib/artists/applicationEmails.ts",
    "src/lib/artists/applicationStore.ts",
    "src/lib/artists/applicationSubmit.ts",
    "src/app/adm/admin/(panel)/artists/applications/actions.ts",
    "src/app/adm/admin/(panel)/artists/applications/page.tsx",
    "src/app/adm/admin/(panel)/artists/applications/[id]/page.tsx",
    "src/app/api/admin/artists/applications/[id]/images/[imageId]/route.ts",
  ];
  for (const file of files) {
    const source = withoutComments(read(file));
    assert.equal(/@google\/genai|generativelanguage|openai|fal\.ai|@fal-ai|design-help|gemini|translateTo|inngest/i.test(source), false, `${file}: no AI or background service`);
    assert.equal(/getDownloadUrl|downloadUrl|access: "public"|\.url\b(?!\))/.test(source.replace(/link\.url|safe|parts\.|new URL\(/g, "")), false, `${file}: no public address of a stored file`);
  }
  // The sample pictures go through the custom request form's upload service as photos, into its private folder.
  assert.equal(APPLICATION_UPLOAD_PURPOSE, "PHOTO");
  assert.equal(APPLICATION_SAMPLE_FOLDER, "custom-request-photos");
  // The one way to see a picture: the admin route, which answers "not found" to anyone else.
  const route = read("src/app/api/admin/artists/applications/[id]/images/[imageId]/route.ts");
  assert.deepEqual([...route.matchAll(/^export async function (\w+)\(/gm)].map((m) => m[1]), ["GET"]);
  const body = route.slice(route.indexOf("export async function GET("));
  assert.match(body, /\{\n  try \{\n    await assertAdminApi\(\);\n  \} catch \(error: unknown\) \{\n    if \(error instanceof AdminAuthError\) return NOT_FOUND\(\);/);
  assert.ok(body.indexOf("await assertAdminApi();") < body.indexOf("await context.params"), "the admin check comes before the address is read");
  for (const header of ['"Cache-Control": "private, no-store"', '"X-Content-Type-Options": "nosniff"', '"X-Robots-Tag": "noindex, nofollow"', '"Content-Disposition": "inline"']) {
    assert.ok(body.includes(header), header);
  }
  const admin = withoutComments(read("src/lib/artists/applicationAdmin.ts"));
  assert.match(admin, /if \(!file \|\| !objectKeyInFolder\(file\.objectKey, APPLICATION_SAMPLE_FOLDER\)\) return null;/);
  assert.match(admin, /if \(file\.mimeType !== "image\/png" && file\.mimeType !== "image\/webp"\) return null;/);
  // The emails: the applicant's in their language; the founder's says only that one arrived.
  const emails = withoutComments(read("src/lib/artists/applicationEmails.ts"));
  const founder = emails.slice(emails.indexOf("async function sendFounder()"), emails.indexOf("export const applicationNotifier"));
  assert.match(founder, /^async function sendFounder\(\): Promise<boolean> \{/, "it is given nothing about the applicant");
  assert.equal(/notice\.|application\./.test(founder), false, "no detail of the applicant");
  assert.match(founder, /if \(!apiKey \|\| !to\) \{/);
  assert.match(emails, /if \(!apiKey\) \{\s+console\.info\(`\[Artists\] Email not configured; the applicant's "\$\{kind\}" email was skipped`\);\s+return false;/);
  assert.equal(/https?:\/\//.test(Object.values(en.artistEmails).join(" ") + Object.values(vi.artistEmails).join(" ")), false, "no email carries a link");
});

// ── The store and the admin's decisions, run ─────────────────────────────────────────────────

interface AppRow extends Record<string, unknown> {
  id: string;
  status: string;
  email: string;
  clientHash: string | null;
  createdAt: Date;
}
interface Db {
  applications: AppRow[];
  images: Array<Record<string, unknown>>;
  uploads: Array<{ objectKey: string; claimedAt: Date | null }>;
  creators: Array<{ id: string; userId: string; slug: string; displayName: string; bio: string | null }>;
  users: Array<Record<string, unknown>>;
  details: Array<Record<string, unknown>>;
  joins: Record<string, Array<Record<string, string>>>;
  missing: boolean;
}
const emptyDb = (): Db => ({
  applications: [],
  images: [],
  uploads: [],
  creators: [],
  users: [],
  details: [],
  joins: { artistStyle: [], artistSpecialty: [], designStyle: [], designSpecialty: [] },
  missing: false,
});
let data: Db = emptyDb();
const OPTIONS = {
  artStyleOption: LISTS.styles.map((value, n) => ({ ...value, sortOrder: (n + 1) * 10, hidden: false })),
  artSpecialtyOption: LISTS.specialties.map((value, n) => ({ ...value, sortOrder: (n + 1) * 10, hidden: false })),
};
function matchesWhere(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, wanted]) => {
    const have = row[key];
    if (wanted === null || typeof wanted !== "object" || wanted instanceof Date) return have === wanted;
    const rule = wanted as { in?: unknown[]; gte?: Date };
    if (rule.in) return rule.in.includes(have);
    if (rule.gte) return (have as Date).getTime() >= rule.gte.getTime();
    return false;
  });
}
function joinOf(name: string) {
  return {
    async findMany(args: { where: Record<string, unknown> }) {
      return data.joins[name]!.filter((row) => matchesWhere(row, args.where));
    },
    async count(args: { where: Record<string, unknown> }) {
      return data.joins[name]!.filter((row) => matchesWhere(row, args.where)).length;
    },
    async deleteMany(args: { where: Record<string, unknown> }) {
      data.joins[name] = data.joins[name]!.filter((row) => !matchesWhere(row, args.where));
    },
    async createMany(args: { data: Array<Record<string, string>> }) {
      data.joins[name]!.push(...args.data);
    },
  };
}
const fakeDb: Record<string, unknown> = {
  get artistApplication() {
    if (data.missing) return undefined;
    return {
      async count(args: { where: Record<string, unknown> }) {
        return data.applications.filter((row) => matchesWhere(row, args.where)).length;
      },
      async create(args: { data: AppRow }) {
        data.applications.push({ declineNote: null, decidedAt: null, approvedCreatorId: null, ...args.data });
      },
      async findMany() {
        return [...data.applications].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      },
      async findUnique(args: { where: { id: string } }) {
        return data.applications.find((row) => row.id === args.where.id) ?? null;
      },
      async updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }) {
        const hit = data.applications.filter((row) => matchesWhere(row, args.where));
        for (const row of hit) Object.assign(row, args.data);
        return { count: hit.length };
      },
    };
  },
  get artistApplicationImage() {
    if (data.missing) return undefined;
    return {
      async createMany(args: { data: Array<Record<string, unknown>> }) {
        data.images.push(...args.data.map((row) => ({ deletedAt: null, ...row })));
      },
      async findMany(args: { where: Record<string, unknown> }) {
        return data.images.filter((row) => matchesWhere(row, args.where));
      },
      async findFirst(args: { where: Record<string, unknown> }) {
        return data.images.find((row) => matchesWhere(row, args.where)) ?? null;
      },
      async updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }) {
        const hit = data.images.filter((row) => matchesWhere(row, args.where));
        for (const row of hit) Object.assign(row, args.data);
        return { count: hit.length };
      },
    };
  },
  designRequestUpload: {
    async updateMany(args: { where: Record<string, unknown>; data: { claimedAt: Date } }) {
      const hit = data.uploads.filter((row) => matchesWhere(row, args.where));
      for (const row of hit) row.claimedAt = args.data.claimedAt;
      return { count: hit.length };
    },
  },
  creatorProfile: {
    async findUnique(args: { where: { slug: string } }) {
      return data.creators.find((row) => row.slug === args.where.slug) ?? null;
    },
    async create(args: { data: { userId: string; slug: string; displayName: string; bio: string | null } }) {
      const row = { id: `creator-${data.creators.length + 1}`, ...args.data };
      data.creators.push(row);
      return { id: row.id };
    },
  },
  user: {
    async create(args: { data: Record<string, unknown> }) {
      const row = { id: `user-${data.users.length + 1}`, ...args.data };
      data.users.push(row);
      return { id: row.id };
    },
  },
  artistDetail: {
    async create(args: { data: Record<string, unknown> }) {
      data.details.push(args.data);
    },
  },
  designProvenance: {},
  artStyleOption: { findMany: async () => OPTIONS.artStyleOption },
  artSpecialtyOption: { findMany: async () => OPTIONS.artSpecialtyOption },
  artistStyle: joinOf("artistStyle"),
  artistSpecialty: joinOf("artistSpecialty"),
  designStyle: joinOf("designStyle"),
  designSpecialty: joinOf("designSpecialty"),
  // One transaction: a failure inside it puts every row back, as the database would.
  async $transaction<T>(run: (tx: unknown) => Promise<T>): Promise<T> {
    const before = structuredClone(data);
    try {
      return await run(fakeDb);
    } catch (error: unknown) {
      data = before;
      throw error;
    }
  },
};
(globalThis as unknown as { __applicationDb: unknown }).__applicationDb = fakeDb;

type Resolved = { url: string; shortCircuit?: boolean };
const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: {
    resolve: (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => Resolved) => Resolved;
  }) => void;
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/prisma") {
      return { url: "data:text/javascript," + encodeURIComponent("export default globalThis.__applicationDb;"), shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

function application(id: string, over: Partial<NewApplication> = {}): NewApplication {
  return {
    id,
    name: "Nguyễn Văn Đức",
    email: "duc@example.com",
    city: "Huế",
    country: "Vietnam",
    bio: "Tôi viết thư pháp bằng bút lông và mực.",
    websiteUrl: "https://example.com/duc",
    links: ["https://www.facebook.com/duc", "http://not-safe.example"],
    styleIds: ["style-calligraphy"],
    specialtyIds: ["specialty-wall-art"],
    locale: "vi",
    consentVersion: applicationConsentVersion("vi"),
    consentSentences: applicationConsentSentences("vi"),
    consentAt: NOW,
    clientHash: "hash-1",
    createdAt: NOW,
    images: [],
    ...over,
  };
}
const image = (id: string, n: number, position = 0) => ({ id, objectKey: SAMPLE(n), mimeType: "image/webp", sha256: "a".repeat(64), width: 800, height: 600, sizeBytes: 1000, position });

test("the store, run: an application and its pictures are stored together; a picture that belongs elsewhere stores nothing", async () => {
  const { prismaApplicationStore: store, loadApplicationsForAdmin, loadApplicationForAdmin, countNewApplications } = await import("@/lib/artists/applicationStore");
  data = emptyDb();
  data.uploads = [
    { objectKey: SAMPLE(1), claimedAt: null },
    { objectKey: SAMPLE(2), claimedAt: null },
    { objectKey: SAMPLE(3), claimedAt: new Date("2026-12-19T00:00:00Z") },
  ];
  assert.deepEqual(await store.create(application("a1", { images: [image("i1", 1), image("i2", 2, 1)] })), { ok: true });
  assert.equal(data.applications[0]?.status, "NEW");
  // Claimed: the upload service's clean-up of abandoned files now leaves them alone.
  assert.deepEqual(data.uploads.map((row) => row.claimedAt?.toISOString() ?? null), [NOW.toISOString(), NOW.toISOString(), "2026-12-19T00:00:00.000Z"]);
  assert.deepEqual(data.images.map((row) => [row.id, row.applicationId, row.objectKey]), [["i1", "a1", SAMPLE(1)], ["i2", "a1", SAMPLE(2)]]);
  // A picture already attached to something else (or never uploaded here): all or nothing.
  for (const n of [1, 3, 9]) {
    assert.deepEqual(await store.create(application(`again-${n}`, { images: [image(`x${n}`, n)] })), { ok: false, reason: "file-reused" }, String(n));
  }
  assert.deepEqual([data.applications.length, data.images.length], [1, 2]);
  // The counts the caps use.
  const hourAgo = new Date(NOW.getTime() - 3_600_000);
  assert.deepEqual(
    [await store.countSince(hourAgo), await store.countForClientSince("hash-1", hourAgo), await store.countForClientSince("other", hourAgo), await store.countForEmailSince("duc@example.com", hourAgo), await store.countSince(new Date(NOW.getTime() + 1))],
    [1, 1, 0, 1, 0]
  );
  // Admin's reads: new ones first, then the newest; one with its pictures and what was ticked.
  await store.create(application("a0", { createdAt: new Date(NOW.getTime() - 5000), email: "old@example.com" }));
  await store.create(application("a2", { createdAt: new Date(NOW.getTime() + 5000), email: "new@example.com" }));
  data.applications.find((row) => row.id === "a2")!.status = "DECLINED";
  const list = await loadApplicationsForAdmin();
  assert.ok(list.ok);
  assert.deepEqual(list.applications.map((one) => `${one.id}:${one.status}`), ["a1:NEW", "a0:NEW", "a2:DECLINED"]);
  assert.equal(await countNewApplications(), 2);
  const one = await loadApplicationForAdmin("a1");
  assert.deepEqual([one?.locale, one?.consentVersion, one?.consentSentences.length, one?.images.map((picture) => picture.id)], ["vi", applicationConsentVersion("vi"), 4, ["i1", "i2"]]);
  assert.equal(JSON.stringify(one).includes("store.blob"), false, "where a picture is kept is not part of the page's data");
  assert.equal(await loadApplicationForAdmin("nobody"), null);
  // A database without migration 0023: admin is told which migration; the count is unknown, not zero.
  data.missing = true;
  const missing = await loadApplicationsForAdmin();
  assert.deepEqual([missing.ok, !missing.ok && missing.missing, !missing.ok && /apply migration 0023/.test(missing.message)], [false, true, true]);
  assert.equal(await countNewApplications(), null);
  await assert.rejects(store.countSince(hourAgo));
  data.missing = false;
});

test("approve, run: a HIDDEN artist with the applicant's details and their own confirmation; no sign-in, nothing public; once only", async () => {
  const { prismaApplicationStore: store } = await import("@/lib/artists/applicationStore");
  const admin = await import("@/lib/artists/applicationAdmin");
  data = emptyDb();
  await store.create(application("a1"));
  const later = new Date("2026-12-21T09:00:00Z");
  const result = await admin.approveApplication("a1", later);
  assert.ok(result.ok);
  assert.equal(result.artistId, "creator-1");
  assert.match(result.message, /is now an artist, hidden\.[\s\S]+No sign-in was created and nothing is public yet\.$/);
  // The user row cannot sign in: no email (the applicant's stays on the application), closed.
  assert.deepEqual(data.users, [{ id: "user-1", name: "Nguyễn Văn Đức", email: null, phoneNumber: null, status: "CLOSED" }]);
  assert.deepEqual(data.creators, [{ id: "creator-1", userId: "user-1", slug: "nguyen-van-duc", displayName: "Nguyễn Văn Đức", bio: null, status: "ACTIVE" }]);
  const detail = data.details[0]!;
  assert.equal(detail.visible, false, "hidden until the administrator presses Show");
  // The applicant's own tick, with its date and the wording's version, is the artist's confirmation.
  assert.deepEqual([detail.handMadeAgreedAt, detail.handMadeAgreementVersion], [NOW, `applicant:${applicationConsentVersion("vi")}`]);
  // Written in Vietnamese, so the introduction is the Vietnamese one; the other is typed or drafted by button later.
  assert.deepEqual([detail.bioVi, detail.displayNameVi, detail.city, detail.country, detail.websiteUrl], ["Tôi viết thư pháp bằng bút lông và mực.", null, "Huế", "Vietnam", "https://example.com/duc"]);
  assert.deepEqual(detail.links, [{ label: "facebook.com", url: "https://www.facebook.com/duc" }], "only https links, named by their site");
  assert.deepEqual(detail.artStyles, ["CALLIGRAPHY"], "the old column still gets its old code");
  assert.deepEqual([detail.taxFormOnFile, detail.payoutNote, detail.picturePath ?? null], [false, null, null]);
  assert.deepEqual(data.joins.artistStyle, [{ creatorId: "creator-1", styleId: "style-calligraphy" }]);
  assert.deepEqual(data.joins.artistSpecialty, [{ creatorId: "creator-1", specialtyId: "specialty-wall-art" }]);
  const row = data.applications[0]!;
  assert.deepEqual([row.status, row.decidedAt, row.approvedCreatorId], ["APPROVED", later, "creator-1"]);
  // A second press, or a second tab: nothing more is created.
  for (const again of [admin.approveApplication, admin.markApplicationSpam] as const) {
    assert.deepEqual(await again("a1", later), { ok: false, message: "That application has already been decided. Reload the page to see what was done." });
  }
  assert.deepEqual(await admin.declineApplication("a1", "x", later), { ok: false, message: "That application has already been decided. Reload the page to see what was done." });
  assert.deepEqual([data.users.length, data.creators.length, data.details.length], [1, 1, 1]);
  // A namesake gets the next free address word; an English form fills the English introduction.
  await store.create(application("a2", { locale: "en", bio: "I paint by hand.", email: "two@example.com" }));
  const second = await admin.approveApplication("a2", later);
  assert.ok(second.ok);
  assert.deepEqual([data.creators[1]?.slug, data.creators[1]?.bio, data.details[1]?.bioVi], ["nguyen-van-duc-2", "I paint by hand.", null]);
  // None of the ticked styles is in the list any more: nothing is decided and nothing is created.
  await store.create(application("a3", { styleIds: ["style-gone"], email: "three@example.com" }));
  assert.deepEqual(await admin.approveApplication("a3", later), { ok: false, message: admin.APPROVE_NEEDS_A_LISTED_STYLE });
  assert.equal(data.applications.find((one) => one.id === "a3")?.status, "NEW");
  assert.equal(data.creators.length, 2);
  assert.deepEqual(await admin.approveApplication("nobody", later), { ok: false, message: "That application was not found. Reload the list." });
  // The approval calls the one function that makes an artist, and it has no way to show one.
  const code = withoutComments(read("src/lib/artists/applicationAdmin.ts"));
  assert.match(code, /if \(!\(await decideApplication\(id, "APPROVED", now\)\)\) return \{ ok: false, message: ALREADY_DECIDED \};/);
  assert.ok(code.indexOf('decideApplication(id, "APPROVED", now)') < code.indexOf("await createArtist("), "decided first, so two presses cannot make two artists");
  assert.equal(/setArtistVisible|visible: true|adminCredential|userRole|passwordHash/.test(code), false);
});

test("decline and spam, run: declining writes to the applicant (when email is set up) with the optional note; spam sends nothing", async () => {
  const { prismaApplicationStore: store } = await import("@/lib/artists/applicationStore");
  const admin = await import("@/lib/artists/applicationAdmin");
  const emails = await import("@/lib/artists/applicationEmails");
  data = emptyDb();
  const keptKey = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  try {
    await store.create(application("a1"));
    await store.create(application("a2", { email: "two@example.com" }));
    const later = new Date("2026-12-21T09:00:00Z");
    // Email is not set up here: the decision is recorded all the same and admin is told.
    assert.equal(emails.applicationEmailConfigured(), false);
    const declined = await admin.declineApplication("a1", "  Please apply again with photos of the work on paper.\r\n ", later);
    assert.deepEqual(declined, { ok: true, message: "Declined. No email could be sent to Nguyễn Văn Đức (email is not set up, or it was refused): write to them yourself if you wish." });
    const row = data.applications.find((one) => one.id === "a1")!;
    assert.deepEqual([row.status, row.decidedAt, row.declineNote], ["DECLINED", later, "Please apply again with photos of the work on paper."]);
    assert.equal((await admin.declineApplication("nobody", "", later)).ok, false);
    // Spam: no email at all, decided once, and its pictures are removed (none here).
    const spam = await admin.markApplicationSpam("a2", later);
    assert.deepEqual(spam, { ok: true, message: "Marked as spam. No email was sent. 0 sample pictures were removed." });
    assert.equal(data.applications.find((one) => one.id === "a2")?.status, "SPAM");
    assert.deepEqual([data.users.length, data.creators.length], [0, 0], "neither creates anything");
    // Pictures of a waiting application are not removed by hand: decide first.
    await store.create(application("a3", { email: "three@example.com" }));
    assert.match(((await admin.deleteApplicationImages("a3", later)) as { message: string }).message, /^Decide the application first/);
  } finally {
    if (keptKey !== undefined) process.env.RESEND_API_KEY = keptKey;
  }
  const code = withoutComments(read("src/lib/artists/applicationAdmin.ts"));
  const spamCode = code.slice(code.indexOf("export async function markApplicationSpam"), code.indexOf("export async function deleteApplicationImages"));
  assert.equal(/sendApplication|Resend|email/i.test(spamCode.replace(/No email was sent/, "")), false, "spam never writes to anyone");
  assert.match(code, /if \(objectKeyInFolder\(image\.objectKey, APPLICATION_SAMPLE_FOLDER\) && \(await removeStoredFile\(image\.objectKey\)\)\) \{/);
  // The decline email: the applicant's language, their name, the note as typed, and escaped.
  const parts = emails.applicantEmailParts("declined", "vi", "Đức <b>", "Hẹn bạn lần sau & cảm ơn.");
  assert.deepEqual([parts.subject, parts.greeting, parts.noteIntro, parts.note], [vi.artistEmails.declinedSubject, "Chào Đức <b>,", "Đôi lời từ chúng tôi:", "Hẹn bạn lần sau & cảm ơn."]);
  const html = emails.applicantEmailHtml(parts, "vi");
  assert.equal(html.includes("<b>"), false);
  assert.ok(html.includes("Đức &lt;b&gt;") && html.includes("&amp; cảm ơn."));
  assert.equal(emails.applicantEmailParts("declined", "en", null, "   ").note, null, "an empty note adds nothing");
  assert.deepEqual([emails.applicantEmailParts("received", "en", null).greeting, emails.applicantEmailParts("received", "en", null, "ignored").note], ["Hello,", null]);
  assert.equal(emails.FOUNDER_APPLICATION_SUBJECT, "A new artist application arrived");
});

// ── Admin wiring and words ───────────────────────────────────────────────────────────────────

test("admin: Applications is under Artists; every page and action asks for the admin first; an applicant's link is text with a safe way to open it", () => {
  assert.deepEqual([...APPLICATION_STATUSES], ["NEW", "APPROVED", "DECLINED", "SPAM"]);
  for (const file of ["src/app/adm/admin/(panel)/artists/applications/page.tsx", "src/app/adm/admin/(panel)/artists/applications/[id]/page.tsx"]) {
    const page = withoutComments(read(file));
    const guard = page.indexOf("await requireAdmin();");
    assert.ok(guard > 0 && guard < page.search(/await (loadApplicationsForAdmin|loadApplicationForAdmin|params|searchParams)/), file);
    assert.match(page, /robots: \{ index: false, follow: false \}/);
    assert.equal(/dangerouslySetInnerHTML/.test(page), false, "what an applicant typed is only ever text");
  }
  const actions = read("src/app/adm/admin/(panel)/artists/applications/actions.ts");
  assert.match(actions, /^"use server";/);
  const names = [...actions.matchAll(/^export async function (\w+)\(/gm)].map((m) => m[1]);
  assert.deepEqual(names, ["approveApplicationFormAction", "declineApplicationFormAction", "markApplicationSpamFormAction", "deleteApplicationImagesFormAction"]);
  for (const name of names) {
    const body = actions.slice(actions.indexOf(`export async function ${name}(`));
    assert.match(body.slice(0, body.indexOf("\n}\n")), /\{\n  await requireAdmin\(\);/, `${name}: the admin check is the first statement`);
  }
  const detail = read("src/app/adm/admin/(panel)/artists/applications/[id]/page.tsx");
  assert.match(detail, /const safe = safeHttpsUrl\(url\);/);
  assert.match(detail, /<a href=\{safe\} target="_blank" rel="noopener noreferrer nofollow"/);
  assert.match(detail, /const href = `\/api\/admin\/artists\/applications\/\$\{application\.id\}\/images\/\$\{image\.id\}`;/);
  const list = read("src/app/adm/admin/(panel)/artists/page.tsx");
  assert.match(list, /countNewApplications\(\)/);
});

function keysOf(value: unknown, prefix = ""): string[] {
  if (typeof value === "string") return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => keysOf(child, prefix ? `${prefix}.${key}` : key));
}

test("words: every sentence of the form and its emails exists in both languages; Vietnamese says 'bạn' and 'vẽ tay'", () => {
  for (const section of ["artistApply", "artistEmails"] as const) {
    assert.deepEqual(keysOf(vi[section]).sort(), keysOf(en[section]).sort(), section);
    const blanks = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const key of Object.keys(en[section])) {
      const [english, vietnamese] = [(en[section] as Record<string, string>)[key]!, (vi[section] as Record<string, string>)[key]!];
      assert.deepEqual(blanks(vietnamese), blanks(english), `${section}.${key}`);
      assert.notEqual(vietnamese, english, `${section}.${key} is translated`);
      assert.equal(/quý khách|anh\/chị|vẽ bằng tay|thủ công/i.test(vietnamese), false, `${section}.${key}`);
    }
  }
  const vietnamese = Object.values(vi.artistApply).join(" ");
  assert.match(vietnamese, /bạn/);
  assert.match(vietnamese, /vẽ tay/);
  assert.match(vi.artistEmails.receivedBody, /tác phẩm vẽ tay của mình/);
  assert.equal(en.artistApply.title, "Apply as an artist");
  assert.equal(vi.artistApply.title, "Đăng ký làm nghệ sĩ");
  assert.equal(en.artistApply.receivedTitle, "Thank you. Your application is in.");
  // Nothing on the form or in an email promises a sale or an account.
  for (const sentence of [...Object.values(en.artistApply), ...Object.values(en.artistEmails)]) {
    assert.equal(/guarantee|you will (sell|earn)|your account (is|has been)/i.test(sentence), false, sentence);
  }
});
