/**
 * The online payments switch (security audit of 15 Dec 2026, finding SEC-M4): Off, Test or
 * Live, stored in the database, Off by default and whenever anything is unclear; enforced on
 * the server before an order is created or Stripe is called; a live key refused everywhere
 * but the live site; Stripe's messages checked against the switch after their signature.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as nodeModule from "node:module";
import { getDictionary } from "../src/i18n/dictionaries";
import { payRefusalText } from "../src/i18n/checkoutText";
import {
  PAYMENTS_CLOSED_ADMIN_TEXT,
  PAYMENTS_CLOSED_PUBLIC_MESSAGE,
  PAYMENTS_MODES,
  decidePayments,
  isLiveSite,
  paymentsModeOrOff,
  stripeKeyKind,
  webhookVerdict,
  type PaymentsMode,
  type StripeKeyKind,
} from "../src/lib/payments/online-payments";
import { paymentSettingsStore, type PaymentsDb } from "../src/lib/payments/payment-settings";
import { sharedRateLimitConfigured, startUpWarnings, webhookSecretPresent } from "../src/lib/payments/server-facts";
import { paymentsSwitchStandIn } from "./helpers/payments-switch";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// Made-up keys of the right shape. Split so that no scanner takes them for real ones.
const TEST_KEY = ["sk", "test", "switchSuiteNotARealKey0000"].join("_");
const LIVE_KEY = ["sk", "live", "switchSuiteNotARealKey0000"].join("_");
const WEBHOOK_SECRET = ["whsec", "switchSuiteNotARealSecret"].join("_");

/**
 * The database, replaced for this file by an object that counts every touch and then throws:
 * a refused checkout must leave the count at zero. Registered before the routes are loaded.
 */
const db = globalThis as unknown as { __paymentsDbTouches?: number };
db.__paymentsDbTouches = 0;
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
            `const touch = () => { globalThis.__paymentsDbTouches += 1; throw new Error("the database must not be reached"); };
             export default new Proxy({}, { get: (_t, key) => (key === "then" ? undefined : touch()) });`
          ),
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

// ── The decision ─────────────────────────────────────────────────────────────

test("the decision, for every position of the switch, kind of key and place", () => {
  const kinds: StripeKeyKind[] = ["none", "test", "live", "unknown"];
  const table: Record<string, string> = {};
  for (const mode of PAYMENTS_MODES) {
    for (const keyKind of kinds) {
      for (const liveSite of [false, true]) {
        const decision = decidePayments({ mode, keyKind, liveSite });
        table[`${mode} ${keyKind} ${liveSite ? "live-site" : "elsewhere"}`] = decision.open ? `open:${decision.mode}` : decision.reason;
      }
    }
  }
  assert.deepEqual(table, {
    "OFF none elsewhere": "off",
    "OFF none live-site": "off",
    "OFF test elsewhere": "off",
    "OFF test live-site": "off",
    "OFF live elsewhere": "live-key-off-site",
    "OFF live live-site": "off",
    "OFF unknown elsewhere": "off",
    "OFF unknown live-site": "off",
    "TEST none elsewhere": "no-key",
    "TEST none live-site": "no-key",
    "TEST test elsewhere": "open:TEST",
    "TEST test live-site": "open:TEST",
    "TEST live elsewhere": "live-key-off-site",
    "TEST live live-site": "key-mismatch",
    "TEST unknown elsewhere": "unknown-key",
    "TEST unknown live-site": "unknown-key",
    "LIVE none elsewhere": "no-key",
    "LIVE none live-site": "no-key",
    "LIVE test elsewhere": "key-mismatch",
    "LIVE test live-site": "key-mismatch",
    "LIVE live elsewhere": "live-key-off-site",
    "LIVE live live-site": "open:LIVE",
    "LIVE unknown elsewhere": "unknown-key",
    "LIVE unknown live-site": "unknown-key",
  });
  // Open in exactly three of the twenty-four cases.
  assert.equal(Object.values(table).filter((value) => value.startsWith("open:")).length, 3);
  assert.equal(
    PAYMENTS_CLOSED_ADMIN_TEXT["live-key-off-site"],
    "A live Stripe key is loaded on a development machine. Use test keys here."
  );
});

