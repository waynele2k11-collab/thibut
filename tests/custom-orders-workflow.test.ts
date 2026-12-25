import assert from "node:assert/strict";
import test from "node:test";
import type { QuoteLine } from "../src/lib/custom-orders/quote";
import { planProofUpload } from "../src/lib/custom-orders/proof-plan";
import { DEPOSIT_PAYMENT_BUILT, blockedOnUnbuiltPayment } from "../src/lib/custom-orders/settings";
import { hashLinkToken } from "../src/lib/custom-orders/token";
import {
  PAYMENT_PENDING_MESSAGE,
  acceptQuote,
  addProofImage,
  adminFile,
  adminMove,
  approveDesign,
  customerPageModel,
  customerProofFile,
  deleteExpiredFiles,
  deleteRequestFilesNow,
  discardProof,
  issueNewLink,
  proofSetFingerprint,
  proofView,
  releaseHeldRequest,
  requestChange,
  resolveCustomerRequest,
  runUnpaidSweep,
  saveInternalNotes,
  saveQuote,
  saveSettings,
  sendDesign,
  sendQuote,
  sweepOrphanUploads,
  updateBrief,
  withdrawQuote,
} from "../src/lib/custom-orders/workflow";
import { jpegBytes } from "./helpers/custom-order-fakes";
import { TOKEN_A, harness, type Harness } from "./helpers/custom-order-workflow-fakes";

/**
 * Custom orders, Phase 1a part 2 (docs/CUSTOM_ORDER_PLAN.md, CO-04 to CO-06): the use cases
 * behind the admin pages, the customer's private link, settings and retention, run against
 * in-memory fakes. No database, no network.
 */

const DAY = 24 * 60 * 60 * 1000;
const LINES: QuoteLine[] = [
  { kind: "BASE", label: "Base price", amountMinor: 10000n },
  { kind: "EXTRA", label: "Gift box", amountMinor: 1500n },
  { kind: "DISCOUNT", label: "Discount", amountMinor: 500n },
];

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  assert.equal(result.ok, true, JSON.stringify(result, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  return result as Extract<T, { ok: true }>;
}
function refused(result: { ok: boolean; message?: string }): string {
  assert.equal(result.ok, false);
  return result.message ?? "";
}

/**
 * The link the customer now holds after a send: shown to the admin when no email can go out,
 * otherwise the one the email carried (the newest link the harness handed out).
 */
function linkOf(h: Harness, result: { token: string | null }): string {
  const token = result.token ?? h.tokens[h.tokens.length - 1];
  assert.ok(token, "a link was issued");
  return token;
}

/** A request with a quote sent: status AWAITING_DEPOSIT, the customer holds `token`. */
async function quoted(h: Harness, overrides = {}) {
  const request = h.store.add(overrides);
  ok(await saveQuote(h.deps, request.id, LINES));
  const sent = ok(await sendQuote(h.deps, request.id));
  return { id: request.id, token: linkOf(h, sent) };
}

/** ... and accepted, with a design sent: status DESIGN_READY. */
async function designSent(h: Harness, overrides = {}) {
  const { id, token } = await quoted(h, overrides);
  ok(await acceptQuote(h.deps, token));
  ok(await addProofImage(h.deps, id, jpegBytes(), "front"));
  const sent = ok(await sendDesign(h.deps, id));
  return { id, token: linkOf(h, sent) };
}

const noDeposits = (h: Harness) => {
  h.store.settings.depositsEnabled = false;
};

// ── Quotes ───────────────────────────────────────────────

test("save quote: the server adds the lines; send quote moves to awaiting deposit with a new link", async () => {
  const h = harness();
  const request = h.store.add();
  const saved = ok(await saveQuote(h.deps, request.id, LINES));
  assert.equal(saved.totalMinor, 11000n);
  assert.equal(saved.version, 1);
  // Saving again before sending rewrites the draft, not a new version
  assert.equal(ok(await saveQuote(h.deps, request.id, LINES.slice(0, 2))).version, 1);

  const sent = ok(await sendQuote(h.deps, request.id));
  const after = (await h.store.getRequest(request.id))!;
  assert.equal(after.status, "AWAITING_DEPOSIT");
  assert.equal(after.quotes[0].status, "SENT");
  assert.equal(after.linkTokenHash, hashLinkToken(linkOf(h, sent)));
  assert.equal(sent.emailed, true);
  assert.deepEqual(h.notifier.customerMail.map((m) => m.kind), ["QUOTE_READY"]);
  // The old link no longer opens anything
  assert.equal(await resolveCustomerRequest(h.deps, TOKEN_A), null);
  assert.ok(await resolveCustomerRequest(h.deps, linkOf(h, sent)));
});

test("a sent quote is immutable: saving afterwards makes version 2 and leaves version 1 as sent", async () => {
  const h = harness();
  const { id } = await quoted(h);
  const again = ok(await saveQuote(h.deps, id, [{ kind: "BASE", label: "Base price", amountMinor: 20000n }]));
  assert.equal(again.version, 2);
  const after = (await h.store.getRequest(id))!;
  const v1 = after.quotes.find((q) => q.version === 1)!;
  assert.equal(v1.status, "SENT");
  assert.equal(v1.totalMinor, 11000n);
  assert.equal(after.quotes.find((q) => q.version === 2)!.status, "DRAFT");
});

test("send quote refuses without a saved quote, and a bad quote is refused with a sentence", async () => {
  const h = harness();
  const request = h.store.add();
  assert.match(refused(await sendQuote(h.deps, request.id)), /Save a quote first/);
  refused(await saveQuote(h.deps, request.id, [{ kind: "BASE", label: "Base price", amountMinor: 0n }]));
  refused(await saveQuote(h.deps, request.id, []));
  assert.equal(refused(await saveQuote(h.deps, "missing", LINES)), "That request was not found.");
});

test("without email the send still works and reports that nothing was emailed", async () => {
  const h = harness({ email: false });
  const request = h.store.add();
  ok(await saveQuote(h.deps, request.id, LINES));
  const sent = ok(await sendQuote(h.deps, request.id));
  assert.equal(sent.emailed, false);
  assert.equal(h.notifier.customerMail.length, 0);
});

test("withdraw puts an unanswered quote back to new; the customer can no longer accept it", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await quoted(h);
  ok(await withdrawQuote(h.deps, id));
  assert.equal((await h.store.getRequest(id))!.status, "SUBMITTED");
  refused(await acceptQuote(h.deps, token));
  refused(await withdrawQuote(h.deps, id));
});

// ── Accepting ─────────────────────────────────────────────

