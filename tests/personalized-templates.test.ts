/**
 * Personalized templates (docs/CUSTOM_ORDER_PLAN.md, Phase 2: CO-10, CO-11, CO-12), run
 * against in-memory fakes: the template rules and the admin's use cases, the storefront's
 * button decision, the Personalized form, the fixed price and deposit snapshots, the photo
 * swap rule and the status moves. No database, no network.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  BUY_NOW_REFUSED_FOR_TEMPLATE,
  FORM_BUSY,
  FORM_REFUSED_FOR_NOW,
  FORM_TOO_MANY_TRIES,
  PERSONALIZE_NOT_AVAILABLE,
  PERSONALIZE_NO_TEXT_NOTE,
  personalizedFormPaymentSentences,
  personalizedHeadline,
  photoSwapRuleSentence,
  photoSwapsLeftSentence,
} from "../src/lib/custom-orders/customer-text";
import { depositAmountMinor } from "../src/lib/custom-orders/deposit";
import { parsePersonalizeForm } from "../src/lib/custom-orders/personalize-form";
import { DEPOSIT_PAYMENT_BUILT } from "../src/lib/custom-orders/settings";
import { canTransition } from "../src/lib/custom-orders/status";
import {
  submitPersonalizedRequest,
  type SubmitPersonalizedDeps,
} from "../src/lib/custom-orders/submit-personalized";
import {
  MAX_REQUESTS_PER_ADDRESS_PER_HOUR,
  MAX_REQUESTS_PER_EMAIL_PER_DAY,
} from "../src/lib/custom-orders/submit-request";
import {
  PERSONALIZED_MAX_PHOTOS,
  buyNowRefusedForTemplate,
  checkTemplateProject,
  designButtons,
  isSafeLayerFileName,
  personalizePath,
  templateActivationProblems,
  templatePriceMinor,
} from "../src/lib/custom-orders/template-rules";
import {
  activateTemplate,
  addTemplateLayer,
  deactivateTemplate,
  removeTemplateLayer,
  saveTemplate,
  templateAdminView,
  templateOfferBySlug,
  type TemplateDeps,
} from "../src/lib/custom-orders/templates";
import { hashLinkToken, verifyLinkToken } from "../src/lib/custom-orders/token";
import { uploadRequestFile, type UploadFileDeps } from "../src/lib/custom-orders/upload-file";
import {
  deriveUploadTicketKey,
  newSwapUploadSession,
  newUploadSession,
  sealUploadSession,
  sealUploadTicket,
} from "../src/lib/custom-orders/upload-ticket";
import {
  PAYMENT_PENDING_MESSAGE,
  PHOTO_SWAP_NEEDS_PHOTO,
  PHOTO_SWAP_PHOTO_EXPIRED,
  acceptQuote,
  addProofImage,
  approveDesign,
  customerPageModel,
  proofSetFingerprint,
  proofView,
  releaseHeldRequest,
  requestChange,
  requestPhotoSwap,
  saveQuote,
  sendDesign,
  sendQuote,
  updateBrief,
  withdrawQuote,
} from "../src/lib/custom-orders/workflow";
import { FakeCustomRequestStore, FakeImageStorage, FakeNotifier, jpegBytes } from "./helpers/custom-order-fakes";
import { TOKEN_A, harness, type Harness } from "./helpers/custom-order-workflow-fakes";
import {
  DESIGN_ID,
  FakeTemplateStore,
  LAYERS,
  MEDIUM,
  SMALL,
  handoffJson,
} from "./helpers/template-fakes";

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  assert.equal(result.ok, true, JSON.stringify(result, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  return result as Extract<T, { ok: true }>;
}
function refused(result: { ok: boolean; message?: string }): string {
  assert.equal(result.ok, false);
  return result.message ?? "";
}

// ── The project file: exactly one photo slot ──────────────────────────────

test("a template project is read by the editor's own parser and needs exactly one photo slot", () => {
  const good = checkTemplateProject(handoffJson());
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.equal(good.photoSlotId, "customer-photo");
    assert.deepEqual(good.layerFileNames, LAYERS);
  }

  const none = checkTemplateProject(
    handoffJson((scene) => {
      for (const block of scene.blocks) if (block.kind === "image") block.isCustomerPhoto = false;
    })
  );
  assert.equal(refused(none), "The project needs exactly one photo slot; found 0.");

  // The editor's own parser already refuses a second photo slot: the file is not a project.
  const two = checkTemplateProject(
    handoffJson((scene) => {
      for (const block of scene.blocks) if (block.kind === "image") block.isCustomerPhoto = true;
    })
  );
  assert.equal(two.ok, false);

  for (const junk of ["", "{", "[]", '{"version":2}', 42, null, undefined, '{"__proto__":{}}']) {
    const result = checkTemplateProject(junk);
    assert.equal(result.ok, false, String(junk));
    // The message never repeats what was in the file
    if (!result.ok && typeof junk === "string" && junk.length > 3) assert.equal(result.message.includes(junk), false);
  }

  const sameName = checkTemplateProject(
    handoffJson((scene) => {
      for (const block of scene.blocks) if (block.kind === "image" && !block.isCustomerPhoto) block.fileName = "layer.png";
    })
  );
  assert.match(refused(sameName), /same file name/);
});

test("layer file names: no path, no control characters", () => {
  for (const name of ["studio-brush-layer.png", "Nền đỏ.png", "a b.webp"]) assert.equal(isSafeLayerFileName(name), true, name);
  for (const name of ["", "../x.png", "a/b.png", "a\\b.png", "x\n.png", "y".repeat(201), 5, null]) {
    assert.equal(isSafeLayerFileName(name), false, String(name));
  }
});

// ── Activation: published design, sizes with dimensions and a price ────────────

test("a template cannot be switched on unless its design is published and every size has dimensions and a price", () => {
  const project = checkTemplateProject(handoffJson());
  const base = {
    designPublished: true,
    sides: "single",
    doubleSidedMultiplierBps: 16000,
    project,
    uploadedLayerFileNames: LAYERS,
    sizes: [{ name: "Small", active: true, inHouse: true, productActive: true, hasDimensions: true, priceMinor: 9900n }],
  };
  assert.deepEqual(templateActivationProblems(base), []);

  assert.match(templateActivationProblems({ ...base, designPublished: false })[0], /not published/);
  assert.match(templateActivationProblems({ ...base, sizes: [] })[0], /at least one size/);
  assert.match(templateActivationProblems({ ...base, sizes: [{ ...base.sizes[0], hasDimensions: false }] })[0], /no dimensions/);
  assert.match(templateActivationProblems({ ...base, sizes: [{ ...base.sizes[0], priceMinor: 0n }] })[0], /no price/);
  assert.match(templateActivationProblems({ ...base, sizes: [{ ...base.sizes[0], active: false }] })[0], /not on sale/);
  assert.match(templateActivationProblems({ ...base, sizes: [{ ...base.sizes[0], inHouse: false }] })[0], /not on sale/);
  assert.match(templateActivationProblems({ ...base, uploadedLayerFileNames: [LAYERS[0]] })[0], new RegExp(LAYERS[1]));
  assert.match(
    templateActivationProblems({ ...base, project: { ok: false, message: "The project needs exactly one photo slot; found 2." } })[0],
    /found 2/
  );
  assert.match(templateActivationProblems({ ...base, sides: "double", doubleSidedMultiplierBps: null })[0], /multiplier/);
  assert.deepEqual(templateActivationProblems({ ...base, sides: "double" }), []);
  // Every problem is reported, not only the first
  assert.equal(
    templateActivationProblems({ ...base, designPublished: false, sizes: [{ ...base.sizes[0], hasDimensions: false, priceMinor: 0n }] }).length,
    3
  );
});

test("the fixed price is the size's own price; double-sided uses the product's multiplier, in whole cents", () => {
  assert.equal(templatePriceMinor(9900n, "single", null), 9900n);
  assert.equal(templatePriceMinor(9900n, "double", 16000), 15840n);
  assert.equal(templatePriceMinor(9999n, "double", 15000), 14999n); // 14998.5 rounds half up
  assert.equal(templatePriceMinor(9900n, "double", null), null);
  assert.equal(templatePriceMinor(9900n, "double", 9000), null);
  assert.equal(templatePriceMinor(0n, "single", null), null);
  assert.equal(templatePriceMinor(9900n, "triple", 16000), null);
});

// ── The admin's use cases ────────────────────────────────────────────────

function adminWorld() {
  const store = new FakeTemplateStore();
  const storage = new FakeImageStorage();
  const removed: string[] = [];
  const deps: TemplateDeps = {
    store,
    storeLayer: (bytes) => storage.storeImage(bytes, "PHOTO"),
    removeFile: async (objectKey) => {
      removed.push(objectKey);
    },
  };
  return { store, storage, removed, deps };
}

/** A complete template for the fake design: project, both layers, one size. Not yet on. */
async function completeTemplate(w: ReturnType<typeof adminWorld>, variantIds = [SMALL]) {
  ok(await saveTemplate(w.deps, DESIGN_ID, { sides: "single", notes: "", projectJson: handoffJson(), variantIds }));
  for (const name of LAYERS) ok(await addTemplateLayer(w.deps, DESIGN_ID, name, jpegBytes()));
}

