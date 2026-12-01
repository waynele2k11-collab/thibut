/**
 * Custom orders, the two public use cases with in-memory ports: uploading one image ahead of
 * the form, and submitting the form (docs/CUSTOM_ORDER_PLAN.md, CO-03).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { FORM_BUSY, FORM_REFUSED_FOR_NOW, FORM_TOO_MANY_TRIES } from "@/lib/custom-orders/customer-text";
import {
  MAX_REQUESTS_PER_ADDRESS_PER_HOUR,
  MAX_REQUESTS_PER_EMAIL_PER_DAY,
  submitCustomRequest,
  type SubmitRequestDeps,
} from "@/lib/custom-orders/submit-request";
import { hashLinkToken, verifyLinkToken } from "@/lib/custom-orders/token";
import { uploadRequestFile, uploadsAvailable, type UploadFileDeps } from "@/lib/custom-orders/upload-file";
import {
  MAX_PHOTOS,
  MAX_REFERENCE_UPLOADS,
  MAX_UPLOAD_FILE_BYTES,
  UPLOAD_REFUSED_MESSAGE,
  UPLOAD_UNAVAILABLE_MESSAGE,
} from "@/lib/custom-orders/upload-rules";
import {
  UPLOAD_TICKET_TTL_MS,
  deriveUploadTicketKey,
  newUploadSession,
  sealUploadSession,
  sealUploadTicket,
} from "@/lib/custom-orders/upload-ticket";
import { FakeCustomRequestStore, FakeImageStorage, FakeNotifier, jpegBytes, validForm } from "./helpers/custom-order-fakes";

const START = new Date("2026-12-01T12:00:00Z");

function world() {
  const store = new FakeCustomRequestStore();
  const storage = new FakeImageStorage();
  const notifier = new FakeNotifier();
  const key = deriveUploadTicketKey("k".repeat(40));
  const clock = { now: START };
  const uploadDeps: UploadFileDeps = { store, storage, now: () => clock.now, ticketKey: key };
  const submitDeps: SubmitRequestDeps = { store, notifier, now: () => clock.now, ticketKey: key };
  const session = () => sealUploadSession(newUploadSession(clock.now), key);
  const upload = async (sealedSession: string, purpose: "PHOTO" | "REFERENCE" = "PHOTO") => {
    const result = await uploadRequestFile(uploadDeps, { bytes: jpegBytes(), purpose, session: sealedSession });
    assert.equal(result.ok, true);
    return result.ok ? result.ticket : "";
  };
  return { store, storage, notifier, key, clock, uploadDeps, submitDeps, session, upload };
}

test("upload: a good image is stored privately, recorded as pending, and answered with a sealed ticket", async () => {
  const w = world();
  const sealedSession = w.session();
  const result = await uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(5000), purpose: "PHOTO", session: sealedSession });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual([result.width, result.height, result.sizeBytes, result.purpose], [1200, 900, 5000, "PHOTO"]);
  assert.equal(result.ticket.includes("private://"), false);
  assert.equal(w.storage.stored.length, 1);
  assert.equal(w.store.uploads.length, 1);
  assert.equal(w.store.uploads[0].claimedAt, null);
  assert.equal(w.store.uploads[0].objectKey, w.storage.stored[0].objectKey);
});

test("upload: refusals store nothing", async () => {
  const w = world();
  const sealedSession = w.session();
  const attempt = (input: { bytes?: Uint8Array; purpose?: unknown; session?: unknown }) =>
    uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: sealedSession, ...input });
  const expectRefusal = async (input: Parameters<typeof attempt>[0], status: number, pattern: RegExp) => {
    const result = await attempt(input);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.status, status);
    assert.match(result.message, pattern);
  };
  await expectRefusal({ purpose: "PROOF" }, 400, /not valid/);
  await expectRefusal({ purpose: null }, 400, /not valid/);
  await expectRefusal({ session: "" }, 403, /Reload/);
  await expectRefusal({ session: "forged" }, 403, /Reload/);
  await expectRefusal({ session: sealUploadSession(newUploadSession(START), deriveUploadTicketKey("z".repeat(40))) }, 403, /Reload/);
  await expectRefusal({ bytes: new Uint8Array(0) }, 400, /empty/);
  await expectRefusal({ bytes: new TextEncoder().encode("<svg onload=alert(1)>".padEnd(64)) }, 400, /Only JPEG, PNG and WebP/);
  await expectRefusal({ bytes: jpegBytes(MAX_UPLOAD_FILE_BYTES + 1) }, 400, /4 MB/);
  assert.equal(w.storage.stored.length, 0);
  assert.equal(w.store.uploads.length, 0);

  // The page was open longer than a session lasts
  w.clock.now = new Date(START.getTime() + UPLOAD_TICKET_TTL_MS);
  await expectRefusal({}, 403, /Reload/);
  w.clock.now = START;

  // The image passes the signature check but cannot be decoded
  w.storage.failWith = "invalid";
  await expectRefusal({}, 400, /could not be read/);
  assert.equal(w.store.uploads.length, 0);
});

test("upload: no storage or no server secret gives the plain message, never a crash", async () => {
  const w = world();
  const sealedSession = w.session();
  w.storage.configured = false;
  assert.equal(uploadsAvailable(w.uploadDeps), false);
  const noStorage = await uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: sealedSession });
  assert.deepEqual(noStorage, { ok: false, status: 503, message: "Photo upload is not available right now" });
  assert.equal(UPLOAD_UNAVAILABLE_MESSAGE, "Photo upload is not available right now");

  w.storage.configured = true;
  const noKey = await uploadRequestFile({ ...w.uploadDeps, ticketKey: null }, { bytes: jpegBytes(), purpose: "PHOTO", session: sealedSession });
  assert.deepEqual(noKey, noStorage);

  // Storage that says it is configured but fails when used
  w.storage.failWith = "unavailable";
  const failing = await uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: sealedSession });
  assert.deepEqual(failing, noStorage);
  assert.equal(w.store.uploads.length, 0);
});

test("upload: one visit to the form can upload five photos and three references, no more", async () => {
  const w = world();
  const sealedSession = w.session();
  for (let i = 0; i < MAX_PHOTOS; i++) await w.upload(sealedSession);
  const over = await uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: sealedSession });
  assert.deepEqual(over, { ok: false, status: 429, message: UPLOAD_REFUSED_MESSAGE });
  for (let i = 0; i < MAX_REFERENCE_UPLOADS; i++) await w.upload(sealedSession, "REFERENCE");
  const overReference = await uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(), purpose: "REFERENCE", session: sealedSession });
  assert.equal(overReference.ok, false);
  // A refused upload stores nothing and leaves no record behind to be counted
  assert.equal(w.storage.stored.length, MAX_PHOTOS + MAX_REFERENCE_UPLOADS);
  assert.equal(w.store.uploads.length, MAX_PHOTOS + MAX_REFERENCE_UPLOADS);
  // Another visit (another session) is counted separately
  await w.upload(w.session());
  // The admin's per-visit setting is the lower of the two limits
  w.store.settings = { ...w.store.settings, maxUploadsPerSession: 2 };
  const small = w.session();
  await w.upload(small);
  await w.upload(small, "REFERENCE");
  const third = await uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: small });
  assert.equal(third.ok, false);
});

test("upload (CO-H1): the site-wide daily caps on count and on bytes, counted in the store", async () => {
  const w = world();
  w.store.settings = { ...w.store.settings, maxUploadsPerDay: 3 };
  for (let i = 0; i < 3; i++) await w.upload(w.session());
  const over = await uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: w.session() });
  assert.deepEqual(over, { ok: false, status: 429, message: UPLOAD_REFUSED_MESSAGE });
  assert.equal(w.storage.stored.length, 3);
  assert.equal(w.store.uploads.length, 3);
  // A day later the window has moved on
  w.clock.now = new Date(START.getTime() + 24 * 60 * 60 * 1000 + 1);
  await w.upload(w.session());

  const bytes = world();
  bytes.store.settings = { ...bytes.store.settings, maxUploadMbPerDay: 1 };
  const half = jpegBytes(600 * 1024);
  const first = await uploadRequestFile(bytes.uploadDeps, { bytes: half, purpose: "PHOTO", session: bytes.session() });
  assert.equal(first.ok, true);
  const second = await uploadRequestFile(bytes.uploadDeps, { bytes: half, purpose: "PHOTO", session: bytes.session() });
  assert.deepEqual(second, { ok: false, status: 429, message: UPLOAD_REFUSED_MESSAGE });
  assert.equal(bytes.storage.stored.length, 1);
});

test("upload (CO-H1): uploads sent side by side all see each other (count after write)", async () => {
  const w = world();
  w.store.settings = { ...w.store.settings, maxUploadsPerDay: 2 };
  const results = await Promise.all(
    [1, 2, 3, 4, 5].map(() =>
      uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: w.session() })
    )
  );
  // Never more than the cap, however the five interleave
  assert.ok(results.filter((r) => r.ok).length <= 2);
  assert.ok(w.storage.stored.length <= 2);
});

test("upload (CO-H1): one address can open only so many form visits an hour", async () => {
  const w = world();
  const from = (clientHash: string) =>
    uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: w.session(), clientHash });
  for (let i = 0; i < w.store.settings.maxUploadSessionsPerHour; i++) assert.equal((await from("address-a")).ok, true);
  const over = await from("address-a");
  assert.deepEqual(over, { ok: false, status: 429, message: UPLOAD_REFUSED_MESSAGE });
  // Another address is unaffected, and an hour later the first one may come back
  assert.equal((await from("address-b")).ok, true);
  w.clock.now = new Date(START.getTime() + 60 * 60 * 1000 + 1);
  assert.equal((await from("address-a")).ok, true);
});

test("upload (CO-M1): when the counts cannot be read, nothing is stored (fails closed)", async () => {
  const w = world();
  w.store.failCounts = true;
  await assert.rejects(
    uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: w.session() })
  );
  assert.equal(w.storage.stored.length, 0);
  assert.equal(w.store.uploads.length, 0);
});

test("upload (CO-L5): an image stored but not recorded is written down for the clean-up, and no ticket is given", async () => {
  const w = world();
  w.store.failComplete = true;
  await assert.rejects(
    uploadRequestFile(w.uploadDeps, { bytes: jpegBytes(), purpose: "PHOTO", session: w.session() })
  );
  assert.equal(w.storage.stored.length, 1);
  const orphans = await w.store.listUnclaimedUploads(START, 10);
  assert.deepEqual(orphans.map((o) => o.objectKey), [w.storage.stored[0].objectKey]);
});

test("submit: a catalog-size request with photos, a catalog reference and an uploaded reference", async () => {
  const w = world();
  const sealedSession = w.session();
  const photoA = await w.upload(sealedSession);
  const photoB = await w.upload(sealedSession);
  const reference = await w.upload(sealedSession, "REFERENCE");
  const abandoned = await w.upload(sealedSession);
  assert.ok(abandoned);
  w.notifier.emailed = true;

  const result = await submitCustomRequest(
    w.submitDeps,
    validForm({
      uploadSession: sealedSession,
      photoTickets: [photoA, photoB],
      referenceTickets: [reference],
      referenceDesigns: ["wedding-blessing"],
      verseChoice: "library",
      verseId: "parents-gratitude",
      language: "both",
      names: "Ba & Mẹ",
      eventDate: "2027-02-06",
    })
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.emailedCustomer, true);
  assert.equal(w.store.requests.length, 1);
  const saved = w.store.requests[0];
  assert.equal(saved.id, result.requestId);
  assert.equal(saved.requestNumber, result.requestNumber);
  assert.equal(saved.status, "SUBMITTED");
  assert.equal(saved.tier, "CUSTOM");
  assert.equal(saved.catalogVariantId, "11111111-1111-4111-8111-111111111111");
  assert.equal(saved.customWidthMm, null);
  assert.equal(saved.consentAt, START);
  // Only the hash of the private link is stored
  assert.equal(result.held, false);
  assert.ok(result.token);
  if (!result.token) return;
  assert.equal(saved.linkTokenHash, hashLinkToken(result.token));
  assert.equal(verifyLinkToken(result.token, saved.linkTokenHash), true);
  assert.equal(JSON.stringify(saved, (_k, v) => (typeof v === "bigint" ? v.toString() : v)).includes(result.token), false);
  // The verse is stored as text, in both languages as asked
  assert.equal(saved.verseId, "parents-gratitude");
  assert.match(saved.verseText ?? "", /^Công cha như núi Thái Sơn,\nNghĩa mẹ/);
  assert.match(saved.verseText ?? "", /Your love is our greatest inheritance\.$/);
  // Files and references
  assert.deepEqual(saved.files.map((f) => f.purpose), ["PHOTO", "PHOTO", "REFERENCE"]);
  assert.equal(new Set(saved.files.map((f) => f.id)).size, 3);
  assert.deepEqual(
    saved.references.map((r) => [r.kind, r.designId, r.fileId, r.position]),
    [["CATALOG_DESIGN", "design-1", null, 0], ["UPLOAD", null, saved.files[2].id, 1]]
  );
  // The event records counts only, never what was typed
  assert.deepEqual(saved.event.detail, { photos: 2, catalogReferences: 1, uploadedReferences: 1, customSize: false, hiddenCharsRemoved: 0, held: false });
  // Used uploads are claimed; the abandoned one stays findable for clean-up
  assert.deepEqual(w.store.uploads.map((u) => u.claimedAt !== null), [true, true, true, false]);
  const later = new Date(START.getTime() + 25 * 60 * 60 * 1000);
  const orphans = await w.store.listUnclaimedUploads(new Date(later.getTime() - 24 * 60 * 60 * 1000), 10);
  assert.deepEqual(orphans.map((o) => o.objectKey), [w.store.uploads[3].objectKey]);
  assert.equal(await w.store.markUploadsDeleted(orphans.map((o) => o.id), later), 1);
  assert.deepEqual(await w.store.listUnclaimedUploads(later, 10), []);
  // The notice carries the link token for the email, and nothing the customer typed but a name
  assert.deepEqual(w.notifier.sent, [{
    requestNumber: result.requestNumber,
    email: "lan@example.com",
    customerName: "Lan Nguyen",
    token: result.token,
    notifyFounder: true,
  }]);
});

test("submit: Other size is checked against the admin's limits, either way round", async () => {
  const w = world();
  const other = (width: string, height: string, unit = "in") =>
    submitCustomRequest(w.submitDeps, validForm({ sizeChoice: "other", otherWidth: width, otherHeight: height, otherUnit: unit, email: `a${w.store.requests.length}@example.com` }));

  const upright = await other("5", "7");
  assert.equal(upright.ok, true);
  assert.deepEqual([w.store.requests[0].customWidthMm, w.store.requests[0].customHeightMm, w.store.requests[0].catalogVariantId], [127, 178, null]);
  assert.equal((w.store.requests[0].event.detail as { customSize: boolean }).customSize, true);
  assert.equal((await other("10", "8")).ok, true);
  assert.equal((await other("203", "254", "mm")).ok, true);

  for (const [width, height] of [["2", "5"], ["9", "9"], ["8", "11"], ["abc", "5"], ["", ""]]) {
    const refused = await other(width, height);
    assert.equal(refused.ok, false, `${width} x ${height}`);
    if (!refused.ok) assert.match(refused.fieldErrors.otherWidth ?? "", /We make 3 x 3 in to 8 x 10 in\./);
  }
  // The limits are the stored settings, not constants
  w.store.settings = { ...w.store.settings, maxWidthMm: 300, maxHeightMm: 300 };
  assert.equal((await other("11", "11")).ok, true);
  assert.equal(w.store.requests.length, 4);
});

test("submit: sizes, designs and reference counts come from the server, not the form", async () => {
  const w = world();
  const refused = async (overrides: Record<string, unknown>) => {
    const result = await submitCustomRequest(w.submitDeps, validForm(overrides));
    assert.equal(result.ok, false);
    assert.equal(w.store.requests.length, 0);
    assert.equal(w.notifier.sent.length, 0);
    return result.ok ? {} : result.fieldErrors;
  };
  assert.ok((await refused({ sizeChoice: "99999999-9999-4999-8999-999999999999" })).sizeChoice);
  assert.ok((await refused({ referenceDesigns: ["not-a-design"] })).referenceDesigns);
  assert.ok((await refused({ division: "nope" })).division);

  const sealedSession = w.session();
  const refs = [await w.upload(sealedSession, "REFERENCE"), await w.upload(sealedSession, "REFERENCE")];
  const tooMany = await refused({ uploadSession: sealedSession, referenceTickets: refs, referenceDesigns: ["wedding-blessing", "parents-gratitude"] });
  assert.match(tooMany.references ?? "", /at most 3 references/);
  w.store.settings = { ...w.store.settings, maxReferences: 0 };
  assert.match((await refused({ referenceDesigns: ["wedding-blessing"] })).references ?? "", /not accepted/);
});

test("submit: tickets must be genuine, unexpired, for the right field, and from this page", async () => {
  const w = world();
  const sealedSession = w.session();
  const photo = await w.upload(sealedSession);
  const reference = await w.upload(sealedSession, "REFERENCE");
  const refused = async (overrides: Record<string, unknown>, field: string, pattern: RegExp) => {
    const result = await submitCustomRequest(w.submitDeps, validForm({ uploadSession: sealedSession, ...overrides }));
    assert.equal(result.ok, false, field);
    if (!result.ok) assert.match(result.fieldErrors[field] ?? "", pattern);
    assert.equal(w.store.requests.length, 0);
  };
  await refused({ photoTickets: ["made-up"] }, "photoTickets", /expired/);
  // A reference ticket offered as a photo, and the other way round
  await refused({ photoTickets: [reference] }, "photoTickets", /expired/);
  await refused({ referenceTickets: [photo] }, "referenceTickets", /expired/);
  // A ticket from another page's session, or sent with no session at all
  const otherSession = w.session();
  const foreign = await w.upload(otherSession);
  await refused({ photoTickets: [foreign] }, "photoTickets", /expired/);
  await refused({ photoTickets: [photo], uploadSession: "" }, "photoTickets", /expired/);
  // A ticket sealed with another key (an attacker cannot make one)
  const forged = sealUploadTicket(
    { sessionId: "x".repeat(22), purpose: "PHOTO", objectKey: "private://stolen", mimeType: "image/webp", sha256: "c".repeat(64), width: 10, height: 10, sizeBytes: 10, expiresAt: START.getTime() + 60_000 },
    deriveUploadTicketKey("q".repeat(40))
  );
  await refused({ photoTickets: [forged] }, "photoTickets", /expired/);
  // This deployment cannot check tickets at all
  const noKey = await submitCustomRequest({ ...w.submitDeps, ticketKey: null }, validForm({ uploadSession: sealedSession, photoTickets: [photo] }));
  assert.equal(noKey.ok, false);
  if (!noKey.ok) assert.equal(noKey.fieldErrors.photoTickets, "Photo upload is not available right now");
  // The same ticket is good while fresh, and refused once it has expired
  w.clock.now = new Date(START.getTime() + UPLOAD_TICKET_TTL_MS);
  await refused({ photoTickets: [photo] }, "photoTickets", /expired/);
  w.clock.now = new Date(START.getTime() + UPLOAD_TICKET_TTL_MS - 1);
  const fresh = await submitCustomRequest(w.submitDeps, validForm({ uploadSession: sealedSession, photoTickets: [photo] }));
  assert.equal(fresh.ok, true);
  assert.equal(w.store.requests[0].files.length, 1);
});

test("submit: an upload ticket is good for one request only", async () => {
  const w = world();
  const sealedSession = w.session();
  const photo = await w.upload(sealedSession);
  const first = await submitCustomRequest(w.submitDeps, validForm({ uploadSession: sealedSession, photoTickets: [photo] }));
  assert.equal(first.ok, true);
  const replay = await submitCustomRequest(w.submitDeps, validForm({ email: "other@example.com", uploadSession: sealedSession, photoTickets: [photo] }));
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.match(replay.fieldErrors.photoTickets ?? "", /already sent with another request/);
  assert.equal(w.store.requests.length, 1);
  assert.equal(w.notifier.sent.length, 1);
});

test("submit: a request without photos is accepted when no deployment secret is set", async () => {
  const w = world();
  const result = await submitCustomRequest({ ...w.submitDeps, ticketKey: null }, validForm());
  assert.equal(result.ok, true);
  assert.deepEqual(w.store.requests[0].files, []);
  assert.deepEqual(w.store.requests[0].references, []);
});

test("submit: the 30 MB total applies across all images", async () => {
  const w = world();
  const session = newUploadSession(START);
  const sealedSession = sealUploadSession(session, w.key);
  const big = (n: number) =>
    sealUploadTicket(
      { sessionId: session.sessionId, purpose: "PHOTO", objectKey: `private://photo/big-${n}`, mimeType: "image/webp", sha256: "d".repeat(64), width: 3000, height: 3000, sizeBytes: 7 * 1024 * 1024, expiresAt: START.getTime() + 60_000 },
      w.key
    );
  const result = await submitCustomRequest(w.submitDeps, validForm({ uploadSession: sealedSession, photoTickets: [1, 2, 3, 4, 5].map(big) }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.fieldErrors.photoTickets ?? "", /30 MB in total/);
});

test("submit (CO-L3): at most three requests per email address in 24 hours, refused without naming the address", async () => {
  const w = world();
  for (let i = 0; i < MAX_REQUESTS_PER_EMAIL_PER_DAY; i++) {
    assert.equal((await submitCustomRequest(w.submitDeps, validForm())).ok, true);
  }
  const fourth = await submitCustomRequest(w.submitDeps, validForm({ email: " LAN@example.com " }));
  assert.equal(fourth.ok, false);
  if (!fourth.ok) {
    assert.equal(fourth.formError, FORM_REFUSED_FOR_NOW);
    assert.doesNotMatch(fourth.formError ?? "", /email|address|already/i);
    assert.deepEqual(fourth.fieldErrors, {});
  }
  assert.equal(w.store.requests.length, 3);
  assert.equal(w.notifier.sent.length, 3);
  // Another address is unaffected
  assert.equal((await submitCustomRequest(w.submitDeps, validForm({ email: "minh@example.com" }))).ok, true);
  // The cap cannot hold an address beyond the window: a day later it is free again
  w.clock.now = new Date(START.getTime() + 24 * 60 * 60 * 1000 + 1);
  assert.equal((await submitCustomRequest(w.submitDeps, validForm())).ok, true);
});

test("submit (CO-H2): a form refused for a field uses up nobody's allowance", async () => {
  const w = world();
  const context = { clientHash: "address-a" };
  for (let i = 0; i < 10; i++) {
    const bad = await submitCustomRequest(w.submitDeps, validForm({ consentTerms: "" }), context);
    assert.equal(bad.ok, false);
  }
  assert.equal(w.store.requests.length, 0);
  // The same address and email can still send real requests afterwards
  assert.equal((await submitCustomRequest(w.submitDeps, validForm(), context)).ok, true);
});

test("submit (CO-H2): the per-address cap counts created requests only", async () => {
  const w = world();
  const context = { clientHash: "address-a" };
  for (let i = 0; i < MAX_REQUESTS_PER_ADDRESS_PER_HOUR; i++) {
    assert.equal((await submitCustomRequest(w.submitDeps, validForm({ email: `p${i}@example.com` }), context)).ok, true);
  }
  const over = await submitCustomRequest(w.submitDeps, validForm({ email: "p9@example.com" }), context);
  assert.equal(!over.ok && over.formError, FORM_TOO_MANY_TRIES);
  // Another address is unaffected; an hour later the first may send again
  assert.equal((await submitCustomRequest(w.submitDeps, validForm({ email: "q@example.com" }), { clientHash: "address-b" })).ok, true);
  w.clock.now = new Date(START.getTime() + 60 * 60 * 1000 + 1);
  assert.equal((await submitCustomRequest(w.submitDeps, validForm({ email: "p9@example.com" }), context)).ok, true);
});

test("submit (CO-H2): above the review threshold a request is saved but held, and no link goes out", async () => {
  const w = world();
  w.store.settings = { ...w.store.settings, reviewHoldPerDay: 2, emergencyStopPerDay: 4 };
  w.notifier.emailed = true;
  const send = (n: number) => submitCustomRequest(w.submitDeps, validForm({ email: `c${n}@example.com` }));
  const first = await send(1);
  const second = await send(2);
  assert.equal(first.ok && first.held, false);
  assert.equal(second.ok && second.held, false);

  const third = await send(3);
  assert.equal(third.ok, true);
  if (!third.ok) return;
  assert.equal(third.held, true);
  assert.equal(third.token, null);
  assert.equal(third.emailedCustomer, false);
  assert.equal(w.store.requests[2].heldAt, START);
  assert.deepEqual(w.store.requests[2].event.detail?.held, true);
  // The founder is still told; the customer's notice carries no link
  assert.equal(w.notifier.sent[2].token, null);
  assert.ok(w.notifier.sent[0].token);

  // Above the emergency ceiling nothing is saved and the form points to email
  assert.equal((await send(4)).ok, true);
  const fifth = await send(5);
  assert.equal(!fifth.ok && fifth.formError, FORM_BUSY);
  assert.equal(w.store.requests.length, 4);
  assert.equal(w.notifier.sent.length, 4);
});

test("submit (CO-M1): when the counts cannot be read, nothing is saved (fails closed)", async () => {
  const w = world();
  w.store.failCounts = true;
  await assert.rejects(submitCustomRequest(w.submitDeps, validForm()));
  assert.equal(w.store.requests.length, 0);
  assert.equal(w.notifier.sent.length, 0);
});

test("submit: a number or link that already exists is retried, then given up cleanly", async () => {
  const w = world();
  const numbers = ["TBR-AAAAAAAA", "TBR-AAAAAAAA", "TBR-BBBBBBBB"];
  const deps: SubmitRequestDeps = { ...w.submitDeps, newRequestNumber: () => numbers.shift() ?? "TBR-CCCCCCCC" };
  assert.equal((await submitCustomRequest(deps, validForm())).ok, true);
  const second = await submitCustomRequest(deps, validForm({ email: "b@example.com" }));
  assert.equal(second.ok && second.requestNumber, "TBR-BBBBBBBB");
  assert.equal(w.store.requests.length, 2);

  const stuck = await submitCustomRequest({ ...w.submitDeps, newRequestNumber: () => "TBR-AAAAAAAA" }, validForm({ email: "c@example.com" }));
  assert.equal(stuck.ok, false);
  if (!stuck.ok) assert.match(stuck.formError ?? "", /could not save your request/);
  assert.equal(w.store.requests.length, 2);
  assert.equal(w.notifier.sent.length, 2);
});

test("submit: hostile form input never reaches the store", async () => {
  const w = world();
  for (const raw of [null, "x", [], validForm({ admin: "1" }), validForm({ status: "PAID" }), validForm({ consentTerms: "" }), validForm({ email: "x" })]) {
    const result = await submitCustomRequest(w.submitDeps, raw);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.formError, "Please check the marked fields.");
  }
  assert.equal(w.store.requests.length, 0);
  // Markup in a text field is stored as the text it is; escaping is the page's job
  const stored = await submitCustomRequest(w.submitDeps, validForm({ notes: '<script>alert(1)</script> "; DROP TABLE x;--' }));
  assert.equal(stored.ok, true);
  assert.equal(w.store.requests[0].notes, '<script>alert(1)</script> "; DROP TABLE x;--');
});