test("accept quote with deposits off: straight to in design, founder told", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await quoted(h);
  ok(await acceptQuote(h.deps, token));
  const after = (await h.store.getRequest(id))!;
  assert.equal(after.status, "IN_DESIGN");
  assert.equal(after.quotes[0].status, "ACCEPTED");
  assert.equal(after.acceptedQuoteId, after.quotes[0].id);
  assert.deepEqual(h.notifier.founderMail.map((m) => m.kind), ["QUOTE_ACCEPTED"]);
});

test("deposits switched on but payments not set up: the quote can still be accepted", async () => {
  const h = harness({ payments: false });
  assert.equal(h.store.settings.depositsEnabled, true);
  const { id, token } = await quoted(h);
  ok(await acceptQuote(h.deps, token));
  assert.equal((await h.store.getRequest(id))!.status, "IN_DESIGN");
});

test("deposits active: acceptance is refused with the payment sentence and nothing moves", async () => {
  const h = harness({ payments: true });
  const { id, token } = await quoted(h);
  assert.equal(refused(await acceptQuote(h.deps, token)), PAYMENT_PENDING_MESSAGE);
  const after = (await h.store.getRequest(id))!;
  assert.equal(after.status, "AWAITING_DEPOSIT");
  assert.equal(after.quotes[0].status, "SENT");
  const model = customerPageModel(after, h.store.settings, true);
  assert.equal(model.canAcceptQuote, false);
  assert.equal(model.canPayDeposit, true);
  assert.equal(model.paymentPending, false);
  assert.equal(model.depositMinor, 1100n);
});

test("two tabs accept at once: exactly one wins", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await quoted(h);
  const results = await Promise.all([acceptQuote(h.deps, token), acceptQuote(h.deps, token)]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  const after = (await h.store.getRequest(id))!;
  assert.equal(after.status, "IN_DESIGN");
  assert.equal(after.events.filter((e) => e.type === "QUOTE_ACCEPTED").length, 1);
  assert.equal(h.notifier.founderMail.length, 1);
});

// ── Designs ───────────────────────────────────────────────

test("send design: needs a front image, then moves to design sent with a new link and an email", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await quoted(h);
  assert.match(refused(await addProofImage(h.deps, id, jpegBytes(), "front")), /in design/);
  ok(await acceptQuote(h.deps, token));
  assert.match(refused(await sendDesign(h.deps, id)), /Attach the design image/);
  refused(await addProofImage(h.deps, id, jpegBytes(), "back"));
  refused(await addProofImage(h.deps, id, new Uint8Array([1, 2, 3]), "front"));
  assert.equal(ok(await addProofImage(h.deps, id, jpegBytes(), "front")).version, 1);

  const sent = ok(await sendDesign(h.deps, id));
  const after = (await h.store.getRequest(id))!;
  assert.equal(after.status, "DESIGN_READY");
  assert.ok(after.proofs[0].sentAt);
  assert.equal(await resolveCustomerRequest(h.deps, token), null, "the earlier link ended");
  assert.ok(await resolveCustomerRequest(h.deps, linkOf(h, sent)));
  assert.equal(h.notifier.customerMail.at(-1)!.kind, "DESIGN_READY");
});

test("a double-sided piece needs front and back before the design can be sent (APR-002)", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await quoted(h, { sides: "double" });
  ok(await acceptQuote(h.deps, token));
  ok(await addProofImage(h.deps, id, jpegBytes(), "front"));
  assert.match(refused(await sendDesign(h.deps, id)), /back/);
  assert.equal(ok(await addProofImage(h.deps, id, jpegBytes(), "back")).version, 1);
  ok(await sendDesign(h.deps, id));
});

test("an unsent design image can be removed with its stored file; a sent one cannot", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await quoted(h);
  ok(await acceptQuote(h.deps, token));
  ok(await addProofImage(h.deps, id, jpegBytes(), "front"));
  const proof = (await h.store.getRequest(id))!.proofs[0];
  ok(await discardProof(h.deps, id, proof.id));
  assert.deepEqual(h.files.removed, [proof.objectKey]);
  ok(await addProofImage(h.deps, id, jpegBytes(), "front"));
  ok(await sendDesign(h.deps, id));
  refused(await discardProof(h.deps, id, (await h.store.getRequest(id))!.proofs[0].id));
});

test("approve design records the proof, the time and the email (APR-004); the founder is told", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await designSent(h);
  const fp = proofSetFingerprint(proofView((await h.store.getRequest(id))!).latestSent);
  ok(await approveDesign(h.deps, token, fp));
  const after = (await h.store.getRequest(id))!;
  assert.equal(after.status, "APPROVED");
  assert.equal(after.approvedProofId, after.proofs[0].id);
  assert.deepEqual(after.approvedAt, h.clock.now);
  assert.deepEqual(h.store.approvals, [{ requestId: id, proofId: after.proofs[0].id, byEmail: "an@example.com" }]);
  assert.equal(h.notifier.founderMail.at(-1)!.kind, "DESIGN_APPROVED");
  const model = customerPageModel(after, h.store.settings, false);
  assert.equal(model.designStatus, "Done");
  assert.equal(model.balanceMinor, 11000n);
  assert.equal(model.canApprove, false);
});

test("two tabs, one approves and one asks for a change: only one of them wins", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await designSent(h);
  const fp = proofSetFingerprint(proofView((await h.store.getRequest(id))!).latestSent);
  const results = await Promise.all([approveDesign(h.deps, token, fp), requestChange(h.deps, token, "Make the names larger")]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  const after = (await h.store.getRequest(id))!;
  assert.ok(after.status === "APPROVED" || after.status === "IN_DESIGN");
  assert.equal(after.status === "APPROVED", after.changes.length === 0);
});

test("request a change with deposits off: back to in design, the comment is kept, next proof is version 2", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await designSent(h);
  refused(await requestChange(h.deps, token, "   "));
  refused(await requestChange(h.deps, token, "x".repeat(2001)));
  refused(await requestChange(h.deps, token, 42));
  ok(await requestChange(h.deps, token, "Make the names larger"));
  const after = (await h.store.getRequest(id))!;
  assert.equal(after.status, "IN_DESIGN");
  assert.equal(after.changes[0].comment, "Make the names larger");
  assert.equal(h.notifier.founderMail.at(-1)!.kind, "CHANGE_REQUESTED");
  assert.equal(h.notifier.customerMail.at(-1)!.kind, "CHANGE_RECEIVED");
  // No customer text in the activity log
  assert.equal(JSON.stringify(after.events).includes("names larger"), false);
  assert.equal(ok(await addProofImage(h.deps, id, jpegBytes(), "front")).version, 2);
  ok(await sendDesign(h.deps, id));
  const again = (await h.store.getRequest(id))!;
  assert.equal(again.changes[0].status, "DONE");
  assert.equal(customerPageModel(again, h.store.settings, false).proofs[0].version, 2);
  assert.equal(customerPageModel(again, h.store.settings, false).earlierProofs[0].version, 1);
});

