/**
 * The fixes for docs/PERSONALIZED_TEMPLATES_REVIEW.md, run against the in-memory fakes, plus
 * source checks that the real database store carries the same conditions as the fakes:
 * PT-H1 (a held request is not reminded, answered or expired), PT-M1 (a template that is on
 * never falls back to Buy Now), PT-M2 (checkout refuses a design that became Personalized),
 * PT-M3 (a cap on photo changes), PT-M4 (the replacement upload is bound to the request and
 * its link), PT-M5 (the terms are written on the request; the text is true to the code).
 * No database, no network.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  CART_HAS_PERSONALIZED_DESIGN,
  HELD_LINK_MESSAGE,
  PAYMENT_PENDING_MESSAGE,
  PERSONALIZED_EMAIL_TEXT,
  PERSONALIZED_RECEIVED_INTRO,
  PHOTO_SWAP_CAP_REACHED,
  PHOTO_SWAP_NOT_CHARGED_NOW,
  personalizedFormPaymentSentences,
  photoSwapRuleSentence,
} from "../src/lib/custom-orders/customer-text";
import { CUSTOMER_EMAIL_TEXT, customerEmailHtml } from "../src/lib/custom-orders/emails";
import { replacedPhotosToDelete } from "../src/lib/custom-orders/retention";
import { DEFAULT_CUSTOM_ORDER_SETTINGS, requestTerms, termsSnapshot } from "../src/lib/custom-orders/settings";
import { submitPersonalizedRequest, type SubmitPersonalizedDeps } from "../src/lib/custom-orders/submit-personalized";
import { designButtons, isSafeLayerFileName } from "../src/lib/custom-orders/template-rules";
import {
  activateTemplate,
  activeTemplateWarnings,
  addTemplateLayer,
  deactivateTemplate,
  designHasActiveTemplate,
  personalizedDesignRefusal,
  saveTemplate,
  templateAdminView,
  templateStandingBySlug,
  type TemplateDeps,
} from "../src/lib/custom-orders/templates";
import { hashLinkToken } from "../src/lib/custom-orders/token";
import { uploadRequestFile, type UploadFileDeps } from "../src/lib/custom-orders/upload-file";
import {
  deriveUploadTicketKey,
  newSwapUploadSession,
  newUploadSession,
  openFormUploadSession,
  openSwapUploadSession,
  openUploadSession,
  sealUploadSession,
  sealUploadTicket,
} from "../src/lib/custom-orders/upload-ticket";
import {
  PHOTO_SWAP_PHOTO_EXPIRED,
  acceptQuote,
  addProofImage,
  approveDesign,
  customerPageModel,
  customerProofSource,
  grantPhotoSwap,
  issueNewLink,
  photoSwapStanding,
  releaseHeldRequest,
  requestChange,
  requestPhotoSwap,
  runUnpaidSweep,
  sendDesign,
  swapUploadStillOpen,
} from "../src/lib/custom-orders/workflow";
import { FakeCustomRequestStore, FakeImageStorage, FakeNotifier, jpegBytes } from "./helpers/custom-order-fakes";
import { TOKEN_A, harness, type Harness } from "./helpers/custom-order-workflow-fakes";
import { DESIGN_ID, FakeTemplateStore, LAYERS, MEDIUM, SMALL, handoffJson } from "./helpers/template-fakes";

const DAY_MS = 24 * 60 * 60 * 1000;
const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  assert.equal(result.ok, true, JSON.stringify(result, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  return result as Extract<T, { ok: true }>;
}
function refused(result: { ok: boolean; message?: string }): string {
  assert.equal(result.ok, false);
  return result.message ?? "";
}

const PRICE = 9900n;
const SENT_AT = new Date("2026-11-01T12:00:00Z");

function personalized(h: Harness, overrides = {}) {
  return h.store.add({
    tier: "PERSONALIZED",
    status: "AWAITING_DEPOSIT",
    names: null,
    verseText: null,
    template: { id: "t1", designId: DESIGN_ID, designSlug: "wedding-blessing", designTitle: "Wedding Blessing" },
    files: [
      { id: "photo-1", purpose: "PHOTO", objectKey: "private://photo/first.webp", mimeType: "image/webp", width: 1200, height: 900, sizeBytes: 2048, deletedAt: null, replacedAt: null },
    ],
    quotes: [
      { id: "price-1", version: 1, lines: [{ kind: "BASE", label: "Wedding Blessing, Small", amountMinor: PRICE }], totalMinor: PRICE, status: "SENT", sentAt: SENT_AT, acceptedAt: null },
    ],
    ...overrides,
  });
}

function swapKit(h: Harness) {
  const key = deriveUploadTicketKey("s".repeat(40));
  h.deps.ticketKey = key;
  let n = 0;
  /** As the private page does when it is shown: bound to the request and its current link. */
  const session = (requestId: string) => {
    const bound = h.store.requests.find((r) => r.id === requestId);
    assert.ok(bound);
    const opened = newSwapUploadSession(h.clock.now, bound.id, bound.linkTokenHash);
    return { sealed: sealUploadSession(opened, key), id: opened.sessionId };
  };
  const ticket = (sessionId: string) =>
    sealUploadTicket(
      { sessionId, purpose: "PHOTO", objectKey: `private://photo/swap-${++n}.webp`, mimeType: "image/webp", sha256: "b".repeat(64), width: 800, height: 800, sizeBytes: 4096, expiresAt: h.clock.now.getTime() + 60 * 60 * 1000 },
      key
    );
  return { key, session, ticket };
}

async function sendPreview(h: Harness, id: string): Promise<string> {
  ok(await addProofImage(h.deps, id, jpegBytes(), "front"));
  const sent = ok(await sendDesign(h.deps, id));
  const token = sent.token ?? h.tokens[h.tokens.length - 1];
  assert.ok(token);
  return token;
}
/** One whole swap: a fresh session from "the page", one photo, then the next preview. */
async function swapOnce(h: Harness, kit: ReturnType<typeof swapKit>, id: string, token: string) {
  h.clock.now = new Date(h.clock.now.getTime() + 60_000);
  const session = kit.session(id);
  return requestPhotoSwap(h.deps, token, session.sealed, [kit.ticket(session.id)]);
}

// ── PT-H1: a held request ────────────────────────────────────────────────

