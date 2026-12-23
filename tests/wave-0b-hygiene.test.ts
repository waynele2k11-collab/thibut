/**
 * Wave 0b of plan TB-MIGRATION-PLAN-2026-12: the remaining findings of the security audit of
 * 15 Dec 2026 (SEC-M2, SEC-M6, SEC-L1, SEC-L7, SEC-L10), the language switch keeping the safe
 * part of the address, and How It Works following the online payments switch.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as nodeModule from "node:module";

/**
 * The database for this file: only `cart.findUnique` answers (with the cart a test puts in
 * `__wave0bCart`); anything else throws, so a test proves where checkout stopped.
 */
const shared = globalThis as unknown as { __wave0bCart?: unknown; __wave0bDbOther?: number };
shared.__wave0bDbOther = 0;
type Resolved = { url: string; shortCircuit?: boolean };
const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: {
    resolve: (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => Resolved) => Resolved;
  }) => void;
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/prisma") {
      return {
        url:
          "data:text/javascript," +
          encodeURIComponent(
            `const other = () => { globalThis.__wave0bDbOther += 1; throw new Error("not this table"); };
             const cart = { findUnique: async () => globalThis.__wave0bCart ?? null };
             export default new Proxy({}, { get: (_t, key) => (key === "then" ? undefined : key === "cart" ? cart : other()) });`
          ),
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(rel);
    return /\.(ts|tsx)$/.test(entry.name) ? [rel] : [];
  });
}

// ── SEC-M6: what a log may say about an error ────────────────────────────────────────────

const { errorSummary } = await import("../src/lib/security/log-safe");

test("SEC-M6: an error is logged by its name and short provider codes, never its message", () => {
  const leaky = new Error("duplicate key for email jane@example.com at 12 Elm St");
  assert.equal(errorSummary(leaky), "Error");
  assert.equal(errorSummary(new TypeError("cannot read jane@example.com")), "TypeError");

  const stripeLike = Object.assign(new Error("Your card was declined for jane@example.com"), {
    name: "StripeCardError",
    type: "card_error",
    code: "card_declined",
    requestId: "req_abc123",
  });
  assert.equal(errorSummary(stripeLike), "StripeCardError type=card_error code=card_declined requestId=req_abc123");

  const prismaLike = Object.assign(new Error("Unique constraint failed on the fields: (`email`)"), {
    name: "PrismaClientKnownRequestError",
    code: "P2002",
  });
  assert.equal(errorSummary(prismaLike), "PrismaClientKnownRequestError code=P2002");

  // A field that is not a short plain token is left out; so is a name that is not one.
  const odd = Object.assign(new Error("x"), { name: "Bad name with spaces", code: "jane@example.com", type: 42 });
  assert.equal(errorSummary(odd), "Error");
  for (const notAnError of ["jane@example.com", { message: "jane@example.com" }, null, undefined, 7]) {
    assert.equal(errorSummary(notAnError), "UnknownError");
  }
});

function extractConsoleArgLists(source: string): Array<{ raw: string; args: string[] }> {
  const calls: Array<{ raw: string; args: string[] }> = [];
  const pattern = /console\.(error|warn|log|info|debug)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    let i = pattern.lastIndex;
    let depth = 1;
    let quote: string | null = null;
    let escaped = false;
    const args: string[] = [];
    let argStart = i;
    while (i < source.length && depth > 0) {
      const ch = source[i]!;
      if (quote) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === quote) {
          quote = null;
        }
      } else if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
      } else if (ch === "(" || ch === "[" || ch === "{") {
        depth += 1;
      } else if (ch === ")" || ch === "]" || ch === "}") {
        depth -= 1;
        if (depth === 0) {
          args.push(source.slice(argStart, i).trim());
          break;
        }
      } else if (ch === "," && depth === 1) {
        args.push(source.slice(argStart, i).trim());
        argStart = i + 1;
      }
      i += 1;
    }
    calls.push({ raw: source.slice(match.index, i + 1), args: args.filter(Boolean) });
  }
  return calls;
}