test("request a change with deposits active: blocked, with the rule amount shown", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await designSent(h);
  h.store.settings.depositsEnabled = true;
  h.deps.paymentsConfigured = true;
  assert.equal(refused(await requestChange(h.deps, token, "Make the names larger")), PAYMENT_PENDING_MESSAGE);
  const after = (await h.store.getRequest(id))!;
  assert.equal(after.status, "DESIGN_READY");
  assert.equal(after.changes.length, 0);
  const model = customerPageModel(after, h.store.settings, true);
  assert.equal(model.canRequestChange, false);
  assert.equal(model.canPayChangeDeposit, true);
  assert.deepEqual(model.changeDeposit, { amountMinor: 1100n, credited: true });
  assert.equal(model.paymentPending, false);
  // Approving costs nothing and stays possible
  assert.equal(model.canApprove, true);
});

test("a revised quote: sent mid-design, must be accepted before approval, takes no payment", async () => {
  const h = harness({ payments: true });
  noDeposits(h);
  const { id } = await designSent(h);
  h.store.settings.depositsEnabled = true; // deposits now active: a revised quote still needs none
  ok(await saveQuote(h.deps, id, [{ kind: "BASE", label: "Base price", amountMinor: 15000n }]));
  const sent = ok(await sendQuote(h.deps, id));
  let detail = (await h.store.getRequest(id))!;
  assert.equal(detail.status, "DESIGN_READY", "a revised quote does not change the status");
  let model = customerPageModel(detail, h.store.settings, true);
  assert.equal(model.quoteIsRevised, true);
  assert.equal(model.quote!.totalMinor, 15000n);
  assert.equal(model.canAcceptQuote, true);
  assert.equal(model.canApprove, false);
  const fp = proofSetFingerprint(proofView(detail).latestSent);
  assert.match(refused(await approveDesign(h.deps, linkOf(h, sent), fp)), /revised quote first/);

  ok(await acceptQuote(h.deps, linkOf(h, sent)));
  detail = (await h.store.getRequest(id))!;
  assert.equal(detail.quotes.find((q) => q.version === 1)!.status, "SUPERSEDED");
  assert.equal(detail.quotes.find((q) => q.version === 2)!.status, "ACCEPTED");
  assert.equal(detail.acceptedQuoteId, detail.quotes.find((q) => q.version === 2)!.id);
  model = customerPageModel(detail, h.store.settings, true);
  assert.equal(model.canApprove, true);
  ok(await approveDesign(h.deps, linkOf(h, sent), fp));
  assert.equal(customerPageModel((await h.store.getRequest(id))!, h.store.settings, true).balanceMinor, 15000n);
});

// ── The link ──────────────────────────────────────────────

test("a wrong, malformed or expired token all give the same answer, on the page and in every action", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await designSent(h);
  const expired = h.store.requests.find((r) => r.id === id)!;
  const wrong = "Z".repeat(43);
  for (const bad of [wrong, "short", "", null, undefined, 42, `${token}x`, "../../etc/passwd"]) {
    assert.equal(await resolveCustomerRequest(h.deps, bad), null);
    assert.equal(refused(await acceptQuote(h.deps, bad)), "This link is no longer valid.");
    assert.equal(refused(await approveDesign(h.deps, bad)), "This link is no longer valid.");
    assert.equal(refused(await requestChange(h.deps, bad, "x")), "This link is no longer valid.");
    assert.equal(await customerProofFile(h.deps, bad, expired.proofs[0].id), null);
  }
  expired.linkExpiresAt = new Date(h.clock.now.getTime() - 1);
  assert.equal(await resolveCustomerRequest(h.deps, token), null);
  assert.equal(refused(await approveDesign(h.deps, token)), "This link is no longer valid.");
  assert.equal(await customerProofFile(h.deps, token, expired.proofs[0].id), null);
  assert.equal(expired.status, "DESIGN_READY");
});

test("a new link ends the old one; closing a request sets the link's end date", async () => {
  const h = harness();
  const { id, token } = await quoted(h);
  const fresh = ok(await issueNewLink(h.deps, id));
  assert.equal(fresh.emailed, false);
  assert.equal(await resolveCustomerRequest(h.deps, token), null);
  assert.ok(await resolveCustomerRequest(h.deps, linkOf(h, fresh)));
  ok(await adminMove(h.deps, id, "cancel", "Customer asked to stop"));
  const after = (await h.store.getRequest(id))!;
  assert.equal(after.status, "CANCELLED");
  assert.equal(after.linkExpiresAt!.getTime(), h.clock.now.getTime() + 30 * DAY);
  assert.ok(await resolveCustomerRequest(h.deps, linkOf(h, fresh)), "still readable for 30 days");
  h.clock.now = new Date(h.clock.now.getTime() + 31 * DAY);
  assert.equal(await resolveCustomerRequest(h.deps, linkOf(h, fresh)), null);
});

// ── Files ────────────────────────────────────────────────

test("the customer's file route serves only a sent design of their own request", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await designSent(h);
  const mine = h.store.requests.find((r) => r.id === id)!;
  mine.files.push({ id: "photo-1", purpose: "PHOTO", objectKey: "photos/p1", mimeType: "image/webp", width: 1, height: 1, sizeBytes: 1, deletedAt: null });
  h.files.stored.set("photos/p1", jpegBytes());
  const sentProof = mine.proofs[0];
  const file = await customerProofFile(h.deps, token, sentProof.id);
  assert.equal(file?.mimeType, "image/webp");

  // Not a photo or reference, even their own
  assert.equal(await customerProofFile(h.deps, token, "photo-1"), null);
  // Not an unsent design
  mine.status = "IN_DESIGN";
  ok(await addProofImage(h.deps, id, jpegBytes(), "front"));
  const unsent = (await h.store.getRequest(id))!.proofs.find((p) => !p.sentAt)!;
  assert.equal(await customerProofFile(h.deps, token, unsent.id), null);
  // Not another request's design
  const other = await designSent(h, { requestNumber: "TBR-22222222", linkTokenHash: hashLinkToken("Y".repeat(43)) });
  const otherProof = (await h.store.getRequest(other.id))!.proofs[0];
  assert.equal(await customerProofFile(h.deps, token, otherProof.id), null);
  // Not after retention removed it
  mine.proofs.find((p) => p.id === sentProof.id)!.deletedAt = new Date();
  assert.equal(await customerProofFile(h.deps, token, sentProof.id), null);
});