test("admin: save, upload layers, switch on; every refusal is a plain sentence", async () => {
  const w = adminWorld();
  assert.match(refused(await activateTemplate(w.deps, DESIGN_ID)), /no template yet/);
  assert.match(refused(await saveTemplate(w.deps, "nope", { sides: "single", notes: "", projectJson: "", variantIds: [] })), /not found/);
  assert.match(
    refused(await saveTemplate(w.deps, DESIGN_ID, { sides: "both", notes: "", projectJson: "", variantIds: [] })),
    /single-sided or double-sided/
  );
  // A size the design is not offered in is refused, whatever the browser sent
  assert.match(
    refused(await saveTemplate(w.deps, DESIGN_ID, { sides: "single", notes: "", projectJson: "", variantIds: ["99999999-9999-4999-8999-999999999999"] })),
    /not a size this design is offered in/
  );
  // A project with no photo slot is refused and nothing is saved
  const noSlot = handoffJson((scene) => {
    for (const block of scene.blocks) if (block.kind === "image") block.isCustomerPhoto = false;
  });
  assert.equal(
    refused(await saveTemplate(w.deps, DESIGN_ID, { sides: "single", notes: "", projectJson: noSlot, variantIds: [SMALL] })),
    "The project needs exactly one photo slot; found 0."
  );
  assert.equal(w.store.templates.length, 0);

  ok(await saveTemplate(w.deps, DESIGN_ID, { sides: "single", notes: " For weddings ", projectJson: handoffJson(), variantIds: [SMALL, SMALL] }));
  assert.equal(w.store.templates[0].notes, "For weddings");
  assert.deepEqual(w.store.templates[0].variantIds, [SMALL]);
  // Not complete yet: the layers are missing
  const before = await templateAdminView(w.deps, DESIGN_ID);
  assert.ok(before);
  assert.match(before.problems.join(" "), /Upload the layer files/);
  assert.match(refused(await activateTemplate(w.deps, DESIGN_ID)), /Upload the layer files/);

  assert.match(refused(await addTemplateLayer(w.deps, DESIGN_ID, "../evil.png", jpegBytes())), /file name/);
  assert.match(refused(await addTemplateLayer(w.deps, DESIGN_ID, LAYERS[0], new Uint8Array([1, 2, 3]))), /./);
  assert.equal(w.storage.stored.length, 0, "a refused layer stores nothing");
  for (const name of LAYERS) ok(await addTemplateLayer(w.deps, DESIGN_ID, name, jpegBytes()));
  // The same name again replaces the file and the old one is deleted
  const firstKey = w.store.templates[0].assets[0].objectKey;
  ok(await addTemplateLayer(w.deps, DESIGN_ID, LAYERS[0], jpegBytes()));
  assert.deepEqual(w.removed, [firstKey]);
  assert.equal(w.store.templates[0].assets.length, 2);

  ok(await activateTemplate(w.deps, DESIGN_ID));
  assert.equal(w.store.templates[0].active, true);
  assert.ok(w.store.events.some((event) => event.type === "TEMPLATE_ACTIVATED"));
  // Keeping the stored project: an empty file field changes nothing about it
  ok(await saveTemplate(w.deps, DESIGN_ID, { sides: "single", notes: "", projectJson: "", variantIds: [SMALL, MEDIUM] }));
  assert.equal(w.store.templates[0].active, true);
  assert.ok(w.store.templates[0].sceneJson);

  ok(await deactivateTemplate(w.deps, DESIGN_ID));
  assert.equal(w.store.templates[0].active, false);
});

