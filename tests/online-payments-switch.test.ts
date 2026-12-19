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
  paymentsEnvironment,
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

test("the kind of key is read from its first letters; a template value or anything unclear is not a usable key", () => {
  assert.equal(stripeKeyKind(undefined), "none");
  assert.equal(stripeKeyKind(""), "none");
  assert.equal(stripeKeyKind("   "), "none");
  assert.equal(stripeKeyKind(TEST_KEY), "test");
  assert.equal(stripeKeyKind(` ${TEST_KEY}\n`), "test");
  assert.equal(stripeKeyKind(["rk", "test", "restrictedSuiteKey0000"].join("_")), "test");
  assert.equal(stripeKeyKind(LIVE_KEY), "live");
  assert.equal(stripeKeyKind(["rk", "live", "restrictedSuiteKey0000"].join("_")), "live");
  // Values copied from a template or a guide count as no key at all (review PS-L2).
  for (const template of [
    "sk_test_placeholder",
    "sk_test_placeholder_key_for_local_use",
    "sk_live_PLACEHOLDER_replace_before_launch",
    "sk_test_replace_me",
    "sk_test_your_key_here_1234567890",
    "sk_live_your-secret-key-goes-here",
    // Built at run time: written out, these two have the shape of real Stripe keys and GitHub's
    // push protection blocks the push.
    "sk_test_" + "x".repeat(24),
    "sk_live_" + "X".repeat(24),
    "sk_test_example_key_1234567890",
    "sk_test_changeme_1234567890abcd",
    "sk_test_short",
    "sk_live_abc",
    "placeholder",
  ]) {
    assert.equal(stripeKeyKind(template), "none", template);
  }
  // A real key is random letters and digits: "your" or "xxx" inside one is chance, not a template.
  assert.equal(stripeKeyKind(["sk", "live", "51AbCyourDeFxxxGhIjKlMnOpQrStUv"].join("_")), "live");
  assert.equal(stripeKeyKind(["sk", "test", "51AbCxXxDeFYOURGhIjKlMnOpQrStUv"].join("_")), "test");
  for (const odd of ["pk_live_abcdefghijklmnopqrstuvwx", "SK_LIVE_abcdefghijklmnopqrstuvwx", "live", "sk_liv_abcdefghijklmnopqrstuvwx", "whsec_abcdefghijklmnopqrstuvwx", "xsk_test_abcdefghijklmnopqrstuvwx"]) {
    assert.equal(stripeKeyKind(odd), "unknown", odd);
  }
  for (const odd of [undefined, null, "", "off", "live", "Test", 1, {}, "LIVE "]) assert.equal(paymentsModeOrOff(odd), "OFF");
  for (const mode of PAYMENTS_MODES) assert.equal(paymentsModeOrOff(mode), mode);
});

test("the live site is Vercel's production deployment and nothing else; each environment has its own name", () => {
  assert.equal(isLiveSite({ VERCEL_ENV: "production", NODE_ENV: "production" }), true);
  assert.equal(isLiveSite({ VERCEL_ENV: "preview", NODE_ENV: "production" }), false);
  assert.equal(isLiveSite({ VERCEL_ENV: "development" }), false);
  assert.equal(isLiveSite({ NODE_ENV: "production" }), false, "a local production build is not the live site");
  assert.equal(isLiveSite({}), false);

  assert.equal(paymentsEnvironment({ VERCEL_ENV: "production", NODE_ENV: "production" }), "production");
  assert.equal(paymentsEnvironment({ VERCEL_ENV: "preview", NODE_ENV: "production" }), "preview");
  assert.equal(paymentsEnvironment({ VERCEL_ENV: "development" }), "development");
  // The Mac, in development or running a local production build, is never "production".
  assert.equal(paymentsEnvironment({ NODE_ENV: "production" }), "development");
  assert.equal(paymentsEnvironment({ NODE_ENV: "development" }), "development");
  assert.equal(paymentsEnvironment({}), "development");
  assert.equal(paymentsEnvironment({ VERCEL_ENV: "Production" }), "development", "an unknown value is never the live site");
});

// ── The stored switch ────────────────────────────────────────────────────────