test("PT-H1: a held request of either tier gets no reminder, no email, and never expires while held", async () => {
  for (const tier of ["PERSONALIZED", "CUSTOM"] as const) {
    const h = harness();
    const held = personalized(h, { tier, heldAt: SENT_AT });
    // Long past both the reminder and the close limit
    h.clock.now = new Date(SENT_AT.getTime() + 60 * DAY_MS);
    assert.deepEqual(await runUnpaidSweep(h.deps), { closed: 0, reminded: 0, remindersSkipped: 0, waitingOnUs: 0 }, tier);
    assert.equal(h.notifier.customerMail.length, 0, "no email to a customer whose request is held");
    const after = await h.store.getRequest(held.id);
    assert.equal(after?.status, "AWAITING_DEPOSIT");
    assert.equal(after?.reminderSentAt, null);
    assert.equal(after?.linkTokenHash, hashLinkToken(TOKEN_A), "the link was not rotated");
    // The store itself refuses, whatever the caller asks
    assert.equal(await h.store.markReminderSent(held.id, hashLinkToken("Q".repeat(43)), h.clock.now, { actor: "SYSTEM", type: "X" }), false);
    assert.equal(
      await h.store.moveStatus({ requestId: held.id, from: "AWAITING_DEPOSIT", to: "EXPIRED", at: h.clock.now, expectNotHeld: true, event: { actor: "ADMIN", type: "EXPIRED" } }),
      false
    );
    assert.equal(
      await h.store.touchRequest(held.id, "AWAITING_DEPOSIT", { expectNotHeld: true }, h.clock.now, { actor: "CUSTOMER", type: "X" }),
      false
    );
  }
});

test("PT-H1: a held request cannot be accepted, approved, changed or swapped through its link, and its page says one neutral sentence", async () => {
  const h = harness();
  const kit = swapKit(h);
  const held = personalized(h, {
    heldAt: SENT_AT,
    status: "DESIGN_READY",
    acceptedQuoteId: "price-1",
    quotes: [{ id: "price-1", version: 1, lines: [{ kind: "BASE", label: "x", amountMinor: PRICE }], totalMinor: PRICE, status: "ACCEPTED", sentAt: SENT_AT, acceptedAt: SENT_AT }],
    proofs: [{ id: "proof-1", version: 1, side: "front", objectKey: "custom-request-proofs/p1.webp", mimeType: "image/webp", sentAt: SENT_AT, deletedAt: null, createdAt: SENT_AT }],
  });
  const session = kit.session(held.id);
  for (const result of [
    await acceptQuote(h.deps, TOKEN_A),
    await approveDesign(h.deps, TOKEN_A),
    await requestChange(h.deps, TOKEN_A, "Please change it"),
    await requestPhotoSwap(h.deps, TOKEN_A, session.sealed, [kit.ticket(session.id)]),
  ]) {
    assert.equal(refused(result), "That is not available right now.");
  }
  // The same at the price step
  const waiting = harness();
  const second = personalized(waiting, { heldAt: SENT_AT });
  assert.equal(refused(await acceptQuote(waiting.deps, TOKEN_A)), "That is not available right now.");
  assert.equal((await waiting.store.getRequest(second.id))?.status, "AWAITING_DEPOSIT");

  const detail = await h.store.getRequest(held.id);
  assert.ok(detail);
  assert.equal(detail.status, "DESIGN_READY");
  assert.equal(detail.files.length, 1);
  assert.equal(detail.approvedProofId, null);
  const model = customerPageModel(detail, h.store.settings, false);
  assert.equal(model.held, true);
  assert.equal(model.headline, HELD_LINK_MESSAGE);
  assert.equal(HELD_LINK_MESSAGE, "We have your request and will be in touch.");
  assert.deepEqual(
    [model.quote, model.photoSwap, model.canAcceptQuote, model.canApprove, model.canRequestChange, model.paymentPending, model.proofs.length, model.earlierProofs.length],
    [null, null, false, false, false, false, 0, 0]
  );
  // Its preview is not served, and a replacement photo cannot be uploaded for it
  assert.equal(await customerProofSource(h.deps, TOKEN_A, "proof-1"), null);
  assert.equal(await swapUploadStillOpen(h.deps, { requestId: held.id, tokenHash: detail.linkTokenHash }), false);
});

test("PT-H1: the unpaid clock starts at release, and a Personalized reminder says 'your order', never 'quote'", async () => {
  const h = harness();
  const held = personalized(h, { heldAt: SENT_AT });
  const released = new Date(SENT_AT.getTime() + 40 * DAY_MS);
  h.clock.now = released;
  ok(await releaseHeldRequest(h.deps, held.id));
  assert.equal(h.notifier.customerMail.length, 1);
  assert.equal(h.notifier.customerMail[0].kind, "PERSONALIZED_RECEIVED");
  const after = await h.store.getRequest(held.id);
  assert.equal(after?.heldAt, null);
  assert.equal(after?.quotes[0].sentAt?.getTime(), released.getTime(), "the price counts as sent from the release");

  // Forty days after it was made, and nothing is due: the clock started today
  assert.deepEqual(await runUnpaidSweep(h.deps), { closed: 0, reminded: 0, remindersSkipped: 0, waitingOnUs: 0 });
  h.clock.now = new Date(released.getTime() + 6 * DAY_MS);
  assert.equal((await runUnpaidSweep(h.deps)).reminded, 0);
  h.clock.now = new Date(released.getTime() + 7 * DAY_MS);
  assert.equal((await runUnpaidSweep(h.deps)).reminded, 1);
  const reminder = h.notifier.customerMail[h.notifier.customerMail.length - 1];
  assert.equal(reminder.kind, "PERSONALIZED_UNPAID_REMINDER");
  const text = CUSTOMER_EMAIL_TEXT.PERSONALIZED_UNPAID_REMINDER;
  assert.equal(text, PERSONALIZED_EMAIL_TEXT.PERSONALIZED_UNPAID_REMINDER);
  assert.equal(/quote/i.test(JSON.stringify(text)), false);
  assert.match(text.body, /Your order has not been confirmed yet/);
  const html = customerEmailHtml("PERSONALIZED_UNPAID_REMINDER", "TBR-7K2M9QXD", "Lan", "https://example.com/r/x");
  assert.equal(/quote/i.test(html), false, "not even in the line under the button");
  // A custom request keeps its own reminder
  const custom = harness();
  custom.store.add({ status: "AWAITING_DEPOSIT", quotes: [{ id: "q", version: 1, lines: [], totalMinor: PRICE, status: "SENT", sentAt: SENT_AT, acceptedAt: null }] });
  custom.clock.now = new Date(SENT_AT.getTime() + 7 * DAY_MS);
  assert.equal((await runUnpaidSweep(custom.deps)).reminded, 1);
  assert.equal(custom.notifier.customerMail[0].kind, "UNPAID_REMINDER");
  // Closed at the limit, counted from the release
  h.clock.now = new Date(released.getTime() + 14 * DAY_MS);
  assert.equal((await runUnpaidSweep(h.deps)).closed, 1);
});