test("admin: publish requirement, sizes without dimensions or price, and edits that break an active template", async () => {
  const w = adminWorld();
  await completeTemplate(w);

  w.store.designs[0].published = false;
  assert.match(refused(await activateTemplate(w.deps, DESIGN_ID)), /not published/);
  w.store.designs[0].published = true;

  w.store.variants[0].hasDimensions = false;
  assert.match(refused(await activateTemplate(w.deps, DESIGN_ID)), /"Small" has no dimensions/);
  w.store.variants[0].hasDimensions = true;
  w.store.variants[0].priceMinor = 0n;
  assert.match(refused(await activateTemplate(w.deps, DESIGN_ID)), /"Small" has no price/);
  w.store.variants[0].priceMinor = 9900n;
  ok(await activateTemplate(w.deps, DESIGN_ID));

  // Removing a layer the project still names leaves the template on, and unsellable: only
  // the admin switches a template off (review PT-M1)
  const asset = w.store.templates[0].assets[0];
  const removedLayer = ok(await removeTemplateLayer(w.deps, DESIGN_ID, asset.id));
  assert.equal(removedLayer.cannotBeSold, true);
  assert.equal(w.store.templates[0].active, true);
  assert.equal(await templateOfferBySlug(w.deps, "wedding-blessing"), null);
  assert.ok(w.removed.includes(asset.objectKey));
  assert.match(refused(await removeTemplateLayer(w.deps, DESIGN_ID, asset.id)), /no longer exists/);

  // Saving with no sizes left does the same: still on, not sold
  ok(await addTemplateLayer(w.deps, DESIGN_ID, asset.fileName, jpegBytes()));
  assert.ok(await templateOfferBySlug(w.deps, "wedding-blessing"), "complete again: offered again");
  const saved = ok(await saveTemplate(w.deps, DESIGN_ID, { sides: "single", notes: "", projectJson: "", variantIds: [] }));
  assert.equal(saved.cannotBeSold, true);
  assert.equal(w.store.templates[0].active, true);
  assert.equal(await templateOfferBySlug(w.deps, "wedding-blessing"), null);
});

// ── The storefront: the offer and the buttons ───────────────────────────────

test("button decision: an active template means Personalize and Custom design, and never Buy Now", () => {
  assert.deepEqual(designButtons({ buyable: true, hasActiveTemplate: true }), { buyNow: false, personalize: true, custom: true });
  assert.deepEqual(designButtons({ buyable: false, hasActiveTemplate: true }), { buyNow: false, personalize: true, custom: true });
  assert.deepEqual(designButtons({ buyable: true, hasActiveTemplate: false }), { buyNow: true, personalize: false, custom: true });
  assert.deepEqual(designButtons({ buyable: false, hasActiveTemplate: false }), { buyNow: false, personalize: false, custom: false });
  assert.equal(buyNowRefusedForTemplate(true), true);
  assert.equal(buyNowRefusedForTemplate(false), false);
  assert.equal(personalizePath("wedding-blessing"), "/shop/design/wedding-blessing/personalize");
  assert.match(BUY_NOW_REFUSED_FOR_TEMPLATE, /Personalize With Your Photo/);
});

test("the offer exists only for a published design whose template is on and still complete", async () => {
  const w = adminWorld();
  assert.equal(await templateOfferBySlug(w.deps, "wedding-blessing"), null, "no template");
  await completeTemplate(w, [MEDIUM, SMALL]);
  assert.equal(await templateOfferBySlug(w.deps, "wedding-blessing"), null, "template off");
  ok(await activateTemplate(w.deps, DESIGN_ID));

  const offer = await templateOfferBySlug(w.deps, "wedding-blessing");
  assert.ok(offer);
  assert.equal(offer.sides, "single");
  // Cheapest first, each at the size's own price
  assert.deepEqual(offer.sizes.map((s) => [s.variantId, s.priceMinor]), [[SMALL, 9900n], [MEDIUM, 14900n]]);

  for (const slug of ["unknown-design", "Wedding-Blessing", "../x", "", "a".repeat(121)]) {
    assert.equal(await templateOfferBySlug(w.deps, slug), null, slug);
  }
  w.store.designs[0].published = false;
  assert.equal(await templateOfferBySlug(w.deps, "wedding-blessing"), null, "hidden design");
  w.store.designs[0].published = true;
  // A size taken off sale after activation is left out; the other is still offered (PT-M1)
  w.store.variants[1].active = false;
  assert.deepEqual((await templateOfferBySlug(w.deps, "wedding-blessing"))?.sizes.map((s) => s.variantId), [SMALL]);
  w.store.variants[1].active = true;
  ok(await deactivateTemplate(w.deps, DESIGN_ID));
  assert.equal(await templateOfferBySlug(w.deps, "wedding-blessing"), null, "deactivated: back to Buy Now");
});

// ── The Personalized form ─────────────────────────────────────────────────

const START = new Date("2026-12-01T12:00:00Z");

async function formWorld(options: { payments?: boolean } = {}) {
  const admin = adminWorld();
  await completeTemplate(admin, [SMALL, MEDIUM]);
  ok(await activateTemplate(admin.deps, DESIGN_ID));
  const store = new FakeCustomRequestStore();
  const storage = new FakeImageStorage();
  const notifier = new FakeNotifier();
  const key = deriveUploadTicketKey("k".repeat(40));
  const clock = { now: START };
  const uploadDeps: UploadFileDeps = { store, storage, now: () => clock.now, ticketKey: key };
  let n = 0;
  const deps: SubmitPersonalizedDeps = {
    store,
    templates: admin.store,
    notifier,
    now: () => clock.now,
    ticketKey: key,
    paymentsConfigured: options.payments ?? false,
    newRequestNumber: () => `TBR-${String(++n).padStart(8, "2")}`,
    newLinkToken: () => String.fromCharCode(65 + n).repeat(43),
  };
  const session = () => sealUploadSession(newUploadSession(clock.now), key);
  const upload = async (sealedSession: string) => {
    const result = await uploadRequestFile(uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: sealedSession });
    assert.equal(result.ok, true);
    return result.ok ? result.ticket : "";
  };
  const form = async (overrides: Record<string, unknown> = {}) => {
    const uploadSession = session();
    return {
      designSlug: "wedding-blessing",
      sizeChoice: SMALL,
      notes: "",
      customerName: "Lan Nguyen",
      email: "lan@example.com",
      phone: "",
      uploadSession,
      photoTickets: [await upload(uploadSession)],
      consentRights: "on",
      consentPhoto: "on",
      consentTerms: "on",
      ...overrides,
    };
  };
  return { admin, store, storage, notifier, key, clock, deps, session, upload, form };
}