test("the admin file route finds photos and designs by id inside one request, with a safe file name", async () => {
  const h = harness();
  noDeposits(h);
  const { id } = await designSent(h, { customerName: '"><script>', names: "../../x" });
  const mine = h.store.requests.find((r) => r.id === id)!;
  mine.files.push({ id: "aaaaaaaa-0000-4000-8000-000000000001", purpose: "PHOTO", objectKey: "photos/p1", mimeType: "text/html", width: 1, height: 1, sizeBytes: 1, deletedAt: null });
  h.files.stored.set("photos/p1", jpegBytes());
  const photo = (await adminFile(h.deps, id, "aaaaaaaa-0000-4000-8000-000000000001"))!;
  assert.equal(photo.mimeType, "application/octet-stream", "an unexpected stored type is never sent as-is");
  assert.match(photo.name, /^TBR-7K2M9QXD-photo-aaaaaaaa\.webp$/);
  const proof = (await adminFile(h.deps, id, mine.proofs[0].id))!;
  assert.equal(proof.mimeType, "image/webp");
  assert.match(proof.name, /^TBR-7K2M9QXD-design-v1-front-[0-9a-f]{8}\.webp$/);
  assert.equal(await adminFile(h.deps, id, "nope"), null);
  assert.equal(await adminFile(h.deps, "nope", mine.proofs[0].id), null);
  const other = h.store.add({ requestNumber: "TBR-33333333", linkTokenHash: "x" });
  assert.equal(await adminFile(h.deps, other.id, mine.proofs[0].id), null, "an id from another request is not found");
  h.files.stored.clear();
  assert.equal(await adminFile(h.deps, id, mine.proofs[0].id), null, "a missing stored file is a 404, not an error");
});

// ── Admin edits and status ─────────────────────────────────────────

test("edit: the brief changes until the design is sent, with the same limits as the form", async () => {
  const h = harness();
  noDeposits(h);
  const request = h.store.add();
  const base = { sizeChoice: "other", otherWidth: "5", otherHeight: "7", otherUnit: "in", sides: "double", names: " An  &  Binh ", eventDate: "", verseText: "New verse" };
  ok(await updateBrief(h.deps, request.id, base));
  let after = (await h.store.getRequest(request.id))!;
  assert.equal(after.catalogVariantId, null);
  assert.equal(after.customWidthMm, 127);
  assert.equal(after.customHeightMm, 178);
  assert.equal(after.sides, "double");
  assert.equal(after.names, "An & Binh");
  assert.equal(after.verseText, "New verse");
  assert.equal(JSON.stringify(after.events).includes("New verse"), false);

  refused(await updateBrief(h.deps, request.id, { ...base, otherWidth: "20" }));
  refused(await updateBrief(h.deps, request.id, { ...base, sides: "triple" }));
  refused(await updateBrief(h.deps, request.id, { ...base, sizeChoice: "99999999-9999-4999-8999-999999999999" }));
  ok(await updateBrief(h.deps, request.id, { ...base, sizeChoice: "11111111-1111-4111-8111-111111111111" }));
  after = (await h.store.getRequest(request.id))!;
  assert.equal(after.catalogVariantId, "11111111-1111-4111-8111-111111111111");
  assert.equal(after.customWidthMm, null);

  h.store.requests[0].status = "DESIGN_READY";
  refused(await updateBrief(h.deps, request.id, base));
});

test("private notes are saved, trimmed and limited; they never reach the customer's page model", async () => {
  const h = harness();
  const request = h.store.add();
  ok(await saveInternalNotes(h.deps, request.id, "Call before engraving  \n\n"));
  refused(await saveInternalNotes(h.deps, request.id, "x".repeat(2001)));
  const after = (await h.store.getRequest(request.id))!;
  assert.equal(after.internalNotes, "Call before engraving");
  const model = JSON.stringify(customerPageModel(after, h.store.settings, false), (_, v) => (typeof v === "bigint" ? v.toString() : v));
  assert.equal(model.includes("Call before engraving"), false);
  assert.equal(JSON.stringify(after.events).includes("Call before engraving"), false);
});

test("status changes are limited to the allowed admin moves", async () => {
  const h = harness();
  noDeposits(h);
  const fresh = h.store.add();
  assert.match(refused(await adminMove(h.deps, fresh.id, "decline", "  ")), /reason/);
  refused(await adminMove(h.deps, fresh.id, "reopen"));
  ok(await adminMove(h.deps, fresh.id, "decline", "We cannot engrave this image"));
  const declined = (await h.store.getRequest(fresh.id))!;
  assert.equal(declined.status, "DECLINED");
  assert.equal(customerPageModel(declined, h.store.settings, false).closeReason, "We cannot engrave this image");
  refused(await adminMove(h.deps, fresh.id, "cancel", "again"));

  const { id, token } = await designSent(h, { requestNumber: "TBR-44444444", linkTokenHash: hashLinkToken("Q".repeat(43)) });
  assert.match(refused(await adminMove(h.deps, id, "decline", "late")), /Cancel it instead/);
  const fp = proofSetFingerprint(proofView((await h.store.getRequest(id))!).latestSent);
  ok(await approveDesign(h.deps, token, fp));
  ok(await adminMove(h.deps, id, "reopen"));
  const reopened = (await h.store.getRequest(id))!;
  assert.equal(reopened.status, "IN_DESIGN");
  assert.equal(reopened.approvedProofId, null);
  assert.equal(reopened.approvedAt, null);

  for (const status of ["PAID", "IN_PRODUCTION", "SHIPPED", "DELIVERED"] as const) {
    h.store.requests.find((r) => r.id === id)!.status = status;
    refused(await adminMove(h.deps, id, "cancel", "too late"));
    refused(await adminMove(h.deps, id, "reopen"));
    refused(await saveQuote(h.deps, id, LINES));
  }
});

// ── Settings ─────────────────────────────────────────────

