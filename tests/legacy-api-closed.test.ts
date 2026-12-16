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
  | { kind: "ADMIN_LEGACY" }
  | { kind: "CLOSED" }
  | { kind: "WEBHOOK"; proof: RegExp }
  | { kind: "PUBLIC"; reason: string };

const ADMIN: RouteClass = { kind: "ADMIN" };

/**
 * Every route handler of the site, in exactly one class. A new route.ts fails this test until
 * it is added here, which is the moment to decide who may call it.
 */
const ROUTES: Record<string, RouteClass> = {
  "/adm/admin/keepsake-editor/fonts/[id]": ADMIN,
  "/adm/admin/studio/glyphs": ADMIN,
  "/api/admin/calligraphy/benchmark": ADMIN,
  "/api/admin/catalog-images/[id]/original": ADMIN,
  "/api/admin/catalog-images/[id]/original/complete": ADMIN,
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

  // Old Studio services the Admin Studio and the admin gallery form still call.
  "/api/personalization/analyze": { kind: "ADMIN_LEGACY" },
  "/api/backgrounds/generate": { kind: "ADMIN_LEGACY" },
  "/api/uploads/background": { kind: "ADMIN_LEGACY" },

  // Old Studio services nothing calls any more.
  "/api/personalization/detect-language": { kind: "CLOSED" },
  "/api/personalization/generate": { kind: "CLOSED" },
  "/api/checkout/gallery": { kind: "CLOSED" },

  "/api/webhooks/stripe": { kind: "WEBHOOK", proof: /constructEvent\(/ },
  "/api/inngest": { kind: "WEBHOOK", proof: /\bserve\(/ },

  "/api/checkout": { kind: "PUBLIC", reason: "Cart checkout; acts only on the cart of the caller's own guest cookie." },
  "/api/csp-report": { kind: "PUBLIC", reason: "Browsers report blocked content here; capped and summarised." },
  "/api/custom-requests/uploads": { kind: "PUBLIC", reason: "Photos for the request form; same-origin with a server-issued ticket." },
  "/api/download": { kind: "PUBLIC", reason: "Needs a signed download token." },
  "/api/fonts/[id]": { kind: "PUBLIC", reason: "Fonts enabled for web embedding, for pages that draw calligraphy." },
  "/api/fonts/active": { kind: "PUBLIC", reason: "The list of those fonts." },
  "/catalog-image/[file]": { kind: "PUBLIC", reason: "Published catalog pictures at fixed widths." },
  "/r/[token]/files/[proofId]": { kind: "PUBLIC", reason: "Proof pictures for the holder of the private order link." },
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

test("every route handler is classified once: admin, admin-only legacy, closed, webhook, or public with a reason", () => {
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
  assert.match(config, /source: "\/gallery", destination: "\/personal"/);
  assert.match(config, /source: "\/gallery\/:slug", destination: "\/personal"/);
  assert.match(config, /source: "\/studio", destination: "\/custom"/);
  assert.match(config, /source: "\/studio\/:path\*", destination: "\/custom"/);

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