test("the kind of key is read from its first letters; anything unclear is not a usable key", () => {
  assert.equal(stripeKeyKind(undefined), "none");
  assert.equal(stripeKeyKind(""), "none");
  assert.equal(stripeKeyKind("   "), "none");
  assert.equal(stripeKeyKind("sk_test_placeholder"), "none");
  assert.equal(stripeKeyKind(TEST_KEY), "test");
  assert.equal(stripeKeyKind(` ${TEST_KEY}\n`), "test");
  assert.equal(stripeKeyKind(["rk", "test", "abc"].join("_")), "test");
  assert.equal(stripeKeyKind(LIVE_KEY), "live");
  assert.equal(stripeKeyKind(["rk", "live", "abc"].join("_")), "live");
  for (const odd of ["pk_live_abc", "pk_test_abc", "SK_LIVE_abc", "live", "sk_liv_abc", "whsec_abc", "xsk_test_abc"]) {
    assert.equal(stripeKeyKind(odd), "unknown", odd);
  }
  for (const odd of [undefined, null, "", "off", "live", "Test", 1, {}, "LIVE "]) assert.equal(paymentsModeOrOff(odd), "OFF");
  for (const mode of PAYMENTS_MODES) assert.equal(paymentsModeOrOff(mode), mode);
});

test("the live site is Vercel's production deployment and nothing else", () => {
  assert.equal(isLiveSite({ VERCEL_ENV: "production", NODE_ENV: "production" }), true);
  assert.equal(isLiveSite({ VERCEL_ENV: "preview", NODE_ENV: "production" }), false);
  assert.equal(isLiveSite({ VERCEL_ENV: "development" }), false);
  assert.equal(isLiveSite({ NODE_ENV: "production" }), false, "a local production build is not the live site");
  assert.equal(isLiveSite({}), false);
});

// ── The stored switch ────────────────────────────────────────────────────────

test("the stored switch fails closed: no table, no row, an old client or a failed read all read as Off", async () => {
  const lines: string[] = [];
  const storeFor = (database: PaymentsDb) => paymentSettingsStore(() => database, (line) => lines.push(line));
  const coded = (code: string) => Object.assign(new Error("secret detail about the database"), { code });

  assert.deepEqual(await storeFor({}).loadMode(), { mode: "OFF", stored: false, problem: "not-migrated" });
  for (const code of ["P2021", "P2022"]) {
    const store = storeFor({ paymentSettings: { findUnique: async () => Promise.reject(coded(code)) } });
    assert.deepEqual(await store.loadMode(), { mode: "OFF", stored: false, problem: "not-migrated" });
  }
  assert.deepEqual(lines, [], "a database without the migration is not an error to log");

  const failing = storeFor({ paymentSettings: { findUnique: async () => Promise.reject(coded("P1001")) } });
  assert.deepEqual(await failing.loadMode(), { mode: "OFF", stored: false, problem: "read-failed" });
  assert.deepEqual(lines, ["[Payments] reading the online payments switch failed: P1001"]);
  assert.equal(lines.join(" ").includes("secret detail"), false, "the database's own message is not logged");

  assert.deepEqual(await storeFor({ paymentSettings: { findUnique: async () => null } }).loadMode(), { mode: "OFF", stored: true });
  for (const mode of PAYMENTS_MODES) {
    assert.deepEqual(await storeFor({ paymentSettings: { findUnique: async () => ({ mode }) } }).loadMode(), { mode, stored: true });
  }
  for (const odd of ["live", "ON", "", null, 1]) {
    assert.deepEqual(await storeFor({ paymentSettings: { findUnique: async () => ({ mode: odd }) } }).loadMode(), { mode: "OFF", stored: true });
  }
});

test("saving the switch: only the three positions, one row, and a failure is a plain false", async () => {
  const writes: unknown[] = [];
  const store = paymentSettingsStore(
    () => ({ paymentSettings: { upsert: async (args) => void writes.push(args) } }),
    () => undefined
  );
  assert.equal(await store.saveMode("LIVE", "admin-1"), true);
  assert.deepEqual(writes, [
    { where: { id: 1 }, create: { id: 1, mode: "LIVE", updatedBy: "admin-1" }, update: { mode: "LIVE", updatedBy: "admin-1" }, select: { id: true } },
  ]);
  for (const odd of ["live", "ON", "", null, undefined, 1]) assert.equal(await store.saveMode(odd, "admin-1"), false);
  assert.equal(writes.length, 1);
  assert.equal(await paymentSettingsStore(() => ({}), () => undefined).saveMode("OFF", "a"), false);
  const lines: string[] = [];
  const broken = paymentSettingsStore(
    () => ({ paymentSettings: { upsert: async () => Promise.reject(Object.assign(new Error("x"), { code: "P2021" })) } }),
    (line) => lines.push(line)
  );
  assert.equal(await broken.saveMode("TEST", "a"), false);
  assert.deepEqual(lines, ["[Payments] saving the online payments switch failed: P2021"]);
});