test("settings are validated before saving and every change is logged", async () => {
  const h = harness();
  const good = { ...h.store.settings, depositsEnabled: false, depositPercent: 25 };
  ok(await saveSettings(h.deps, good));
  assert.equal(h.store.settings.depositPercent, 25);
  assert.equal(h.store.settingsEvents.length, 1);
  assert.equal(h.store.settingsEvents[0].type, "SETTINGS_CHANGED");
  assert.equal(h.store.settingsEvents[0].detail!.depositPercent, 25);

  const bad = [
    { ...good, depositPercent: 0 },
    { ...good, depositPercent: 51 },
    { ...good, depositPercent: 10.5 },
    { ...good, freePhotoSwaps: -1 },
    { ...good, minWidthMm: 300, maxWidthMm: 200 },
    { ...good, maxReferences: 99 },
    { ...good, unpaidReminderDays: 14, unpaidCloseDays: 7 },
    { ...good, minHeightMm: Number.NaN },
  ];
  for (const values of bad) {
    const result = await saveSettings(h.deps, values);
    assert.equal(result.ok, false, JSON.stringify(values));
    if (!result.ok) assert.ok(result.messages.length > 0 && result.messages.every((m) => m.length > 0));
  }
  assert.equal(h.store.settings.depositPercent, 25, "a refused change saves nothing");
  assert.equal(h.store.settingsEvents.length, 1);
});

// ── Unpaid requests ───────────────────────────────────────────

test("unpaid sweep: nothing before day 7, one reminder at day 7 with a fresh link, closed at day 14", async () => {
  const h = harness();
  const { id, token } = await quoted(h);
  const sentAt = h.clock.now.getTime();

  h.clock.now = new Date(sentAt + 7 * DAY - 1);
  assert.deepEqual(await runUnpaidSweep(h.deps), { closed: 0, reminded: 0, remindersSkipped: 0, waitingOnUs: 0 });

  h.clock.now = new Date(sentAt + 7 * DAY);
  assert.deepEqual(await runUnpaidSweep(h.deps), { closed: 0, reminded: 1, remindersSkipped: 0, waitingOnUs: 0 });
  const reminder = h.notifier.customerMail.at(-1)!;
  assert.equal(reminder.kind, "UNPAID_REMINDER");
  assert.equal(await resolveCustomerRequest(h.deps, token), null, "the reminder carries a new link");
  assert.ok(await resolveCustomerRequest(h.deps, reminder.notice.token));
  // Pressed again: no second reminder
  assert.deepEqual(await runUnpaidSweep(h.deps), { closed: 0, reminded: 0, remindersSkipped: 0, waitingOnUs: 0 });

  h.clock.now = new Date(sentAt + 14 * DAY - 1);
  assert.equal((await runUnpaidSweep(h.deps)).closed, 0);
  h.clock.now = new Date(sentAt + 14 * DAY);
  assert.deepEqual(await runUnpaidSweep(h.deps), { closed: 1, reminded: 0, remindersSkipped: 0, waitingOnUs: 0 });
  const after = (await h.store.getRequest(id))!;
  assert.equal(after.status, "EXPIRED");
  assert.deepEqual(after.closedAt, h.clock.now);
  assert.equal(after.quotes[0].status, "SUPERSEDED");
  assert.equal(refused(await acceptQuote(h.deps, reminder.notice.token)), "There is no quote waiting for your answer.");
});

test("unpaid sweep without email: the reminder is skipped and the link is left alone", async () => {
  const h = harness({ email: false });
  const { id } = await quoted(h);
  const before = (await h.store.getRequest(id))!.linkTokenHash;
  h.clock.now = new Date(h.clock.now.getTime() + 8 * DAY);
  assert.deepEqual(await runUnpaidSweep(h.deps), { closed: 0, reminded: 0, remindersSkipped: 1, waitingOnUs: 0 });
  const after = (await h.store.getRequest(id))!;
  assert.equal(after.linkTokenHash, before);
  assert.equal(after.reminderSentAt, null);
});

test("unpaid sweep leaves requests in any other status alone", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await quoted(h);
  ok(await acceptQuote(h.deps, token));
  h.clock.now = new Date(h.clock.now.getTime() + 100 * DAY);
  assert.deepEqual(await runUnpaidSweep(h.deps), { closed: 0, reminded: 0, remindersSkipped: 0, waitingOnUs: 0 });
  assert.equal((await h.store.getRequest(id))!.status, "IN_DESIGN");
});

// ── Retention ─────────────────────────────────────────────

function withFiles(h: Harness, status: "CANCELLED" | "DELIVERED" | "IN_DESIGN", closedAt: Date | null, tag: string) {
  const request = h.store.add({
    requestNumber: `TBR-${tag.padEnd(8, "2").slice(0, 8)}`,
    linkTokenHash: tag,
    status,
    closedAt,
    files: [
      { id: `${tag}-photo`, purpose: "PHOTO", objectKey: `${tag}/photo`, mimeType: "image/webp", width: 1, height: 1, sizeBytes: 1, deletedAt: null },
      { id: `${tag}-ref`, purpose: "REFERENCE", objectKey: `${tag}/ref`, mimeType: "image/webp", width: 1, height: 1, sizeBytes: 1, deletedAt: null },
    ],
    proofs: [
      { id: `${tag}-proof`, version: 1, side: "front", objectKey: `${tag}/proof`, mimeType: "image/webp", sha256: "a".repeat(64), sentAt: new Date(), deletedAt: null, createdAt: new Date() },
    ],
    quotes: [{ id: `${tag}-quote`, version: 1, lines: LINES, totalMinor: 11000n, status: "SUPERSEDED", sentAt: null, acceptedAt: null }],
  });
  for (const key of [`${tag}/photo`, `${tag}/ref`, `${tag}/proof`]) h.files.stored.set(key, jpegBytes());
  return request;
}