test("SEC-M6 / W0B-M1: no console call anywhere in src/ passes a caught error, message, stack or template interpolation", () => {
  const BARE_ERR = /^(err|error|e|cause|reason|exception)$|^[a-z][A-Za-z0-9]*(Err|Error)$/;
  const ERR_PROP = /\b(err|error|e|cause|reason|exception|[a-z][A-Za-z0-9]*(?:Err|Error))\.(message|stack)\b/;
  const TEMPLATE_ERR = /\$\{\s*(err|error|e|cause|reason|exception|[a-z][A-Za-z0-9]*(?:Err|Error))\s*\}/;
  const offenders: string[] = [];
  for (const file of sourceFiles("src")) {
    const source = withoutComments(read(file));
    for (const call of extractConsoleArgLists(source)) {
      const bad = call.args.some(
        (arg) => BARE_ERR.test(arg) || ERR_PROP.test(arg) || TEMPLATE_ERR.test(arg)
      );
      if (bad) offenders.push(`${file}: ${call.raw.replace(/\s+/g, " ").slice(0, 100)}`);
    }
  }
  assert.deepEqual(offenders, []);
});

// ── The language switch keeps the safe part of the address ───────────────────────────────

const { switchHref } = await import("../src/i18n/locale");

test("language switch: the design, product, size and filters survive a change of language; secrets never do", () => {
  assert.deepEqual(switchHref("/custom/request", "?design=salon-qr-counter-sign"), {
    locale: "vi",
    href: "/vi/custom/request?design=salon-qr-counter-sign",
  });
  assert.deepEqual(switchHref("/vi/shop/design/wedding", "?product=resin&size=large"), {
    locale: "en",
    href: "/shop/design/wedding?product=resin&size=large",
  });
  assert.deepEqual(switchHref("/shop", "style=calligraphy&artist=nguyen-van-duc"), {
    locale: "vi",
    href: "/vi/shop?style=calligraphy&artist=nguyen-van-duc",
  });
  assert.equal(switchHref("/custom/request", "?design=a&token=s3cret&session_id=x")?.href, "/vi/custom/request?design=a");
  // Admin and the private order link have one address only.
  assert.equal(switchHref("/adm/admin", "?design=a"), null);
});

test("language switch: the query is read with useSearchParams inside Suspense, not from window after the fact", () => {
  const source = withoutComments(read("src/components/layout/LanguageSwitch.tsx"));
  assert.match(source, /import \{ usePathname, useSearchParams \} from "next\/navigation";/);
  assert.match(source, /<Suspense fallback=\{<SwitchLink className=\{className\} search="" \/>\}>/);
  assert.match(source, /const query = useSearchParams\(\)\?\.toString\(\) \?\? "";/);
  assert.equal(/window\.location\.search|useSyncExternalStore|subscribeToNothing/.test(source), false);
  // Still a plain link that reloads the page, named in the other language.
  assert.match(source, /<a\s+href=\{target\.href\}/);
  assert.equal(/next\/link|i18n\/Link/.test(source), false);
});

// ── How It Works follows the online payments switch ──────────────────────────────────────

const { en } = await import("../src/i18n/en");
const { vi } = await import("../src/i18n/vi");

test("How It Works: while payments are off the ready-made card describes ordering by request, in both languages", () => {
  const page = withoutComments(read("src/app/how-it-works/page.tsx"));
  assert.match(page, /const paymentsOpen = await onlinePaymentsOpen\(\);/);
  assert.match(page, /name: paymentsOpen \? h\.buyName : h\.buyNameClosed,/);
  assert.match(page, /steps: paymentsOpen \? h\.buySteps : h\.buyStepsClosed,/);
  assert.match(page, /note: paymentsOpen \? h\.buyNote : h\.buyNoteClosed,/);

  for (const dictionary of [en, vi]) {
    assert.equal(dictionary.how.buyStepsClosed.length, dictionary.how.buySteps.length);
    assert.ok(dictionary.how.buyNameClosed.trim());
    assert.ok(dictionary.how.buyNoteClosed.trim());
  }
  // The closed card never says "add to cart" or "Buy Now".
  const closedEnglish = [en.how.buyNameClosed, ...en.how.buyStepsClosed, en.how.buyNoteClosed].join(" ");
  assert.equal(/add to cart|buy now/i.test(closedEnglish), false);
  assert.equal(/giỏ hàng|mua ngay/i.test([vi.how.buyNameClosed, ...vi.how.buyStepsClosed, vi.how.buyNoteClosed].join(" ")), false);
});