test("a skipped message is written down once, with Stripe's id and type only, and never throws", async () => {
  const writes: Record<string, unknown>[] = [];
  const store = paymentSettingsStore(
    () => ({ paymentWebhookSkip: { upsert: async (args) => void writes.push(args) } }),
    () => undefined
  );
  await store.recordSkippedWebhook({ id: "evt_1", type: "checkout.session.completed", livemode: false }, "test-message-while-live");
  assert.deepEqual(writes, [
    {
      where: { eventId: "evt_1" },
      create: { eventId: "evt_1", eventType: "checkout.session.completed", livemode: false, reason: "test-message-while-live" },
      update: {},
      select: { id: true },
    },
  ]);
  // No table, or a failing database: Stripe is still answered.
  await paymentSettingsStore(() => ({}), () => undefined).recordSkippedWebhook({ id: "e", type: "t", livemode: true }, "live-message-off-site");
  const lines: string[] = [];
  const broken = paymentSettingsStore(
    () => ({ paymentWebhookSkip: { upsert: async () => Promise.reject(new Error("down")), findMany: async () => Promise.reject(new Error("down")) } }),
    (line) => lines.push(line)
  );
  await broken.recordSkippedWebhook({ id: "e", type: "t", livemode: true }, "live-message-off-site");
  assert.deepEqual(await broken.recentSkippedWebhooks(10), []);
  assert.equal(lines.length, 2);
});

// ── Stripe's messages ────────────────────────────────────────────────────────

test("a signed message is processed only when it is of the kind the shop is switched to", () => {
  const verdict = (mode: PaymentsMode, keyKind: StripeKeyKind, liveSite: boolean, livemode: boolean) => {
    const result = webhookVerdict({ mode, keyKind, liveSite, livemode });
    return result.process ? "process" : result.reason;
  };
  // Live: live messages only, and only on the live site.
  assert.equal(verdict("LIVE", "live", true, true), "process");
  assert.equal(verdict("LIVE", "live", true, false), "test-message-while-live");
  assert.equal(verdict("LIVE", "live", false, true), "live-message-off-site");
  // Test: test messages only.
  assert.equal(verdict("TEST", "test", false, false), "process");
  assert.equal(verdict("TEST", "test", true, false), "process");
  assert.equal(verdict("TEST", "test", true, true), "live-message-while-test");
  assert.equal(verdict("TEST", "test", false, true), "live-message-off-site");
  // Off: a refund or a late payment for an earlier order still counts, when it is of the kind
  // of the key loaded here. Switching off never loses a payment.
  assert.equal(verdict("OFF", "live", true, true), "process");
  assert.equal(verdict("OFF", "live", true, false), "no-matching-key");
  assert.equal(verdict("OFF", "test", false, false), "process");
  assert.equal(verdict("OFF", "test", true, true), "no-matching-key");
  assert.equal(verdict("OFF", "none", true, false), "no-matching-key");
  assert.equal(verdict("OFF", "unknown", true, true), "no-matching-key");
  // A live message never counts off the live site, whatever else is true.
  for (const mode of PAYMENTS_MODES) {
    for (const keyKind of ["none", "test", "live", "unknown"] as const) {
      assert.equal(verdict(mode, keyKind, false, true), "live-message-off-site", `${mode} ${keyKind}`);
    }
  }
});

// ── Running the real payment route ───────────────────────────────────────────

interface Env {
  STRIPE_SECRET_KEY?: string;
  VERCEL_ENV?: string;
  STRIPE_WEBHOOK_SECRET?: string;
}
async function withEnv<T>(env: Env, run: () => Promise<T>): Promise<T> {
  const names = ["STRIPE_SECRET_KEY", "VERCEL_ENV", "STRIPE_WEBHOOK_SECRET"] as const;
  const saved = names.map((name) => process.env[name]);
  for (const name of names) {
    if (env[name] === undefined) delete process.env[name];
    else process.env[name] = env[name];
  }
  try {
    return await run();
  } finally {
    names.forEach((name, index) => {
      if (saved[index] === undefined) delete process.env[name];
      else process.env[name] = saved[index];
    });
  }
}