test("delete expired files: 30 days after closing without an order, 365 after delivery, never an open request", async () => {
  const h = harness();
  const now = h.clock.now.getTime();
  const due = withFiles(h, "CANCELLED", new Date(now - 30 * DAY), "DUEAAAAA");
  const early = withFiles(h, "CANCELLED", new Date(now - 30 * DAY + 1000), "EARLYAAA");
  const deliveredDue = withFiles(h, "DELIVERED", new Date(now - 365 * DAY), "DELDUEAA");
  const deliveredEarly = withFiles(h, "DELIVERED", new Date(now - 364 * DAY), "DELEARLY");
  const open = withFiles(h, "IN_DESIGN", null, "OPENAAAA");
  h.store.uploads.push(
    { id: "old-orphan", objectKey: "orphans/old", createdAt: new Date(now - 25 * 60 * 60 * 1000), claimed: false, deletedAt: null },
    { id: "new-orphan", objectKey: "orphans/new", createdAt: new Date(now - 60 * 1000), claimed: false, deletedAt: null },
    { id: "claimed", objectKey: "orphans/claimed", createdAt: new Date(now - 90 * DAY), claimed: true, deletedAt: null }
  );

  const result = await deleteExpiredFiles(h.deps);
  assert.deepEqual(result, { requests: 2, files: 6, orphans: 1, failed: 0, kept: 0, remaining: 0 });
  assert.deepEqual([...h.files.removed].sort(), ["DELDUEAA/photo", "DELDUEAA/proof", "DELDUEAA/ref", "DUEAAAAA/photo", "DUEAAAAA/proof", "DUEAAAAA/ref", "orphans/old"].sort());

  for (const kept of [early, deliveredEarly, open]) {
    const row = (await h.store.getRequest(kept.id))!;
    assert.ok(row.files.every((f) => !f.deletedAt) && row.proofs.every((p) => !p.deletedAt));
  }
  for (const gone of [due, deliveredDue]) {
    const row = (await h.store.getRequest(gone.id))!;
    assert.ok(row.files.every((f) => f.deletedAt) && row.proofs.every((p) => p.deletedAt));
    assert.equal(row.quotes.length, 1, "the quote row stays");
    assert.equal(row.events.at(-1)!.type, "FILES_DELETED");
    assert.deepEqual(row.events.at(-1)!.detail, { files: 2, proofs: 1 });
  }
  // Nothing left to do
  assert.deepEqual(await deleteExpiredFiles(h.deps), { requests: 0, files: 0, orphans: 0, failed: 0, kept: 0, remaining: 0 });
});

test("delete expired files works in small batches and retries a file the store refused", async () => {
  const h = harness();
  const now = h.clock.now.getTime();
  for (const tag of ["BATCHAAA", "BATCHBBB", "BATCHCCC"]) withFiles(h, "CANCELLED", new Date(now - 40 * DAY), tag);
  h.files.refuse.add("BATCHAAA/photo");
  const first = await deleteExpiredFiles(h.deps, 2);
  assert.deepEqual(first, { requests: 2, files: 5, orphans: 0, failed: 1, kept: 0, remaining: 2 });
  h.files.refuse.clear();
  const second = await deleteExpiredFiles(h.deps, 2);
  assert.deepEqual(second, { requests: 2, files: 4, orphans: 0, failed: 0, kept: 0, remaining: 0 });
  assert.deepEqual(await deleteExpiredFiles(h.deps, 2), { requests: 0, files: 0, orphans: 0, failed: 0, kept: 0, remaining: 0 });
});

test("delete this request's files now: only for a closed request, whatever its age", async () => {
  const h = harness();
  const open = withFiles(h, "IN_DESIGN", null, "OPENBBBB");
  assert.match(refused(await deleteRequestFilesNow(h.deps, open.id)), /once the request is closed/);
  assert.equal(h.files.removed.length, 0);
  ok(await adminMove(h.deps, open.id, "cancel", "Customer asked to stop"));
  const done = ok(await deleteRequestFilesNow(h.deps, open.id));
  assert.deepEqual(done.result, { requests: 1, files: 3, orphans: 0, failed: 0, kept: 0, remaining: 0 });
  assert.equal(refused(await deleteRequestFilesNow(h.deps, "missing")), "That request was not found.");
  assert.equal(await adminFile(h.deps, open.id, "OPENBBBB-photo"), null, "a deleted file is no longer served");
});

// ── Review 1A fixes ───────────────────────────────────────────

test("CO-M3: send first, rotate after. A refused email leaves the customer's link working", async () => {
  const h = harness();
  const request = h.store.add();
  ok(await saveQuote(h.deps, request.id, LINES));
  h.notifier.refuseCustomer = true;
  const sent = ok(await sendQuote(h.deps, request.id));
  assert.deepEqual([sent.emailed, sent.emailFailed, sent.token], [false, true, null]);
  const after = (await h.store.getRequest(request.id))!;
  // The quote is sent, and the link the customer already holds still opens it
  assert.equal(after.status, "AWAITING_DEPOSIT");
  assert.equal(after.linkTokenHash, hashLinkToken(TOKEN_A));
  const seen = await resolveCustomerRequest(h.deps, TOKEN_A);
  assert.equal(seen?.quotes[0].status, "SENT");
  // The link that was never delivered opens nothing
  assert.equal(await resolveCustomerRequest(h.deps, h.tokens[0]), null);

  // Design: the same rule
  noDeposits(h);
  ok(await acceptQuote(h.deps, TOKEN_A));
  ok(await addProofImage(h.deps, request.id, jpegBytes(), "front"));
  const design = ok(await sendDesign(h.deps, request.id));
  assert.equal(design.emailFailed, true);
  assert.equal((await resolveCustomerRequest(h.deps, TOKEN_A))?.status, "DESIGN_READY");

  // Once email works again, a send delivers the new link and only then ends the old one
  h.notifier.refuseCustomer = false;
  const fresh = ok(await issueNewLink(h.deps, request.id));
  assert.ok(fresh.token);
  assert.equal(await resolveCustomerRequest(h.deps, TOKEN_A), null);
});

test("CO-M3: with email not set up the new link is stored and shown to the admin once", async () => {
  const h = harness({ email: false });
  const request = h.store.add();
  ok(await saveQuote(h.deps, request.id, LINES));
  const sent = ok(await sendQuote(h.deps, request.id));
  assert.deepEqual([sent.emailed, sent.emailFailed], [false, false]);
  assert.ok(sent.token);
  assert.ok(await resolveCustomerRequest(h.deps, sent.token as string));
  assert.equal(await resolveCustomerRequest(h.deps, TOKEN_A), null);
});

test("CO-M3: an emailed link whose hash could not be stored is reported as a failure, not as sent", async () => {
  const h = harness();
  const request = h.store.add();
  ok(await saveQuote(h.deps, request.id, LINES));
  h.store.failSetLinkToken = true;
  const sent = ok(await sendQuote(h.deps, request.id));
  assert.deepEqual([sent.emailed, sent.emailFailed], [false, true]);
  assert.ok(await resolveCustomerRequest(h.deps, TOKEN_A), "the earlier link still works");
});

test("CO-M3: a reminder whose email is refused rotates nothing and is tried again", async () => {
  const h = harness();
  const { id, token } = await quoted(h);
  h.clock.now = new Date(h.clock.now.getTime() + 8 * DAY);
  h.notifier.refuseCustomer = true;
  assert.deepEqual(await runUnpaidSweep(h.deps), { closed: 0, reminded: 0, remindersSkipped: 1, waitingOnUs: 0 });
  assert.ok(await resolveCustomerRequest(h.deps, token), "the customer's link still works");
  assert.equal((await h.store.getRequest(id))!.reminderSentAt, null);
  h.notifier.refuseCustomer = false;
  assert.equal((await runUnpaidSweep(h.deps)).reminded, 1);
});