test("the form: one photo is required, three at most, all three tick boxes, and no price or text field exists", async () => {
  const w = await formWorld();
  assert.equal(parsePersonalizeForm(await w.form()).ok, true);
  for (const [overrides, field] of [
    [{ photoTickets: [] }, "photoTickets"],
    [{ photoTickets: ["a", "b", "c", "d"] }, "photoTickets"],
    [{ consentRights: "" }, "consentRights"],
    [{ consentPhoto: "" }, "consentPhoto"],
    [{ consentTerms: "" }, "consentTerms"],
    [{ sizeChoice: "small" }, "sizeChoice"],
    [{ email: "not-an-address" }, "email"],
    [{ customerName: " " }, "customerName"],
    [{ designSlug: "../etc" }, "designSlug"],
  ] as const) {
    const parsed = parsePersonalizeForm(await w.form(overrides));
    assert.equal(parsed.ok, false, field);
    if (!parsed.ok) assert.ok(parsed.fieldErrors[field], field);
  }
  // Unknown fields are refused outright: a price, a total or a verse can never ride along
  for (const extra of [{ priceMinor: "1" }, { totalMinor: "1" }, { verseText: "x" }, { templateId: "t" }, { tier: "CUSTOM" }]) {
    assert.equal(parsePersonalizeForm({ ...(await w.form()), ...extra }).ok, false, Object.keys(extra)[0]);
  }
  assert.equal(PERSONALIZED_MAX_PHOTOS, 3);
  assert.match(PERSONALIZE_NO_TEXT_NOTE, /cannot be edited/);
});

test("submit: a Personalized request with the price and deposit written down by the server", async () => {
  const w = await formWorld();
  const result = ok(await submitPersonalizedRequest(w.deps, await w.form({ sizeChoice: MEDIUM }), { clientHash: "c1" }));
  assert.equal(result.priceMinor, 14900n);
  // Deposits are switched on by default, but payments are not set up: no deposit applies
  assert.equal(result.depositMinor, null);
  assert.equal(result.held, false);

  const saved = w.store.requests[0];
  assert.equal(saved.tier, "PERSONALIZED");
  // No quote step: the request waits for the customer's yes with its price already recorded
  assert.equal(saved.status, "AWAITING_DEPOSIT");
  assert.equal(saved.templateId, w.admin.store.templates[0].id);
  assert.equal(saved.catalogVariantId, MEDIUM);
  assert.equal(saved.sides, "single");
  assert.equal(saved.division, "personal");
  assert.deepEqual([saved.names, saved.eventDate, saved.verseText, saved.verseId], [null, null, null, null]);
  assert.equal(saved.fixedPrice?.totalMinor, 14900n);
  assert.deepEqual(saved.fixedPrice?.lines.map((line) => [line.kind, line.amountMinor]), [["BASE", 14900n]]);
  assert.match(saved.fixedPrice?.lines[0].label ?? "", /Wedding Blessing/);
  assert.equal(saved.files.length, 1);
  assert.equal(saved.files[0].purpose, "PHOTO");
  assert.deepEqual(saved.references, [{ kind: "CATALOG_DESIGN", designId: DESIGN_ID, fileId: null, position: 0 }]);
  assert.equal(saved.event.type, "PERSONALIZED_SUBMITTED");
  assert.equal(saved.event.detail.priceMinor, "14900");
  assert.equal(saved.event.detail.depositMinor, null);
  // The upload record is claimed in the same step, and the link is stored only as a hash
  assert.ok(w.store.uploads.every((upload) => upload.claimedAt !== null));
  assert.ok(result.token);
  assert.equal(verifyLinkToken(result.token, saved.linkTokenHash), true);
  assert.equal(saved.linkTokenHash, hashLinkToken(result.token));
  assert.equal(JSON.stringify(saved.event).includes(result.token), false);
  assert.equal(w.notifier.sent[0].tier, "PERSONALIZED");
});

test("submit: the price follows the catalog at submit time, never the browser; deposits active snapshot the deposit", async () => {
  const w = await formWorld({ payments: true });
  w.store.settings.depositPercent = 10;
  // The catalog price changed after the page was drawn: the request takes the price as it is now
  w.admin.store.variants[0].priceMinor = 12345n;
  const result = ok(await submitPersonalizedRequest(w.deps, await w.form()));
  assert.equal(result.priceMinor, 12345n);
  assert.equal(result.depositMinor, depositAmountMinor(12345n, 10));
  assert.equal(result.depositMinor, 1235n);
  assert.equal(w.store.requests[0].event.detail.depositPercent, 10);
  assert.equal(w.store.requests[0].event.detail.depositMinor, "1235");
  // What the form says matches what the code will do
  assert.match(personalizedFormPaymentSentences(true, 10, "$12.35").join(" "), /10% deposit on the fixed price: \$12\.35/);
  assert.match(personalizedFormPaymentSentences(true, 10, "$12.35").join(" "), /deposit is refunded/);
  assert.match(personalizedFormPaymentSentences(false, 10, "$12.35").join(" "), /No payment is taken/);
  assert.equal(/deposit/i.test(personalizedFormPaymentSentences(false, 10, "$12.35").join(" ")), false);
});

test("submit: an unknown or hidden design, an inactive template and a size not offered are all refused", async () => {
  const w = await formWorld();
  const notAvailable = async (form: Record<string, unknown>) => {
    const result = await submitPersonalizedRequest(w.deps, form);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.formError, PERSONALIZE_NOT_AVAILABLE);
  };
  await notAvailable(await w.form({ designSlug: "no-such-design" }));
  w.admin.store.designs[0].published = false;
  await notAvailable(await w.form());
  w.admin.store.designs[0].published = true;
  ok(await deactivateTemplate(w.admin.deps, DESIGN_ID));
  await notAvailable(await w.form());
  ok(await activateTemplate(w.admin.deps, DESIGN_ID));

  // A real catalog size that this template does not offer
  ok(await saveTemplate(w.admin.deps, DESIGN_ID, { sides: "single", notes: "", projectJson: "", variantIds: [SMALL] }));
  const wrongSize = await submitPersonalizedRequest(w.deps, await w.form({ sizeChoice: MEDIUM }));
  assert.equal(wrongSize.ok, false);
  if (!wrongSize.ok) assert.match(wrongSize.fieldErrors.sizeChoice ?? "", /no longer available/);
  assert.equal(w.store.requests.length, 0);
});