/** Collects what is logged, so a test can show that no key is ever in it. */
function captureLogs(): { lines: string[]; restore: () => void } {
  const names = ["log", "info", "warn", "error"] as const;
  const real = names.map((name) => console[name]);
  const lines: string[] = [];
  for (const name of names) {
    console[name] = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  }
  return {
    lines,
    restore: () =>
      names.forEach((name, index) => {
        console[name] = real[index];
      }),
  };
}

const gate = await import("../src/lib/payments/gate");
const checkoutRoute = (await import("../src/app/api/checkout/route")) as { POST: (request: Request) => Promise<Response> };
const checkoutService = await import("../src/lib/services/CheckoutService");

function checkoutRequest(body: unknown = { nonsense: true }): Request {
  return new Request("https://thibut.com/api/checkout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("the payment route in every state: closed answers one fixed sentence and does nothing; open goes on", async () => {
  const cases: { name: string; mode: PaymentsMode; stored?: boolean; env: Env; open: boolean; sentence?: string }[] = [
    { name: "Off, test key", mode: "OFF", env: { STRIPE_SECRET_KEY: TEST_KEY }, open: false },
    { name: "Off, live key on the live site", mode: "OFF", env: { STRIPE_SECRET_KEY: LIVE_KEY, VERCEL_ENV: "production" }, open: false },
    { name: "not migrated (reads as Off)", mode: "LIVE", stored: false, env: { STRIPE_SECRET_KEY: LIVE_KEY, VERCEL_ENV: "production" }, open: false },
    { name: "Test, test key", mode: "TEST", env: { STRIPE_SECRET_KEY: TEST_KEY }, open: true },
    { name: "Test, test key, on the live site", mode: "TEST", env: { STRIPE_SECRET_KEY: TEST_KEY, VERCEL_ENV: "production" }, open: true },
    { name: "Test, live key on the live site (mismatch)", mode: "TEST", env: { STRIPE_SECRET_KEY: LIVE_KEY, VERCEL_ENV: "production" }, open: false },
    { name: "Live, test key (mismatch)", mode: "LIVE", env: { STRIPE_SECRET_KEY: TEST_KEY, VERCEL_ENV: "production" }, open: false },
    { name: "Live, live key, live site", mode: "LIVE", env: { STRIPE_SECRET_KEY: LIVE_KEY, VERCEL_ENV: "production" }, open: true },
    { name: "Live, live key, preview deployment", mode: "LIVE", env: { STRIPE_SECRET_KEY: LIVE_KEY, VERCEL_ENV: "preview" }, open: false },
    { name: "Live, live key, development machine", mode: "LIVE", env: { STRIPE_SECRET_KEY: LIVE_KEY }, open: false },
    { name: "Test, live key, development machine", mode: "TEST", env: { STRIPE_SECRET_KEY: LIVE_KEY }, open: false },
    { name: "Live, key that is neither", mode: "LIVE", env: { STRIPE_SECRET_KEY: "pk_live_abc", VERCEL_ENV: "production" }, open: false },
    // No key at all: the older check answers first, with its own sentence.
    { name: "Live, no key", mode: "LIVE", env: { VERCEL_ENV: "production" }, open: false, sentence: "Payment service is not configured" },
    { name: "Test, placeholder key", mode: "TEST", env: { STRIPE_SECRET_KEY: "sk_test_placeholder" }, open: false, sentence: "Payment service is not configured" },
  ];
  const logs = captureLogs();
  try {
    for (const item of cases) {
      const standIn = paymentsSwitchStandIn(item.mode, item.stored ?? true);
      gate.setPaymentSettingsStoreForTests(standIn);
      db.__paymentsDbTouches = 0;
      await withEnv(item.env, async () => {
        const request = checkoutRequest();
        const response = await checkoutRoute.POST(request);
        const body = (await response.json()) as { error?: string; url?: string };
        if (item.open) {
          // Past the switch: the body is read and refused for what it is. Nothing was created.
          assert.equal(response.status, 400, item.name);
          assert.equal(body.error, "Invalid checkout request payload", item.name);
          assert.equal(request.bodyUsed, true, item.name);
        } else {
          assert.equal(response.status, 503, item.name);
          assert.equal(body.error, item.sentence ?? PAYMENTS_CLOSED_PUBLIC_MESSAGE, item.name);
          assert.equal(body.url, undefined, item.name);
          assert.equal(request.bodyUsed, false, `${item.name}: the body is not read`);
        }
        assert.equal(db.__paymentsDbTouches, 0, `${item.name}: the database is not reached`);

        // The function that creates the order and calls Stripe refuses on its own as well.
        const direct = checkoutService.createCheckoutSession({ cartId: "00000000-0000-4000-8000-000000000000" } as never, {
          userId: null,
          anonId: null,
        } as never);
        const gallery = checkoutService.createGalleryCheckoutSession({} as never, { userId: null, anonId: null });
        if (item.open) {
          // It gets past the switch and stops at the stand-in database: proof the switch let it by.
          for (const attempt of [direct, gallery]) {
            await assert.rejects(attempt, (error: Error) => error.message !== PAYMENTS_CLOSED_PUBLIC_MESSAGE, item.name);
          }
        } else {
          for (const attempt of [direct, gallery]) {
            await assert.rejects(
              attempt,
              (error: unknown) =>
                error instanceof checkoutService.CheckoutHttpError &&
                error.status === 503 &&
                error.message === (item.sentence ?? PAYMENTS_CLOSED_PUBLIC_MESSAGE),
              item.name
            );
          }
          assert.equal(db.__paymentsDbTouches, 0, `${item.name}: no order is looked up or created`);
        }
      });
    }
  } finally {
    logs.restore();
    gate.setPaymentSettingsStoreForTests(null);
  }
  // The reason is never told to a visitor, and no key is ever logged.
  const everything = logs.lines.join("\n");
  assert.equal(everything.includes(TEST_KEY) || everything.includes(LIVE_KEY), false);
  assert.equal(everything.includes("switchSuiteNotARealKey"), false);
  // The live-key warning is logged, once, however many requests met it.
  assert.equal(
    logs.lines.filter((line) => line === "[Payments] A live Stripe key is loaded on a development machine. Use test keys here. Checkout is refused.").length,
    1
  );
});