test("CO-M4: the working version is one consistent set; a re-upload replaces the same side", async () => {
  // The placement rule itself (shared by the database store and the fake)
  assert.deepEqual(planProofUpload([], "front"), { version: 1, replace: null });
  const v1 = { id: "a", version: 1, side: "front" as const, objectKey: "k/a", sentAt: null };
  assert.deepEqual(planProofUpload([v1], "back"), { version: 1, replace: null });
  assert.deepEqual(planProofUpload([v1], "front"), { version: 1, replace: { id: "a", objectKey: "k/a" } });
  assert.deepEqual(planProofUpload([{ ...v1, sentAt: new Date() }], "front"), { version: 2, replace: null });

  const h = harness();
  noDeposits(h);
  const { id, token } = await quoted(h, { sides: "double" });
  ok(await acceptQuote(h.deps, token));
  ok(await addProofImage(h.deps, id, jpegBytes(), "front"));
  const firstFront = (await h.store.getRequest(id))!.proofs[0];
  // A second front replaces the first: same version, the old file is deleted
  assert.equal(ok(await addProofImage(h.deps, id, jpegBytes(), "front")).version, 1);
  const afterReplace = (await h.store.getRequest(id))!;
  assert.equal(afterReplace.proofs.length, 1);
  assert.ok(h.files.removed.includes(firstFront.objectKey));
  assert.match(refused(await sendDesign(h.deps, id)), /front and the back of this version/);
  ok(await addProofImage(h.deps, id, jpegBytes(), "back"));
  const firstSend = ok(await sendDesign(h.deps, id));
  const customer = linkOf(h, firstSend);

  // After a change request, a new front alone is version 2 and cannot go out without its back
  ok(await requestChange(h.deps, customer, "Please make the names larger"));
  assert.equal(ok(await addProofImage(h.deps, id, jpegBytes(), "front")).version, 2);
  const mid = (await h.store.getRequest(id))!;
  assert.deepEqual(proofView(mid).unsent.map((p) => [p.version, p.side]), [[2, "front"]]);
  assert.match(refused(await sendDesign(h.deps, id)), /front and the back of this version/);
  assert.equal((await h.store.getRequest(id))!.status, "IN_DESIGN");
  assert.equal(ok(await addProofImage(h.deps, id, jpegBytes(), "back")).version, 2);
  ok(await sendDesign(h.deps, id));
  const done = (await h.store.getRequest(id))!;
  assert.deepEqual(
    proofView(done).latestSent.map((p) => [p.version, p.side]),
    [[2, "front"], [2, "back"]]
  );
});

test("CO-M4: a design image cannot be attached once the request has left design", async () => {
  const h = harness();
  noDeposits(h);
  const { id } = await designSent(h);
  refused(await addProofImage(h.deps, id, jpegBytes(), "front"));
  // The store itself refuses too, and a stored image that was not recorded is taken back
  assert.equal(await h.store.addProof(id, ["IN_DESIGN"], { side: "front", objectKey: "x", mimeType: "image/webp", sha256: "s" }, { actor: "ADMIN", type: "PROOF_ATTACHED" }), null);
});

test("CO-M5 (Wave 4a): once DEPOSIT_PAYMENT_BUILT is true, unpaid sweep resumes normal reminders/closing", async () => {
  assert.equal(DEPOSIT_PAYMENT_BUILT, true);
  const h = harness({ payments: true });
  assert.equal(blockedOnUnbuiltPayment(h.store.settings, true), false);
  h.store.settings.depositsEnabled = true;
  const { id, token } = await quoted(h);
  // Direct quote acceptance without paying is still refused when deposits are active; customer pays via Stripe.
  assert.equal(refused(await acceptQuote(h.deps, token)), PAYMENT_PENDING_MESSAGE);
  h.clock.now = new Date(h.clock.now.getTime() + 100 * DAY);
  assert.deepEqual(await runUnpaidSweep(h.deps), { closed: 1, reminded: 0, remindersSkipped: 0, waitingOnUs: 0 });
  const after = (await h.store.getRequest(id))!;
  assert.equal(after.status, "EXPIRED");
});

test("CO-M6: the customer's page promises only what will happen", async () => {
  const h = harness();
  h.store.settings.depositsEnabled = true;
  const { id } = await quoted(h);
  const detail = (await h.store.getRequest(id))!;
  // Switched on, payments not set up: nothing about a deposit, and a plain no-payment line
  const inactive = customerPageModel(detail, h.store.settings, false);
  assert.deepEqual([inactive.depositPercent, inactive.depositMinor], [null, null]);
  assert.equal(inactive.noPaymentNow, true);
  assert.equal(inactive.canAcceptQuote, true);
  assert.equal(inactive.canPayDeposit, false);
  assert.doesNotMatch(inactive.headline, /deposit|pay the/i);
  assert.match(inactive.headline, /No payment is taken at this step/);
  // Active (Wave 4a): deposit is shown and the customer can pay the deposit directly
  const active = customerPageModel(detail, h.store.settings, true);
  assert.equal(active.depositPercent, h.store.settings.depositPercent);
  assert.equal(active.noPaymentNow, false);
  assert.equal(active.canPayDeposit, true);
  assert.equal(active.paymentPending, false);
  // Approved: no instruction to pay a balance that cannot be paid yet
  const approved = customerPageModel({ ...detail, status: "APPROVED" }, h.store.settings, false);
  assert.doesNotMatch(approved.headline, /Pay the balance/);
});

test("CO-L2: a decision made with a link that was replaced meanwhile is not recorded", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await designSent(h);
  const detail = (await h.store.getRequest(id))!;
  const proof = detail.proofs[0];
  const move = {
    requestId: id,
    from: "DESIGN_READY" as const,
    to: "APPROVED" as const,
    at: h.clock.now,
    approval: { proofId: proof.id, byEmail: detail.email },
    event: { actor: "CUSTOMER" as const, type: "DESIGN_APPROVED" },
  };
  // Another link hash, a design version that is not the newest sent, an open quote: all lose
  assert.equal(await h.store.moveStatus({ ...move, expectTokenHash: hashLinkToken("Z".repeat(43)) }), false);
  assert.equal(await h.store.moveStatus({ ...move, expectLatestSentProof: { id: proof.id, version: proof.version + 1 } }), false);
  assert.equal(await h.store.moveStatus({ ...move, expectLatestSentProof: { id: "other", version: proof.version } }), false);
  ok(await saveQuote(h.deps, id, LINES.slice(0, 1)));
  ok(await sendQuote(h.deps, id));
  assert.equal(await h.store.moveStatus({ ...move, expectNoSentQuote: true }), false);
  assert.equal((await h.store.getRequest(id))!.status, "DESIGN_READY");
  assert.equal(h.store.approvals.length, 0);
  // The link from before the revised quote was replaced by the send
  assert.equal(await resolveCustomerRequest(h.deps, token), null);
});