test("How It Works: the Custom Design steps promise a quote first, as the Custom Design page does", () => {
  assert.equal(en.how.customSteps.some((step) => /submit and pay/i.test(step)), false);
  assert.match(en.how.customSteps[2]!, /quote/i);
  assert.match(vi.how.customSteps[2]!, /báo giá/);
  assert.equal(/thanh toán\. Việc thiết kế bắt đầu sau khi thanh toán/.test(vi.how.customSteps.join(" ")), false);
});

// ── SEC-M2: the retention pass runs every day by itself ──────────────────────────────────

const { executeDailyRetention, RETENTION_CRON, RETENTION_MAX_ROUNDS } = await import("../src/lib/retention/retentionCron");

function pass(over: Partial<{ files: number; orphans: number; sampleImages: number; failed: number; remaining: number; partsFailed: string[] }> = {}) {
  return { requests: 0, files: 0, orphans: 0, sampleImages: 0, failed: 0, remaining: 0, partsFailed: [], ...over };
}
const directStep = { run: async <T,>(_id: string, fn: () => Promise<T> | T) => fn() };

async function quietly<T>(fn: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const real = console.info;
  const lines: string[] = [];
  console.info = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  try {
    return { value: await fn(), lines };
  } finally {
    console.info = real;
  }
}

test("SEC-M2: the daily job repeats the pass while work remains, and stops when done, stuck or at the limit", async () => {
  // Done after two passes.
  const passes = [pass({ files: 40, remaining: 3 }), pass({ files: 3, sampleImages: 1 })];
  let calls = 0;
  const done = await quietly(() => executeDailyRetention({ step: directStep, sweep: async () => passes[calls++]! }));
  assert.equal(calls, 2);
  assert.deepEqual(
    { rounds: done.value.rounds, files: done.value.files, samples: done.value.sampleImages, remaining: done.value.remaining },
    { rounds: 2, files: 43, samples: 1, remaining: 0 }
  );

  // Stuck: a pass that removes nothing (a store keeps refusing) ends the day's work.
  let stuckCalls = 0;
  const stuck = await quietly(() =>
    executeDailyRetention({ step: directStep, sweep: async () => (stuckCalls++, pass({ failed: 2, remaining: 2 })) })
  );
  assert.equal(stuckCalls, 1);
  assert.equal(stuck.value.failed, 2);

  // Never more than the limit.
  let busyCalls = 0;
  await quietly(() => executeDailyRetention({ step: directStep, sweep: async () => (busyCalls++, pass({ files: 10, remaining: 100 })) }));
  assert.equal(busyCalls, RETENTION_MAX_ROUNDS);

  // A part that failed is named once, and the log line has counts and part names only.
  const failing = await quietly(() =>
    executeDailyRetention({
      step: directStep,
      sweep: async () => pass({ files: 1, remaining: 0, partsFailed: ["application-samples"] }),
    })
  );
  assert.deepEqual(failing.value.partsFailed, ["application-samples"]);
  assert.equal(failing.lines.length, 1);
  assert.match(failing.lines[0]!, /^\[retention\] rounds=1 files=1 orphans=0 samples=0 failed=0 remaining=0 partsFailed=application-samples$/);
});