test("pages ask the same question and never throw: closed when the switch cannot be read", async () => {
  await withEnv({ STRIPE_SECRET_KEY: TEST_KEY }, async () => {
    gate.setPaymentSettingsStoreForTests(paymentsSwitchStandIn("TEST"));
    assert.equal(await gate.onlinePaymentsOpen(), true);
    gate.setPaymentSettingsStoreForTests(paymentsSwitchStandIn("OFF"));
    assert.equal(await gate.onlinePaymentsOpen(), false);
    gate.setPaymentSettingsStoreForTests(paymentsSwitchStandIn("TEST", false));
    assert.equal(await gate.onlinePaymentsOpen(), false);
    gate.setPaymentSettingsStoreForTests({
      ...paymentsSwitchStandIn("TEST"),
      loadMode: async () => Promise.reject(new Error("down")),
    });
    assert.equal(await gate.onlinePaymentsOpen(), false);
    // With the real store and the stand-in database of this file (every touch throws): Off.
    gate.setPaymentSettingsStoreForTests(null);
    const logs = captureLogs();
    try {
      assert.equal(await gate.onlinePaymentsOpen(), false);
      assert.equal((await gate.paymentsState()).read.stored, false);
    } finally {
      logs.restore();
    }
  });
});

// ── Running the real webhook route ───────────────────────────────────────────