test("CO-L5: an approved design is kept until the retention date, even when files are deleted by hand", async () => {
  const h = harness();
  const now = h.clock.now.getTime();
  const recent = withFiles(h, "CANCELLED", new Date(now - 5 * DAY), "KEEPAAAA");
  h.store.requests.find((r) => r.id === recent.id)!.approvedProofId = "KEEPAAAA-proof";
  const done = ok(await deleteRequestFilesNow(h.deps, recent.id));
  assert.deepEqual(done.result, { requests: 1, files: 2, orphans: 0, failed: 0, kept: 1, remaining: 0 });
  assert.equal(h.files.removed.includes("KEEPAAAA/proof"), false);
  assert.ok(await adminFile(h.deps, recent.id, "KEEPAAAA-proof"), "the approved design is still served to the admin");
  // Past the retention date it goes with the rest
  h.clock.now = new Date(now + 26 * DAY);
  const later = await deleteExpiredFiles(h.deps);
  assert.equal(later.files, 1);
  assert.ok(h.files.removed.includes("KEEPAAAA/proof"));
});

test("CO-L5: a file that will not delete moves behind the others instead of blocking them", async () => {
  const h = harness();
  const now = h.clock.now.getTime();
  for (const tag of ["STUCKAAA", "FINEBBBB", "FINECCCC"]) withFiles(h, "CANCELLED", new Date(now - 40 * DAY), tag);
  for (const key of ["STUCKAAA/photo", "STUCKAAA/ref", "STUCKAAA/proof"]) h.files.refuse.add(key);
  const first = await deleteExpiredFiles(h.deps, 1);
  assert.deepEqual([first.requests, first.failed, first.remaining], [0, 3, 3]);
  // The stuck request no longer heads the queue: the next presses clear the others
  const second = await deleteExpiredFiles(h.deps, 1);
  const third = await deleteExpiredFiles(h.deps, 1);
  assert.deepEqual([second.requests, third.requests, third.remaining], [1, 1, 1]);

  // The same for abandoned uploads, and a reservation with no file is simply cleared
  h.store.uploads.push(
    { id: "stuck", objectKey: "orphans/stuck", createdAt: new Date(now - DAY), claimed: false, deletedAt: null },
    { id: "fine", objectKey: "orphans/fine", createdAt: new Date(now - DAY + 1), claimed: false, deletedAt: null },
    { id: "reserved", objectKey: "pending:reserved", createdAt: new Date(now - DAY + 2), claimed: false, deletedAt: null }
  );
  h.files.refuse.add("orphans/stuck");
  assert.deepEqual(await sweepOrphanUploads(h.deps, 1), { deleted: 0, failed: 1 });
  assert.deepEqual(await sweepOrphanUploads(h.deps, 1), { deleted: 1, failed: 0 });
  assert.deepEqual(await sweepOrphanUploads(h.deps, 1), { deleted: 1, failed: 0 });
  assert.equal(h.files.removed.includes("pending:reserved"), false, "nothing is asked of storage for a reservation");
});

test("CO-L5: a stored design image that could not be recorded or deleted is tracked for the clean-up", async () => {
  const h = harness();
  noDeposits(h);
  const { id, token } = await quoted(h);
  ok(await acceptQuote(h.deps, token));
  ok(await addProofImage(h.deps, id, jpegBytes(), "front"));
  const proof = (await h.store.getRequest(id))!.proofs[0];
  h.files.refuse.add(proof.objectKey);
  ok(await discardProof(h.deps, id, proof.id));
  assert.deepEqual(h.store.uploads.map((u) => u.objectKey), [proof.objectKey]);
  h.files.refuse.clear();
  assert.deepEqual(await sweepOrphanUploads(h.deps), { deleted: 1, failed: 0 });
  assert.ok(h.files.removed.includes(proof.objectKey));
});

test("CO-L9: editing the brief after a quote was sent marks the quote for review until a quote is sent again", async () => {
  const h = harness();
  const request = h.store.add();
  const brief = { sizeChoice: "11111111-1111-4111-8111-111111111111", otherWidth: "", otherHeight: "", otherUnit: "in", sides: "double", names: "", eventDate: "", verseText: "" };
  ok(await updateBrief(h.deps, request.id, brief));
  assert.equal((await h.store.getRequest(request.id))!.quoteNeedsReview, false, "no quote has been seen yet");
  ok(await saveQuote(h.deps, request.id, LINES));
  ok(await sendQuote(h.deps, request.id));
  ok(await updateBrief(h.deps, request.id, { ...brief, sides: "single" }));
  assert.equal((await h.store.getRequest(request.id))!.quoteNeedsReview, true);
  ok(await saveQuote(h.deps, request.id, LINES.slice(0, 1)));
  assert.equal((await h.store.getRequest(request.id))!.quoteNeedsReview, true, "saving a draft is not enough");
  ok(await sendQuote(h.deps, request.id));
  assert.equal((await h.store.getRequest(request.id))!.quoteNeedsReview, false);
});

test("CO-H2: a held request sends nothing until released; release emails the link or keeps the hold", async () => {
  const h = harness();
  const request = h.store.add({ heldAt: new Date("2026-11-09T12:00:00Z") });
  ok(await saveQuote(h.deps, request.id, LINES));
  assert.match(refused(await sendQuote(h.deps, request.id)), /held for review/);
  assert.match(refused(await issueNewLink(h.deps, request.id)), /held for review/);
  assert.equal(await h.store.countHeld(), 1);

  h.notifier.refuseCustomer = true;
  assert.match(refused(await releaseHeldRequest(h.deps, request.id)), /still held/);
  assert.ok((await h.store.getRequest(request.id))!.heldAt);

  h.notifier.refuseCustomer = false;
  const released = ok(await releaseHeldRequest(h.deps, request.id));
  assert.equal(released.emailed, true);
  assert.equal(h.notifier.customerMail.at(-1)!.kind, "REQUEST_RECEIVED");
  assert.ok(await resolveCustomerRequest(h.deps, h.notifier.customerMail.at(-1)!.notice.token));
  assert.equal((await h.store.getRequest(request.id))!.heldAt, null);
  assert.equal(await h.store.countHeld(), 0);
  refused(await releaseHeldRequest(h.deps, request.id));
  ok(await sendQuote(h.deps, request.id));
});