test("SEC-M2: each pass is its own Inngest step, the job is registered, and the button runs the same pass", async () => {
  const ids: string[] = [];
  await quietly(() =>
    executeDailyRetention({
      step: { run: async <T,>(id: string, fn: () => Promise<T> | T) => (ids.push(id), fn()) },
      sweep: async () => pass({ files: 1, remaining: ids.length < 3 ? 1 : 0 }),
    })
  );
  assert.deepEqual(ids, ["retention-pass-1", "retention-pass-2", "retention-pass-3"]);
  assert.equal(RETENTION_CRON, "30 8 * * *");

  const route = read("src/app/api/inngest/route.ts");
  assert.match(route, /import \{ dailyRetentionSweep \} from "@\/lib\/retention\/retentionCron";/);
  assert.match(route, /functions: \[\.\.\.inngestFunctions, dailyRetentionSweep\]/);

  // The shared pass holds every part the button used to run itself; a failing part does not stop the rest.
  const sweep = withoutComments(read("src/lib/retention/retentionSweep.ts"));
  for (const call of [
    "await deleteExpiredFiles(workflowDeps())",
    "await deleteExpiredConceptFiles()",
    "await deleteExpiredTempImages()",
    "await deleteExpiredApplicationImages()",
    "await pruneOldUpscaleNotes()",
    "await cleanUpSignInRows(",
  ]) {
    assert.ok(sweep.includes(call), call);
  }
  assert.match(sweep, /catch \{\s*result\.partsFailed\.push\(name\);\s*\}/);
  assert.equal(/console\./.test(sweep), false, "the pass itself logs nothing");

  const actions = withoutComments(read("src/app/adm/admin/(panel)/custom-orders/actions.ts"));
  const button = actions.slice(actions.indexOf("export async function deleteExpiredFilesAction("));
  assert.ok(button.indexOf("await requireAdmin();") < button.indexOf("await runRetentionSweep();"));
});

// ── SEC-L1: older admin routes that change data check the request came from this site ─────