test("the stored switch fails closed: no table, no row, an old client, an old table or a failed read all read as Off", async () => {
  const lines: string[] = [];
  const storeFor = (database: PaymentsDb) => paymentSettingsStore(() => database, (line) => lines.push(line));
  const coded = (code: string) => Object.assign(new Error("secret detail about the database"), { code });

  assert.deepEqual(await storeFor({}).loadMode("production"), { mode: "OFF", stored: false, problem: "not-migrated" });
  // P2021: no table. P2022: no such column, which is what the first version of 0018 gives.
  for (const code of ["P2021", "P2022"]) {
    const store = storeFor({ paymentSettings: { findUnique: async () => Promise.reject(coded(code)) } });
    assert.deepEqual(await store.loadMode("production"), { mode: "OFF", stored: false, problem: "not-migrated" });
  }
  assert.deepEqual(lines, [], "a database without the migration is not an error to log");

  const failing = storeFor({ paymentSettings: { findUnique: async () => Promise.reject(coded("P1001")) } });
  assert.deepEqual(await failing.loadMode("production"), { mode: "OFF", stored: false, problem: "read-failed" });
  assert.deepEqual(lines, ["[Payments] reading the online payments switch failed: P1001"]);
  assert.equal(lines.join(" ").includes("secret detail"), false, "the database's own message is not logged");

  assert.deepEqual(await storeFor({ paymentSettings: { findUnique: async () => null } }).loadMode("preview"), { mode: "OFF", stored: true });
  for (const mode of PAYMENTS_MODES) {
    assert.deepEqual(await storeFor({ paymentSettings: { findUnique: async () => ({ mode }) } }).loadMode("development"), { mode, stored: true });
  }
  for (const odd of ["live", "ON", "", null, 1]) {
    assert.deepEqual(await storeFor({ paymentSettings: { findUnique: async () => ({ mode: odd }) } }).loadMode("production"), { mode: "OFF", stored: true });
  }
});

