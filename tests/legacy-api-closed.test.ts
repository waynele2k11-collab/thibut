/**
 * The old Studio's services while the Studio is paused (security audit of 15 Dec 2026,
 * finding SEC-H2): every route handler of the site is classified, closed services answer 404
 * and do nothing, services the Admin Studio still needs ask for the admin session first, and
 * the proxy refuses the closed addresses however they are spelled.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as nodeModule from "node:module";
import { NextRequest } from "next/server";
import {
  LEGACY_ADMIN_ONLY_API_PATHS,
  LEGACY_CLOSED_API_PATHS,
  isLegacyClosedApiPath,
  normaliseApiPath,
} from "../src/lib/security/legacy-api-paths";
import {
  legacyActionAllowed,
  legacyApiAdminOnly,
  legacyApiClosed,
  setLegacyAdminCheckForTests,
  setLegacyApiGateForTests,
} from "../src/lib/security/legacy-api";
import {
  setDistributedRateLimitStoreForTests,
  type DistributedRateLimitStore,
} from "../src/lib/security/rate-limit";
import { config as proxyConfig, proxy } from "../src/proxy";
import { paymentsSwitchStandIn } from "./helpers/payments-switch";

/**
 * The database, replaced for this file by an object that counts every touch and then throws.
 * A refused request must leave the count at zero. (Registered before any route is loaded;
 * the routes are loaded with import() further down.)
 */
const db = globalThis as unknown as { __legacyDbTouches?: number };
db.__legacyDbTouches = 0;
// Node has this function at run time; the installed type declarations do not list it yet.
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
            `const touch = () => { globalThis.__legacyDbTouches += 1; throw new Error("the database must not be reached"); };
             export default new Proxy({}, { get: (_t, key) => (key === "then" ? undefined : touch()) });`
          ),
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const ROOT = process.cwd();
const APP = path.join(ROOT, "src", "app");
const ORIGIN = "https://thibut.com";
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function collect(dir: string, name: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full, name, out);
    else if (entry.name === name) out.push(full);
  }
  return out;
}

/** "src/app/adm/admin/(panel)/studio/glyphs/route.ts" -> "/adm/admin/studio/glyphs" */
function addressOf(file: string): string {
  const parts = path
    .relative(APP, path.dirname(file))
    .split(path.sep)
    .filter((part) => !(part.startsWith("(") && part.endsWith(")")));
  return `/${parts.join("/")}`;
}

type RouteClass =
  | { kind: "ADMIN" }
  /** The artist studio (stage A2): starts with the studio's own session check, never the admin's. */
  | { kind: "ARTIST" }
  | { kind: "ADMIN_LEGACY" }
  | { kind: "CLOSED" }
  | { kind: "WEBHOOK"; proof: RegExp }
  | { kind: "PUBLIC"; reason: string; accepts: string };

const ADMIN: RouteClass = { kind: "ADMIN" };

/**
 * Every route handler of the site, in exactly one class. A new route.ts fails this test until
 * it is added here, which is the moment to decide who may call it.
 */