test("SEC-L1: every older admin write route checks the admin, then the origin, before reading the body", () => {
  const routes: Record<string, string[]> = {
    "src/app/api/admin/fonts/download/route.ts": ["POST"],
    "src/app/api/admin/fonts/toggle/route.ts": ["POST"],
    "src/app/api/admin/fonts/route.ts": ["DELETE"],
    "src/app/api/admin/gallery/create/route.ts": ["POST"],
    "src/app/api/admin/gallery/[id]/route.ts": ["DELETE", "PATCH"],
    "src/app/api/admin/calligraphy/benchmark/route.ts": ["POST"],
    "src/app/adm/admin/(panel)/studio/glyphs/route.ts": ["POST"],
  };
  for (const [file, methods] of Object.entries(routes)) {
    const source = withoutComments(read(file));
    assert.match(source, /import \{ sentFromThisSite \} from "@\/lib\/design-help\/routes";/, file);
    for (const method of methods) {
      const start = source.indexOf(`export async function ${method}(`);
      assert.ok(start >= 0, `${file} ${method}`);
      const next = source.indexOf("export async function", start + 1);
      const body = source.slice(start, next === -1 ? undefined : next);
      const guard = body.indexOf("assertAdminApi()");
      const origin = body.search(/sentFromThisSite\((request|req)\.headers\)/);
      const firstRead = body.search(/\b(request|req)\.(json|text|formData)\(|await params/);
      assert.ok(guard > 0 && origin > guard, `${file} ${method}: admin first, then origin`);
      assert.ok(firstRead === -1 || origin < firstRead, `${file} ${method}: origin before the body or id is read`);
    }
  }
});

// ── SEC-L10: the two browser-only admin pages now check the session on the server ─────────

test("SEC-L10: Fonts and Calligraphy diagnostics are server pages that call requireAdmin before sending the browser part", () => {
  for (const [page, client] of [
    ["src/app/adm/admin/(panel)/fonts/page.tsx", "AdminFontsClient"],
    ["src/app/adm/admin/(panel)/ai/calligraphy/page.tsx", "AdminCalligraphyClient"],
  ] as const) {
    const source = read(page);
    assert.equal(/^\s*["']use client["']/.test(source), false, `${page} is a server page`);
    const guard = source.indexOf("await requireAdmin();");
    assert.ok(guard > 0 && guard < source.indexOf(`<${client} />`), page);
    assert.match(read(path.join(path.dirname(page), `${client}.tsx`)), /^\s*"use client";/);
  }
});

// ── SEC-L7: a cart is checked out only by its owner ──────────────────────────────────────

const gate = await import("../src/lib/payments/gate");
const { paymentsSwitchStandIn } = await import("./helpers/payments-switch");
const checkout = await import("../src/lib/services/CheckoutService");

async function withCheckoutOpen<T>(fn: () => Promise<T>): Promise<T> {
  const saved = { key: process.env.STRIPE_SECRET_KEY, app: process.env.NEXT_PUBLIC_APP_URL, vercel: process.env.VERCEL_ENV };
  // Built at run time so no key-shaped text sits in the repository.
  process.env.STRIPE_SECRET_KEY = ["sk", "test", `wave0b${"0".repeat(28)}`].join("_");
  process.env.NEXT_PUBLIC_APP_URL = "https://thibut.com";
  delete process.env.VERCEL_ENV;
  gate.setPaymentSettingsStoreForTests(paymentsSwitchStandIn("TEST"));
  try {
    return await fn();
  } finally {
    gate.setPaymentSettingsStoreForTests(null);
    for (const [name, value] of [["STRIPE_SECRET_KEY", saved.key], ["NEXT_PUBLIC_APP_URL", saved.app], ["VERCEL_ENV", saved.vercel]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

function cart(owner: { userId?: string | null; anonymousSessionId?: string | null }) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    status: "ACTIVE",
    userId: owner.userId ?? null,
    anonymousSessionId: owner.anonymousSessionId ?? null,
    // A product that is not made in-house: a cart that gets past the owner check stops at
    // the in-house rule (409), which proves where the owner check sits.
    items: [{ id: "i1", designId: "d1", catalogVariant: { id: "v1", product: { fulfillmentMode: "PRINTFUL" } } }],
  };
}

test("SEC-L7: a cart with no owner is refused like a stranger's, whoever asks; the owner gets past the check", async () => {
  await withCheckoutOpen(async () => {
    const cartId = "11111111-1111-4111-8111-111111111111";
    const refusedFor = async (callerAnon: string | null, cookieCartId?: string) =>
      checkout.createCheckoutSession({ cartId } as never, { userId: null, anonId: callerAnon, cookieCartId });

    shared.__wave0bCart = cart({});
    for (const [anon, cookie] of [["anon-1", undefined], [null, undefined], [null, cartId], ["anon-1", cartId]] as const) {
      await assert.rejects(
        refusedFor(anon, cookie),
        (error: unknown) =>
          error instanceof checkout.CheckoutHttpError && error.status === 403 && /does not belong to caller/.test(error.message),
        `ownerless cart, caller ${anon ?? "none"}, cookie ${cookie ? "set" : "none"}`
      );
    }

    // Someone else's cart: refused the same way.
    shared.__wave0bCart = cart({ anonymousSessionId: "anon-2" });
    await assert.rejects(refusedFor("anon-1"), (error: unknown) => error instanceof checkout.CheckoutHttpError && error.status === 403);

    // The owner passes the owner check and is stopped by the next rule instead.
    shared.__wave0bCart = cart({ anonymousSessionId: "anon-1" });
    await assert.rejects(
      refusedFor("anon-1"),
      (error: unknown) => error instanceof checkout.CheckoutHttpError && error.status === 409
    );
    assert.equal(shared.__wave0bDbOther, 0, "nothing but the cart was read");
  });
});

test("SEC-L7 / W0B-L1: the cart action, checkout loader, and checkout service never accept an ownerless cart or session", () => {
  const source = withoutComments(read("src/app/actions/cart.ts"));
  const resolver = source.slice(source.indexOf("async function resolveOrCreateActiveCart("), source.indexOf("const AddCatalogItemInputSchema"));
  const guard = resolver.indexOf("if (!userId && !anonId) {");
  assert.ok(guard > 0 && guard < resolver.indexOf("tx.cart.findUnique("), "the owner check comes before any read");
  const service = withoutComments(read("src/lib/services/CheckoutService.ts"));
  assert.equal(/if \(cart\.userId \|\| cart\.anonymousSessionId\) \{/.test(service), false, "cart checkout owner check is unconditional");
  assert.equal(
    /if \(resolvedSession\.userId \|\| resolvedSession\.anonymousSessionId\) \{/.test(service),
    false,
    "direct checkout session owner check is unconditional"
  );
  const loader = withoutComments(read("src/app/shop/checkout/checkoutLoader.ts"));
  assert.equal(/if \(cart\.userId \|\| cart\.anonymousSessionId\) \{/.test(loader), false, "checkout loader cart owner check is unconditional");
  assert.equal(
    /if \(resolvedSession\.userId \|\| resolvedSession\.anonymousSessionId\) \{/.test(loader),
    false,
    "checkout loader session owner check is unconditional"
  );
});