test("PT-H1: the real database store carries the same conditions as the fake", () => {
  const store = read("src/lib/custom-orders/workflow-store.ts");
  assert.match(store, /where: \{ status: "AWAITING_DEPOSIT", heldAt: null \},/);
  assert.match(store, /where: \{ id: requestId, status: "AWAITING_DEPOSIT", reminderSentAt: null, heldAt: null \},/);
  assert.equal([...store.matchAll(/\.\.\.\((?:move|extras)\.expectNotHeld \? \{ heldAt: null \} : \{\}\)/g)].length, 2, "the move and the touch");
  const release = store.slice(store.indexOf("releaseHeld(requestId, at, event) {"), store.indexOf("countHeld() {"));
  assert.match(release, /data: \{ heldAt: null, reminderSentAt: null \}/);
  assert.match(release, /designRequestQuote\.updateMany\(\{ where: \{ requestId, status: "SENT" \}, data: \{ sentAt: at \} \}\)/);
  // Every customer use case refuses a held request first, and repeats it inside the write
  const workflow = read("src/lib/custom-orders/workflow.ts");
  const body = (name: string, next: string) => workflow.slice(workflow.indexOf(`export async function ${name}(`), workflow.indexOf(`export async function ${next}(`));
  for (const [name, next] of [["acceptQuote", "approveDesign"], ["approveDesign", "requestChange"], ["requestChange", "requestPhotoSwap"], ["requestPhotoSwap", "pruneReplacedPhotos"]]) {
    const code = body(name, next);
    assert.ok(code.includes("if (detail.heldAt) return refuse(HELD_FOR_NOW);"), name);
    assert.ok(code.includes("expectNotHeld: true"), name);
    assert.equal([...code.matchAll(/store\.(moveStatus|touchRequest)\(/g)].length, [...code.matchAll(/expectNotHeld: true/g)].length, `${name}: every write`);
  }
  const sweep = workflow.slice(workflow.indexOf("export async function runUnpaidSweep("));
  assert.ok(sweep.slice(0, sweep.indexOf("return result;\n}\n")).includes("expectNotHeld: true"));
  // The page answers a held link before it builds anything about the request
  const page = read("src/app/r/[token]/page.tsx");
  const heldAt = page.indexOf("if (detail.heldAt) {");
  assert.ok(heldAt > page.indexOf("if (!detail) notFound();") && heldAt < page.indexOf("customerPageModel(detail"));
  assert.match(page.slice(heldAt, page.indexOf("const settings = await deps.store.getSettings();")), /\{text\.HELD_LINK_MESSAGE\}/);
});

// ── PT-M1: a template that is on never falls back to Buy Now ─────────────────

function adminWorld() {
  const store = new FakeTemplateStore();
  const storage = new FakeImageStorage();
  const deps: TemplateDeps = {
    store,
    storeLayer: (bytes) => storage.storeImage(bytes, "PHOTO"),
    removeFile: async () => undefined,
  };
  return { store, deps };
}
async function activeTemplate(variantIds = [SMALL, MEDIUM]) {
  const w = adminWorld();
  ok(await saveTemplate(w.deps, DESIGN_ID, { sides: "single", notes: "", projectJson: handoffJson(), variantIds }));
  for (const name of LAYERS) ok(await addTemplateLayer(w.deps, DESIGN_ID, name, jpegBytes()));
  ok(await activateTemplate(w.deps, DESIGN_ID));
  return w;
}
const SLUG = "wedding-blessing";

test("PT-M1: sizes that cannot be sold are left out; the rest stay Personalized; the admin is warned", async () => {
  const w = await activeTemplate();
  const medium = w.store.variants[1];
  for (const [change, undo, problem] of [
    [() => (medium.hasDimensions = false), () => (medium.hasDimensions = true), "no dimensions"],
    [() => (medium.priceMinor = 0n), () => (medium.priceMinor = 14900n), "no price"],
    [() => (medium.active = false), () => (medium.active = true), "not on sale"],
    [() => (medium.productActive = false), () => (medium.productActive = true), "not on sale"],
    [() => w.store.offerable.set(DESIGN_ID, [SMALL]), () => w.store.offerable.set(DESIGN_ID, [SMALL, MEDIUM]), "its product is no longer offered for this design"],
  ] as const) {
    change();
    const standing = await templateStandingBySlug(w.deps, SLUG);
    assert.equal(standing.state, "offer", problem);
    if (standing.state === "offer") assert.deepEqual(standing.offer.sizes.map((s) => s.variantId), [SMALL], problem);
    assert.equal(await designHasActiveTemplate(w.deps, DESIGN_ID), true);
    const view = await templateAdminView(w.deps, DESIGN_ID);
    assert.deepEqual(view?.saleWarnings, [`Template is on, but Medium cannot be sold: ${problem}.`]);
    assert.deepEqual([...(await activeTemplateWarnings(w.deps))], [[DESIGN_ID, [`Template is on, but Medium cannot be sold: ${problem}.`]]]);
    undo();
  }
  const sound = await templateStandingBySlug(w.deps, SLUG);
  assert.equal(sound.state === "offer" && sound.offer.sizes.length, 2);
  assert.deepEqual((await templateAdminView(w.deps, DESIGN_ID))?.saleWarnings, []);
  assert.equal((await activeTemplateWarnings(w.deps)).size, 0);
});

test("PT-M1: when no size qualifies the design is 'being updated', with Custom Design and no Buy Now, until the admin switches the template off", async () => {
  const w = await activeTemplate();
  for (const variant of w.store.variants) variant.hasDimensions = false;
  assert.deepEqual(await templateStandingBySlug(w.deps, SLUG), { state: "updating" });
  assert.equal(await designHasActiveTemplate(w.deps, DESIGN_ID), true, "the cart keeps refusing");
  assert.deepEqual(designButtons({ buyable: true, hasActiveTemplate: true, sellable: false }), { buyNow: false, personalize: false, custom: true });
  assert.deepEqual(designButtons({ buyable: true, hasActiveTemplate: true, sellable: true }), { buyNow: false, personalize: true, custom: true });
  // What the page says in that state is tested in tests/made-to-order-design.test.ts: since
  // 18 Dec 2026 it shows a starting price, the sizes and one request button, never "check back".
  assert.equal((await templateAdminView(w.deps, DESIGN_ID))?.saleWarnings.length, 2);
  for (const variant of w.store.variants) variant.hasDimensions = true;

  // A missing layer does the same: nothing is sold, and it is not Buy Now
  w.store.templates[0].assets.pop();
  assert.deepEqual(await templateStandingBySlug(w.deps, SLUG), { state: "updating" });
  assert.match((await templateAdminView(w.deps, DESIGN_ID))?.saleWarnings[0] ?? "", /^Template is on, but cannot be sold: Upload the layer file/);

  // Only the admin's switch brings Buy Now back
  ok(await deactivateTemplate(w.deps, DESIGN_ID));
  assert.deepEqual(await templateStandingBySlug(w.deps, SLUG), { state: "none" });
  assert.equal(await designHasActiveTemplate(w.deps, DESIGN_ID), false);
  assert.deepEqual((await templateAdminView(w.deps, DESIGN_ID))?.saleWarnings, []);
  // A read that fails is the caller's to catch: template-offer.ts answers "updating" for it
  w.store.failReads = true;
  await assert.rejects(templateStandingBySlug(w.deps, SLUG));
});

// ── PT-M2: checkout refuses a design that became Personalized ───────────────

test("PT-M2: a cart line whose design now has an active template is refused before payment, with the agreed sentence", async () => {
  const w = await activeTemplate();
  const has = (id: string) => designHasActiveTemplate(w.deps, id);
  assert.equal(
    CART_HAS_PERSONALIZED_DESIGN,
    "One item in your cart is now a personalized design. Please remove it and use Personalize With Your Photo."
  );
  assert.equal(await personalizedDesignRefusal(["other-design", DESIGN_ID], has), CART_HAS_PERSONALIZED_DESIGN);
  assert.equal(await personalizedDesignRefusal(["other-design", null, undefined, ""], has), null);
  assert.equal(await personalizedDesignRefusal([], has), null);
  // Still refused while the template is on but cannot be sold; allowed once it is off
  for (const variant of w.store.variants) variant.active = false;
  assert.equal(await personalizedDesignRefusal([DESIGN_ID], has), CART_HAS_PERSONALIZED_DESIGN);
  ok(await deactivateTemplate(w.deps, DESIGN_ID));
  assert.equal(await personalizedDesignRefusal([DESIGN_ID], has), null);
  // Each design is asked once
  let asked = 0;
  await personalizedDesignRefusal(["a", "a", "b"], async () => (asked++, false));
  assert.equal(asked, 2);

  // Wired into both checkout paths that can carry a catalog design, beside the in-house
  // check and before any price is worked out; the gallery path has no catalog design
  const checkout = read("src/lib/services/CheckoutService.ts");
  const cartAt = checkout.indexOf("await assertNoPersonalizedTemplateDesigns(cart.items.map((item) => item.designId));");
  assert.ok(cartAt > checkout.indexOf("assertPhysicalItemsMadeInHouse(cart.items.map((item) => item.catalogVariant));"));
  assert.ok(cartAt < checkout.indexOf("tryFindReusableCartOrder({"));
  const directAt = checkout.indexOf("await assertNoPersonalizedTemplateDesigns([resolvedSession.designId]);");
  assert.ok(directAt > checkout.indexOf("assertPhysicalItemsMadeInHouse([variant]);"));
  assert.ok(directAt < checkout.indexOf("isPersonalized: true,"), "before the direct checkout's price is worked out");
  const guard = checkout.slice(checkout.indexOf("export async function assertNoPersonalizedTemplateDesigns("), checkout.indexOf("export function assertStripeConfigured("));
  assert.match(guard, /throw new CheckoutHttpError\(409, refusal\)/);
  assert.equal(/Minor|ledger|earning|signature|stripe\./i.test(guard.replace(/\/\*[\s\S]*?\*\//g, "")), false, "validation only");
});

// ── PT-M3 and PT-M5: the cap, the snapshot, and text true to the code ─────────

test("PT-M3: an order has three photo changes in all, deposits active or not; then 'please contact us', and the admin can grant one more", async () => {
  const h = harness();
  const kit = swapKit(h);
  const request = personalized(h, { ...termsSnapshot(DEFAULT_CUSTOM_ORDER_SETTINGS) });
  ok(await acceptQuote(h.deps, TOKEN_A));
  let token = await sendPreview(h, request.id);
  for (const [used, free] of [[1, true], [2, false], [3, false]] as const) {
    ok(await swapOnce(h, kit, request.id, token));
    const detail = await h.store.getRequest(request.id);
    assert.equal(detail?.changes.filter((c) => c.newPhotoId).length, used);
    assert.equal(detail?.changes[detail.changes.length - 1].free, free);
    token = await sendPreview(h, request.id);
  }
  const full = await h.store.getRequest(request.id);
  assert.ok(full);
  assert.equal(full.freeSwapsUsed, 1);
  const model = customerPageModel(full, h.store.settings, false);
  assert.deepEqual(
    { max: model.photoSwap?.maxSwaps, left: model.photoSwap?.swapsLeft, cap: model.photoSwap?.capReached, canSend: model.photoSwap?.canSend, notCharged: model.photoSwap?.notChargedNow, pending: model.photoSwap?.paymentPending },
    { max: 3, left: 0, cap: true, canSend: false, notCharged: false, pending: false }
  );
  assert.equal(PHOTO_SWAP_CAP_REACHED, "For more changes, please contact us.");
  assert.equal(refused(await swapOnce(h, kit, request.id, token)), PHOTO_SWAP_CAP_REACHED);
  assert.equal(await swapUploadStillOpen(h.deps, { requestId: request.id, tokenHash: full.linkTokenHash }), false, "no upload once the cap is reached");
  assert.equal((await h.store.getRequest(request.id))?.status, "DESIGN_READY");

  // The admin grants one more: logged, and exactly one
  ok(await grantPhotoSwap(h.deps, request.id));
  const granted = await h.store.getRequest(request.id);
  assert.ok(granted);
  assert.equal(granted.extraPhotoSwaps, 1);
  const event = granted.events.find((e) => e.type === "PHOTO_SWAP_GRANTED");
  assert.deepEqual({ actor: event?.actor, extra: event?.detail?.extraPhotoSwaps }, { actor: "ADMIN", extra: 1 });
  assert.deepEqual(photoSwapStanding(granted, h.store.settings), { used: 3, maxSwaps: 4, swapsLeft: 1, freeAllowed: 1, freeLeft: 0, percent: 10 });
  ok(await swapOnce(h, kit, request.id, token));
  token = await sendPreview(h, request.id);
  assert.equal(refused(await swapOnce(h, kit, request.id, token)), PHOTO_SWAP_CAP_REACHED);

  // Not for a custom request, and not once the order is closed
  const custom = harness();
  assert.match(refused(await grantPhotoSwap(custom.deps, custom.store.add({ status: "DESIGN_READY" }).id)), /Only a Personalized order/);
  assert.match(refused(await grantPhotoSwap(custom.deps, personalized(custom, { status: "CANCELLED", linkTokenHash: hashLinkToken("Y".repeat(43)) }).id)), /cannot be added at this stage/);
  assert.match(refused(await grantPhotoSwap(custom.deps, "missing")), /not found/i);
});

test("PT-M5: the deposit percentage, the free changes and the cap are read from the request, not from today's settings", async () => {
  const h = harness({ payments: true });
  const snapshot = termsSnapshot({ depositPercent: 10, freePhotoSwaps: 1, maxPhotoSwapsPerOrder: 3 });
  const review = {
    status: "DESIGN_READY" as const,
    acceptedQuoteId: "price-1",
    quotes: [{ id: "price-1", version: 1, lines: [{ kind: "BASE" as const, label: "x", amountMinor: PRICE }], totalMinor: PRICE, status: "ACCEPTED" as const, sentAt: SENT_AT, acceptedAt: SENT_AT }],
    proofs: [{ id: "proof-1", version: 1, side: "front" as const, objectKey: "custom-request-proofs/p1.webp", mimeType: "image/webp", sha256: "a".repeat(64), sentAt: SENT_AT, deletedAt: null, createdAt: SENT_AT }],
  };
  const withTerms = personalized(h, { ...review, ...snapshot });
  const older = personalized(h, { ...review, linkTokenHash: hashLinkToken("Y".repeat(43)) });
  const waiting = personalized(h, { ...snapshot, linkTokenHash: hashLinkToken("X".repeat(43)) });
  // The founder changes every number afterwards
  h.store.settings = { ...h.store.settings, depositPercent: 25, freePhotoSwaps: 0, maxPhotoSwapsPerOrder: 1 };

  const kept = customerPageModel((await h.store.getRequest(withTerms.id))!, h.store.settings, true);
  assert.deepEqual(
    { free: kept.photoSwap?.freeAllowed, freeLeft: kept.photoSwap?.freeLeft, max: kept.photoSwap?.maxSwaps, percent: kept.photoSwap?.percent, amount: kept.photoSwap?.amountMinor, canSend: kept.photoSwap?.canSend },
    { free: 1, freeLeft: 1, max: 3, percent: 10, amount: 990n, canSend: true }
  );
  const price = customerPageModel((await h.store.getRequest(waiting.id))!, h.store.settings, true);
  assert.deepEqual({ percent: price.depositPercent, deposit: price.depositMinor }, { percent: 10, deposit: 990n });
  // A request older than the columns has no snapshot and follows the settings
  const followed = customerPageModel((await h.store.getRequest(older.id))!, h.store.settings, true);
  assert.deepEqual(
    { free: followed.photoSwap?.freeAllowed, max: followed.photoSwap?.maxSwaps, percent: followed.photoSwap?.percent, canSend: followed.photoSwap?.canSend, pending: followed.photoSwap?.paymentPending },
    { free: 0, max: 1, percent: 25, canSend: false, pending: true }
  );
  assert.deepEqual(requestTerms({ depositPercentAtSubmit: 10, freePhotoSwapsAtSubmit: 5, maxPhotoSwapsAtSubmit: 3, extraPhotoSwaps: 2 }, DEFAULT_CUSTOM_ORDER_SETTINGS), {
    depositPercent: 10,
    freePhotoSwaps: 3,
    maxPhotoSwaps: 5,
  });
  // The admin's page reads the same standing (and never the settings' free count directly)
  const adminPage = read("src/app/adm/admin/(panel)/custom-orders/[id]/page.tsx");
  assert.match(adminPage, /const swaps = photoSwapStanding\(detail, settings\);/);
  assert.equal(/settings\.(freePhotoSwaps|depositPercent|maxPhotoSwapsPerOrder)/.test(adminPage), false);
  const workflow = read("src/lib/custom-orders/workflow.ts");
  const customerSide = workflow.slice(workflow.indexOf("export function customerPageModel("), workflow.indexOf("// ── Admin: quotes"));
  assert.equal(/settings\.(freePhotoSwaps|depositPercent|maxPhotoSwapsPerOrder)/.test(customerSide), false, "the link reads the snapshot");
});

test("PT-M5: both forms write the terms on the request at submit time", async () => {
  const admin = await activeTemplate();
  const store = new FakeCustomRequestStore();
  const key = deriveUploadTicketKey("k".repeat(40));
  const now = new Date("2026-12-01T12:00:00Z");
  const deps: SubmitPersonalizedDeps = {
    store,
    templates: admin.store,
    notifier: new FakeNotifier(),
    now: () => now,
    ticketKey: key,
    paymentsConfigured: false,
    newRequestNumber: () => "TBR-22222222",
    newLinkToken: () => "B".repeat(43),
  };
  const uploadDeps: UploadFileDeps = { store, storage: new FakeImageStorage(), now: () => now, ticketKey: key };
  const form = async (uploadSession: string) => {
    const uploaded = await uploadRequestFile(uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: uploadSession });
    return {
      designSlug: SLUG, sizeChoice: SMALL, notes: "", customerName: "Lan Nguyen", email: "lan@example.com", phone: "",
      uploadSession, photoTickets: [uploaded.ok ? uploaded.ticket : ""], consentRights: "on", consentPhoto: "on", consentTerms: "on",
    };
  };
  ok(await submitPersonalizedRequest(deps, await form(sealUploadSession(newUploadSession(now), key))));
  assert.deepEqual(store.requests[0].terms, { depositPercentAtSubmit: 10, freePhotoSwapsAtSubmit: 1, maxPhotoSwapsAtSubmit: 3 });
  assert.deepEqual(
    { free: store.requests[0].event.detail.freePhotoSwaps, max: store.requests[0].event.detail.maxPhotoSwaps },
    { free: 1, max: 3 }
  );
  // PT-L1: a size whose product the design was taken off is refused at submit
  admin.store.offerable.set(DESIGN_ID, [MEDIUM]);
  const gone = await submitPersonalizedRequest(deps, await form(sealUploadSession(newUploadSession(now), key)));
  assert.equal(gone.ok, false);
  admin.store.offerable.set(DESIGN_ID, [SMALL, MEDIUM]);
  // The custom form and the database write carry them too
  assert.match(read("src/lib/custom-orders/submit-request.ts"), /terms: termsSnapshot\(settings\),/);
  assert.match(read("src/lib/custom-orders/request-store.ts"), /\.\.\.\(record\.terms \?\? \{\}\),/);
  const workflowStore = read("src/lib/custom-orders/workflow-store.ts");
  for (const column of ["depositPercentAtSubmit", "freePhotoSwapsAtSubmit", "maxPhotoSwapsAtSubmit", "extraPhotoSwaps", "maxPhotoSwapsPerOrder"]) {
    assert.match(workflowStore, new RegExp(`\\b${column}: true,`), column);
  }
  assert.match(workflowStore, /where: \{ id: requestId, tier: "PERSONALIZED", status: \{ in: \[\.\.\.allowed\] \} \},\n\s*data: \{ extraPhotoSwaps: \{ increment: 1 \} \},/);
});

test("PT-M5: no sentence states a cost that is not charged, or asks to confirm a price that cannot be confirmed", () => {
  const rule = { freeSwaps: 1, maxSwaps: 3, percent: 10, amount: "$9.90" };
  // Deposits not active (or paying not built): the agreed sentence, and no percentage
  const inactive = photoSwapRuleSentence({ ...rule, charged: false });
  assert.equal(inactive, "Your first photo change is free. You can change the photo up to 3 times.");
  assert.equal(/%|cost|\$/.test(inactive), false);
  assert.match(PHOTO_SWAP_NOT_CHARGED_NOW, /not charged\. No payment is taken at this step\./);
  assert.equal(/deposit/i.test(PHOTO_SWAP_NOT_CHARGED_NOW), false);
  assert.match(photoSwapRuleSentence({ ...rule, charged: true }), /costs 10% of the fixed price: \$9\.90/);
  // Deposits active and paying not built: the form ends on the existing payment sentence
  const pending = personalizedFormPaymentSentences(true, 10, "$9.90", false);
  assert.equal(pending[pending.length - 1], PAYMENT_PENDING_MESSAGE);
  assert.equal(/confirm/i.test(pending.join(" ")), false);
  assert.equal(personalizedFormPaymentSentences(true, 10, "$9.90", true).includes(PAYMENT_PENDING_MESSAGE), false);
  assert.match(personalizedFormPaymentSentences(false, 10, "$9.90").join(" "), /You confirm the price on your private page/);
  // The confirmation page and the first email hold in every state
  for (const text of [PERSONALIZED_RECEIVED_INTRO, PERSONALIZED_EMAIL_TEXT.PERSONALIZED_RECEIVED.body]) {
    assert.equal(/confirm/i.test(text), false, text);
  }
  // The model: with deposits active and paying not built, no cost is stated and nothing can be sent past the free one
  const h = harness({ payments: true });
  const request = personalized(h, {
    status: "DESIGN_READY",
    acceptedQuoteId: "price-1",
    freeSwapsUsed: 1,
    changes: [{ id: "c1", proofId: "proof-0", comment: "x", status: "DONE", createdAt: SENT_AT, free: true, newPhotoId: "photo-1" }],
    quotes: [{ id: "price-1", version: 1, lines: [{ kind: "BASE", label: "x", amountMinor: PRICE }], totalMinor: PRICE, status: "ACCEPTED", sentAt: SENT_AT, acceptedAt: SENT_AT }],
    proofs: [{ id: "proof-1", version: 2, side: "front", objectKey: "custom-request-proofs/p2.webp", mimeType: "image/webp", sha256: "b".repeat(64), sentAt: SENT_AT, deletedAt: null, createdAt: SENT_AT }],
  });
  const model = customerPageModel(request, h.store.settings, true);
  assert.deepEqual(
    { charged: model.photoSwap?.charged, canSend: model.photoSwap?.canSend, pending: model.photoSwap?.paymentPending, left: model.photoSwap?.swapsLeft },
    { charged: false, canSend: false, pending: true, left: 2 }
  );
  // Sentences moved out of the code and into customer-text.ts
  for (const file of ["src/lib/custom-orders/submit-personalized.ts", "src/lib/custom-orders/personalize-form.ts"]) {
    assert.equal(/"(One of your photos|The same photo|Your photos are larger|We could not save|Please agree to the price|Please confirm you have)/.test(read(file)), false, file);
  }
});

// ── PT-M4: the replacement upload ─────────────────────────────────────────

test("PT-M4: a swap counts only with a session issued for this request under its current link", async () => {
  const h = harness();
  const kit = swapKit(h);
  const request = personalized(h);
  const other = personalized(h, { linkTokenHash: hashLinkToken("Y".repeat(43)) });
  ok(await acceptQuote(h.deps, TOKEN_A));
  const token = await sendPreview(h, request.id);
  const untouched = async () => assert.equal((await h.store.getRequest(request.id))?.files.length, 1);

  // A form's session (the Personalized or the custom form) does not count
  const formSession = newUploadSession(h.clock.now);
  assert.equal(
    refused(await requestPhotoSwap(h.deps, token, sealUploadSession(formSession, kit.key), [kit.ticket(formSession.sessionId)])),
    PHOTO_SWAP_PHOTO_EXPIRED
  );
  // Nor one issued for another request
  const foreign = kit.session(other.id);
  assert.equal(refused(await requestPhotoSwap(h.deps, token, foreign.sealed, [kit.ticket(foreign.id)])), PHOTO_SWAP_PHOTO_EXPIRED);
  await untouched();
  // Nor one issued under a link that was replaced since
  const early = kit.session(request.id);
  const fresh = ok(await issueNewLink(h.deps, request.id)).token;
  assert.ok(fresh);
  assert.equal(refused(await requestPhotoSwap(h.deps, fresh, early.sealed, [kit.ticket(early.id)])), PHOTO_SWAP_PHOTO_EXPIRED);
  await untouched();
  // The page's own session, under the link in force, works
  const good = kit.session(request.id);
  ok(await requestPhotoSwap(h.deps, fresh, good.sealed, [kit.ticket(good.id)]));

  // The sealed session itself: short-lived, and each kind opens only as what it is
  const now = h.clock.now;
  const swap = newSwapUploadSession(now, "req-1", "a".repeat(64));
  assert.equal(swap.expiresAt - now.getTime(), 30 * 60 * 1000);
  const sealedSwap = sealUploadSession(swap, kit.key);
  assert.ok(sealedSwap.length <= 600);
  assert.deepEqual(openUploadSession(sealedSwap, kit.key, now)?.swap, { requestId: "req-1", tokenHash: "a".repeat(64) });
  for (const form of ["request", "personalize", "application"] as const) {
    assert.equal(openFormUploadSession(sealedSwap, kit.key, now, form), null, form);
  }
  assert.ok(openSwapUploadSession(sealedSwap, kit.key, now, "req-1", "a".repeat(64)));
  assert.equal(openSwapUploadSession(sealedSwap, kit.key, now, "req-2", "a".repeat(64)), null);
  assert.equal(openSwapUploadSession(sealedSwap, kit.key, now, "req-1", "b".repeat(64)), null);
  assert.equal(openSwapUploadSession(sealedSwap, kit.key, new Date(swap.expiresAt), "req-1", "a".repeat(64)), null);
  const sealedForm = sealUploadSession(newUploadSession(now), kit.key);
  // A session with no form kind (issued before the kinds existed; two hours at most): still
  // good on the two forms that shared sessions then, never on the artist application.
  assert.ok(openFormUploadSession(sealedForm, kit.key, now, "request"));
  assert.ok(openFormUploadSession(sealedForm, kit.key, now, "personalize"));
  assert.equal(openFormUploadSession(sealedForm, kit.key, now, "application"), null);
  assert.equal(openSwapUploadSession(sealedForm, kit.key, now, "req-1", "a".repeat(64)), null);
  // A session with a kind opens for its own form only (review of the artist area, stage A1,
  // L1): a ticket uploaded from one form can never be sent with another.
  for (const made of ["request", "personalize", "application"] as const) {
    const sealedKind = sealUploadSession(newUploadSession(now, made), kit.key);
    assert.ok(sealedKind.length <= 600);
    assert.equal(openUploadSession(sealedKind, kit.key, now)?.form, made);
    for (const asked of ["request", "personalize", "application"] as const) {
      assert.equal(openFormUploadSession(sealedKind, kit.key, now, asked) !== null, asked === made, `${made} session on the ${asked} form`);
    }
    assert.equal(openSwapUploadSession(sealedKind, kit.key, now, "req-1", "a".repeat(64)), null);
  }
  // Each page issues its own kind, and each form asks for its own.
  assert.match(read("src/app/custom/request/page.tsx"), /uploadSession=\{issueUploadSession\("request"\)\}/);
  assert.match(read("src/app/shop/design/[slug]/personalize/page.tsx"), /uploadSession=\{issueUploadSession\("personalize"\)\}/);
  assert.match(read("src/app/artists/apply/page.tsx"), /uploadSession=\{issueUploadSession\("application"\)\}/);
  assert.match(read("src/lib/custom-orders/submit-request.ts"), /openFormUploadSession\(input\.uploadSession, deps\.ticketKey as Uint8Array, now, "request"\)/);
  assert.match(read("src/lib/custom-orders/submit-personalized.ts"), /openFormUploadSession\(input\.uploadSession, deps\.ticketKey, now, "personalize"\)/);
  assert.match(read("src/lib/artists/applicationSubmit.ts"), /openFormUploadSession\(input\.uploadSession, key, now, "application"\)/);
  assert.match(read("src/lib/custom-orders/runtime.ts"), /export function issueUploadSession\(form: UploadFormKind\): string \{/);
  // Only the private page issues one
  const users = ["src/app/r/[token]/page.tsx", "src/app/shop/design/[slug]/personalize/page.tsx", "src/app/custom/request/page.tsx"].filter((file) =>
    /issueSwapUploadSession\(/.test(read(file))
  );
  assert.deepEqual(users, ["src/app/r/[token]/page.tsx"]);
});

test("PT-M4: the upload route takes a replacement photo only while that request can still take one, three at most", async () => {
  const store = new FakeCustomRequestStore();
  const key = deriveUploadTicketKey("k".repeat(40));
  const now = new Date("2026-12-01T12:00:00Z");
  const base: UploadFileDeps = { store, storage: new FakeImageStorage(), now: () => now, ticketKey: key };
  const swapSession = () => sealUploadSession(newSwapUploadSession(now, "req-1", "a".repeat(64)), key);
  const asked: unknown[] = [];
  const open: UploadFileDeps = { ...base, swapStillOpen: async (swap) => (asked.push(swap), true) };
  const closed: UploadFileDeps = { ...base, swapStillOpen: async () => false };

  // Not wired, or the request can no longer take a photo: refused, nothing stored
  for (const deps of [base, closed]) {
    const result = await uploadRequestFile(deps, { bytes: jpegBytes(), purpose: "PHOTO", session: swapSession() });
    assert.deepEqual({ ok: result.ok, status: result.ok ? 200 : result.status }, { ok: false, status: 403 });
  }
  assert.equal(store.uploads.filter((u) => !u.objectKey.startsWith("pending:")).length, 0);
  // A reference image is never a replacement photo
  const reference = await uploadRequestFile(open, { bytes: jpegBytes(), purpose: "REFERENCE", session: swapSession() });
  assert.deepEqual({ ok: reference.ok, status: reference.ok ? 200 : reference.status }, { ok: false, status: 400 });

  const session = swapSession();
  for (let photo = 1; photo <= 3; photo++) {
    assert.equal((await uploadRequestFile(open, { bytes: jpegBytes(), purpose: "PHOTO", session })).ok, true, `photo ${photo}`);
  }
  assert.deepEqual(asked[0], { requestId: "req-1", tokenHash: "a".repeat(64) });
  const fourth = await uploadRequestFile(open, { bytes: jpegBytes(), purpose: "PHOTO", session });
  assert.deepEqual({ ok: fourth.ok, status: fourth.ok ? 200 : fourth.status }, { ok: false, status: 429 });
  // A form's session is not asked about any request
  const before = asked.length;
  assert.equal((await uploadRequestFile(base, { bytes: jpegBytes(), purpose: "PHOTO", session: sealUploadSession(newUploadSession(now), key) })).ok, true);
  assert.equal(asked.length, before);
  // The real wiring asks the workflow with the live PaymentSettings switch (Wave 4a W4A-C2)
  assert.match(
    read("src/lib/custom-orders/runtime.ts"),
    /swapStillOpen: async \(swap\) =>\s*swapUploadStillOpen\(workflowDeps\(await customOrderPaymentsOpen\(\)\), swap\),/
  );
});

test("PT-M4: a form refuses a replacement-photo session, and swapUploadStillOpen follows the request", async () => {
  const admin = await activeTemplate();
  const store = new FakeCustomRequestStore();
  const key = deriveUploadTicketKey("k".repeat(40));
  const now = new Date("2026-12-01T12:00:00Z");
  const swapSession = sealUploadSession(newSwapUploadSession(now, "req-1", "a".repeat(64)), key);
  const uploaded = await uploadRequestFile(
    { store, storage: new FakeImageStorage(), now: () => now, ticketKey: key, swapStillOpen: async () => true },
    { bytes: jpegBytes(), purpose: "PHOTO", session: swapSession }
  );
  assert.equal(uploaded.ok, true);
  const result = await submitPersonalizedRequest(
    { store, templates: admin.store, notifier: new FakeNotifier(), now: () => now, ticketKey: key, paymentsConfigured: false },
    {
      designSlug: SLUG, sizeChoice: SMALL, notes: "", customerName: "Lan Nguyen", email: "lan@example.com", phone: "",
      uploadSession: swapSession, photoTickets: [uploaded.ok ? uploaded.ticket : ""], consentRights: "on", consentPhoto: "on", consentTerms: "on",
    }
  );
  assert.equal(result.ok, false);
  assert.equal(store.requests.length, 0);
  assert.match(read("src/lib/custom-orders/submit-request.ts"), /openFormUploadSession\(input\.uploadSession/);

  const h = harness();
  const request = personalized(h);
  const binding = () => ({ requestId: request.id, tokenHash: h.store.requests[0].linkTokenHash });
  assert.equal(await swapUploadStillOpen(h.deps, binding()), false, "no preview yet");
  ok(await acceptQuote(h.deps, TOKEN_A));
  await sendPreview(h, request.id);
  assert.equal(await swapUploadStillOpen(h.deps, binding()), true);
  assert.equal(await swapUploadStillOpen(h.deps, { requestId: request.id, tokenHash: "f".repeat(64) }), false, "another link");
  assert.equal(await swapUploadStillOpen(h.deps, { requestId: "missing", tokenHash: binding().tokenHash }), false);
});

test("PT-M4: three photos per swap, and only the two newest sets are kept in storage", async () => {
  const h = harness();
  const kit = swapKit(h);
  const request = personalized(h, { ...termsSnapshot(DEFAULT_CUSTOM_ORDER_SETTINGS) });
  ok(await acceptQuote(h.deps, TOKEN_A));
  let token = await sendPreview(h, request.id);

  const tooMany = kit.session(request.id);
  assert.equal(refused(await requestPhotoSwap(h.deps, token, tooMany.sealed, [1, 2, 3, 4].map(() => kit.ticket(tooMany.id)))).length > 0, true);
  assert.equal((await h.store.getRequest(request.id))?.files.length, 1);

  ok(await swapOnce(h, kit, request.id, token));
  assert.deepEqual(h.files.removed, [], "the photo just replaced is kept");
  token = await sendPreview(h, request.id);
  ok(await swapOnce(h, kit, request.id, token));
  assert.deepEqual(h.files.removed, ["private://photo/first.webp"], "the set before that is deleted");
  token = await sendPreview(h, request.id);
  ok(await swapOnce(h, kit, request.id, token));
  assert.deepEqual(h.files.removed, ["private://photo/first.webp", "private://photo/swap-5.webp"]);
  const detail = await h.store.getRequest(request.id);
  assert.ok(detail);
  assert.deepEqual(
    detail.files.map((file) => [file.objectKey.split("/").pop(), Boolean(file.replacedAt), Boolean(file.deletedAt)]),
    [["first.webp", true, true], ["swap-5.webp", true, true], ["swap-6.webp", true, false], ["swap-7.webp", false, false]]
  );
  assert.equal(detail.events.filter((e) => e.type === "REPLACED_PHOTOS_DELETED").length, 2);
  // A delete that fails does not undo the swap; it is tried again at the next one
  const t = (iso: string) => new Date(iso);
  const files = [
    { id: "a", purpose: "PHOTO", replacedAt: t("2026-11-01T00:00:00Z"), deletedAt: null },
    { id: "b", purpose: "PHOTO", replacedAt: t("2026-11-02T00:00:00Z"), deletedAt: null },
    { id: "c", purpose: "PHOTO", replacedAt: t("2026-11-02T00:00:00Z"), deletedAt: null },
    { id: "d", purpose: "PHOTO", replacedAt: null, deletedAt: null },
    { id: "e", purpose: "REFERENCE", replacedAt: t("2026-10-01T00:00:00Z"), deletedAt: null },
    { id: "f", purpose: "PHOTO", replacedAt: t("2026-10-15T00:00:00Z"), deletedAt: t("2026-11-01T00:00:00Z") },
  ];
  assert.deepEqual(replacedPhotosToDelete(files).map((file) => file.id), ["a"]);
  assert.deepEqual(replacedPhotosToDelete(files.slice(1)).map((file) => file.id), []);
});

// ── The low findings ────────────────────────────────────────────────────

test("lows: '.' and '..' are not layer names; the template routes check the admin before reading params", () => {
  for (const name of [".", "..", "", "a/b", "a\\b", "x\u0000"]) assert.equal(isSafeLayerFileName(name), false, JSON.stringify(name));
  for (const name of ["images.png", "brush layer.png", "..hidden.png"]) assert.equal(isSafeLayerFileName(name), true, name);
  const api = "src/app/api/admin/design-templates/[designId]";
  for (const route of [`${api}/layers/route.ts`, `${api}/project/route.ts`, `${api}/files/[assetId]/route.ts`]) {
    const code = read(route);
    const handler = code.slice(code.search(/export async function (GET|POST)\(/));
    const guardAt = handler.indexOf("await assertAdminApi();");
    const paramsAt = handler.indexOf("await params");
    assert.ok(guardAt > 0 && guardAt < paramsAt, `${route}: the guard comes before params`);
  }
  // Two uploads of one new layer name at once: the second replaces the first
  const templateStore = read("src/lib/custom-orders/template-store.ts");
  assert.match(templateStore, /if \(!isUniqueViolation\(error\)\) throw error;\n\s*return write\(\);/);
  // PT-L1: a template's sizes are re-checked against the design's products on every read
  assert.match(templateStore, /product: \{ designProducts: \{ some: \{ designId: row\.designId, active: true \} \} \},/);
});