const ROUTES: Record<string, RouteClass> = {
  "/adm/admin/keepsake-editor/fonts/[id]": ADMIN,
  "/adm/admin/studio/glyphs": ADMIN,
  "/api/admin/artists/[id]/picture": ADMIN,
  "/api/admin/artists/applications/[id]/images/[imageId]": ADMIN,
  // A picture an artist proposed and that still waits: read by the administrator only.
  "/api/admin/artists/profile-changes/[id]/picture": ADMIN,
  // Private artwork and hand-made proof files of an artist's work submission (Wave 1): admin only.
  "/api/admin/artists/works/[id]/file": ADMIN,
  "/api/admin/calligraphy/benchmark": ADMIN,
  "/api/admin/catalog-images/[id]/original": ADMIN,
  "/api/admin/catalog-images/[id]/original/complete": ADMIN,
  "/api/admin/catalog/designs/[id]/proof": ADMIN,
  "/api/admin/catalog/designs/upload": ADMIN,
  "/api/admin/custom-orders/[id]/concepts/[conceptId]": ADMIN,
  "/api/admin/custom-orders/[id]/files/[fileId]": ADMIN,
  "/api/admin/custom-orders/[id]/proofs": ADMIN,
  "/api/admin/custom-orders/[id]/shown-link": ADMIN,
  "/api/admin/design-help/backgrounds": ADMIN,
  "/api/admin/design-help/images/[imageId]": ADMIN,
  "/api/admin/design-help/upscale": ADMIN,
  "/api/admin/design-templates/[designId]/files/[assetId]": ADMIN,
  "/api/admin/design-templates/[designId]/layers": ADMIN,
  "/api/admin/design-templates/[designId]/project": ADMIN,
  "/api/admin/fonts": ADMIN,
  "/api/admin/fonts/download": ADMIN,
  "/api/admin/fonts/toggle": ADMIN,
  "/api/admin/gallery/[id]": ADMIN,
  "/api/admin/gallery/create": ADMIN,
  "/api/admin/studio/samples": ADMIN,
  // Admin, or the fulfilment job with its own signed request.
  "/api/print-master": ADMIN,

  // The artist studio: a signed-in artist proposes a picture for their OWN profile,
  // or uploads/views private files of their OWN submitted works (Wave 1).
  "/api/studio/profile/picture": { kind: "ARTIST" },
  "/api/studio/works/upload": { kind: "ARTIST" },
  "/api/studio/works/[id]/file": { kind: "ARTIST" },

  // Old Studio services the Admin Studio and the admin gallery form still call.
  "/api/personalization/analyze": { kind: "ADMIN_LEGACY" },
  "/api/backgrounds/generate": { kind: "ADMIN_LEGACY" },
  "/api/uploads/background": { kind: "ADMIN_LEGACY" },

  // Old Studio services nothing calls any more.
  "/api/personalization/detect-language": { kind: "CLOSED" },
  "/api/personalization/generate": { kind: "CLOSED" },
  "/api/checkout/gallery": { kind: "CLOSED" },

  "/api/webhooks/stripe": { kind: "WEBHOOK", proof: /constructEvent\(/ },
  "/api/webhooks/fulfillment": { kind: "WEBHOOK", proof: /verifyFulfillmentWebhookSignature\(/ },
  "/api/inngest": { kind: "WEBHOOK", proof: /\bserve\(/ },

  "/api/checkout": {
    kind: "PUBLIC",
    reason: "The shop's cart checkout; acts only on the cart of the caller's own guest cookie.",
    accepts: "POST JSON { cartId, shippingCountry? } only. The old Studio's { sessionId | personalizationVersionId, … } form is refused (404) while the Studio is paused.",
  },
  "/api/csp-report": {
    kind: "PUBLIC",
    reason: "Browsers report blocked content here; capped and summarised.",
    accepts: "POST of a browser's CSP report, 16 KB at most; nothing is stored.",
  },
  "/api/custom-requests/uploads": {
    kind: "PUBLIC",
    reason: "Photos for the request form; same-origin with a server-issued ticket.",
    accepts: "POST multipart form with one image and the upload ticket; 4 MB a file, 16 files a session.",
  },
  "/api/download": { kind: "PUBLIC", reason: "Needs a signed download token.", accepts: "GET ?token=<signed download token>." },
  "/api/fonts/[id]": {
    kind: "PUBLIC",
    reason: "Fonts enabled for web embedding, for pages that draw calligraphy.",
    accepts: "GET by font id; read only.",
  },
  "/api/fonts/active": { kind: "PUBLIC", reason: "The list of those fonts, for the same pages.", accepts: "GET, no input; read only." },
  "/artist-picture/[id]": {
    kind: "PUBLIC",
    reason: "The profile picture or seal of an artist the shop shows (a hidden artist's only to an administrator).",
    accepts: "GET <picture id>; read only.",
  },
  "/catalog-image/[file]": {
    kind: "PUBLIC",
    reason: "Published catalog pictures at fixed widths.",
    accepts: "GET <image id>-<fixed width>.<type>; read only.",
  },
  "/custom/deposit-return": {
    kind: "PUBLIC",
    reason: "Tokenless Stripe Checkout return redirect; opens and clears a sealed HttpOnly cookie (W4A-C1).",
    accepts: "GET ?result=deposit-paid|change-paid|cancelled; zero DB access, redirects 303 to private page or /custom.",
  },
  "/r/[token]/files/[proofId]": {
    kind: "PUBLIC",
    reason: "Proof pictures for the holder of the private order link.",
    accepts: "GET with the private link's token in the address; read only.",
  },
};

const routeFiles = collect(APP, "route.ts");
const HANDLER = /export (?:async )?function (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*\([^)]*\)[^{]*\{/g;

/** The source of each exported handler, from its opening brace to the next handler. */
function handlersOf(source: string): { method: string; body: string }[] {
  const starts = [...source.matchAll(HANDLER)];
  return starts.map((match, index) => ({
    method: match[1],
    body: source.slice((match.index ?? 0) + match[0].length, starts[index + 1]?.index ?? source.length),
  }));
}

test("every route handler is classified once: admin, artist, admin-only legacy, closed, webhook, or public with a reason", () => {
  const found = routeFiles.map(addressOf).sort();
  assert.deepEqual(found, Object.keys(ROUTES).sort(), "a route.ts was added or removed: classify it in ROUTES");
  assert.equal(new Set(found).size, found.length);

  const classed = (kind: RouteClass["kind"]) =>
    Object.entries(ROUTES).filter(([, value]) => value.kind === kind).map(([address]) => address).sort();
  // The two legacy classes are exactly the two lists the guards and the proxy read.
  assert.deepEqual(classed("CLOSED"), [...LEGACY_CLOSED_API_PATHS].sort());
  assert.deepEqual(classed("ADMIN_LEGACY"), [...LEGACY_ADMIN_ONLY_API_PATHS].sort());
  assert.equal(LEGACY_CLOSED_API_PATHS.some((p) => (LEGACY_ADMIN_ONLY_API_PATHS as readonly string[]).includes(p)), false);

  for (const file of routeFiles) {
    const address = addressOf(file);
    const rule = ROUTES[address];
    const source = fs.readFileSync(file, "utf8");
    const handlers = handlersOf(source);
    if (rule.kind === "ADMIN") {
      assert.match(source, /\b(assertAdminApi|requireAdmin)\(/, `${address} must check the admin session`);
      // Everything under /api/admin and the admin area is admin; nothing else claims to be
      // except the print-master route.
      assert.ok(
        address.startsWith("/api/admin/") || address.startsWith("/adm/admin/") || address === "/api/print-master",
        address
      );
      assert.equal(/\b(assertArtistApi|requireArtist|getArtistIdentity)\(/.test(source), false, `${address} must not accept a studio session`);
    } else if (rule.kind === "ARTIST") {
      // The studio's own check is the first thing every handler does, before the request is
      // read; the admin's check is not used, and the address is under /api/studio/.
      assert.ok(address.startsWith("/api/studio/"), address);
      assert.ok(handlers.length > 0, address);
      assert.equal(/\b(assertAdminApi|requireAdmin)\(/.test(source), false, `${address} must not use the admin check`);
      for (const handler of handlers) {
        const guardAt = handler.body.search(/await assertArtistApi\(\)/);
        assert.ok(guardAt >= 0, `${address} ${handler.method} must check the studio session`);
        const firstRead = handler.body.search(/\brequest\.|\bcontext\.|readFormDataCapped\(|\bprisma\./);
        assert.ok(firstRead === -1 || guardAt < firstRead, `${address} ${handler.method}: the studio check comes before the request is read`);
        // Whose data it is comes from the session: no artistId/creatorId from the request,
        // non-parameterized routes never read params/id, and every handler scopes access strictly to artist.creatorId.
        assert.equal(/\.get\("(artistId|creatorId)"\)/.test(handler.body), false, `${address} must not take an artist id from the request`);
        if (!address.includes("[")) {
          assert.equal(/params|\.get\("id"\)/.test(handler.body), false, `${address} must not take an id from the address or form`);
        }
        assert.match(handler.body, /artist\.creatorId/, `${address} must scope access to artist.creatorId`);
      }
    } else if (rule.kind === "ADMIN_LEGACY") {
      assert.ok(handlers.length > 0, address);
      for (const handler of handlers) {
        assert.match(
          handler.body,
          new RegExp(
            `^\\s*(?://[^\\n]*\\n\\s*)*const refused = await legacyApiAdminOnly\\("${address}", \\w+\\);\\s*if \\(refused\\) return refused;`
          ),
          `${address} ${handler.method}: the admin check must be the handler's first statement`
        );
      }
    } else if (rule.kind === "CLOSED") {
      assert.ok(handlers.length > 0, address);
      for (const handler of handlers) {
        assert.match(
          handler.body,
          new RegExp(
            `^\\s*(?://[^\\n]*\\n\\s*)*const closed = legacyApiClosed\\("${address}"\\);\\s*if \\(closed\\) return closed;`
          ),
          `${address} ${handler.method}: the closure must be the handler's first statement`
        );
      }
    } else if (rule.kind === "WEBHOOK") {
      assert.match(source, rule.proof, `${address} must verify its sender`);
    } else {
      assert.ok(rule.reason.length > 20, `${address} needs a reason to be public`);
      // The reason must also say what the route accepts: method and request shape.
      assert.match(rule.accepts, /^(GET|POST)\b.{15,}/, `${address} must name the request it accepts`);
      assert.equal(address.startsWith("/api/admin/") || address.startsWith("/adm/"), false, address);
    }
  }
  // Nothing outside the two legacy lists is under the old Studio's addresses.
  for (const address of found) {
    if (/^\/api\/(personalization|backgrounds|uploads)\//.test(address) || address === "/api/checkout/gallery") {
      assert.ok(["CLOSED", "ADMIN_LEGACY"].includes(ROUTES[address].kind), address);
    }
  }
});

// ── Running the real handlers ────────────────────────────────────────────────

interface Watch {
  rateLimitCalls: number;
  fetchCalls: number;
  logCalls: number;
  restore: () => void;
}

/** Counts every way a handler could do work: the rate limiter, the network, the log. */
function watch(): Watch {
  const state: Watch = { rateLimitCalls: 0, fetchCalls: 0, logCalls: 0, restore: () => undefined };
  const store: DistributedRateLimitStore = {
    consume: async () => {
      state.rateLimitCalls += 1;
      throw new Error("the rate limiter must not be reached");
    },
  };
  setDistributedRateLimitStoreForTests(store);
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    state.fetchCalls += 1;
    throw new Error("no outside call is allowed");
  }) as typeof fetch;
  const names = ["log", "info", "warn", "error", "debug"] as const;
  const real = names.map((name) => console[name]);
  for (const name of names) {
    console[name] = () => {
      state.logCalls += 1;
    };
  }
  state.restore = () => {
    setDistributedRateLimitStoreForTests(null);
    globalThis.fetch = realFetch;
    names.forEach((name, index) => {
      console[name] = real[index];
    });
  };
  return state;
}

function post(address: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`${ORIGIN}${address}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, host: "thibut.com", ...headers },
    body: JSON.stringify({ text: "Khai Trương Tấn Phát", sessionId: "x", galleryItemId: "x" }),
  });
}

async function assertSilent404(response: Response, request: Request, seen: Watch, label: string) {
  assert.equal(response.status, 404, label);
  assert.equal(await response.text(), '{"error":"Not found"}', label);
  assert.equal(response.headers.get("cache-control"), "no-store", label);
  assert.equal(response.headers.get("set-cookie"), null, `${label}: no guest cookie is handed out`);
  assert.equal(request.bodyUsed, false, `${label}: the body is not read`);
  assert.equal(db.__legacyDbTouches, 0, `${label}: the database is not reached`);
  assert.equal(seen.rateLimitCalls, 0, `${label}: the rate limiter is not reached`);
  assert.equal(seen.fetchCalls, 0, `${label}: nothing is sent out`);
  assert.equal(seen.logCalls, 0, `${label}: nothing is logged`);
}

type Handler = (request: NextRequest) => Promise<Response>;
type RouteModule = Record<string, Handler | undefined>;
const load = async (address: string) => (await import(`../src/app${address}/route`)) as RouteModule;

/**
 * Two of the admin-only routes load the image library (sharp), which is installed for the
 * founder's Mac and for GitHub's Linux, but not for every machine. Where it is missing, those
 * two are reported as not run; on GitHub (CI) a missing library is a failure, never a skip.
 */
const NEEDS_IMAGE_LIBRARY: readonly string[] = ["/api/backgrounds/generate", "/api/uploads/background"];
async function imageLibraryLoads(): Promise<boolean> {
  try {
    await import("sharp");
    return true;
  } catch (error: unknown) {
    if (process.env.CI) throw error;
    return false;
  }
}

test("closed services: the real handlers answer 404 and do nothing, signed-in admin or not", async () => {
  setLegacyApiGateForTests("enforce");
  // Even an admin gets the same answer: closed means closed.
  setLegacyAdminCheckForTests(async () => true);
  const seen = watch();
  try {
    for (const address of LEGACY_CLOSED_API_PATHS) {
      const route = await load(address);
      assert.equal(typeof route.POST, "function", address);
      for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"] as const) {
        const handler = route[method];
        if (!handler) continue;
        const request = post(address);
        await assertSilent404(await handler(request), request, seen, `${method} ${address}`);
      }
    }
  } finally {
    seen.restore();
    setLegacyAdminCheckForTests(null);
  }
});

test("admin-only legacy services: a visitor gets 404 and nothing happens; the check runs before anything else", async (t) => {
  setLegacyApiGateForTests("enforce");
  // Loaded before the watch starts: loading a module is not the handler doing work.
  const routes = new Map<string, RouteModule>();
  const hasImageLibrary = await imageLibraryLoads();
  for (const address of LEGACY_ADMIN_ONLY_API_PATHS) {
    if (!hasImageLibrary && NEEDS_IMAGE_LIBRARY.includes(address)) {
      t.diagnostic(`NOT RUN on this machine (image library missing): ${address}`);
      continue;
    }
    routes.set(address, await load(address));
  }
  assert.ok(routes.has("/api/personalization/analyze"), "at least the analyze route runs everywhere");
  const seen = watch();
  try {
    for (const [address, route] of routes) {
      for (const method of ["GET", "POST"] as const) {
        const handler = route[method];
        if (!handler) continue;
        const make = () =>
          method === "POST" ? post(address) : new NextRequest(`${ORIGIN}${address}?assetId=abc`, { headers: { host: "thibut.com" } });

        // 1. Not an admin.
        let checks = 0;
        setLegacyAdminCheckForTests(async () => {
          checks += 1;
          return false;
        });
        let request = make();
        await assertSilent404(await handler(request), request, seen, `${method} ${address} as a visitor`);
        assert.equal(checks, 1, `${method} ${address}: the admin session was asked for`);

        // 2. The check itself fails (database down, cookie unreadable): still closed.
        setLegacyAdminCheckForTests(async () => {
          throw new Error("database is down");
        });
        request = make();
        await assertSilent404(await handler(request), request, seen, `${method} ${address} when the check fails`);

        // 3. The real check, as this test process has it (no admin cookie): closed.
        setLegacyAdminCheckForTests(null);
        request = make();
        await assertSilent404(await handler(request), request, seen, `${method} ${address} with the real check`);

        // 4. An admin, but the request was sent from another site: refused before the check.
        if (method === "POST") {
          checks = 0;
          setLegacyAdminCheckForTests(async () => {
            checks += 1;
            return true;
          });
          for (const headers of [{ origin: "https://evil.example" }, { origin: "" }]) {
            request = post(address, headers);
            if (!headers.origin) request.headers.delete("origin");
            await assertSilent404(await handler(request), request, seen, `${method} ${address} from another site`);
          }
          assert.equal(checks, 0);
        }
      }
    }
  } finally {
    seen.restore();
    setLegacyAdminCheckForTests(null);
  }
});

test("admin-only legacy services: a signed-in admin is let through to the handler", async () => {
  setLegacyApiGateForTests("enforce");
  let checks = 0;
  setLegacyAdminCheckForTests(async () => {
    checks += 1;
    return true;
  });
  try {
    for (const address of LEGACY_ADMIN_ONLY_API_PATHS) {
      assert.equal(await legacyApiAdminOnly(address, post(address)), null, address);
    }
    assert.equal(checks, LEGACY_ADMIN_ONLY_API_PATHS.length);
    assert.equal(await legacyActionAllowed(), true);
    // A read needs no Origin header (a picture in an <img> has none), only the session.
    assert.equal(
      await legacyApiAdminOnly("/api/uploads/background", new NextRequest(`${ORIGIN}/api/uploads/background?assetId=a`)),
      null
    );
  } finally {
    setLegacyAdminCheckForTests(null);
  }
});

test("the guards read the lists: closed stays closed for an admin, and the answer is a new 404 each time", async () => {
  setLegacyApiGateForTests("enforce");
  for (const address of LEGACY_CLOSED_API_PATHS) {
    const first = legacyApiClosed(address);
    const second = legacyApiClosed(address);
    assert.ok(first && second && first !== second, address);
    assert.equal(first.status, 404);
    assert.equal(await first.text(), '{"error":"Not found"}');
  }
});

test("the old Studio's server actions refuse a visitor before doing anything", async () => {
  setLegacyApiGateForTests("enforce");
  const { ensureStudioSessionAction, saveCompositionToSession } = await import("../src/app/actions/composition");
  const seen = watch();
  try {
    for (const check of [async () => false, null]) {
      setLegacyAdminCheckForTests(check);
      assert.deepEqual(await ensureStudioSessionAction({ inputText: "Tâm", culturalStyle: "VIETNAMESE" }), {
        ok: false,
        sessionId: "",
        locked: false,
        error: "Not available",
      });
      // Refused before its input is even validated: a visitor learns nothing from the error.
      await assert.rejects(() => saveCompositionToSession("not-a-session", {} as never), /^Error: Not available$/);
    }
    assert.equal(db.__legacyDbTouches, 0);
    assert.equal(seen.rateLimitCalls, 0);
    assert.equal(seen.fetchCalls, 0);
    assert.equal(seen.logCalls, 0);
  } finally {
    seen.restore();
    setLegacyAdminCheckForTests(null);
  }
  const source = read("src/app/actions/composition.ts");
  const starts = [...source.matchAll(/^export async function (\w+)[\s\S]*?\): Promise<[^>]+> \{\n/gm)];
  assert.deepEqual(starts.map((match) => match[1]), ["ensureStudioSessionAction", "saveCompositionToSession"]);
  for (const match of starts) {
    const body = source.slice((match.index ?? 0) + match[0].length);
    assert.match(body, /^\s*(?:\/\/[^\n]*\n\s*)*if \(!\(await legacyActionAllowed\(\)\)\) \{/, match[1]);
  }
});

// ── The old Studio's purchase and add-to-cart (security review HF-M1, HF-M2) ───

const FAKE_TEST_KEY = ["sk", "test", "legacySuiteNotARealKey0000"].join("_");
const SOME_ID = "11111111-1111-4111-8111-111111111111";

test("/api/checkout accepts the cart form only: the old Studio's direct purchase gets the closed answer and nothing happens", async () => {
  setLegacyApiGateForTests("enforce");
  // An admin is refused too: this form is closed, not admin only.
  setLegacyAdminCheckForTests(async () => true);
  const savedKey = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = FAKE_TEST_KEY;
  // On this branch the online payments switch is asked too. It is put on Test with a test
  // key, the most open state there is: the old direct purchase is refused all the same
  // (security review PS-M2).
  const paymentsGate = await import("../src/lib/payments/gate");
  paymentsGate.setPaymentSettingsStoreForTests(paymentsSwitchStandIn("TEST"));
  const { POST } = (await import("../src/app/api/checkout/route")) as { POST: (request: Request) => Promise<Response> };
  const service = await import("../src/lib/services/CheckoutService");
  const seen = watch();
  const send = (body: unknown) =>
    new Request(`${ORIGIN}/api/checkout`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  try {
    const directForms = [
      { sessionId: SOME_ID, isDigital: true, placement: "front", quantity: 1 },
      { sessionId: SOME_ID, catalogVariantId: SOME_ID, placement: "front", quantity: 1 },
      { personalizationVersionId: SOME_ID, isDigital: true, placement: "front", quantity: 1 },
    ];
    let refusedForms = 0;
    for (const body of directForms) {
      // Only a body the route would otherwise have taken proves anything: skip a shape the
      // schema itself rejects (that one is a 400, as before).
      if (!service.CheckoutRequestSchema.safeParse(body).success) continue;
      refusedForms += 1;
      db.__legacyDbTouches = 0;
      const response = await POST(send(body));
      assert.equal(response.status, 404, JSON.stringify(body));
      assert.equal(await response.text(), '{"error":"Not found"}');
      assert.equal(response.headers.get("set-cookie"), null);
      assert.equal(db.__legacyDbTouches, 0, "nothing is looked up");
      assert.equal(seen.rateLimitCalls, 0);
      assert.equal(seen.fetchCalls, 0);
      assert.equal(seen.logCalls, 0);
      // The function behind the route refuses on its own as well, before anything else.
      await assert.rejects(
        service.createCheckoutSession(body as never, { userId: null, anonId: null } as never),
        (error: unknown) => error instanceof service.CheckoutHttpError && error.status === 404 && error.message === "Not found"
      );
      assert.equal(db.__legacyDbTouches, 0);
    }
    assert.ok(refusedForms >= 1, "at least one direct form was a valid request and was refused");

    // The cart form is not refused by this rule: it goes on (and stops at this file's stand-in
    // database, which is how we know it went on).
    db.__legacyDbTouches = 0;
    const cart = await POST(send({ cartId: SOME_ID }));
    assert.notEqual(cart.status, 404);
    assert.ok((db.__legacyDbTouches ?? 0) > 0 || seen.rateLimitCalls > 0, "the cart form reached the checkout code");
    // A body that is neither form is a plain 400, as before.
    assert.equal((await POST(send({ nonsense: true }))).status, 400);
  } finally {
    db.__legacyDbTouches = 0;
    seen.restore();
    setLegacyAdminCheckForTests(null);
    paymentsGate.setPaymentSettingsStoreForTests(null);
    if (savedKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = savedKey;
  }
  const route = read("src/app/api/checkout/route.ts");
  assert.ok(route.indexOf("legacyDirectCheckoutClosed()") < route.indexOf("resolveCallerIdentity()"), "before the caller is looked up");
  const serviceSource = read("src/lib/services/CheckoutService.ts");
  const body = serviceSource.slice(serviceSource.indexOf("export async function createCheckoutSession("));
  assert.match(
    body.slice(body.indexOf("): Promise<CheckoutSessionResult> {\n")),
    /^\): Promise<CheckoutSessionResult> \{\n(?:\s*\/\/[^\n]*\n)*\s*if \(!\("cartId" in input\) && legacyDirectCheckoutPaused\(\)\) \{/
  );
});

test("the old Studio's add-to-cart refuses a visitor before doing anything", async () => {
  setLegacyApiGateForTests("enforce");
  const { addToCartAction } = await import("../src/app/actions/cart");
  const seen = watch();
  try {
    for (const check of [async () => false, null]) {
      setLegacyAdminCheckForTests(check);
      db.__legacyDbTouches = 0;
      assert.deepEqual(await addToCartAction({ variantId: SOME_ID, sessionId: SOME_ID, quantity: 1 }), {
        success: false,
        error: "Not available",
      });
      // The same answer for a body it would have rejected: nothing is learned from the error.
      assert.deepEqual(await addToCartAction(null), { success: false, error: "Not available" });
      assert.equal(db.__legacyDbTouches, 0);
    }
    assert.equal(seen.rateLimitCalls, 0);
    assert.equal(seen.fetchCalls, 0);
    assert.equal(seen.logCalls, 0);
  } finally {
    seen.restore();
    setLegacyAdminCheckForTests(null);
  }
});

// ── Every server action, classified ──────────────────────────────────────────

type ActionClass =
  /** Starts by asking for the admin session. */
  | "ADMIN"
  /** Old Studio: starts with the legacy gate (admin session, while the Studio is paused). */
  | "ADMIN_LEGACY"
  /** The artist studio (stage A2): starts with requireArtist(), the studio's own session check. */
  | "ARTIST"
  /** Needs a signed-in customer, and there are no customer accounts: nobody can call it. */
  | "NOBODY"
  | { public: string };

const SHOP_CART = { public: "The shop's own cart: acts only on the cart of the caller's guest cookie." };
const PRIVATE_LINK = { public: "Acts on one request, for the holder of its private link." };
const SIGN_IN = { public: "Admin sign-in itself: password and code checks with a database lockout." };
const STUDIO_SIGN_IN = {
  public:
    "Studio sign-in itself: anyone may ask for a code or try one. Same answer for every address, per-address and per-email caps counted in the database, five wrong tries a code.",
};

/**
 * Every exported function of every "use server" file. A visitor can call any of them by its
 * action id, whether or not a page shows a button for it, so a new action fails this test
 * until someone decides who may call it.
 */
const ACTIONS: Record<string, ActionClass> = {
  "src/app/actions/cart.ts#addCatalogItemToCartAction": SHOP_CART,
  "src/app/actions/cart.ts#addToCartAction": "ADMIN_LEGACY",
  "src/app/actions/cart.ts#getCartCountAction": SHOP_CART,
  "src/app/actions/cart.ts#removeFromCartAction": SHOP_CART,
  "src/app/actions/cart.ts#removeFromCartFormAction": SHOP_CART,
  "src/app/actions/cart.ts#updateCartItemQuantityAction": SHOP_CART,
  "src/app/actions/cart.ts#updateCartItemQuantityFormAction": SHOP_CART,
  "src/app/actions/category-admin.ts#createSubcategoryFormAction": "ADMIN",
  "src/app/actions/category-admin.ts#updateSubcategoryFormAction": "ADMIN",
  "src/app/actions/category-admin.ts#changeSubcategoryAddressFormAction": "ADMIN",
  "src/app/actions/category-admin.ts#moveSubcategoryPositionFormAction": "ADMIN",
  "src/app/actions/category-admin.ts#reviewMoveCategoryDesignsFormAction": "ADMIN",
  "src/app/actions/category-admin.ts#moveCategoryDesignsFormAction": "ADMIN",
  "src/app/actions/category-admin.ts#deleteSubcategoryFormAction": "ADMIN",
  "src/app/actions/category-admin.ts#updateDivisionFormAction": "ADMIN",
  "src/app/actions/category-admin.ts#moveDivisionPositionFormAction": "ADMIN",
  "src/app/actions/composition.ts#ensureStudioSessionAction": "ADMIN_LEGACY",
  "src/app/actions/composition.ts#saveCompositionToSession": "ADMIN_LEGACY",
  "src/app/actions/creator-studio.ts#onboardCreatorProfileAction": "NOBODY",
  "src/app/actions/creator-studio.ts#createCreatorDesignListingAction": "NOBODY",
  "src/app/actions/creator-studio.ts#updateDesignPolicyAction": "NOBODY",
  "src/app/actions/creator-studio.ts#connectCreatorStripeAction": "NOBODY",
  "src/app/actions/fonts.ts#toggleFontStatus": "ADMIN",
  "src/app/actions/gallery.ts#createGalleryItem": "ADMIN",
  "src/app/actions/gallery.ts#getGalleryItemById": "ADMIN",
  "src/app/actions/indexnow.ts#pingIndexNow": "ADMIN",
  "src/app/actions/keepsake-admin.ts#updateProductSettingsFormAction": "ADMIN",
  "src/app/actions/keepsake-admin.ts#updateVariantFormAction": "ADMIN",
  "src/app/actions/keepsake-admin.ts#saveCatalogDesignFormAction": "ADMIN",
  "src/app/actions/keepsake-admin.ts#updateOrderFulfillmentFormAction": "ADMIN",
  "src/app/actions/uploaded-design.ts#completeUploadedDesignAction": "ADMIN",
  "src/app/actions/uploaded-design.ts#recheckUploadedDesignSizesFormAction": "ADMIN",
  "src/app/actions/uploaded-design.ts#saveUploadedDesignSizesFormAction": "ADMIN",
  "src/app/actions/uploaded-design.ts#setUploadedDesignPublishedFormAction": "ADMIN",
  // The one case in which an AI service writes text: a draft of the founder's own catalog
  // title and description, for the admin alone (src/lib/design-help/translate.ts).
  "src/app/adm/admin/(panel)/artists/actions.ts#createArtistFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/applications/actions.ts#approveApplicationFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/applications/actions.ts#declineApplicationFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/applications/actions.ts#markApplicationSpamFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/applications/actions.ts#deleteApplicationImagesFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/applications/actions.ts#finishApprovalFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/applications/actions.ts#setApplicationsOpenFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/styles/actions.ts#createArtListValueFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/styles/actions.ts#updateArtListValueFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/styles/actions.ts#setArtListValueHiddenFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/styles/actions.ts#moveArtListValueFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/styles/actions.ts#deleteArtListValueFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/actions.ts#updateArtistFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/actions.ts#setArtistVisibleFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/actions.ts#assignDesignArtistAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/actions.ts#assignDesignArtistFormAction": "ADMIN",
  // The artist studio's switches and the "Profile changes" queue (stage A2).
  "src/app/adm/admin/(panel)/artists/studio-actions.ts#inviteArtistToStudioFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/studio-actions.ts#clearStudioSignInLockFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/studio-actions.ts#suspendStudioAccessFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/studio-actions.ts#approveProfileChangeFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/studio-actions.ts#declineProfileChangeFormAction": "ADMIN",
  // Artist work moderation queue (Wave 1 / Stage B): admin only.
  "src/app/adm/admin/(panel)/artists/works/actions.ts#approveWorkSubmissionFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/works/actions.ts#requestWorkChangesFormAction": "ADMIN",
  "src/app/adm/admin/(panel)/artists/works/actions.ts#declineWorkSubmissionFormAction": "ADMIN",
  // The artist studio itself: sign-in is public by nature, everything else is the artist's own.
  "src/app/studio/actions.ts#requestStudioCodeAction": STUDIO_SIGN_IN,
  "src/app/studio/actions.ts#verifyStudioCodeAction": STUDIO_SIGN_IN,
  "src/app/studio/actions.ts#signOutStudioAction": { public: "Ends the caller's own studio session, if there is one; does nothing without one." },
  "src/app/studio/actions.ts#signOutEverywhereStudioAction": "ARTIST",
  "src/app/studio/actions.ts#submitProfileChangeAction": "ARTIST",
  "src/app/studio/actions.ts#withdrawProfileChangeAction": "ARTIST",
  "src/app/studio/actions.ts#acceptAgreementAction": "ARTIST",
  "src/app/studio/works/actions.ts#createWorkDraftAction": "ARTIST",
  "src/app/studio/works/actions.ts#updateWorkDraftAction": "ARTIST",
  "src/app/studio/works/actions.ts#submitWorkAction": "ARTIST",
  "src/app/studio/works/actions.ts#withdrawWorkAction": "ARTIST",
  "src/app/adm/admin/(panel)/catalog/translate-actions.ts#translateCatalogTextAction": "ADMIN",
  // The same draft for an artist's bio, on the admin's artist form (19 Dec 2026).
  "src/app/adm/admin/(panel)/artists/translate-bio-actions.ts#translateArtistBioAction": "ADMIN",
  "src/app/adm/admin/(panel)/background-presets/actions.ts#createPreset": "ADMIN",
  "src/app/adm/admin/(panel)/background-presets/actions.ts#updatePreset": "ADMIN",
  "src/app/adm/admin/(panel)/background-presets/actions.ts#togglePresetStatus": "ADMIN",
  "src/app/adm/admin/(panel)/background-presets/actions.ts#deletePreset": "ADMIN",
  "src/app/adm/admin/(panel)/catalog/templates/actions.ts#saveTemplateAction": "ADMIN",
  "src/app/adm/admin/(panel)/catalog/templates/actions.ts#activateTemplateAction": "ADMIN",
  "src/app/adm/admin/(panel)/catalog/templates/actions.ts#deactivateTemplateAction": "ADMIN",
  "src/app/adm/admin/(panel)/catalog/templates/actions.ts#removeTemplateLayerAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#saveQuoteAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#sendQuoteAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#withdrawQuoteAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#sendDesignAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#releaseHeldAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#grantPhotoSwapAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#discardProofAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#newLinkAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#updateBriefAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#saveNotesAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#moveRequestAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#deleteRequestFilesAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#closeExpiredAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#deleteExpiredFilesAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#saveSettingsAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#discardConceptAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#saveDesignHelpSettingsAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#saveImageServiceAction": "ADMIN",
  "src/app/adm/admin/(panel)/custom-orders/actions.ts#saveUpscaleSettingsAction": "ADMIN",
  "src/app/adm/admin/(panel)/finance/payments/actions.ts#saveOnlinePaymentsModeAction": "ADMIN",
  "src/app/adm/admin/(panel)/orders/fulfillment/actions.ts#saveMakerAction": "ADMIN",
  "src/app/adm/admin/(panel)/orders/fulfillment/actions.ts#dispatchProductionJobAction": "ADMIN",
  "src/app/adm/admin/(panel)/orders/fulfillment/actions.ts#recordJobQcAction": "ADMIN",
  "src/app/adm/admin/(panel)/orders/fulfillment/actions.ts#updateJobTrackingAction": "ADMIN",
  "src/app/adm/admin/(sign-in)/login/actions.ts#signInWithPasswordAction": SIGN_IN,
  "src/app/adm/admin/(sign-in)/login/actions.ts#verifySignInCodeAction": SIGN_IN,
  "src/app/adm/admin/(sign-in)/login/actions.ts#signOutAction": { public: "Ends the caller's own admin session, if there is one." },
  "src/app/adm/admin/(sign-in)/login/actions.ts#signOutEverywhereAction": { public: "Ends the caller's own admin sessions; does nothing without one." },
  "src/app/artists/apply/actions.ts#submitArtistApplicationAction": {
    public:
      "The artist application form: anyone may apply. Honeypot, rate limits, own-session upload tickets and recorded consent; it stores an application only (no artist, no sign-in, nothing public).",
  },
  "src/app/custom/request/actions.ts#submitCustomRequestAction": {
    public: "The Custom request form: stores a request, with flood limits and an upload ticket.",
  },
  "src/app/shop/design/[slug]/personalize/actions.ts#submitPersonalizedAction": {
    public: "The Personalized form: stores a request for a design's active template, with the same limits.",
  },
  "src/app/r/[token]/actions.ts#acceptQuoteAction": PRIVATE_LINK,
  "src/app/r/[token]/actions.ts#approveDesignAction": PRIVATE_LINK,
  "src/app/r/[token]/actions.ts#requestChangeAction": PRIVATE_LINK,
  "src/app/r/[token]/actions.ts#payDepositAction": PRIVATE_LINK,
  "src/app/r/[token]/actions.ts#payChangeDepositAction": PRIVATE_LINK,
  "src/app/r/[token]/actions.ts#cancelPendingChangeAction": PRIVATE_LINK,
  "src/app/r/[token]/actions.ts#payBalanceAction": PRIVATE_LINK,
  "src/app/r/[token]/swap-actions.ts#swapPhotoAction": PRIVATE_LINK,
};

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

test("every server action is classified once: admin, artist, admin-only legacy, nobody, or public with a reason", () => {
  const found = new Map<string, string>();
  for (const file of sourceFiles(path.join(ROOT, "src"))) {
    const source = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file).split(path.sep).join("/");
    if (!/^\s*["']use server["']/.test(source)) {
      // An action can also be declared inside a function; none may be, so none hides here.
      assert.equal(/\n\s+["']use server["'];?\n/.test(source), false, `${rel} declares an inline server action`);
      continue;
    }
    // Every export of an action file is callable: functions only, declared in the one plain way.
    const exported = [...source.matchAll(/^export\s+(?!type\b|interface\b)(.*)$/gm)];
    const functions = [...source.matchAll(/^export async function (\w+)\s*\(/gm)];
    assert.equal(exported.length, functions.length, `${rel}: every export must be "export async function"`);
    functions.forEach((match, index) => {
      const start = (match.index ?? 0) + match[0].length;
      found.set(`${rel}#${match[1]}`, source.slice(start, functions[index + 1]?.index ?? source.length));
    });
  }
  assert.deepEqual([...found.keys()].sort(), Object.keys(ACTIONS).sort(), "a server action was added or removed: classify it in ACTIONS");

  const GUARD = /\b(requireAdmin|assertAdminApi)\(/;
  for (const [key, body] of found) {
    const rule = ACTIONS[key];
    const opening = body.slice(body.indexOf("{\n", body.indexOf(")")));
    if (rule === "ADMIN") {
      const guardAt = body.search(GUARD);
      assert.ok(guardAt >= 0, `${key} must ask for the admin session`);
      const firstData = body.search(/\bprisma\.|\bformData\.get\(/);
      assert.ok(firstData === -1 || guardAt < firstData, `${key}: the admin check comes before anything is read`);
      assert.equal(/\b(requireArtist|assertArtistApi|getArtistIdentity)\(/.test(body), false, `${key}: an admin action never accepts a studio session`);
    } else if (rule === "ARTIST") {
      // The studio's own check is the first statement, before the form is read; the artist's
      // id comes from it, and the admin's check is never an alternative.
      assert.ok(key.startsWith("src/app/studio/"), key);
      assert.match(opening, /^\{\n(?:\s*\/\/[^\n]*\n)*\s*const artist = await requireArtist\(\);/, `${key}: requireArtist() must be the first statement`);
      assert.equal(GUARD.test(body), false, `${key} must not use the admin check`);
      assert.equal(/formData\.get\("(artistId|creatorId)"\)/.test(body), false, `${key} must not take an artist id from the form`);
      assert.match(body, /artist\.creatorId/, `${key} must act on the signed-in artist's own id`);
    } else if (rule === "ADMIN_LEGACY") {
      assert.match(
        opening,
        /^\{\n(?:\s*\/\/[^\n]*\n)*\s*if \(!\(await legacyActionAllowed\(\)\)\) \{/,
        `${key}: the legacy gate must be the first statement`
      );
    } else if (rule === "NOBODY") {
      assert.match(body, /await requireTrustedCreatorCaller\(\)/, `${key} must ask for a signed-in creator`);
    } else {
      assert.ok(rule.public.length > 30, `${key} needs a reason to be public`);
      assert.equal(GUARD.test(body) && !key.includes("(sign-in)"), false, `${key} is marked public but asks for the admin`);
    }
  }
  // "Nobody" rests on two facts: the creator check needs a signed-in customer, and there is none.
  const creator = read("src/app/actions/creator-studio.ts");
  const check = creator.slice(creator.indexOf("async function requireTrustedCreatorCaller("));
  assert.match(check.slice(0, check.indexOf("\n}\n")), /await getSessionUser\(\)/);
  assert.match(read("src/lib/auth/session.ts"), /export async function getSessionUser\(\): Promise<SessionUser \| null> \{\n  return null;\n\}/);
  // The legacy class is exactly the old Studio's three writers.
  assert.deepEqual(
    Object.entries(ACTIONS).filter(([, rule]) => rule === "ADMIN_LEGACY").map(([key]) => key.split("#")[1]).sort(),
    ["addToCartAction", "ensureStudioSessionAction", "saveCompositionToSession"]
  );
});

// ── The proxy ────────────────────────────────────────────────────────────────

test("addresses: a closed service is recognised however it is spelled, and nothing else is", () => {
  assert.equal(normaliseApiPath("/vi/API//Personalization/%67enerate/"), "/api/personalization/generate");
  const spellings = (address: string) => [
    address,
    `${address}/`,
    `${address}/anything/below`,
    `/vi${address}`,
    `/vi/vi${address}`,
    address.toUpperCase(),
    address.replace("/api/", "/%61pi/"),
    address.replace("/api/", "/%2561pi/"),
    address.replace("/api/", "//api//"),
    address.replace("/api/", "\\api\\"),
    address.replace(/\/(?=[^/]*$)/, "%2f"),
    `/vi${address.replace("/api/", "/%61pi/")}`,
  ];
  for (const address of LEGACY_CLOSED_API_PATHS) {
    for (const spelled of spellings(address)) assert.equal(isLegacyClosedApiPath(spelled), true, spelled);
  }
  for (const open of [
    "/",
    "/api/checkout",
    "/api/checkout/",
    "/api/checkout/gallery-x",
    "/api/personalization/generated",
    "/api/personalization",
    "/api/webhooks/stripe",
    "/api/custom-requests/uploads",
    "/personal",
    "/vi/personal",
    "/%E0%A4%A",
    ...LEGACY_ADMIN_ONLY_API_PATHS,
  ]) {
    assert.equal(isLegacyClosedApiPath(open), false, open);
  }
});

test("the real proxy refuses the closed addresses with the same 404, and lets the rest through", async () => {
  for (const address of LEGACY_CLOSED_API_PATHS) {
    for (const spelled of [address, `${address}/`, `/vi${address}`, address.toUpperCase(), address.replace("/api/", "/%61pi/"), `${address}/x`]) {
      for (const method of ["GET", "POST"]) {
        const response = await proxy(new NextRequest(`${ORIGIN}${spelled}`, { method }));
        assert.equal(response.status, 404, `${method} ${spelled}`);
        assert.equal(await response.text(), '{"error":"Not found"}', spelled);
        assert.equal(response.headers.get("cache-control"), "no-store", spelled);
        assert.equal(response.headers.get("x-middleware-next"), null, spelled);
        assert.equal(response.headers.get("x-middleware-rewrite"), null, spelled);
        assert.equal(response.headers.get("set-cookie"), null, spelled);
      }
    }
  }
  for (const address of ["/api/checkout", "/api/webhooks/stripe", "/personal", ...LEGACY_ADMIN_ONLY_API_PATHS]) {
    const response = await proxy(new NextRequest(`${ORIGIN}${address}`, { method: "POST" }));
    assert.equal(response.headers.get("x-middleware-next"), "1", `${address} is left to its handler`);
  }
});

test("the proxy runs for the closed addresses even on a prefetch, and its written-out list matches the closed list", async () => {
  const written = (proxyConfig.matcher as unknown[]).filter(
    (entry): entry is string => typeof entry === "string" && entry.startsWith("/api/")
  );
  assert.deepEqual(written.sort(), LEGACY_CLOSED_API_PATHS.map((address) => `${address}/:path*`).sort());

  // Next exports this function at run time but not in its type declarations.
  const analysis = (await import("next/dist/build/analysis/get-page-static-info")) as unknown as {
    getMiddlewareMatchers: (matcher: unknown, nextConfig: unknown) => never;
  };
  const { getMiddlewareRouteMatcher } = await import("next/dist/shared/lib/router/utils/middleware-route-matcher");
  const matchers = analysis.getMiddlewareMatchers(proxyConfig.matcher, { i18n: undefined, basePath: "", trailingSlash: false });
  const matches = getMiddlewareRouteMatcher(matchers);
  const runs = (pathname: string, headers: Record<string, string> = {}) => matches(pathname, { headers } as never, {});
  for (const address of LEGACY_CLOSED_API_PATHS) {
    assert.equal(runs(address), true, address);
    assert.equal(runs(address, { "next-router-prefetch": "1" }), true, `${address} as a prefetch`);
    assert.equal(runs(address, { purpose: "prefetch" }), true, `${address} as a prefetch`);
    assert.equal(runs(`${address}/x`, { purpose: "prefetch" }), true);
  }
  // Unchanged for everything else.
  assert.equal(runs("/api/checkout", { purpose: "prefetch" }), false);
});

// ── Wiring ───────────────────────────────────────────────────────────────────

test("nothing in the site opens the gate, and no page a visitor can reach calls the closed services", () => {
  const sources = [".ts", ".tsx"].flatMap((ending) => {
    const out: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(ending)) out.push(full);
      }
    };
    walk(path.join(ROOT, "src"));
    return out;
  });
  for (const file of sources) {
    const rel = path.relative(ROOT, file);
    const source = fs.readFileSync(file, "utf8");
    if (rel !== path.join("src", "lib", "security", "legacy-api.ts")) {
      assert.equal(/setLegacy(ApiGate|AdminCheck)ForTests/.test(source), false, `${rel} must not open the gate`);
    }
    // Only the route itself, the closed list and the proxy's matcher name a closed address.
    for (const address of ["/api/personalization/detect-language", "/api/personalization/generate"]) {
      if (source.includes(address)) {
        assert.ok(
          rel.startsWith(path.join("src", "app", "api")) ||
            rel.startsWith(path.join("src", "lib", "security")) ||
            rel === path.join("src", "proxy.ts"),
          `${rel} still calls ${address}`
        );
      }
    }
  }
  // The pages that would call the gallery checkout are redirected away (next.config.ts).
  const config = read("next.config.ts");
  assert.match(config, /source: "\/gallery", destination: "\/shop\/personal"/);
  assert.match(config, /source: "\/gallery\/:slug", destination: "\/shop\/personal"/);
  // "/studio" is the invited artists' own area since stage A2: it is not redirected, it is
  // never indexed, and the old Creator Studio pages it used to hold are gone.
  assert.equal(/source: "\/(vi\/)?studio(\/:path\*)?", destination:/.test(config), false);
  assert.match(config, /source: "\/studio\/:path\*",\s*headers: \[\{ key: "X-Robots-Tag", value: "noindex, nofollow" \}\]/);
  assert.match(config, /source: "\/vi\/studio\/:path\*",\s*headers: \[\{ key: "X-Robots-Tag", value: "noindex, nofollow" \}\]/);
  for (const page of ["src/app/studio/layout.tsx", "src/app/studio/page.tsx"]) {
    assert.equal(/getSessionUser|verifyDeviceTrustToken|creator-studio/.test(read(page)), false, `${page} still holds the old Creator Studio`);
  }

  // Events to the job runner are sent from three places only: the closed generate service,
  // the Stripe webhook (signature checked first), and two helpers nothing calls.
  const senders = sources
    .filter((file) => /\binngest\.send\(/.test(fs.readFileSync(file, "utf8")))
    .map((file) => path.relative(ROOT, file).split(path.sep).join("/"))
    .sort();
  assert.deepEqual(senders, [
    "src/lib/inngest.ts",
    "src/lib/services/personalization/generateService.ts",
    "src/lib/services/stripe/StripeWebhookService.ts",
  ]);
  const importers = (needle: RegExp) =>
    sources
      .filter((file) => needle.test(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(ROOT, file).split(path.sep).join("/"))
      .sort();
  assert.deepEqual(importers(/from "@\/lib\/services\/personalization\/generateService"/), [
    "src/app/api/personalization/generate/route.ts",
  ]);
  assert.deepEqual(importers(/\btrigger(PersonalizationPipeline|OrderFulfillment)\(/), ["src/lib/inngest.ts"]);
});