test("submit: photos must be this form's own sealed tickets", async () => {
  const w = await formWorld();
  const expectPhotoError = async (form: Record<string, unknown>) => {
    const result = await submitPersonalizedRequest(w.deps, form);
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.fieldErrors.photoTickets, JSON.stringify(result.fieldErrors));
  };
  await expectPhotoError(await w.form({ photoTickets: ["made-up"] }));
  // A ticket from another visit to the form
  const other = w.session();
  await expectPhotoError(await w.form({ photoTickets: [await w.upload(other)] }));
  // A reference ticket cannot stand in for a photo
  const session = w.session();
  const reference = sealUploadTicket(
    { sessionId: "0".repeat(32), purpose: "REFERENCE", objectKey: "private://x", mimeType: "image/webp", sha256: "a".repeat(64), width: 10, height: 10, sizeBytes: 10, expiresAt: START.getTime() + 60_000 },
    w.key
  );
  await expectPhotoError(await w.form({ uploadSession: session, photoTickets: [reference] }));
  // The same ticket twice
  const mine = w.session();
  const ticket = await w.upload(mine);
  await expectPhotoError(await w.form({ uploadSession: mine, photoTickets: [ticket, ticket] }));
  // An expired ticket
  const late = await w.form();
  w.clock.now = new Date(START.getTime() + 3 * 60 * 60 * 1000);
  await expectPhotoError(late);
  w.clock.now = START;
  // No key on this deployment: uploads cannot be checked at all
  const noKey = await submitPersonalizedRequest({ ...w.deps, ticketKey: null }, await w.form());
  assert.equal(noKey.ok, false);
  assert.equal(w.store.requests.length, 0, "no refused form was saved");

  // A photo already sent with a request cannot be sent with another
  const reusedSession = w.session();
  const reused = await w.upload(reusedSession);
  ok(await submitPersonalizedRequest(w.deps, await w.form({ uploadSession: reusedSession, photoTickets: [reused], email: "a@example.com" })));
  const again = await submitPersonalizedRequest(w.deps, await w.form({ uploadSession: reusedSession, photoTickets: [reused], email: "b@example.com" }));
  assert.equal(again.ok, false);
  if (!again.ok) assert.match(again.fieldErrors.photoTickets ?? "", /already sent/);
});

test("submit: the same caps as the custom form, counted over both kinds of request, and they fail closed", async () => {
  const perAddress = await formWorld();
  for (let i = 0; i < MAX_REQUESTS_PER_ADDRESS_PER_HOUR; i++) {
    ok(await submitPersonalizedRequest(perAddress.deps, await perAddress.form({ email: `p${i}@example.com` }), { clientHash: "same" }));
  }
  const blocked = await submitPersonalizedRequest(perAddress.deps, await perAddress.form({ email: "new@example.com" }), { clientHash: "same" });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.formError, FORM_TOO_MANY_TRIES);

  const perEmail = await formWorld();
  for (let i = 0; i < MAX_REQUESTS_PER_EMAIL_PER_DAY; i++) {
    ok(await submitPersonalizedRequest(perEmail.deps, await perEmail.form(), { clientHash: `c${i}` }));
  }
  const sameEmail = await submitPersonalizedRequest(perEmail.deps, await perEmail.form(), { clientHash: "other" });
  assert.equal(sameEmail.ok, false);
  // The refusal says nothing about the address
  if (!sameEmail.ok) assert.equal(sameEmail.formError, FORM_REFUSED_FOR_NOW);

  // Held for review above the threshold: saved, no link goes out
  const held = await formWorld();
  held.store.settings.reviewHoldPerDay = 1;
  ok(await submitPersonalizedRequest(held.deps, await held.form({ email: "one@example.com" })));
  const second = ok(await submitPersonalizedRequest(held.deps, await held.form({ email: "two@example.com" })));
  assert.equal(second.held, true);
  assert.equal(second.token, null);
  assert.equal(second.emailedCustomer, false);
  assert.ok(held.store.requests[1].heldAt);
  assert.equal(held.notifier.sent[1].token, null);

  // The emergency ceiling stops the form
  const stopped = await formWorld();
  stopped.store.settings.emergencyStopPerDay = 1;
  ok(await submitPersonalizedRequest(stopped.deps, await stopped.form({ email: "one@example.com" })));
  const over = await submitPersonalizedRequest(stopped.deps, await stopped.form({ email: "two@example.com" }));
  assert.equal(over.ok, false);
  if (!over.ok) assert.equal(over.formError, FORM_BUSY);

  // The database cannot be asked: nothing is saved
  const down = await formWorld();
  const form = await down.form();
  down.store.failCounts = true;
  await assert.rejects(() => submitPersonalizedRequest(down.deps, form, { clientHash: "c" }));
  assert.equal(down.store.requests.length, 0);
});

// ── The private link: fixed price, preview, approve, photo swap ────────────────

const PRICE = 9900n;

/** A Personalized request as the form leaves it: awaiting the customer's yes, price recorded. */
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
      { id: "price-1", version: 1, lines: [{ kind: "BASE", label: "Wedding Blessing, Small", amountMinor: PRICE }], totalMinor: PRICE, status: "SENT", sentAt: new Date("2026-11-01T12:00:00Z"), acceptedAt: null },
    ],
    ...overrides,
  });
}

function swapKit(h: Harness) {
  const key = deriveUploadTicketKey("s".repeat(40));
  h.deps.ticketKey = key;
  let n = 0;
  // As the private page does when it is shown: a session for that request, under the link
  // it carries at that moment.
  const session = () => {
    const bound = h.store.requests.find((r) => r.tier === "PERSONALIZED") ?? h.store.requests[0];
    const opened = newSwapUploadSession(h.clock.now, bound.id, bound.linkTokenHash);
    return { sealed: sealUploadSession(opened, key), id: opened.sessionId };
  };
  const ticket = (sessionId: string, overrides: Record<string, unknown> = {}) =>
    sealUploadTicket(
      {
        sessionId,
        purpose: "PHOTO",
        objectKey: `private://photo/swap-${++n}.webp`,
        mimeType: "image/webp",
        sha256: "b".repeat(64),
        width: 800,
        height: 800,
        sizeBytes: 4096,
        expiresAt: h.clock.now.getTime() + 60 * 60 * 1000,
        ...overrides,
      } as Parameters<typeof sealUploadTicket>[0],
      key
    );
  return { key, session, ticket };
}

/** Accepts the price, attaches a preview and sends it. Returns the link the customer holds. */
async function previewSent(h: Harness, id: string, token: string): Promise<string> {
  ok(await acceptQuote(h.deps, token));
  return sendPreview(h, id);
}
async function sendPreview(h: Harness, id: string): Promise<string> {
  ok(await addProofImage(h.deps, id, jpegBytes(), "front"));
  const sent = ok(await sendDesign(h.deps, id));
  const token = sent.token ?? h.tokens[h.tokens.length - 1];
  assert.ok(token);
  return token;
}