test("the webhook route: signature first, then the switch; a mismatch is acknowledged, recorded and not processed", async () => {
  const { stripe } = await import("../src/lib/stripe");
  const webhookRoute = (await import("../src/app/api/webhooks/stripe/route")) as { POST: (request: Request) => Promise<Response> };
  const send = (livemode: boolean, id: string, signed = true) => {
    const payload = JSON.stringify({
      id,
      object: "event",
      type: "checkout.session.completed",
      livemode,
      data: { object: { id: "cs_x", object: "checkout.session" } },
    });
    const signature = signed
      ? stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET })
      : "t=1,v1=0000000000000000000000000000000000000000000000000000000000000000";
    return webhookRoute.POST(
      new Request("https://thibut.com/api/webhooks/stripe", { method: "POST", headers: { "stripe-signature": signature }, body: payload })
    );
  };
  const logs = captureLogs();
  try {
    // A bad signature is refused before the switch is even read.
    await withEnv({ STRIPE_SECRET_KEY: LIVE_KEY, VERCEL_ENV: "production", STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET }, async () => {
      const standIn = paymentsSwitchStandIn("LIVE");
      gate.setPaymentSettingsStoreForTests(standIn);
      const forged = await send(true, "evt_forged", false);
      assert.equal(forged.status, 400);
      assert.equal(standIn.reads, 0);
      assert.deepEqual(standIn.skipped, []);
    });

    const skippedCases: { name: string; mode: PaymentsMode; env: Env; livemode: boolean; reason: string }[] = [
      { name: "test message while Live", mode: "LIVE", env: { STRIPE_SECRET_KEY: LIVE_KEY, VERCEL_ENV: "production" }, livemode: false, reason: "test-message-while-live" },
      { name: "live message while Test", mode: "TEST", env: { STRIPE_SECRET_KEY: TEST_KEY, VERCEL_ENV: "production" }, livemode: true, reason: "live-message-while-test" },
      { name: "live message on a development machine", mode: "LIVE", env: { STRIPE_SECRET_KEY: LIVE_KEY }, livemode: true, reason: "live-message-off-site" },
      { name: "Off, message not of the key's kind", mode: "OFF", env: { STRIPE_SECRET_KEY: TEST_KEY, VERCEL_ENV: "production" }, livemode: true, reason: "no-matching-key" },
    ];
    for (const [index, item] of skippedCases.entries()) {
      const standIn = paymentsSwitchStandIn(item.mode);
      gate.setPaymentSettingsStoreForTests(standIn);
      db.__paymentsDbTouches = 0;
      await withEnv({ ...item.env, STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET }, async () => {
        const id = `evt_skip_${index}`;
        const first = await send(item.livemode, id);
        assert.equal(first.status, 200, item.name);
        assert.deepEqual(await first.json(), { received: true, processed: false }, item.name);
        // Stripe sends it again: the same answer, written down once.
        assert.equal((await send(item.livemode, id)).status, 200, item.name);
        assert.equal(standIn.skipped.length, 1, item.name);
        assert.deepEqual(
          { ...standIn.skipped[0], createdAt: null },
          { eventId: id, eventType: "checkout.session.completed", livemode: item.livemode, reason: item.reason, createdAt: null },
          item.name
        );
        assert.equal(db.__paymentsDbTouches, 0, `${item.name}: nothing in the shop is touched`);
      });
    }

    const processedCases: { name: string; mode: PaymentsMode; env: Env; livemode: boolean }[] = [
      { name: "live message while Live on the live site", mode: "LIVE", env: { STRIPE_SECRET_KEY: LIVE_KEY, VERCEL_ENV: "production" }, livemode: true },
      { name: "test message while Test", mode: "TEST", env: { STRIPE_SECRET_KEY: TEST_KEY }, livemode: false },
      { name: "Off, live message, live key, live site (a late payment or refund)", mode: "OFF", env: { STRIPE_SECRET_KEY: LIVE_KEY, VERCEL_ENV: "production" }, livemode: true },
      { name: "Off, test message, test key", mode: "OFF", env: { STRIPE_SECRET_KEY: TEST_KEY }, livemode: false },
    ];
    for (const [index, item] of processedCases.entries()) {
      const standIn = paymentsSwitchStandIn(item.mode);
      gate.setPaymentSettingsStoreForTests(standIn);
      db.__paymentsDbTouches = 0;
      await withEnv({ ...item.env, STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET }, async () => {
        const response = await send(item.livemode, `evt_go_${index}`);
        // Handed to the processing code, which stops at this file's stand-in database.
        assert.notEqual(response.status, 200, item.name);
        assert.ok((db.__paymentsDbTouches ?? 0) > 0, `${item.name}: processing was started`);
        assert.deepEqual(standIn.skipped, [], item.name);
      });
    }
  } finally {
    logs.restore();
    gate.setPaymentSettingsStoreForTests(null);
  }
  const everything = logs.lines.join("\n");
  assert.equal(everything.includes("switchSuiteNotARealKey") || everything.includes("switchSuiteNotARealSecret"), false);
  const route = read("src/app/api/webhooks/stripe/route.ts");
  assert.ok(route.indexOf("constructEvent(") < route.indexOf("stripeMessageVerdict("), "the signature is checked first");
  assert.ok(route.indexOf("stripeMessageVerdict(") < route.indexOf("processVerifiedStripeWebhook(constructedEvent"));
});

// ── Wiring, words, migration ─────────────────────────────────────────────────