/** A tiny in-memory database with the three tables of migration 0018, as the store uses them. */
function memoryDb() {
  const settings = new Map<string, Record<string, unknown>>();
  const changes: Record<string, unknown>[] = [];
  const skips: Record<string, unknown>[] = [];
  const database: PaymentsDb = {
    paymentSettings: {
      findUnique: async (args) => settings.get((args.where as { environment: string }).environment) ?? null,
      upsert: async (args) => {
        const environment = (args.where as { environment: string }).environment;
        const existing = settings.get(environment);
        settings.set(environment, existing ? { ...existing, ...(args.update as object) } : { ...(args.create as object) });
      },
    },
    paymentSettingsChange: {
      create: async (args) => void changes.push({ ...(args.data as object), createdAt: new Date(changes.length * 1000) }),
      findMany: async (args) =>
        changes.filter((row) => row.environment === (args.where as { environment: string }).environment).reverse(),
    },
    paymentWebhookSkip: {
      create: async (args) => {
        const data = args.data as { environment: string; eventId: string };
        if (skips.some((row) => row.environment === data.environment && row.eventId === data.eventId)) {
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        skips.push({ ...data, createdAt: new Date(skips.length * 1000) });
      },
      findMany: async (args) => skips.filter((row) => row.environment === (args.where as { environment: string }).environment).reverse(),
    },
  };
  return { database, settings, changes, skips };
}

test("one position per environment: a save in development or preview never changes production's row (review PS-M1)", async () => {
  const { database, settings } = memoryDb();
  const lines: string[] = [];
  const store = paymentSettingsStore(() => database, (line) => lines.push(line));

  assert.equal(await store.saveMode("production", "LIVE", "admin-prod"), true);
  // The Mac and a preview share this database (the audit could not rule that out).
  assert.equal(await store.saveMode("development", "TEST", "admin-mac"), true);
  assert.equal(await store.saveMode("preview", "TEST", "admin-preview"), true);
  assert.equal(await store.saveMode("development", "OFF", "admin-mac"), true);

  assert.deepEqual(await store.loadMode("production"), { mode: "LIVE", stored: true });
  assert.deepEqual(await store.loadMode("preview"), { mode: "TEST", stored: true });
  assert.deepEqual(await store.loadMode("development"), { mode: "OFF", stored: true });
  assert.deepEqual([...settings.keys()].sort(), ["development", "preview", "production"]);
  assert.deepEqual(settings.get("production"), { environment: "production", mode: "LIVE", updatedBy: "admin-prod" });

  // Every change is kept, per environment, newest first; and said once in the log, no secret.
  assert.deepEqual(
    (await store.recentChanges("development", 10)).map((change) => `${change.fromMode}>${change.toMode} ${change.adminId}`),
    ["TEST>OFF admin-mac", "OFF>TEST admin-mac"]
  );
  assert.deepEqual(
    (await store.recentChanges("production", 10)).map((change) => `${change.fromMode}>${change.toMode} ${change.adminId}`),
    ["OFF>LIVE admin-prod"]
  );
  assert.deepEqual(lines, [
    "[Payments] Online payments switched OFF -> LIVE in production by admin admin-prod",
    "[Payments] Online payments switched OFF -> TEST in development by admin admin-mac",
    "[Payments] Online payments switched OFF -> TEST in preview by admin admin-preview",
    "[Payments] Online payments switched TEST -> OFF in development by admin admin-mac",
  ]);
});

test("saving the switch: only the three positions; a failure is a plain false; a lost history line does not undo the save", async () => {
  const { database, settings } = memoryDb();
  const store = paymentSettingsStore(() => database, () => undefined);
  for (const odd of ["live", "ON", "", null, undefined, 1]) assert.equal(await store.saveMode("production", odd, "admin-1"), false);
  assert.equal(settings.size, 0);
  // No table: nothing can be saved, Off included (it is Off anyway).
  assert.equal(await paymentSettingsStore(() => ({}), () => undefined).saveMode("production", "OFF", "a"), false);

  const lines: string[] = [];
  const broken = paymentSettingsStore(
    () => ({
      paymentSettings: { findUnique: async () => null, upsert: async () => Promise.reject(Object.assign(new Error("x"), { code: "P1001" })) },
    }),
    (line) => lines.push(line)
  );
  assert.equal(await broken.saveMode("production", "TEST", "a"), false);
  assert.deepEqual(lines, ["[Payments] saving the online payments switch failed: P1001"]);

  const noHistory = paymentSettingsStore(
    () => ({ ...database, paymentSettingsChange: { create: async () => Promise.reject(new Error("down")) } }),
    (line) => lines.push(line)
  );
  assert.equal(await noHistory.saveMode("preview", "TEST", "a"), true);
  assert.equal(settings.get("preview")?.mode, "TEST");
  assert.equal(lines.at(-1), "[Payments] writing the change of the switch to its history failed: Error");
});

test("a skipped message is written down once per environment, with Stripe's id and type only, and never throws", async () => {
  const { database, skips } = memoryDb();
  const lines: string[] = [];
  const store = paymentSettingsStore(() => database, (line) => lines.push(line));
  await store.recordSkippedWebhook("production", { id: "evt_1", type: "checkout.session.completed", livemode: false }, "test-message-live-key");
  // Stripe sends it again: still one row, and no error is logged for it.
  await store.recordSkippedWebhook("production", { id: "evt_1", type: "checkout.session.completed", livemode: false }, "test-message-live-key");
  assert.equal(skips.length, 1);
  assert.deepEqual(
    { ...skips[0], createdAt: null },
    { environment: "production", eventId: "evt_1", eventType: "checkout.session.completed", livemode: false, reason: "test-message-live-key", createdAt: null }
  );
  assert.equal((await store.recentSkippedWebhooks("production", 10)).length, 1);
  assert.deepEqual(await store.recentSkippedWebhooks("development", 10), []);
  assert.deepEqual(lines, []);
  const failures: string[] = [];
  // No table, or a failing database: Stripe is still answered.
  await paymentSettingsStore(() => ({}), () => undefined).recordSkippedWebhook("preview", { id: "e", type: "t", livemode: true }, "live-message-off-site");
  const broken = paymentSettingsStore(
    () => ({ paymentWebhookSkip: { create: async () => Promise.reject(new Error("down")), findMany: async () => Promise.reject(new Error("down")) } }),
    (line) => failures.push(line)
  );
  await broken.recordSkippedWebhook("preview", { id: "e", type: "t", livemode: true }, "live-message-off-site");
  assert.deepEqual(await broken.recentSkippedWebhooks("preview", 10), []);
  assert.equal(failures.length, 2);
});

// ── Stripe's messages ────────────────────────────────────────────────────────

test("a signed message: the switch is never asked; the key's kind and the place decide, and a live message is never dropped on the live site", () => {
  const kinds: StripeKeyKind[] = ["live", "test", "none", "unknown"];
  const table: Record<string, string> = {};
  for (const liveSite of [true, false]) {
    for (const keyKind of kinds) {
      for (const livemode of [true, false]) {
        const verdict = webhookVerdict({ keyKind, liveSite, livemode });
        table[`${liveSite ? "live-site" : "elsewhere"} key:${keyKind} message:${livemode ? "live" : "test"}`] =
          verdict.outcome === "process" ? "process" : `${verdict.outcome}:${verdict.reason}`;
      }
    }
  }
  assert.deepEqual(table, {
    "live-site key:live message:live": "process",
    "live-site key:live message:test": "acknowledge:test-message-live-key",
    "live-site key:test message:live": "retry:live-message-test-key-live-site",
    "live-site key:test message:test": "process",
    "live-site key:none message:live": "retry:no-usable-key",
    "live-site key:none message:test": "retry:no-usable-key",
    "live-site key:unknown message:live": "retry:no-usable-key",
    "live-site key:unknown message:test": "retry:no-usable-key",
    "elsewhere key:live message:live": "retry:live-message-off-site",
    "elsewhere key:live message:test": "acknowledge:test-message-live-key",
    "elsewhere key:test message:live": "acknowledge:live-message-test-key",
    "elsewhere key:test message:test": "process",
    "elsewhere key:none message:live": "retry:no-usable-key",
    "elsewhere key:none message:test": "retry:no-usable-key",
    "elsewhere key:unknown message:live": "retry:no-usable-key",
    "elsewhere key:unknown message:test": "retry:no-usable-key",
  });
  // The two promises of review PS-M1, read off the table:
  // 1. a message of this server's own kind is never acknowledged-and-dropped;
  for (const [state, outcome] of Object.entries(table)) {
    const own = (state.includes("key:live") && state.includes("message:live")) || (state.includes("key:test") && state.includes("message:test"));
    if (own) assert.equal(outcome.startsWith("acknowledge"), false, state);
    // 2. on the live site no live message is ever acknowledged-and-dropped, whatever key is loaded.
    if (state.startsWith("live-site") && state.includes("message:live")) assert.equal(outcome.startsWith("acknowledge"), false, state);
  }
  // The rule takes no switch at all.
  assert.equal(webhookVerdict.length, 1);
  assert.equal("mode" in ({ keyKind: "live", liveSite: true, livemode: true } satisfies Parameters<typeof webhookVerdict>[0]), false);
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
  const cases: {
    name: string;
    mode: PaymentsMode;
    modes?: Partial<Record<"production" | "preview" | "development", PaymentsMode>>;
    stored?: boolean;
    env: Env;
    open: boolean;
    sentence?: string;
  }[] = [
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
    // No key, or a template value: the same one sentence as every other closed case (review PS-L1).
    { name: "Live, no key", mode: "LIVE", env: { VERCEL_ENV: "production" }, open: false },
    { name: "Off, no key", mode: "OFF", env: {}, open: false },
    { name: "Test, placeholder key", mode: "TEST", env: { STRIPE_SECRET_KEY: "sk_test_placeholder" }, open: false },
    { name: "Test, template key", mode: "TEST", env: { STRIPE_SECRET_KEY: "sk_test_your_key_here_1234567890" }, open: false },
    // The switch is read for this server's own environment: production's Live does not open a preview.
    { name: "Live saved for production only, asked on a preview", mode: "OFF", modes: { production: "LIVE" }, env: { STRIPE_SECRET_KEY: TEST_KEY, VERCEL_ENV: "preview" }, open: false },
    { name: "Test saved for development only, asked on the live site", mode: "OFF", modes: { development: "TEST" }, env: { STRIPE_SECRET_KEY: TEST_KEY, VERCEL_ENV: "production" }, open: false },
    { name: "Test saved for development, asked in development", mode: "OFF", modes: { development: "TEST" }, env: { STRIPE_SECRET_KEY: TEST_KEY }, open: true },
  ];
  const logs = captureLogs();
  try {
    for (const item of cases) {
      const standIn = paymentsSwitchStandIn(item.mode, item.stored ?? true);
      standIn.modes = { ...item.modes };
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

test("the webhook route: signature first; then the key's kind and the place decide, never the switch (review PS-M1)", async () => {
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
  const LIVE_SITE = { STRIPE_SECRET_KEY: LIVE_KEY, VERCEL_ENV: "production" };
  const logs = captureLogs();
  let serial = 0;
  try {
    // A bad signature is refused before anything else is looked at.
    await withEnv({ ...LIVE_SITE, STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET }, async () => {
      const standIn = paymentsSwitchStandIn("LIVE");
      gate.setPaymentSettingsStoreForTests(standIn);
      const forged = await send(true, "evt_forged", false);
      assert.equal(forged.status, 400);
      assert.deepEqual(standIn.skipped, []);
    });

    // Handed to the processing code (which stops at this file's stand-in database: that is
    // how we know it was started), whatever the switch says.
    const processed: { name: string; env: Env; livemode: boolean }[] = [
      { name: "live site, live key, live message", env: LIVE_SITE, livemode: true },
      { name: "test key, test message (development)", env: { STRIPE_SECRET_KEY: TEST_KEY }, livemode: false },
      { name: "test key, test message (preview)", env: { STRIPE_SECRET_KEY: TEST_KEY, VERCEL_ENV: "preview" }, livemode: false },
    ];
    for (const item of processed) {
      for (const mode of PAYMENTS_MODES) {
        const standIn = paymentsSwitchStandIn(mode);
        gate.setPaymentSettingsStoreForTests(standIn);
        db.__paymentsDbTouches = 0;
        await withEnv({ ...item.env, STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET }, async () => {
          const response = await send(item.livemode, `evt_go_${(serial += 1)}`);
          const label = `${item.name}, switch ${mode}`;
          assert.ok((db.__paymentsDbTouches ?? 0) > 0, `${label}: processing was started`);
          assert.notEqual(response.status, 200, label);
          assert.notEqual(response.status, 503, label);
          assert.deepEqual(standIn.skipped, [], label);
          assert.equal(standIn.reads, 0, `${label}: the switch is not even read`);
        });
      }
    }

    // Not processed. "acknowledge" answers 200; "retry" answers 503 so that Stripe sends it again.
    const skippedCases: { name: string; env: Env; livemode: boolean; status: number; reason: string; environment: string }[] = [
      { name: "live site, live key, test message", env: LIVE_SITE, livemode: false, status: 200, reason: "test-message-live-key", environment: "production" },
      { name: "live site, TEST key, live message", env: { STRIPE_SECRET_KEY: TEST_KEY, VERCEL_ENV: "production" }, livemode: true, status: 503, reason: "live-message-test-key-live-site", environment: "production" },
      { name: "live site, no key, live message", env: { VERCEL_ENV: "production" }, livemode: true, status: 503, reason: "no-usable-key", environment: "production" },
      { name: "development, test key, live message", env: { STRIPE_SECRET_KEY: TEST_KEY }, livemode: true, status: 200, reason: "live-message-test-key", environment: "development" },
      { name: "development, live key, live message", env: { STRIPE_SECRET_KEY: LIVE_KEY }, livemode: true, status: 503, reason: "live-message-off-site", environment: "development" },
      { name: "preview, live key, test message", env: { STRIPE_SECRET_KEY: LIVE_KEY, VERCEL_ENV: "preview" }, livemode: false, status: 200, reason: "test-message-live-key", environment: "preview" },
      { name: "development, template key, test message", env: { STRIPE_SECRET_KEY: "sk_test_placeholder" }, livemode: false, status: 503, reason: "no-usable-key", environment: "development" },
    ];
    for (const item of skippedCases) {
      for (const mode of PAYMENTS_MODES) {
        const standIn = paymentsSwitchStandIn(mode);
        gate.setPaymentSettingsStoreForTests(standIn);
        db.__paymentsDbTouches = 0;
        await withEnv({ ...item.env, STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET }, async () => {
          const label = `${item.name}, switch ${mode}`;
          const id = `evt_skip_${(serial += 1)}`;
          const first = await send(item.livemode, id);
          assert.equal(first.status, item.status, label);
          if (item.status === 200) assert.deepEqual(await first.json(), { received: true, processed: false }, label);
          // Stripe sends it again: the same answer, written down once.
          assert.equal((await send(item.livemode, id)).status, item.status, label);
          assert.equal(standIn.skipped.length, 1, label);
          assert.deepEqual(
            { ...standIn.skipped[0], createdAt: null },
            { environment: item.environment, eventId: id, eventType: "checkout.session.completed", livemode: item.livemode, reason: item.reason, createdAt: null },
            label
          );
          assert.equal(db.__paymentsDbTouches, 0, `${label}: nothing in the shop is touched`);
        });
      }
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
  // The route never reads the switch.
  assert.equal(/loadMode|paymentsState|onlinePaymentsOpen/.test(route), false);
});

test("the test-only stand-in cannot be set on a live build, and nothing in the site sets it (review PS-L4)", () => {
  const saved = process.env.NODE_ENV;
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";
  try {
    assert.throws(() => gate.setPaymentSettingsStoreForTests(paymentsSwitchStandIn("LIVE")), /not available in production/);
    assert.throws(() => gate.setPaymentSettingsStoreForTests(null), /not available in production/);
  } finally {
    if (saved === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
    else (process.env as Record<string, string | undefined>).NODE_ENV = saved;
  }
  const walk = (dir: string, out: string[] = []): string[] => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, out);
      else if (/\.tsx?$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  const files = walk(path.join(ROOT, "src"));
  assert.ok(files.length > 300);
  for (const file of files) {
    const rel = path.relative(ROOT, file).split(path.sep).join("/");
    if (rel === "src/lib/payments/gate.ts") continue;
    assert.equal(fs.readFileSync(file, "utf8").includes("setPaymentSettingsStoreForTests"), false, `${rel} must not replace the stored switch`);
  }
});

test("while payments are closed the shop's add-to-cart refuses on the server, with the same sentence (review PS-L5)", async () => {
  const { addCatalogItemToCartAction } = await import("../src/app/actions/cart");
  const body = { designId: "11111111-1111-4111-8111-111111111111", variantId: "22222222-2222-4222-8222-222222222222", sides: "single", quantity: 1 };
  const logs = captureLogs();
  try {
    await withEnv({ STRIPE_SECRET_KEY: TEST_KEY }, async () => {
      for (const standIn of [paymentsSwitchStandIn("OFF"), paymentsSwitchStandIn("LIVE"), paymentsSwitchStandIn("TEST", false)]) {
        gate.setPaymentSettingsStoreForTests(standIn);
        db.__paymentsDbTouches = 0;
        assert.deepEqual(await addCatalogItemToCartAction(body), { success: false, error: PAYMENTS_CLOSED_PUBLIC_MESSAGE });
        // The same answer for nonsense: refused before the body is looked at.
        assert.deepEqual(await addCatalogItemToCartAction(null), { success: false, error: PAYMENTS_CLOSED_PUBLIC_MESSAGE });
        assert.equal(db.__paymentsDbTouches, 0, "nothing is looked up or written");
      }
      // Open: it goes on to the catalog (this file's stand-in database stops it there).
      gate.setPaymentSettingsStoreForTests(paymentsSwitchStandIn("TEST"));
      db.__paymentsDbTouches = 0;
      const result = await addCatalogItemToCartAction(body);
      assert.notEqual(result.error, PAYMENTS_CLOSED_PUBLIC_MESSAGE);
      assert.ok((db.__paymentsDbTouches ?? 0) > 0);
    });
  } finally {
    logs.restore();
    gate.setPaymentSettingsStoreForTests(null);
  }
});

// ── Wiring, words, migration ─────────────────────────────────────────────────

test("every path that creates an order or calls Stripe asks the switch first", () => {
  const service = read("src/lib/services/CheckoutService.ts");
  for (const name of ["createCheckoutSession", "createGalleryCheckoutSession"]) {
    const body = service.slice(service.indexOf(`export async function ${name}(`));
    const opening = body.slice(body.indexOf("{\n", body.indexOf("): Promise<CheckoutSessionResult>")));
    // Nothing but the old Studio's own refusal comes before the switch; the switch comes first
    // of the two checks, so every closed case gets the same sentence.
    assert.match(
      opening,
      /^\{\n(?:  \/\/[^\n]*\n  if \(!\("cartId" in input\) && legacyDirectCheckoutPaused\(\)\) \{\n    throw new CheckoutHttpError\(404, "Not found"\);\n  \}\n)?  await assertOnlinePaymentsOpen\(\);\n  assertStripeConfigured\(\);\n/,
      name
    );
  }
  // Stripe's session is created in one place, reached only through those two functions.
  assert.equal(service.split("stripe.checkout.sessions.create(").length - 1, 1);
  for (const file of ["src/app/api/checkout/route.ts", "src/app/api/checkout/gallery/route.ts"]) {
    const route = read(file);
    assert.ok(route.indexOf("await assertOnlinePaymentsOpen();") > 0, file);
    assert.ok(route.indexOf("await assertOnlinePaymentsOpen();") < route.indexOf("req.json()"), `${file}: before the body is read`);
    assert.ok(route.indexOf("await assertOnlinePaymentsOpen();") < route.indexOf("assertStripeConfigured();"), `${file}: the switch is asked first`);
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
  assert.equal(gateSource.split("stripeKeyKind(env.STRIPE_SECRET_KEY)").length - 1, 2);
  assert.equal(/stripeKeyKind\((env|process\.env)\.STRIPE_SECRET_KEY\)/g.test(gateSource), true);
  // The admin action checks the admin first, and refuses a position the key cannot serve.
  const action = read("src/app/adm/admin/(panel)/finance/payments/actions.ts");
  const actionBody = action.slice(action.indexOf("export async function saveOnlinePaymentsModeAction"));
  assert.ok(actionBody.indexOf("await requireAdmin()") < actionBody.indexOf("formData.get("));
  assert.match(actionBody, /decidePayments\(\{ mode, keyKind: state\.keyKind, liveSite: state\.liveSite \}\)/);
  // It saves this server's own environment, and nothing lets the form name another.
  assert.match(actionBody, /saveMode\(paymentsEnvironment\(\), mode, admin\.id\)/);
  assert.equal(/formData\.get\("environment"\)/.test(action), false);
});

test("customers are told in both languages, and never why", () => {
  const en = getDictionary("en");
  const vi = getDictionary("vi");
  assert.equal(PAYMENTS_CLOSED_PUBLIC_MESSAGE, en.checkout.refusals.notOpen);
  assert.equal(payRefusalText(503, PAYMENTS_CLOSED_PUBLIC_MESSAGE, "en"), en.checkout.refusals.notOpen);
  assert.equal(payRefusalText(503, PAYMENTS_CLOSED_PUBLIC_MESSAGE, "vi"), vi.checkout.refusals.notOpen);
  assert.equal(en.cartErrors.notOpen, PAYMENTS_CLOSED_PUBLIC_MESSAGE);
  assert.equal(vi.cartErrors.notOpen, vi.checkout.refusals.notOpen);
  assert.equal(en.design.paymentsClosedNote, "Online ordering is not open yet. Send us a request for this design and we will reply by email.");
  assert.equal(/price|giá/i.test(en.design.paymentsClosedNote + vi.design.paymentsClosedNote), false, "no promise about the price: it is on the page");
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
  const design = read("src/app/shop/design/[slug]/page.tsx");
  assert.match(design, /const paymentsOpen = await onlinePaymentsOpen\(\);/);
  assert.ok(
    design.indexOf("buttons.buyNow && buyable && !paymentsOpen ?") < design.indexOf("<DesignPurchasePanel"),
    "the request block is chosen before the purchase panel"
  );
  // While closed the sizes and prices stay on the page, to read (review PS-L6).
  const closedBlock = design.slice(design.indexOf("buttons.buyNow && buyable && !paymentsOpen ?"), design.indexOf("<DesignPurchasePanel"));
  assert.match(closedBlock, /buyable\.sizes\.map\(/);
  assert.match(closedBlock, /\{size\.singleLabel\}[\s\S]{0,80}\{size\.doubleLabel\}/);
  assert.equal(/<button|onClick|addCatalogItemToCartAction/.test(closedBlock), false, "nothing to press but the request link");
  assert.match(closedBlock, /href=\{customRequestHref\}[\s\S]{0,400}\{d\.requestThisDesign\}/);
  const cart = read("src/app/shop/cart/page.tsx");
  assert.match(cart, /\{paymentsOpen \? \(\s*<>\s*<Link\s*href=\{`\$\{CHECKOUT_PATH\}\?cartId=/);
  assert.match(cart, /\{c\.paymentsClosed\}/);
  const checkout = read("src/app/shop/checkout/page.tsx");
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
    "recentSkippedWebhooks(state.environment, 10)",
    "recentChanges(state.environment, 20)",
    "PAYMENTS_ENVIRONMENT_LABELS[state.environment]",
    "{change.fromMode} → {change.toMode} · admin {change.adminId}",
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

test("migration 0018 adds three tables and alters nothing; one row per environment, Off by default", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.equal(migrations[migrations.indexOf("0017_uploaded_designs") + 1], "0018_online_payments_switch");
  assert.deepEqual(fs.readdirSync(path.join(ROOT, "prisma/migrations/0018_online_payments_switch")), ["migration.sql"]);
  const sql = read("prisma/migrations/0018_online_payments_switch/migration.sql").replace(/^\s*--.*$/gm, "");
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((match) => match[1]), ["PaymentSettings", "PaymentSettingsChange", "PaymentWebhookSkip"]);
  assert.equal(/\b(ALTER|DROP|UPDATE|DELETE|INSERT|TRUNCATE)\b/i.test(sql), false);
  assert.match(sql, /"mode" TEXT NOT NULL DEFAULT 'OFF'/);
  assert.match(sql, /CONSTRAINT "PaymentSettings_pkey" PRIMARY KEY \("environment"\)/);
  assert.match(sql, /CHECK \("environment" IN \('production', 'preview', 'development'\)\)/);
  assert.match(sql, /CHECK \("mode" IN \('OFF', 'TEST', 'LIVE'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX "PaymentWebhookSkip_environment_eventId_key" ON "PaymentWebhookSkip"\("environment", "eventId"\)/);
  const schema = read("prisma/schema.prisma");
  const model = (name: string) => schema.slice(schema.indexOf(`model ${name} {`), schema.indexOf("\n}", schema.indexOf(`model ${name} {`)));
  assert.match(model("PaymentSettings"), /environment\s+String\s+@id/);
  assert.match(model("PaymentSettings"), /mode\s+String\s+@default\("OFF"\)/);
  const table = (name: string) => sql.slice(sql.indexOf(`CREATE TABLE "${name}"`), sql.indexOf(");", sql.indexOf(`CREATE TABLE "${name}"`)));
  // Every column the store names by hand exists in both the migration and the schema.
  const columns: Record<string, string[]> = {
    PaymentSettings: ["environment", "mode", "updatedBy", "updatedAt"],
    PaymentSettingsChange: ["id", "environment", "fromMode", "toMode", "adminId", "createdAt"],
    PaymentWebhookSkip: ["id", "environment", "eventId", "eventType", "livemode", "reason", "createdAt"],
  };
  for (const [name, names] of Object.entries(columns)) {
    for (const column of names) {
      assert.ok(table(name).includes(`"${column}"`), `${name}.${column} in the migration`);
      assert.match(model(name), new RegExp(`\\n\\s+${column}\\s`), `${name}.${column} in the schema`);
    }
    assert.equal((table(name).match(/^\s+"\w+" /gm) ?? []).length, names.length, `${name}: no column the test does not know`);
  }
  // The browser test job sets the switch for its own environment, in the new shape.
  assert.match(read(".github/workflows/ci.yml"), /INSERT INTO \\"PaymentSettings\\" \(\\"environment\\", \\"mode\\"\) VALUES \('development', 'TEST'\)/);
});