test("no quote step: the page shows the fixed price, and accepting it starts the preview (payments not set up)", async () => {
  const h = harness();
  const request = personalized(h);
  const detail = await h.store.getRequest(request.id);
  assert.ok(detail);
  const model = customerPageModel(detail, h.store.settings, false);
  assert.equal(model.personalized, true);
  assert.equal(model.quote?.totalMinor, PRICE);
  assert.equal(model.canAcceptQuote, true);
  assert.equal(model.noPaymentNow, true);
  assert.equal(model.depositMinor, null);
  assert.equal(model.photoSwap, null);
  assert.match(model.headline, /Confirm the fixed price/);
  assert.match(model.headline, /No payment is taken/);

  // The admin cannot write, send or withdraw a quote for it, or edit its brief
  for (const result of [
    await saveQuote(h.deps, request.id, [{ kind: "BASE", label: "Base", amountMinor: 1n }]),
    await sendQuote(h.deps, request.id),
    await withdrawQuote(h.deps, request.id),
  ]) {
    assert.match(refused(result), /fixed price/);
  }
  assert.match(
    refused(await updateBrief(h.deps, request.id, { sizeChoice: "other", otherWidth: "100", otherHeight: "100", otherUnit: "mm", sides: "single", names: "", eventDate: "", verseText: "" })),
    /follows its template/
  );

  ok(await acceptQuote(h.deps, TOKEN_A));
  const after = await h.store.getRequest(request.id);
  assert.equal(after?.status, "IN_DESIGN");
  assert.equal(after?.quotes[0].status, "ACCEPTED");
  assert.equal(after?.quotes[0].totalMinor, PRICE);
});

test("deposits active: the fixed price shows its deposit, and the stand-in is refused with the payment sentence", async () => {
  const h = harness({ payments: true });
  const request = personalized(h);
  const detail = await h.store.getRequest(request.id);
  assert.ok(detail);
  const model = customerPageModel(detail, h.store.settings, true);
  assert.equal(model.depositPercent, 10);
  assert.equal(model.depositMinor, 990n);
  assert.equal(model.canAcceptQuote, false);
  assert.equal(model.canPayDeposit, true);
  assert.equal(model.paymentPending, false);
  // Wave 4a: deposit payment is built, so the page tells the customer work starts once paid
  assert.match(personalizedHeadline("AWAITING_DEPOSIT", true), /once the deposit is paid/);
  assert.equal(/confirm/i.test(personalizedHeadline("AWAITING_DEPOSIT", true)), false);
  assert.equal(model.headline, personalizedHeadline("AWAITING_DEPOSIT", true));
  assert.match(personalizedHeadline("AWAITING_DEPOSIT", true, false), /Payment is being set up; we will email you/);
  // Direct free acceptance is still refused when deposits are active; customer pays via Stripe checkout
  assert.equal(DEPOSIT_PAYMENT_BUILT, true);
  assert.equal(refused(await acceptQuote(h.deps, TOKEN_A)), PAYMENT_PENDING_MESSAGE);
  assert.equal((await h.store.getRequest(request.id))?.status, "AWAITING_DEPOSIT");
});

test("the preview: approve records the version; a free-text change is not offered for a Personalized request", async () => {
  const h = harness();
  const request = personalized(h);
  const token = await previewSent(h, request.id, TOKEN_A);
  const detail = await h.store.getRequest(request.id);
  assert.ok(detail);
  assert.equal(detail.status, "DESIGN_READY");
  const model = customerPageModel(detail, h.store.settings, false);
  assert.equal(model.canApprove, true);
  assert.equal(model.canRequestChange, false);
  assert.equal(model.changeDeposit, null);
  assert.deepEqual(
    { freeLeft: model.photoSwap?.freeLeft, canSend: model.photoSwap?.canSend, amount: model.photoSwap?.amountMinor },
    { freeLeft: 1, canSend: true, amount: 990n }
  );
  assert.match(refused(await requestChange(h.deps, token, "Please change the verse")), /no design to change/);
  assert.equal((await h.store.getRequest(request.id))?.status, "DESIGN_READY");

  ok(await approveDesign(h.deps, token, proofSetFingerprint(proofView(detail).latestSent)));
  const approved = await h.store.getRequest(request.id);
  assert.equal(approved?.status, "APPROVED");
  assert.equal(h.store.approvals[0].byEmail, "an@example.com");
});

test("photo swap: the first is free and is counted; the new photo replaces the old as a new set", async () => {
  const h = harness();
  const kit = swapKit(h);
  const request = personalized(h);
  let token = await previewSent(h, request.id, TOKEN_A);

  const session = kit.session();
  ok(await requestPhotoSwap(h.deps, token, session.sealed, [kit.ticket(session.id), kit.ticket(session.id)]));
  const swapped = await h.store.getRequest(request.id);
  assert.ok(swapped);
  assert.equal(swapped.status, "IN_DESIGN");
  assert.equal(swapped.freeSwapsUsed, 1);
  const [old, ...fresh] = swapped.files;
  assert.ok(old.replacedAt, "the earlier photo is marked as replaced, not deleted");
  assert.equal(fresh.length, 2);
  assert.ok(fresh.every((file) => file.purpose === "PHOTO" && !file.replacedAt));
  assert.equal(swapped.changes[0].free, true);
  assert.equal(swapped.changes[0].newPhotoId, fresh[0].id);
  const event = swapped.events.find((e) => e.type === "PHOTO_SWAP_REQUESTED");
  assert.deepEqual(
    { free: event?.detail?.free, used: event?.detail?.freeSwapsUsed, allowed: event?.detail?.freeSwapsAllowed, photos: event?.detail?.photos },
    { free: true, used: 1, allowed: 1, photos: 2 }
  );
  assert.equal(JSON.stringify(event).includes("private://"), false, "no storage address in the activity log");
  assert.ok(h.notifier.founderMail.some((mail) => mail.kind === "PHOTO_SWAP_REQUESTED"));
  assert.ok(h.notifier.customerMail.some((mail) => mail.kind === "PHOTO_SWAP_RECEIVED"));

  // The next preview is version 2; after it, no free swap is left
  token = await sendPreview(h, request.id);
  const second = await h.store.getRequest(request.id);
  assert.ok(second);
  assert.equal(second.proofs.filter((p) => p.sentAt).length, 2);
  const model = customerPageModel(second, h.store.settings, false);
  assert.deepEqual(
    { freeLeft: model.photoSwap?.freeLeft, canSend: model.photoSwap?.canSend, notCharged: model.photoSwap?.notChargedNow, pending: model.photoSwap?.paymentPending },
    { freeLeft: 0, canSend: true, notCharged: true, pending: false }
  );

  // Stand-in rule: deposits are not active, so a further swap goes ahead and is not free
  const again = kit.session();
  ok(await requestPhotoSwap(h.deps, token, again.sealed, [kit.ticket(again.id)]));
  const third = await h.store.getRequest(request.id);
  assert.equal(third?.status, "IN_DESIGN");
  assert.equal(third?.freeSwapsUsed, 1, "only free swaps are counted");
  assert.equal(third?.changes.filter((c) => c.newPhotoId).length, 2);
  assert.equal(third?.changes[third.changes.length - 1].free, false);
});