test("every path that creates an order or calls Stripe asks the switch first", () => {
  const service = read("src/lib/services/CheckoutService.ts");
  for (const name of ["createCheckoutSession", "createGalleryCheckoutSession"]) {
    const body = service.slice(service.indexOf(`export async function ${name}(`));
    const opening = body.slice(body.indexOf("{\n", body.indexOf("): Promise<CheckoutSessionResult>")));
    // Nothing but the old Studio's own refusal comes before the two checks.
    assert.match(
      opening,
      /^\{\n(?:  \/\/[^\n]*\n  if \(!\("cartId" in input\) && legacyDirectCheckoutPaused\(\)\) \{\n    throw new CheckoutHttpError\(404, "Not found"\);\n  \}\n)?  assertStripeConfigured\(\);\n  await assertOnlinePaymentsOpen\(\);\n/,
      name
    );
  }
  // Stripe's session is created in one place, reached only through those two functions.
  assert.equal(service.split("stripe.checkout.sessions.create(").length - 1, 1);
  for (const file of ["src/app/api/checkout/route.ts", "src/app/api/checkout/gallery/route.ts"]) {
    const route = read(file);
    assert.ok(route.indexOf("await assertOnlinePaymentsOpen();") > 0, file);
    assert.ok(route.indexOf("await assertOnlinePaymentsOpen();") < route.indexOf("req.json()"), `${file}: before the body is read`);
  }
  // Nothing that decides or shows the switch reads the key itself: only its kind.
  for (const file of [
    "src/app/adm/admin/(panel)/finance/payments/page.tsx",
    "src/app/adm/admin/(panel)/finance/payments/actions.ts",
    "src/lib/payments/payment-settings.ts",
  ]) {
    assert.equal(read(file).includes("STRIPE_SECRET_KEY"), false, file);
  }
  const gateSource = read("src/lib/payments/gate.ts");
  assert.equal(gateSource.split("STRIPE_SECRET_KEY").length - 1, 2, "read twice, each time straight into stripeKeyKind");
  assert.equal(/stripeKeyKind\((env|process\.env)\.STRIPE_SECRET_KEY\)/g.test(gateSource), true);
  // The admin action checks the admin first, and refuses a position the key cannot serve.
  const action = read("src/app/adm/admin/(panel)/finance/payments/actions.ts");
  const actionBody = action.slice(action.indexOf("export async function saveOnlinePaymentsModeAction"));
  assert.ok(actionBody.indexOf("await requireAdmin()") < actionBody.indexOf("formData.get("));
  assert.match(actionBody, /decidePayments\(\{ mode, keyKind: state\.keyKind, liveSite: state\.liveSite \}\)/);
  // Nothing in the site sets the stand-in store.
  for (const file of ["src/app/api/checkout/route.ts", "src/lib/services/CheckoutService.ts", "src/app/api/webhooks/stripe/route.ts"]) {
    assert.equal(read(file).includes("ForTests"), false, file);
  }
});

test("customers are told in both languages, and never why", () => {
  const en = getDictionary("en");
  const vi = getDictionary("vi");
  assert.equal(PAYMENTS_CLOSED_PUBLIC_MESSAGE, en.checkout.refusals.notOpen);
  assert.equal(payRefusalText(503, PAYMENTS_CLOSED_PUBLIC_MESSAGE, "en"), en.checkout.refusals.notOpen);
  assert.equal(payRefusalText(503, PAYMENTS_CLOSED_PUBLIC_MESSAGE, "vi"), vi.checkout.refusals.notOpen);
  assert.equal(en.design.requestThisDesign, "Request This Design");
  assert.equal(vi.design.requestThisDesign, "Yêu cầu mẫu này");
  for (const dictionary of [en, vi]) {
    for (const sentence of [
      dictionary.design.paymentsClosedNote,
      dictionary.cart.paymentsClosed,
      dictionary.cart.requestInstead,
      dictionary.checkout.paymentsClosedTitle,
    ]) {
      assert.ok(sentence.length > 5);
      assert.equal(/stripe|test mode|live key|switch|admin/i.test(sentence), false, sentence);
    }
  }
  const design = read("src/app/design/[slug]/page.tsx");
  assert.match(design, /const paymentsOpen = await onlinePaymentsOpen\(\);/);
  assert.ok(
    design.indexOf("buttons.buyNow && buyable && !paymentsOpen ?") < design.indexOf("<DesignPurchasePanel"),
    "the request block is chosen before the purchase panel"
  );
  assert.match(design, /href=\{customRequestHref\}[\s\S]{0,400}\{d\.requestThisDesign\}/);
  const cart = read("src/app/cart/page.tsx");
  assert.match(cart, /\{paymentsOpen \? \(\s*<>\s*<Link\s*href=\{`\/checkout\?cartId=/);
  assert.match(cart, /\{c\.paymentsClosed\}/);
  const checkout = read("src/app/checkout/page.tsx");
  assert.ok(checkout.indexOf("await onlinePaymentsOpen()") < checkout.indexOf("await loadCheckoutViewData("), "before anything is loaded");
  assert.match(checkout, /title=\{c\.paymentsClosedTitle\} message=\{c\.refusals\.notOpen\}/);
});

test("the admin sees the switch, the kind of key, the webhook secret, the rate limits and the countries", () => {
  const page = read("src/app/adm/admin/(panel)/finance/payments/page.tsx");
  assert.ok(page.indexOf("await requireAdmin()") < page.indexOf("await paymentsState()"));
  for (const needle of [
    "STRIPE_KEY_KIND_LABELS[state.keyKind]",
    "webhookSecretPresent()",
    "sharedRateLimitConfigured()",
    "ALLOWED_SHIPPING_COUNTRIES.join",
    'PAYMENTS_CLOSED_ADMIN_TEXT["live-key-off-site"]',
    "Database migration 0018",
    "recentSkippedWebhooks(10)",
  ]) {
    assert.ok(page.includes(needle), needle);
  }
  assert.match(read("src/app/adm/admin/(panel)/finance/page.tsx"), /adminPath\("\/finance\/payments"\)/);
  assert.match(read("src/app/adm/admin/(panel)/page.tsx"), /PAYMENTS_CLOSED_ADMIN_TEXT\["live-key-off-site"\]/);

  assert.equal(sharedRateLimitConfigured({}), false);
  assert.equal(sharedRateLimitConfigured({ UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: " " }), false);
  assert.equal(sharedRateLimitConfigured({ UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: "t" }), true);
  assert.equal(webhookSecretPresent({}), false);
  assert.equal(webhookSecretPresent({ STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET }), true);

  // Said once when the server starts.
  assert.deepEqual(startUpWarnings({ NODE_ENV: "development" }), []);
  assert.equal(startUpWarnings({ NODE_ENV: "production" }).length, 1);
  assert.match(startUpWarnings({ NODE_ENV: "production" })[0], /^\[RateLimit\] UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are not set/);
  assert.deepEqual(startUpWarnings({ NODE_ENV: "production", UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: "t" }), []);
  const liveOffSite = startUpWarnings({ NODE_ENV: "development", STRIPE_SECRET_KEY: LIVE_KEY });
  assert.deepEqual(liveOffSite, ["[Payments] A live Stripe key is loaded on a development machine. Use test keys here. Checkout is refused."]);
  assert.deepEqual(
    startUpWarnings({ NODE_ENV: "production", VERCEL_ENV: "production", STRIPE_SECRET_KEY: LIVE_KEY, UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: "t" }),
    []
  );
  assert.match(read("src/instrumentation.ts"), /for \(const line of startUpWarnings\(\)\) console\.warn\(line\);/);
  // The limiter itself is unchanged by this work.
  assert.equal(read("src/lib/security/rate-limit.ts").includes("payments"), false);
});

test("migration 0018 adds two tables and alters nothing; Off is the database's own default", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.equal(migrations.at(-1), "0018_online_payments_switch");
  assert.deepEqual(fs.readdirSync(path.join(ROOT, "prisma/migrations/0018_online_payments_switch")), ["migration.sql"]);
  const sql = read("prisma/migrations/0018_online_payments_switch/migration.sql").replace(/^\s*--.*$/gm, "");
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((match) => match[1]), ["PaymentSettings", "PaymentWebhookSkip"]);
  assert.equal(/\b(ALTER|DROP|UPDATE|DELETE|INSERT|TRUNCATE)\b/i.test(sql), false);
  assert.match(sql, /"mode" TEXT NOT NULL DEFAULT 'OFF'/);
  assert.match(sql, /CHECK \("id" = 1\)/);
  assert.match(sql, /CHECK \("mode" IN \('OFF', 'TEST', 'LIVE'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX "PaymentWebhookSkip_eventId_key" ON "PaymentWebhookSkip"\("eventId"\)/);
  const schema = read("prisma/schema.prisma");
  const model = (name: string) => schema.slice(schema.indexOf(`model ${name} {`), schema.indexOf("}", schema.indexOf(`model ${name} {`)));
  assert.match(model("PaymentSettings"), /mode\s+String\s+@default\("OFF"\)/);
  for (const column of ["eventId", "eventType", "livemode", "reason", "createdAt"]) {
    assert.ok(model("PaymentWebhookSkip").includes(column), column);
    assert.ok(sql.includes(`"${column}"`), column);
  }
});
