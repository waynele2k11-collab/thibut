/**
 * Custom orders, Phase 1a part 2: the workflow store's hand-typed view of the database
 * against schema.prisma, the one schema addition, and source checks on the admin pages, the
 * customer's private link and the emails. (No database and no generated Prisma client here.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { customOrderNotifier } from "@/lib/custom-orders/emails";
import { HOW_IT_WORKS_QUOTE_STEP, HOW_IT_WORKS_REVIEW_STEP } from "@/lib/custom-orders/customer-text";
import { en } from "@/i18n/en";
import { privatePageAddress } from "@/app/r/[token]/result-codes";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const PANEL = "src/app/adm/admin/(panel)/custom-orders";
const ADMIN_PAGES = [`${PANEL}/page.tsx`, `${PANEL}/[id]/page.tsx`, `${PANEL}/settings/page.tsx`];
const ADMIN_ROUTES = [
  "src/app/api/admin/custom-orders/[id]/proofs/route.ts",
  "src/app/api/admin/custom-orders/[id]/files/[fileId]/route.ts",
  "src/app/api/admin/custom-orders/[id]/shown-link/route.ts",
];
const LINK = "src/app/r/[token]";

const TS_TO_PRISMA: Record<string, string[]> = {
  string: ["String", "DesignRequestStatus"],
  number: ["Int"],
  bigint: ["BigInt"],
  boolean: ["Boolean"],
  Date: ["DateTime"],
};

test("every column the workflow store names exists in schema.prisma with the same type and nullability", () => {
  const schema = read("prisma/schema.prisma");
  const store = read("src/lib/custom-orders/workflow-store.ts");
  const interfaces = [...store.matchAll(/^interface (\w+)Cols \{\n([\s\S]*?)\n\}/gm)];
  assert.ok(interfaces.length >= 12, `expected the store's column interfaces, found ${interfaces.length}`);
  for (const [, model, body] of interfaces) {
    const block = new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
    assert.ok(block, `schema.prisma must define model ${model}`);
    const columns = new Map<string, string>();
    for (const raw of block[1].split("\n")) {
      const [name, type] = raw.trim().split(/\s+/);
      if (name && type && !name.startsWith("/") && !name.startsWith("@")) columns.set(name, type);
    }
    for (const raw of body.split("\n")) {
      const field = /^\s*(\w+): (.+);$/.exec(raw);
      if (!field) continue;
      const [, name, tsType] = field;
      const prismaType = columns.get(name);
      assert.ok(prismaType, `${model}.${name} is not a column in schema.prisma`);
      assert.equal(tsType.endsWith("| null"), prismaType.endsWith("?"), `${model}.${name}: nullability differs`);
      const base = tsType.replace(" | null", "");
      const expected = TS_TO_PRISMA[base];
      if (expected) {
        assert.ok(
          expected.includes(prismaType.replace("?", "")) || (base === "string" && !/^(Int|BigInt|Boolean|DateTime|Json)\??$/.test(prismaType)),
          `${model}.${name}: ${tsType} does not match ${prismaType}`
        );
      } else {
        assert.equal(prismaType.replace("?", ""), "Json", `${model}.${name}: ${tsType} must be a Json column`);
      }
    }
  }
  assert.match(store, /^import "server-only";/m);
  // Status moves are conditional writes inside one transaction
  assert.match(store, /\$transaction\(async/);
  assert.match(store, /updateMany\(/);
});

test("the one schema addition is additive and is in migration 0005: DesignProof.deletedAt", () => {
  const schema = read("prisma/schema.prisma");
  const migration = read("prisma/migrations/0005_custom_orders/migration.sql");
  const model = /model DesignProof \{([\s\S]*?)\n\}/.exec(schema)![1];
  assert.match(model, /\n\s*deletedAt\s+DateTime\?/);
  const table = /CREATE TABLE "DesignProof" \(([\s\S]*?)\n\);/.exec(migration)![1];
  assert.match(table, /"deletedAt" TIMESTAMP\(3\),?\n/);
  assert.equal(/"deletedAt" TIMESTAMP\(3\) NOT NULL/.test(table), false);
});

test("every admin page, route and action for custom orders checks the admin session before anything else", () => {
  for (const file of ADMIN_PAGES) {
    const code = withoutComments(read(file));
    const body = code.slice(code.search(/export default async function/));
    const guardAt = body.indexOf("await requireAdmin()");
    assert.ok(guardAt > 0, `${file} must call requireAdmin()`);
    const firstOtherAwait = body.search(/await (?!requireAdmin\(\)|params\b|searchParams\b)/);
    assert.ok(firstOtherAwait === -1 || guardAt < firstOtherAwait, `${file} must check access before any work`);
    assert.match(code, /export const dynamic = "force-dynamic"/);
    assert.equal(/style=\{\{|\[#|dangerouslySetInnerHTML/.test(code), false, file);
    // Links are built from the admin base path, never written out
    assert.equal(/["'`]\/adm\/admin/.test(code), false, file);
  }
  for (const file of ADMIN_ROUTES) {
    const code = withoutComments(read(file));
    const body = code.slice(code.search(/export async function (GET|POST)/));
    const guardAt = body.indexOf("await assertAdminApi(");
    assert.ok(guardAt > 0, `${file} must call assertAdminApi()`);
    const firstOtherAwait = body.search(/await (?!assertAdminApi\(|params\b)/);
    assert.ok(firstOtherAwait === -1 || guardAt < firstOtherAwait, `${file} must check access before any work`);
  }
  const actions = withoutComments(read(`${PANEL}/actions.ts`));
  assert.match(actions, /^"use server";/);
  const exported = [...actions.matchAll(/export async function (\w+)\([^)]*\) \{\n([\s\S]*?)\n\}/g)];
  assert.ok(exported.length >= 13, `expected the admin actions, found ${exported.length}`);
  for (const [, name, body] of exported) {
    assert.match(body.trimStart(), /^await requireAdmin\(\);/, `${name} must check the admin session first`);
  }
  // Status never comes from the form as a free value; money is parsed on the server
  assert.equal(/formData\.get\("(status|totalMinor|total)"\)/.test(actions), false);
  // The fresh link travels in a sealed cookie scoped to one page, never in an address
  assert.match(actions, /httpOnly: true/);
  assert.match(actions, /sameSite: "strict"/);
  assert.equal(/redirect\([^)]*token/.test(actions), false);
});

test("the admin file route never caches, sniffs or trusts a stored type", () => {
  const route = withoutComments(read(ADMIN_ROUTES[1]));
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.match(route, /"X-Content-Type-Options": "nosniff"/);
  assert.match(route, /Content-Disposition/);
  assert.match(route, /status: 404/);
  const upload = withoutComments(read(ADMIN_ROUTES[0]));
  assert.match(upload, /MAX_UPLOAD_FILE_BYTES/);
  assert.match(upload, /origin/i);
});

test("the design tool buttons open the tools with the request id only", () => {
  const page = read(`${PANEL}/[id]/page.tsx`);
  assert.match(page, /adminPath\("\/studio"\)\}\?request=\$\{detail\.id\}/);
  assert.match(page, /adminPath\("\/keepsake-editor"\)\}\?request=\$\{detail\.id\}/);
  // CO-16: the tools now read the request themselves; the address still carries the id only.
  assert.match(page, /Nothing is sent to the customer from either tool\./);
  assert.match(page, /Inspiration only/);
  assert.match(page, /href=\{designPath\(reference\.design\.slug\)\}/);
});

test("the customer's page: token re-checked, same not-found for every failure, private headers", () => {
  const page = withoutComments(read(`${LINK}/page.tsx`));
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  assert.match(page, /referrer: "no-referrer"/);
  assert.match(page, /export const dynamic = "force-dynamic"/);
  assert.match(page, /enforceDistributedRateLimit\(/);
  assert.match(page, /const detail = await resolveCustomerRequest\(deps, token\);\n\s*if \(!detail\) notFound\(\);/);
  // A limited connection gets the same not-found page, decided before the database is asked.
  // (Review B-L4: the count goes through countPrivatePageView, which lets the second half
  // of the page's own language redirect through once; tests/language-versions-b3.test.ts.)
  assert.match(page, /if \(error instanceof RateLimitError\) return false;/);
  assert.match(page, /if \(!allowed\) notFound\(\);/);
  assert.match(page, /viewLimit: \{ bucket: "custom-request-link-view-ip", key: connection, limit: 120, windowMs: 60 \* 60_000 \},/);
  assert.ok(page.indexOf("if (!allowed) notFound();") < page.indexOf("await resolveCustomerRequest(deps, token)"));
  assert.equal(page.split("enforceDistributedRateLimit(").length, 2, "one way to count");
  assert.equal(page.includes("@/utils/admin/auth"), false);
  assert.equal(/internalNotes|\.email\b|\.phone\b/.test(page), false, "nothing private to the admin is shown");
  assert.equal(/style=\{\{|\[#|dangerouslySetInnerHTML/.test(page), false);
  // Batch B: the page's own words come from the dictionaries; the label still says what it is.
  assert.match(page, /\{t\.conceptNote\}/);
  // 7 Dec 2026 (founder): what the customer approves is what is made. The note says so, and
  // keeps the one honest limit (colour in print against a screen).
  assert.equal(
    en.privatePage.conceptNote,
    "This is your design. Your piece is made with the same photo, wording and layout. This is a picture of the design, not a photograph of the finished piece: colours can look different, and pale or clear areas can be see-through."
  );
  assert.match(page, /depositRuleSentences\(/);
  assert.match(page, /PAYMENT_PENDING_MESSAGE/);
  // Messages after an action come from a fixed table, never from the address
  // (Batch B: the lookup moved to result-codes.ts so both languages share it; it reads only
  // a table's own entries.)
  assert.match(page, /const \{ doneText, problemText \} = resultText\(text, done, problem\);/);
  const codes = withoutComments(read(`${LINK}/result-codes.ts`));
  assert.match(codes, /own\(text\.CUSTOMER_DONE_TEXT, doneCode\)/);
  assert.match(codes, /own\(text\.CUSTOMER_PROBLEM_TEXT, problemCode\)/);
  assert.match(codes, /Object\.prototype\.hasOwnProperty\.call\(table, key\)/);

  const config = read("next.config.ts");
  const rule = /source: "\/r\/:path\*",\s*headers: \[([\s\S]*?)\],/.exec(config);
  assert.ok(rule, "next.config.ts must set headers for /r/:path*");
  assert.match(rule[1], /"Referrer-Policy", value: "no-referrer"/);
  assert.match(rule[1], /"Cache-Control", value: "private, no-store"/);
  assert.match(rule[1], /"X-Robots-Tag", value: "noindex, nofollow"/);
  assert.ok(config.indexOf('source: "/r/:path*"') > config.indexOf('source: "/:path*"'), "the /r rule comes last so it wins");
});

test("every customer action re-validates the token and is rate limited; none is an admin action", () => {
  const actions = withoutComments(read(`${LINK}/actions.ts`));
  assert.match(actions, /^"use server";/);
  assert.equal(actions.includes("@/utils/admin/auth"), false);
  assert.equal(/console\./.test(actions), false, "customer actions log nothing");
  assert.match(actions, /if \(!isWellFormedLinkToken\(token\)\) notFound\(\);/);
  assert.match(actions, /const detail = await resolveCustomerRequest\(workflowDeps\(\), token\);\n\s*if \(!detail\) notFound\(\);/);
  // CO-L7: the shape check, then the limiter, and only then the database
  const shapeAt = actions.indexOf("if (!isWellFormedLinkToken(token)) notFound();");
  const limiterAt = actions.indexOf("await limited(token, lang);");
  const lookupAt = actions.indexOf("await resolveCustomerRequest(workflowDeps(), token)");
  assert.ok(shapeAt > 0 && shapeAt < limiterAt && limiterAt < lookupAt, "the limiter runs before the token is looked up");
  assert.equal(actions.split("await limited(token, lang);").length, 2, "the limiter is called in one place: validToken");
  const exported = [...actions.matchAll(/export async function (\w+)\(formData: FormData\) \{\n([\s\S]*?)\n\}/g)];
  assert.deepEqual(exported.map((m) => m[1]).sort(), [
    "acceptQuoteAction",
    "approveDesignAction",
    "cancelPendingChangeAction",
    "payBalanceAction",
    "payChangeDepositAction",
    "payDepositAction",
    "requestChangeAction",
  ]);
  for (const [, name, body] of exported) {
    assert.match(body.trimStart(), /^const \{ token, lang \} = await validToken\(formData\);/, name);
  }
  // Nothing about money or status is read from the form
  // (Batch B: "lang" is the language the page was being read in; it is "en" or "vi" or
  // ignored. Each field is read in exactly one place: the list is not de-duplicated.)
  assert.deepEqual(
    [...actions.matchAll(/formData\.get\("(\w+)"\)/g)].map((m) => m[1]).sort(),
    ["comment", "comment", "lang", "proofFingerprint", "token"]
  );
  // A limited connection is answered in the language being read too (review B-L3).
  assert.match(actions, /if \(error instanceof RateLimitError\) back\(token, "problem", "busy", lang\);/);
  // The address after an action carries a fixed code only, and at most a language
  assert.match(actions, /redirect\(privatePageAddress\(token, \{ \[kind\]: code, lang \}\)\)/);
  assert.equal(privatePageAddress("tok", { done: "accepted", lang: "vi" }), "/r/tok?done=accepted&lang=vi");
  assert.equal(privatePageAddress("tok", { problem: "busy", lang: "fr" }), "/r/tok?problem=busy");
  assert.equal(privatePageAddress("tok", { done: "<script>", lang: ["vi", "en"] }), "/r/tok?lang=vi");

  const route = withoutComments(read(`${LINK}/files/[proofId]/route.ts`));
  // The link and the proof are checked (customerProofSource, the checks customerProofFile
  // uses) before the stored display copy or the proof file is read.
  assert.match(route, /customerProofSource\(deps, token, proofId\)/);
  assert.ok(route.indexOf("customerProofSource(deps, token, proofId)") < route.indexOf("proofDisplayCopy("));
  const workflow = withoutComments(read("src/lib/custom-orders/workflow.ts"));
  assert.match(workflow, /const proof = await customerProofSource\(deps, token, proofId\);\s*if \(!proof\) return null;\s*const bytes = await deps\.files\.read\(proof\.objectKey\);/);
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.match(route, /"Referrer-Policy": "no-referrer"/);
  assert.match(route, /"X-Content-Type-Options": "nosniff"/);
  assert.match(route, /status: 404/);
  assert.equal(route.includes("@/utils/admin/auth"), false);
});

test("the confirmation page shows the private link only when no email carried it", () => {
  const page = read("src/app/custom/request/received/page.tsx");
  const emailedAt = page.indexOf("{receipt.emailed ? (");
  const linkAt = page.indexOf("<Link href={linkPath}");
  assert.ok(emailedAt > 0 && linkAt > emailedAt, "the link is inside the not-emailed branch");
  const emailedBranch = page.slice(emailedAt, page.indexOf(") : (", emailedAt));
  assert.equal(/linkPath|origin/.test(emailedBranch), false);
  assert.match(page, /index: false/);
  assert.match(page, /openReceipt\(/);
});

test("the new code logs only fixed sentences: no token, address, name or customer text", () => {
  const logged = [
    "src/lib/custom-orders/emails.ts",
    "src/lib/custom-orders/private-files.ts",
    "src/lib/custom-orders/workflow.ts",
    "src/lib/custom-orders/workflow-store.ts",
    `${PANEL}/actions.ts`,
    ...ADMIN_ROUTES,
    ...ADMIN_PAGES,
    `${LINK}/page.tsx`,
    `${LINK}/files/[proofId]/route.ts`,
  ];
  for (const file of logged) {
    const source = withoutComments(read(file));
    for (const [, written] of source.matchAll(/console\.\w+\(([\s\S]*?)\);/g)) {
      // What matters is which values go in: the fixed words of the sentence are dropped.
      const values = [...written.matchAll(/\$\{([^}]*)\}/g)].map((m) => m[1]).join(" ");
      const call = ["", `${values} ${written.replace(/`[^`]*`|"[^"]*"/g, "")}`];
      assert.equal(
        /\b(email|customerName|phone|notes|names|verseText|comment|token|link|formData|objectKey|url|error\.message|String\(error)\b/.test(call[1]),
        false,
        `${file} logs something it should not: ${call[1].slice(0, 80)}`
      );
    }
  }
  for (const quiet of ["src/lib/custom-orders/workflow.ts", "src/lib/custom-orders/workflow-ports.ts"]) {
    assert.equal(/console\./.test(withoutComments(read(quiet))), false, `${quiet} does not log`);
  }
  // The use cases stay free of the database, storage, the framework and payments
  const workflow = withoutComments(read("src/lib/custom-orders/workflow.ts"));
  for (const banned of ["@/lib/prisma", "@prisma/client", "@vercel/blob", "next/", "server-only", "stripe", "process.env", "fetch("]) {
    assert.equal(workflow.includes(banned), false, `workflow.ts must not use ${banned}`);
  }
});

test("emails degrade without a mail key: nothing is sent, nothing throws, and the log has no token or customer text", async () => {
  const savedKey = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  const lines: string[] = [];
  const saved = { info: console.info, error: console.error, warn: console.warn, log: console.log };
  const capture = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  console.info = console.error = console.warn = console.log = capture;
  const token = "S".repeat(43);
  const notice = { requestNumber: "TBR-7K2M9QXD", email: "private.person@example.com", customerName: "Secret Name", token };
  try {
    for (const kind of ["QUOTE_READY", "DESIGN_READY", "CHANGE_RECEIVED", "UNPAID_REMINDER"] as const) {
      assert.deepEqual(await customOrderNotifier.customer(kind, notice), { sent: false });
    }
    for (const kind of ["CHANGE_REQUESTED", "DESIGN_APPROVED", "QUOTE_ACCEPTED"] as const) {
      assert.deepEqual(await customOrderNotifier.founder(kind, "TBR-7K2M9QXD"), { sent: false });
    }
    await customOrderNotifier.requestReceived({ ...notice, notifyFounder: true });
  } finally {
    Object.assign(console, saved);
    if (savedKey !== undefined) process.env.RESEND_API_KEY = savedKey;
  }
  assert.ok(lines.length >= 8, "each skipped email leaves one line");
  const all = lines.join("\n");
  assert.equal(all.includes(token), false);
  assert.equal(all.includes("private.person"), false);
  assert.equal(all.includes("Secret Name"), false);
  for (const line of lines) assert.match(line, /^\[CustomOrders\] [A-Za-z ;]+ for request TBR-7K2M9QXD$/);

  const emails = read("src/lib/custom-orders/emails.ts");
  assert.match(emails, /CUSTOM_ORDERS_NOTIFY_EMAIL/);
  assert.match(read(".env.example"), /^CUSTOM_ORDERS_NOTIFY_EMAIL=""$/m);
});

// ── Review 1A fixes (docs/CUSTOM_ORDER_REVIEW_1A.md) ─────────────────────────────

test("CO-M7: both upload routes read the body with a byte cap, never with request.formData()", () => {
  for (const file of ["src/app/api/custom-requests/uploads/route.ts", ADMIN_ROUTES[0]]) {
    const code = withoutComments(read(file));
    assert.match(code, /await readFormDataCapped\(request, MAX_UPLOAD_BODY_BYTES\)/, file);
    assert.equal(/request\.formData\(\)|request\.arrayBuffer\(\)|request\.blob\(\)|request\.text\(\)/.test(code), false, `${file} must not read the body uncapped`);
  }
  const customer = withoutComments(read("src/app/api/custom-requests/uploads/route.ts"));
  assert.match(customer, /read\.reason === "too-large"\s*\?\s*answer\(413/);
});

test("CO-L6: admin notices are signed; pages show only what this server signed; the shown-once link is forgotten", () => {
  const actions = withoutComments(read(`${PANEL}/actions.ts`));
  assert.match(actions, /redirect\(`\$\{path\}\?\$\{kind\}=\$\{encodeURIComponent\(signAdminNotice\(kind, path, message\)\)\}`\);/);
  assert.equal(/redirect\(/.test(actions.replace(/function finish[\s\S]*?\n\}/, "")), false, "every redirect goes through finish()");
  assert.match(actions, /adminLinkKey\(\)/);
  assert.equal(actions.includes("receiptKey"), false, "the admin's link cookie does not share the receipt's key");
  for (const file of ADMIN_PAGES) {
    const page = withoutComments(read(file));
    assert.match(page, /notice=\{readAdminNotice\("notice", \w+, notice\) \?\? undefined\}/, file);
    assert.match(page, /error=\{readAdminNotice\("error", \w+, error\) \?\? undefined\}/, file);
    assert.equal(/<AdminNotice notice=\{notice\}/.test(page), false, `${file} must not show the address's text as it came`);
  }
  const proofs = withoutComments(read(ADMIN_ROUTES[0]));
  assert.match(proofs, /url\.searchParams\.set\(kind, signAdminNotice\(kind, path, message\)\)/);

  const detail = read(`${PANEL}/[id]/page.tsx`);
  assert.match(detail, /<ShownOnceLink link=\{freshLink\} forgetUrl=/);
  const shown = read("src/components/admin/ShownOnceLink.tsx");
  assert.match(shown, /^"use client";/);
  assert.match(shown, /fetch\(forgetUrl, \{ method: "POST"/);
  const forget = withoutComments(read(ADMIN_ROUTES[2]));
  assert.match(forget, /response\.cookies\.set\(ADMIN_LINK_COOKIE, "", \{[\s\S]*?maxAge: 0/);
  assert.match(forget, /sameOrigin\(request\)/);
});

test("CO-M5: the admin sees the deposit state on the queue and on each request; one constant gates payment", () => {
  for (const file of ADMIN_PAGES) {
    assert.match(read(file), /depositStateText\(settings, (deps\.paymentsConfigured|payments)\)/, file);
  }
  const settings = read("src/lib/custom-orders/settings.ts");
  assert.match(settings, /export const DEPOSIT_PAYMENT_BUILT = true;/);
  const workflow = withoutComments(read("src/lib/custom-orders/workflow.ts"));
  assert.match(workflow, /if \(blockedOnUnbuiltPayment\(settings, deps\.paymentsConfigured\)\) \{/);
  const runtime = withoutComments(read("src/lib/custom-orders/runtime.ts"));
  assert.match(runtime, /return looksLikeRealStripeKey\(process\.env\.STRIPE_SECRET_KEY\);/);
  assert.match(runtime, /usableServerSecret\(process\.env\.ANON_SESSION_SECRET\)/);
});

test("CO-H2 and CO-M1: the request caps live in the use case and the database, not in the in-memory limiter", () => {
  const action = withoutComments(read("src/app/custom/request/actions.ts"));
  // Only the loose per-try limiter remains here; it may fall back to memory
  assert.deepEqual([...action.matchAll(/bucket: "([^"]+)"/g)].map((m) => m[1]), ["custom-request-try-ip"]);
  // (Batch B: the language of the form travels with the address hash; nothing else was added.)
  assert.match(action, /submitCustomRequest\(submitRequestDeps\(\), raw, \{ clientHash, locale, siteLocale, consent \}\)/);
  const useCase = withoutComments(read("src/lib/custom-orders/submit-request.ts"));
  const validated = useCase.indexOf("if (Object.keys(fieldErrors).length > 0)");
  for (const count of ["countRequestsForClientSince(", "countRecentRequestsForEmail(", "countRequestsSince("]) {
    assert.ok(useCase.indexOf(count) > validated, `${count} runs only after the form is valid`);
  }
  const readiness = read("scripts/launch-readiness.ts");
  assert.match(readiness, /Shared Rate Limiter \(Upstash\)/);
  assert.match(readiness, /status: sharedLimiter \? "PASS" : "WARN"/);
});

test("CO-M6: customer-facing payment sentences live in one module", () => {
  for (const file of [`${LINK}/page.tsx`, "src/app/custom/request/page.tsx", "src/app/custom/request/received/page.tsx"]) {
    // Batch B: through customer-words.ts, which hands back customer-text.ts for English and
    // its Vietnamese twin, name for name.
    assert.match(read(file), /@\/lib\/custom-orders\/customer-words"/, file);
  }
  // The "how a custom order works" page has a Vietnamese version (phase L2), so it reads its
  // steps from the dictionaries. The English Quote and Review steps there must say exactly
  // what customer-text.ts says: still one English wording of each promise.
  const steps = en.custom.steps;
  assert.deepEqual(steps[2], [HOW_IT_WORKS_QUOTE_STEP.title, HOW_IT_WORKS_QUOTE_STEP.description]);
  assert.equal(steps[4]?.[1], HOW_IT_WORKS_REVIEW_STEP);
  assert.match(read("src/app/custom/page.tsx"), /const STEPS = c\.steps\.map\(/);
  const page = read(`${LINK}/page.tsx`);
  assert.match(page, /model\.noPaymentNow && <p className=\{BODY\}>\{text\.NO_PAYMENT_NOW\}<\/p>/);
  assert.match(page, /changeDepositSentence\(/);
  assert.equal(/Pay the balance|It is charged on top of your final price\./.test(page), false);
  const how = read("src/app/custom/page.tsx");
  assert.equal(/A deposit on the quote starts|needs a further deposit|pay the balance only after/i.test(how), false);
});