test("photo swap with deposits active: free swaps still go ahead; a further one is blocked with the payment sentence", async () => {
  const h = harness({ payments: true });
  const kit = swapKit(h);
  // Reached review before payments were switched on (the only way while paying is not built)
  const request = personalized(h, {
    status: "DESIGN_READY",
    acceptedQuoteId: "price-1",
    quotes: [
      { id: "price-1", version: 1, lines: [{ kind: "BASE", label: "Wedding Blessing, Small", amountMinor: PRICE }], totalMinor: PRICE, status: "ACCEPTED", sentAt: new Date("2026-11-01T12:00:00Z"), acceptedAt: new Date("2026-11-02T12:00:00Z") },
    ],
    proofs: [
      { id: "proof-1", version: 1, side: "front", objectKey: "custom-request-proofs/p1.webp", mimeType: "image/webp", sentAt: new Date("2026-11-03T12:00:00Z"), deletedAt: null, createdAt: new Date("2026-11-03T11:00:00Z") },
    ],
  });
  const first = kit.session();
  ok(await requestPhotoSwap(h.deps, TOKEN_A, first.sealed, [kit.ticket(first.id)]));
  assert.equal((await h.store.getRequest(request.id))?.freeSwapsUsed, 1);

  const token = await sendPreview(h, request.id);
  const detail = await h.store.getRequest(request.id);
  assert.ok(detail);
  const model = customerPageModel(detail, h.store.settings, true);
  assert.deepEqual(
    { canSend: model.photoSwap?.canSend, pending: model.photoSwap?.paymentPending, amount: model.photoSwap?.amountMinor, percent: model.photoSwap?.percent },
    { canSend: false, pending: true, amount: 990n, percent: 10 }
  );
  const second = kit.session();
  assert.equal(refused(await requestPhotoSwap(h.deps, token, second.sealed, [kit.ticket(second.id)])), PAYMENT_PENDING_MESSAGE);
  const after = await h.store.getRequest(request.id);
  assert.equal(after?.status, "DESIGN_READY");
  assert.equal(after?.files.filter((f) => !f.replacedAt).length, 1, "nothing was added");

  // The setting decides how many are free; zero means the first swap already needs paying
  const none = harness({ payments: true });
  const noneKit = swapKit(none);
  none.store.settings.freePhotoSwaps = 0;
  personalized(none, { status: "DESIGN_READY", acceptedQuoteId: "price-1", quotes: detail.quotes.slice(0, 1), proofs: [detail.proofs[detail.proofs.length - 1]] });
  const s = noneKit.session();
  assert.equal(refused(await requestPhotoSwap(none.deps, TOKEN_A, s.sealed, [noneKit.ticket(s.id)])), PAYMENT_PENDING_MESSAGE);

  // A price for a further change is stated only when one would really be charged
  const rule = { freeSwaps: 1, maxSwaps: 3, percent: 10, amount: "$9.90" };
  assert.equal(photoSwapRuleSentence({ ...rule, charged: false }), "Your first photo change is free. You can change the photo up to 3 times.");
  assert.match(photoSwapRuleSentence({ ...rule, charged: true }), /costs 10% of the fixed price: \$9\.90/);
  assert.equal(photoSwapRuleSentence({ ...rule, freeSwaps: 0, charged: false }), "You can change the photo up to 3 times.");
  assert.match(photoSwapsLeftSentence(1), /1 photo change left/);
  assert.equal(photoSwapsLeftSentence(0), "For more changes, please contact us.");
});

test("the replacement upload is bound to the link token, the page's session and the request", async () => {
  const h = harness();
  const kit = swapKit(h);
  const request = personalized(h);
  const token = await previewSent(h, request.id, TOKEN_A);
  const session = kit.session();
  const good = () => [kit.ticket(session.id)];
  const untouched = async () => {
    const detail = await h.store.getRequest(request.id);
    assert.equal(detail?.status, "DESIGN_READY");
    assert.equal(detail?.files.length, 1);
    assert.equal(detail?.freeSwapsUsed, 0);
  };

  // A wrong, malformed or stale link: the same answer, nothing changes
  for (const bad of ["Z".repeat(43), TOKEN_A, "short", "", null, 7]) {
    assert.match(refused(await requestPhotoSwap(h.deps, bad, session.sealed, good())), /no longer valid/);
  }
  await untouched();
  // No photo, too many photos, something that is not a list
  assert.equal(refused(await requestPhotoSwap(h.deps, token, session.sealed, [])), PHOTO_SWAP_NEEDS_PHOTO);
  assert.equal(refused(await requestPhotoSwap(h.deps, token, session.sealed, "ticket")), PHOTO_SWAP_NEEDS_PHOTO);
  assert.equal(
    refused(await requestPhotoSwap(h.deps, token, session.sealed, Array.from({ length: PERSONALIZED_MAX_PHOTOS + 1 }, () => kit.ticket(session.id)))),
    PHOTO_SWAP_NEEDS_PHOTO
  );
  // A ticket from another session, a forged ticket, a missing session, a reference ticket,
  // an expired ticket, the same ticket twice
  const other = kit.session();
  const twice = kit.ticket(session.id);
  for (const [sealedSession, tickets] of [
    [session.sealed, [kit.ticket(other.id)]],
    [session.sealed, ["forged"]],
    ["", good()],
    ["forged", good()],
    [session.sealed, [kit.ticket(session.id, { purpose: "REFERENCE" })]],
    [session.sealed, [kit.ticket(session.id, { expiresAt: h.clock.now.getTime() - 1 })]],
    [session.sealed, [twice, twice]],
    [session.sealed, [kit.ticket(session.id, { objectKey: "private://photo/first.webp" })]],
  ] as const) {
    assert.equal(refused(await requestPhotoSwap(h.deps, token, sealedSession, [...tickets])), PHOTO_SWAP_PHOTO_EXPIRED);
  }
  // A ticket sealed with another key (another deployment, or made up)
  const foreign = sealUploadTicket(
    { sessionId: session.id, purpose: "PHOTO", objectKey: "private://photo/x.webp", mimeType: "image/webp", sha256: "c".repeat(64), width: 1, height: 1, sizeBytes: 1, expiresAt: h.clock.now.getTime() + 1000 },
    deriveUploadTicketKey("z".repeat(40))
  );
  assert.equal(refused(await requestPhotoSwap(h.deps, token, session.sealed, [foreign])), PHOTO_SWAP_PHOTO_EXPIRED);
  // No key on this deployment
  assert.equal(refused(await requestPhotoSwap({ ...h.deps, ticketKey: null }, token, session.sealed, good())), PHOTO_SWAP_PHOTO_EXPIRED);
  await untouched();

  // A photo that already belongs to another request is refused inside the write
  const elsewhere = h.store.add({ linkTokenHash: hashLinkToken("Y".repeat(43)), files: [{ id: "x", purpose: "PHOTO", objectKey: "private://photo/taken.webp", mimeType: "image/webp", width: 1, height: 1, sizeBytes: 1, deletedAt: null }] });
  assert.ok(elsewhere);
  assert.match(
    refused(await requestPhotoSwap(h.deps, token, session.sealed, [kit.ticket(session.id, { objectKey: "private://photo/taken.webp" })])),
    /already answered/
  );
  await untouched();

  // Not a Personalized request: there is no photo swap
  const custom = harness();
  const customKit = swapKit(custom);
  custom.store.add({ status: "DESIGN_READY" });
  const cs = customKit.session();
  assert.match(refused(await requestPhotoSwap(custom.deps, TOKEN_A, cs.sealed, [customKit.ticket(cs.id)])), /no preview to change/);
});

test("two tabs: two swaps at once use one free swap, and a swap and an approval cannot both win", async () => {
  const h = harness();
  const kit = swapKit(h);
  const request = personalized(h);
  const token = await previewSent(h, request.id, TOKEN_A);
  const session = kit.session();
  const results = await Promise.all([
    requestPhotoSwap(h.deps, token, session.sealed, [kit.ticket(session.id)]),
    requestPhotoSwap(h.deps, token, session.sealed, [kit.ticket(session.id)]),
  ]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  const after = await h.store.getRequest(request.id);
  assert.equal(after?.freeSwapsUsed, 1);
  assert.equal(after?.files.filter((f) => !f.replacedAt).length, 1);

  const race = harness();
  const raceKit = swapKit(race);
  const second = personalized(race);
  const link = await previewSent(race, second.id, TOKEN_A);
  const rs = raceKit.session();
  const raceFp = proofSetFingerprint(proofView((await race.store.getRequest(second.id))!).latestSent);
  const both = await Promise.all([
    approveDesign(race.deps, link, raceFp),
    requestPhotoSwap(race.deps, link, rs.sealed, [raceKit.ticket(rs.id)]),
  ]);
  assert.equal(both.filter((r) => r.ok).length, 1);
  // Once a newer preview was sent, a swap aimed at the old one loses
  const stale = harness();
  const staleKit = swapKit(stale);
  const third = personalized(stale);
  const first = await previewSent(stale, third.id, TOKEN_A);
  const ss = staleKit.session();
  ok(await requestPhotoSwap(stale.deps, first, ss.sealed, [staleKit.ticket(ss.id)]));
  // The old link stops working when the new preview is sent with a new link
  await sendPreview(stale, third.id);
  assert.match(refused(await requestPhotoSwap(stale.deps, first, ss.sealed, [staleKit.ticket(ss.id)])), /no longer valid/);
});

test("status moves: only what the existing model allows; a held Personalized request is released with its own email", async () => {
  // The free route: a Personalized swap that is still free, whatever the deposit state
  assert.equal(canTransition("DESIGN_READY", "IN_DESIGN", "CUSTOMER", { hasChangeComment: true, tier: "PERSONALIZED", freeSwapAvailable: true, depositsActive: true }), true);
  // No free swap left: allowed only while deposits are not active (the stand-in)
  assert.equal(canTransition("DESIGN_READY", "IN_DESIGN", "CUSTOMER", { hasChangeComment: true, tier: "PERSONALIZED", freeSwapAvailable: false, depositsActive: true }), false);
  assert.equal(canTransition("DESIGN_READY", "IN_DESIGN", "CUSTOMER", { hasChangeComment: true, tier: "PERSONALIZED", freeSwapAvailable: false, depositsActive: false }), true);
  // A custom request gets no free route from the swap flag
  assert.equal(canTransition("DESIGN_READY", "IN_DESIGN", "CUSTOMER", { hasChangeComment: true, tier: "CUSTOM", freeSwapAvailable: true, depositsActive: true }), false);
  // Nobody but the customer swaps, and never from another status
  assert.equal(canTransition("DESIGN_READY", "IN_DESIGN", "ADMIN", { hasChangeComment: true, tier: "PERSONALIZED", freeSwapAvailable: true }), false);
  assert.equal(canTransition("IN_DESIGN", "IN_DESIGN", "CUSTOMER", { hasChangeComment: true, tier: "PERSONALIZED", freeSwapAvailable: true }), false);
  // Starting the preview without the deposit is refused while deposits are active
  assert.equal(canTransition("AWAITING_DEPOSIT", "IN_DESIGN", "CUSTOMER", { depositsActive: true }), false);
  assert.equal(canTransition("AWAITING_DEPOSIT", "IN_DESIGN", "CUSTOMER", { depositsActive: false }), true);

  const h = harness();
  const kit = swapKit(h);
  for (const status of ["AWAITING_DEPOSIT", "IN_DESIGN", "APPROVED", "CANCELLED"] as const) {
    const world = harness();
    const worldKit = swapKit(world);
    personalized(world, { status });
    const s = worldKit.session();
    assert.match(refused(await requestPhotoSwap(world.deps, TOKEN_A, s.sealed, [worldKit.ticket(s.id)])), /no preview to change/, status);
  }
  assert.ok(kit);

  const held = personalized(h, { heldAt: new Date("2026-11-01T12:00:00Z") });
  ok(await releaseHeldRequest(h.deps, held.id));
  assert.equal(h.notifier.customerMail[0].kind, "PERSONALIZED_RECEIVED");
  assert.equal((await h.store.getRequest(held.id))?.heldAt, null);
});

test("the admin's queue can be filtered by tier", async () => {
  const h = harness();
  personalized(h, { linkTokenHash: hashLinkToken("D".repeat(43)) });
  h.store.add({ linkTokenHash: hashLinkToken("E".repeat(43)) });
  const all = await h.store.listRequests({ status: null, page: 1, pageSize: 25 });
  assert.equal(all.total, 2);
  const onlyPersonalized = await h.store.listRequests({ status: null, tier: "PERSONALIZED", page: 1, pageSize: 25 });
  assert.deepEqual(onlyPersonalized.rows.map((row) => row.tier), ["PERSONALIZED"]);
  const onlyCustom = await h.store.listRequests({ status: "SUBMITTED", tier: "CUSTOM", page: 1, pageSize: 25 });
  assert.deepEqual(onlyCustom.rows.map((row) => row.tier), ["CUSTOM"]);
});
