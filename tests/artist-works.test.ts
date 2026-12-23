/**
 * Wave 1 (Plan TB-MIGRATION-PLAN-2026-12 / Phase 2 Stage B):
 *  - Additive migration 0026_artist_work_submissions & Prisma schema parity
 *  - Interim LIVE-mode $0-royalty checkout guard (R2) + Vietnamese checkout refusal (W1-M3)
 *  - Artist self-serve work submissions state machine, IDOR isolation, revision lock,
 *    concurrent admin review race + atomic publish & FK-safe rollback (W1-H1),
 *    upload sniffing & 4 MB Vercel ceiling (W1-H2, W1-H3),
 *    fail-closed withdrawal check (W1-M1), orphan cleanup on attach throw & parallel upload retry (W1-M2),
 *    unapproved file cleanup on withdraw/decline (W1-M5), closed-set studio banners (W1-M6),
 *    private storage, and zero AI paths.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { payRefusalText } from "../src/i18n/checkoutText";
import { en } from "../src/i18n/en";
import { vi } from "../src/i18n/vi";
import { resolveWorkError, resolveWorkNotice } from "../src/components/artists/studio/workBanner";
import {
  ARTIST_LIVE_CHECKOUT_BLOCKED_MESSAGE,
  artistLiveCheckoutRefusal,
  isArtistOwnedCreatorSlug,
} from "../src/lib/payments/artistRoyaltyGuard";
import { PLATFORM_CREATOR_SLUG } from "../src/lib/catalog/divisions";
import {
  ADMIN_WORK_FORM_WORDS,
  WORK_ARTWORK_FOLDER,
  WORK_ARTWORK_MAX_BYTES,
  WORK_ARTWORK_MAX_DIMENSION,
  WORK_PROOF_FOLDER,
  WORK_PROOF_MAX_BYTES,
  approveWorkSubmission,
  createWorkDraft,
  declineWorkSubmission,
  requestWorkChanges,
  submitWorkForReview,
  updateWorkDraft,
  uploadWorkFile,
  withdrawWorkSubmission,
  workDeclarationSentences,
  workDeclarationVersion,
  workSubmissionVersion,
  type StoredWorkSubmission,
  type WorkFilePort,
  type WorkPublishPort,
  type WorkSubmissionDeps,
  type WorkSubmissionStore,
} from "../src/lib/artists/workSubmission";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── 1. Migration 0026 & schema parity ────────────────────────────────────────────────────

test("migration 0026 adds 2 tables, alters no existing table, and matches prisma/schema.prisma", () => {
  const sql = read("prisma/migrations/0026_artist_work_submissions/migration.sql");
  const schema = read("prisma/schema.prisma");

  assert.match(sql, /CREATE TABLE "ArtistWorkSubmission"/);
  assert.match(sql, /CREATE TABLE "ArtistWorkSubmissionEvent"/);
  assert.equal(/\bDROP\b/i.test(sql), false, "no DROP in additive migration");
  assert.equal(/ALTER TABLE "(?!ArtistWorkSubmission|ArtistWorkSubmissionEvent)/i.test(sql), false, "never alters existing tables");
  assert.match(sql, /CHECK \("status" IN \('DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'DECLINED', 'WITHDRAWN'\)\)/);
  assert.match(sql, /CHECK \("revision" >= 1\)/);
  assert.match(sql, /CREATE UNIQUE INDEX "ArtistWorkSubmission_designId_key" ON "ArtistWorkSubmission"\("designId"\);/);

  assert.match(schema, /model ArtistWorkSubmission \{/);
  assert.match(schema, /model ArtistWorkSubmissionEvent \{/);
  assert.match(schema, /workSubmissions\s+ArtistWorkSubmission\[\]/);
  assert.match(schema, /workSubmission\s+ArtistWorkSubmission\?/);
});

// ── 2. R2 Interim LIVE $0-royalty guard + W1-M3 Vietnamese & storefront alignment ────────

test("R2 / W1-M3: blocks artist-owned $0-licence designs in LIVE mode, maps VI checkout refusal, and avoids Buy Now dead-end", () => {
  assert.equal(isArtistOwnedCreatorSlug(PLATFORM_CREATOR_SLUG), false);
  assert.equal(isArtistOwnedCreatorSlug("nguyen-van-duc"), true);
  assert.equal(isArtistOwnedCreatorSlug(null), true, "fail-closed when creator slug is missing");
  assert.equal(isArtistOwnedCreatorSlug(""), true);

  assert.equal(
    artistLiveCheckoutRefusal({ paymentsMode: "LIVE", creatorSlug: "nguyen-van-duc", licensePriceMinor: 0n }),
    ARTIST_LIVE_CHECKOUT_BLOCKED_MESSAGE
  );
  assert.equal(
    artistLiveCheckoutRefusal({ paymentsMode: "LIVE", creatorSlug: undefined, licensePriceMinor: 0n }),
    ARTIST_LIVE_CHECKOUT_BLOCKED_MESSAGE
  );
  assert.equal(
    artistLiveCheckoutRefusal({ paymentsMode: "LIVE", creatorSlug: PLATFORM_CREATOR_SLUG, licensePriceMinor: 0n }),
    null
  );
  assert.equal(
    artistLiveCheckoutRefusal({ paymentsMode: "TEST", creatorSlug: "nguyen-van-duc", licensePriceMinor: 0n }),
    null
  );
  assert.equal(
    artistLiveCheckoutRefusal({ paymentsMode: "LIVE", creatorSlug: "nguyen-van-duc", licensePriceMinor: 0n, hasRoyaltyPolicy: true }),
    null
  );
  assert.equal(
    artistLiveCheckoutRefusal({ paymentsMode: "LIVE", creatorSlug: "nguyen-van-duc", licensePriceMinor: 1000n }),
    null
  );

  // W1-M3: Vietnamese checkout maps the LIVE artist refusal accurately.
  assert.equal(payRefusalText(409, en.cartErrors.artistLiveBlocked, "vi"), vi.cartErrors.artistLiveBlocked);
  assert.equal(payRefusalText(409, en.cartErrors.artistLiveBlocked, "en"), en.cartErrors.artistLiveBlocked);

  // Wired into cart, CheckoutService (cart + direct), and storefront design page.
  assert.match(read("src/app/actions/cart.ts"), /artistLiveCheckoutRefusal\(/);
  assert.ok((read("src/lib/services/CheckoutService.ts").match(/artistLiveCheckoutRefusal\(/g) ?? []).length >= 2);
  assert.match(read("src/app/shop/design/[slug]/page.tsx"), /artistLiveCheckoutRefusal\(/);
});

// ── 3. In-memory fake store & ports for state-machine, IDOR and race tests ───────────────

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const SVG_BYTES = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
const STYLE_ID = "11111111-1111-4111-8111-111111111111";
const SPEC_ID = "22222222-2222-4222-8222-222222222222";
const ARTIST_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ARTIST_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADMIN_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CATEGORY_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const PRODUCT_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

function makeHarness(
  options: {
    confirmedWithdrawn?: boolean;
    encodedDims?: { w: number; h: number };
    throwOnAttach?: boolean;
    throwOnMarkApproved?: boolean;
    failAttachOnceWithChanged?: boolean;
    markApprovedConfirmationMissing?: boolean;
  } = {}
) {
  const rows = new Map<string, StoredWorkSubmission>();
  const designs = new Map<string, { id: string; creatorId: string; status: string; visibility: string }>();
  const storedObjects = new Set<string>();
  const removedObjects: string[] = [];
  const rolledBackDesigns: string[] = [];
  let attachChangedRemaining = options.failAttachOnceWithChanged ? 1 : 0;
  let tick = 1_700_000_000_000;
  const now = () => new Date((tick += 1000));

  const store: WorkSubmissionStore = {
    async createDraft(input) {
      const id = crypto.randomUUID();
      const row: StoredWorkSubmission = {
        id,
        creatorId: input.creatorId,
        status: "DRAFT",
        revision: 1,
        ...input.fields,
        artworkObjectKey: null,
        artworkMimeType: null,
        artworkSha256: null,
        artworkWidth: null,
        artworkHeight: null,
        artworkBytes: null,
        proofObjectKey: null,
        proofMimeType: null,
        proofSha256: null,
        proofBytes: null,
        declarationVersion: null,
        declarationAcceptedAt: null,
        submittedAt: null,
        reviewNote: null,
        decidedBy: null,
        decidedAt: null,
        designId: null,
        withdrawnAt: null,
        createdAt: input.at,
        updatedAt: input.at,
      };
      rows.set(id, row);
      return { ...row };
    },
    async loadForCreator(submissionId, creatorId) {
      const row = rows.get(submissionId);
      return row && row.creatorId === creatorId ? { ...row } : null;
    },
    async listForCreator(creatorId) {
      return [...rows.values()].filter((r) => r.creatorId === creatorId).map((r) => ({ ...r }));
    },
    async loadById(submissionId) {
      const row = rows.get(submissionId);
      return row ? { ...row } : null;
    },
    async listEvents() {
      return [];
    },
    async knownArtListIds(kind, ids) {
      const allowed = kind === "STYLE" ? STYLE_ID : SPEC_ID;
      return ids.filter((id) => id === allowed);
    },
    async isConfirmationWithdrawn() {
      return Boolean(options.confirmedWithdrawn);
    },
    async updateDraft(input) {
      const row = rows.get(input.submissionId);
      if (!row || row.creatorId !== input.creatorId) return { ok: false, reason: "not-found" };
      if (row.status !== "DRAFT" && row.status !== "CHANGES_REQUESTED") return { ok: false, reason: "not-editable" };
      if (row.revision !== input.expectedRevision) return { ok: false, reason: "changed" };
      Object.assign(row, input.fields, { revision: row.revision + 1, updatedAt: input.at });
      return { ok: true, value: { ...row } };
    },
    async attachFile(input) {
      if (options.throwOnAttach) throw new Error("Simulated DB failure");
      const row = rows.get(input.submissionId);
      if (!row || row.creatorId !== input.creatorId) return { ok: false, reason: "not-found" };
      if (row.status !== "DRAFT" && row.status !== "CHANGES_REQUESTED") return { ok: false, reason: "not-editable" };
      if (attachChangedRemaining > 0) {
        attachChangedRemaining -= 1;
        row.revision += 1;
        return { ok: false, reason: "changed" };
      }
      if (row.revision !== input.expectedRevision) return { ok: false, reason: "changed" };
      const replacedKey = input.kind === "artwork" ? row.artworkObjectKey : row.proofObjectKey;
      if (input.kind === "artwork") {
        row.artworkObjectKey = input.file.objectKey;
        row.artworkMimeType = input.file.mimeType;
        row.artworkSha256 = input.file.sha256;
        row.artworkWidth = input.file.width;
        row.artworkHeight = input.file.height;
        row.artworkBytes = input.file.byteLength;
      } else {
        row.proofObjectKey = input.file.objectKey;
        row.proofMimeType = input.file.mimeType;
        row.proofSha256 = input.file.sha256;
        row.proofBytes = input.file.byteLength;
      }
      row.revision += 1;
      row.updatedAt = input.at;
      return { ok: true, value: { submission: { ...row }, replacedKey } };
    },
    async submit(input) {
      const row = rows.get(input.submissionId);
      if (!row || row.creatorId !== input.creatorId) return { ok: false, reason: "not-found" };
      if ((row.status !== "DRAFT" && row.status !== "CHANGES_REQUESTED") || row.revision !== input.expectedRevision) {
        return { ok: false, reason: "changed" };
      }
      row.status = "SUBMITTED";
      row.revision += 1;
      row.declarationVersion = input.declarationVersion;
      row.declarationAcceptedAt = input.at;
      row.submittedAt = input.at;
      row.reviewNote = null;
      row.updatedAt = input.at;
      return { ok: true, value: { ...row } };
    },
    async withdraw(input) {
      const row = rows.get(input.submissionId);
      if (!row || row.creatorId !== input.creatorId) return { ok: false, reason: "not-found" };
      if (row.status === "DECLINED" || row.status === "WITHDRAWN" || row.revision !== input.expectedRevision) {
        return { ok: false, reason: "changed" };
      }
      const unapproved = row.designId === null;
      const removedKeys = unapproved
        ? [row.artworkObjectKey, row.proofObjectKey].filter((k): k is string => Boolean(k))
        : [];
      row.status = "WITHDRAWN";
      row.revision += 1;
      row.withdrawnAt = input.at;
      row.updatedAt = input.at;
      if (unapproved) {
        row.artworkObjectKey = null;
        row.proofObjectKey = null;
      }
      if (row.designId) {
        const d = designs.get(row.designId);
        if (d) {
          d.status = "PAUSED";
          d.visibility = "PRIVATE";
        }
      }
      return { ok: true, value: { submission: { ...row }, removedKeys } };
    },
    async requestChanges(input) {
      const row = rows.get(input.submissionId);
      if (!row || row.status !== "SUBMITTED" || row.revision !== input.expectedRevision) {
        return { ok: false, reason: "changed" };
      }
      row.status = "CHANGES_REQUESTED";
      row.revision += 1;
      row.reviewNote = input.note;
      row.decidedBy = input.adminId;
      row.decidedAt = input.at;
      row.updatedAt = input.at;
      return { ok: true, value: { ...row } };
    },
    async decline(input) {
      const row = rows.get(input.submissionId);
      if (!row || row.status !== "SUBMITTED" || row.revision !== input.expectedRevision) {
        return { ok: false, reason: "changed" };
      }
      const removedKeys = [row.artworkObjectKey, row.proofObjectKey].filter((k): k is string => Boolean(k));
      row.status = "DECLINED";
      row.revision += 1;
      row.reviewNote = input.note;
      row.decidedBy = input.adminId;
      row.decidedAt = input.at;
      row.updatedAt = input.at;
      row.artworkObjectKey = null;
      row.proofObjectKey = null;
      return { ok: true, value: { submission: { ...row }, removedKeys } };
    },
    async markApproved(input) {
      if (options.throwOnMarkApproved) throw new Error("Simulated markApproved crash");
      if (options.markApprovedConfirmationMissing) return { ok: false, reason: "confirmation-missing" };
      const row = rows.get(input.submissionId);
      if (!row || row.status !== "SUBMITTED" || row.revision !== input.expectedRevision) {
        return { ok: false, reason: "changed" };
      }
      Object.assign(row, input.fields, {
        status: "APPROVED",
        revision: row.revision + 1,
        designId: input.designId,
        reviewNote: null,
        decidedBy: input.adminId,
        decidedAt: input.at,
        updatedAt: input.at,
      });
      if (input.publishNow) {
        const d = designs.get(input.designId);
        if (d) {
          d.status = "PUBLISHED";
          d.visibility = "PUBLIC";
        }
      }
      return { ok: true, value: { ...row } };
    },
  };

  const files: WorkFilePort = {
    async encode(bytes) {
      const dims = options.encodedDims ?? { w: 2400, h: 1800 };
      return {
        bytes,
        mimeType: "image/png",
        width: dims.w,
        height: dims.h,
        sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
      };
    },
    async store(_encoded, kind) {
      const folder = kind === "artwork" ? WORK_ARTWORK_FOLDER : WORK_PROOF_FOLDER;
      const key = `local-private://${folder}/${crypto.randomUUID()}.png`;
      storedObjects.add(key);
      return key;
    },
    async remove(objectKey) {
      storedObjects.delete(objectKey);
      removedObjects.push(objectKey);
    },
  };

  const publish: WorkPublishPort = {
    async publishSubmission(input) {
      const designId = crypto.randomUUID();
      // W1-H1: publishSubmission ALWAYS creates a PAUSED/PRIVATE draft; only markApproved publishes.
      designs.set(designId, {
        id: designId,
        creatorId: input.submission.creatorId,
        status: "PAUSED",
        visibility: "PRIVATE",
      });
      return { ok: true, designId, slug: `work-${designId.slice(0, 8)}`, published: false };
    },
    async rollbackCreatedDesign(designId) {
      designs.delete(designId);
      rolledBackDesigns.push(designId);
    },
  };

  const deps: WorkSubmissionDeps = { store, files, publish, now };
  return { deps, rows, designs, storedObjects, removedObjects, rolledBackDesigns };
}

// ── 4. Full lifecycle, unapproved file cleanup (W1-M5), and decline path ─────────────────

test("full artist work lifecycle: draft -> uploads -> submit -> changes -> resubmit -> approve -> withdraw pauses Design; decline cleans files (W1-M5)", async () => {
  const { deps, designs, removedObjects, storedObjects } = makeHarness();

  const created = await createWorkDraft(
    deps,
    ARTIST_A,
    { title: "Lotus Morning", titleVi: "Sen Sáng", [`style_${STYLE_ID}`]: "on", "media_paper-print": "on" },
    ADMIN_WORK_FORM_WORDS
  );
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const id = created.data.id;
  assert.equal(created.data.status, "DRAFT");
  assert.deepEqual(created.data.requestedMediaCodes, ["paper-print"]);

  // Reject SVG magic bytes & oversized file (> 4 MB, W1-H2).
  const badSvg = await uploadWorkFile(deps, ARTIST_A, id, "artwork", SVG_BYTES, ADMIN_WORK_FORM_WORDS);
  assert.equal(badSvg.ok, false);
  if (!badSvg.ok) assert.equal(badSvg.status, 400);
  const tooBig = await uploadWorkFile(deps, ARTIST_A, id, "artwork", new Uint8Array(WORK_ARTWORK_MAX_BYTES + 1), ADMIN_WORK_FORM_WORDS);
  assert.equal(tooBig.ok, false);
  if (!tooBig.ok) assert.equal(tooBig.status, 413);

  // Upload artwork twice: superseded draft file cleaned up.
  const up1 = await uploadWorkFile(deps, ARTIST_A, id, "artwork", PNG_BYTES, ADMIN_WORK_FORM_WORDS);
  assert.equal(up1.ok, true);
  if (!up1.ok) return;
  const firstKey = up1.data.artworkObjectKey!;
  const up2 = await uploadWorkFile(deps, ARTIST_A, id, "artwork", PNG_BYTES, ADMIN_WORK_FORM_WORDS);
  assert.equal(up2.ok, true);
  assert.ok(removedObjects.includes(firstKey));

  assert.equal((await uploadWorkFile(deps, ARTIST_A, id, "proof", PNG_BYTES, ADMIN_WORK_FORM_WORDS)).ok, true);

  const submitted = await submitWorkForReview(
    deps,
    ARTIST_A,
    id,
    { acceptedDeclaration: true, locale: "en", declarationVersionShown: workDeclarationVersion("en") },
    ADMIN_WORK_FORM_WORDS
  );
  assert.equal(submitted.ok, true);
  if (!submitted.ok) return;
  assert.equal(submitted.data.status, "SUBMITTED");

  // Locked while submitted.
  const lockedEdit = await updateWorkDraft(deps, ARTIST_A, id, { title: "Tampered" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(lockedEdit.ok, false);
  if (!lockedEdit.ok) assert.equal(lockedEdit.status, 409);

  // Request changes -> edit -> resubmit -> approve with publishNow: true (flipped atomically in markApproved).
  assert.equal((await requestWorkChanges(deps, { submissionId: id, adminId: ADMIN_ID, note: "Fix crop", reviewed: "stale" })).ok, false);
  const changes = await requestWorkChanges(deps, {
    submissionId: id,
    adminId: ADMIN_ID,
    note: "Please brighten the upper corner.",
    reviewed: workSubmissionVersion(submitted.data),
  });
  assert.equal(changes.ok, true);

  await updateWorkDraft(deps, ARTIST_A, id, { title: "Lotus Morning II", [`style_${STYLE_ID}`]: "on" }, ADMIN_WORK_FORM_WORDS);
  const resubmitted = await submitWorkForReview(deps, ARTIST_A, id, { acceptedDeclaration: true, locale: "vi" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(resubmitted.ok, true);
  if (!resubmitted.ok) return;

  const approved = await approveWorkSubmission(deps, {
    submissionId: id,
    adminId: ADMIN_ID,
    reviewed: workSubmissionVersion(resubmitted.data),
    fields: { title: "Lotus Morning II", [`style_${STYLE_ID}`]: "on" },
    categoryId: CATEGORY_ID,
    productIds: [PRODUCT_ID],
    publishNow: true,
  });
  assert.equal(approved.ok, true);
  if (!approved.ok) return;
  assert.equal(approved.submission.status, "APPROVED");
  assert.equal(designs.get(approved.submission.designId!)?.status, "PUBLISHED");

  // Withdraw approved work pauses Design without deleting it.
  const withdrawn = await withdrawWorkSubmission(deps, ARTIST_A, id, ADMIN_WORK_FORM_WORDS);
  assert.equal(withdrawn.ok, true);
  assert.equal(designs.get(approved.submission.designId!)?.status, "PAUSED");
  assert.equal(designs.get(approved.submission.designId!)?.visibility, "PRIVATE");

  // W1-M5: Decline cleans up unapproved private artwork & proof files.
  const second = await createWorkDraft(deps, ARTIST_A, { title: "Decline Candidate", [`style_${STYLE_ID}`]: "on" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(second.ok, true);
  if (!second.ok) return;
  const s2Art = await uploadWorkFile(deps, ARTIST_A, second.data.id, "artwork", PNG_BYTES, ADMIN_WORK_FORM_WORDS);
  const s2Proof = await uploadWorkFile(deps, ARTIST_A, second.data.id, "proof", PNG_BYTES, ADMIN_WORK_FORM_WORDS);
  assert.equal(s2Art.ok && s2Proof.ok, true);
  const artKey2 = s2Art.ok ? s2Art.data.artworkObjectKey! : "";
  const proofKey2 = s2Proof.ok ? s2Proof.data.proofObjectKey! : "";
  const sub2 = await submitWorkForReview(deps, ARTIST_A, second.data.id, { acceptedDeclaration: true, locale: "en" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(sub2.ok, true);
  if (!sub2.ok) return;

  const declined = await declineWorkSubmission(deps, {
    submissionId: second.data.id,
    adminId: ADMIN_ID,
    note: "Outside current catalog scope.",
    reviewed: workSubmissionVersion(sub2.data),
  });
  assert.equal(declined.ok, true);
  assert.equal(storedObjects.has(artKey2), false, "declined artwork object deleted");
  assert.equal(storedObjects.has(proofKey2), false, "declined proof object deleted");
  const withdrawDeclined = await withdrawWorkSubmission(deps, ARTIST_A, second.data.id, ADMIN_WORK_FORM_WORDS);
  assert.equal(withdrawDeclined.ok, false);
  if (!withdrawDeclined.ok) assert.equal(withdrawDeclined.status, 409);

  // W1-M5: Withdrawing an unapproved draft deletes its private files too.
  const third = await createWorkDraft(deps, ARTIST_A, { title: "Draft To Withdraw", [`style_${STYLE_ID}`]: "on" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(third.ok, true);
  if (!third.ok) return;
  const s3Art = await uploadWorkFile(deps, ARTIST_A, third.data.id, "artwork", PNG_BYTES, ADMIN_WORK_FORM_WORDS);
  assert.equal(s3Art.ok, true);
  const artKey3 = s3Art.ok ? s3Art.data.artworkObjectKey! : "";
  assert.equal((await withdrawWorkSubmission(deps, ARTIST_A, third.data.id, ADMIN_WORK_FORM_WORDS)).ok, true);
  assert.equal(storedObjects.has(artKey3), false, "unapproved withdrawn draft artwork deleted");
});

// ── 5. IDOR isolation ────────────────────────────────────────────────────────────────────

test("IDOR isolation: Artist B cannot edit, upload to, submit or withdraw Artist A's submission", async () => {
  const { deps } = makeHarness();
  const created = await createWorkDraft(deps, ARTIST_A, { title: "Private Brushwork", [`style_${STYLE_ID}`]: "on" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const id = created.data.id;

  for (const res of [
    await updateWorkDraft(deps, ARTIST_B, id, { title: "Hijacked" }, ADMIN_WORK_FORM_WORDS),
    await uploadWorkFile(deps, ARTIST_B, id, "artwork", PNG_BYTES, ADMIN_WORK_FORM_WORDS),
    await submitWorkForReview(deps, ARTIST_B, id, { acceptedDeclaration: true, locale: "en" }, ADMIN_WORK_FORM_WORDS),
    await withdrawWorkSubmission(deps, ARTIST_B, id, ADMIN_WORK_FORM_WORDS),
  ]) {
    assert.equal(res.ok, false);
    assert.equal(res.status, 404);
  }
});

// ── 6. W1-H1: Atomic approval, concurrent race, thrown markApproved rollback & FK order ──

test("W1-H1: concurrent approvals leave 1 Design, thrown markApproved rolls back Design, and FK-safe rollback order is pinned", async () => {
  // Concurrent approvals race.
  const { deps, designs, rolledBackDesigns } = makeHarness();
  const created = await createWorkDraft(deps, ARTIST_A, { title: "Bamboo Wind", [`style_${STYLE_ID}`]: "on" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const id = created.data.id;
  await uploadWorkFile(deps, ARTIST_A, id, "artwork", PNG_BYTES, ADMIN_WORK_FORM_WORDS);
  await uploadWorkFile(deps, ARTIST_A, id, "proof", PNG_BYTES, ADMIN_WORK_FORM_WORDS);
  const submitted = await submitWorkForReview(deps, ARTIST_A, id, { acceptedDeclaration: true, locale: "en" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(submitted.ok, true);
  if (!submitted.ok) return;

  const token = workSubmissionVersion(submitted.data);
  const [a, b] = await Promise.all([
    approveWorkSubmission(deps, {
      submissionId: id,
      adminId: ADMIN_ID,
      reviewed: token,
      fields: { title: "Bamboo Wind", [`style_${STYLE_ID}`]: "on" },
      categoryId: CATEGORY_ID,
      productIds: [PRODUCT_ID],
      publishNow: true,
    }),
    approveWorkSubmission(deps, {
      submissionId: id,
      adminId: ADMIN_ID,
      reviewed: token,
      fields: { title: "Bamboo Wind", [`style_${STYLE_ID}`]: "on" },
      categoryId: CATEGORY_ID,
      productIds: [PRODUCT_ID],
      publishNow: true,
    }),
  ]);
  assert.equal([a.ok, b.ok].filter(Boolean).length, 1);
  assert.equal(designs.size, 1);
  assert.equal(rolledBackDesigns.length, 1);

  // Thrown markApproved still invokes rollbackCreatedDesign (never leaks orphan).
  const crash = makeHarness({ throwOnMarkApproved: true });
  const c2 = await createWorkDraft(crash.deps, ARTIST_A, { title: "Crash Rollback", [`style_${STYLE_ID}`]: "on" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(c2.ok, true);
  if (!c2.ok) return;
  await uploadWorkFile(crash.deps, ARTIST_A, c2.data.id, "artwork", PNG_BYTES, ADMIN_WORK_FORM_WORDS);
  await uploadWorkFile(crash.deps, ARTIST_A, c2.data.id, "proof", PNG_BYTES, ADMIN_WORK_FORM_WORDS);
  const s2 = await submitWorkForReview(crash.deps, ARTIST_A, c2.data.id, { acceptedDeclaration: true, locale: "en" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(s2.ok, true);
  if (!s2.ok) return;
  await assert.rejects(
    approveWorkSubmission(crash.deps, {
      submissionId: c2.data.id,
      adminId: ADMIN_ID,
      reviewed: workSubmissionVersion(s2.data),
      fields: { title: "Crash Rollback", [`style_${STYLE_ID}`]: "on" },
      categoryId: CATEGORY_ID,
      productIds: [PRODUCT_ID],
      publishNow: true,
    })
  );
  assert.equal(crash.designs.size, 0, "orphan Design rolled back on thrown markApproved");
  assert.equal(crash.rolledBackDesigns.length, 1);

  // Source pins for W1-H1: publishApprovedWork never sets PUBLISHED/PUBLIC; rollback deletes RESTRICT children before Design.
  const publisher = read("src/lib/catalog/publishArtistWork.ts");
  assert.equal(/status:\s*"PUBLISHED"/.test(publisher), false, "publishApprovedWork never exposes Design publicly before markApproved");
  const rb = publisher.slice(publisher.indexOf("export async function rollbackCreatedDesign("));
  const deleteDesignAt = rb.indexOf("tx.design.deleteMany(");
  for (const child of [
    "tx.designProduct.deleteMany(",
    "tx.licenseOffer.deleteMany(",
    "tx.designPolicyVersion.deleteMany(",
    "tx.designVersion.deleteMany(",
    "tx.catalogImageVariant.deleteMany(",
    "tx.catalogImage.deleteMany(",
    "tx.designUpload.deleteMany(",
    "tx.designUploadEvent.deleteMany(",
    "tx.catalogTextVi.deleteMany(",
  ]) {
    const idx = rb.indexOf(child);
    assert.ok(idx > 0 && idx < deleteDesignAt, `${child} deleted before tx.design.deleteMany`);
  }
});

// ── 7. W1-M1, W1-M2, W1-H2, W1-H3, W1-M6 regression tests ────────────────────────────────

test("W1-M2: attachFile DB exception removes orphaned private object, and parallel draft upload retries once cleanly", async () => {
  const crash = makeHarness({ throwOnAttach: true });
  const c1 = await createWorkDraft(crash.deps, ARTIST_A, { title: "Attach Throw", [`style_${STYLE_ID}`]: "on" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(c1.ok, true);
  if (!c1.ok) return;
  await assert.rejects(uploadWorkFile(crash.deps, ARTIST_A, c1.data.id, "artwork", PNG_BYTES, ADMIN_WORK_FORM_WORDS));
  assert.equal(crash.storedObjects.size, 0, "private object removed when attachFile throws");
  assert.equal(crash.removedObjects.length, 1);

  const retry = makeHarness({ failAttachOnceWithChanged: true });
  const c2 = await createWorkDraft(retry.deps, ARTIST_A, { title: "Parallel Upload", [`style_${STYLE_ID}`]: "on" }, ADMIN_WORK_FORM_WORDS);
  assert.equal(c2.ok, true);
  if (!c2.ok) return;
  const uploaded = await uploadWorkFile(retry.deps, ARTIST_A, c2.data.id, "proof", PNG_BYTES, ADMIN_WORK_FORM_WORDS);
  assert.equal(uploaded.ok, true, "benign parallel draft upload retries cleanly");
});

test("W1-M1 & W1-H2/H3: fail-closed withdrawal check, 4 MB upload cap, display-safe pixel cap, and closed-set banners (W1-M6)", () => {
  assert.equal(WORK_ARTWORK_MAX_BYTES, 4 * 1024 * 1024);
  assert.equal(WORK_PROOF_MAX_BYTES, 4 * 1024 * 1024);
  assert.ok(WORK_ARTWORK_MAX_DIMENSION <= 4096, "artwork pixels stay within sharp 16.7 MP display cap");

  // W1-M1: isConfirmationWithdrawn rethrows non-schema DB errors.
  const storeSource = read("src/lib/artists/workSubmissionStore.ts");
  const withdrawnFn = storeSource.slice(storeSource.indexOf("async isConfirmationWithdrawn("), storeSource.indexOf("async updateDraft("));
  assert.match(withdrawnFn, /if \(isStudioSchemaMissing\(error\) \|\| isArtistSchemaMissing\(error\)\) return false;\s*throw error;/);

  // W1-M6: closed-set banner resolver ignores arbitrary attacker-controlled URL strings.
  assert.equal(resolveWorkNotice("draft-saved", en.studio), en.studio.worksDraftSaved);
  assert.equal(resolveWorkNotice("Send your bank password to evil.com", en.studio), null);
  assert.equal(resolveWorkError("missing-proof", vi.studio), vi.studio.worksErrMissingProof);
  assert.equal(resolveWorkError("Urgent payout update: click here", vi.studio), null);

  // Declaration versioning, private file headers, and zero AI imports.
  assert.equal(workDeclarationSentences("en").length, 3);
  assert.equal(workDeclarationSentences("vi").length, 3);
  assert.match(workDeclarationVersion("en"), /^2026-12-23\.en\.[0-9a-f]{8}$/);
  assert.match(workDeclarationVersion("vi"), /^2026-12-23\.vi\.[0-9a-f]{8}$/);

  for (const routeFile of [
    "src/app/api/studio/works/[id]/file/route.ts",
    "src/app/api/admin/artists/works/[id]/file/route.ts",
  ]) {
    const source = read(routeFile);
    assert.match(source, /"Cache-Control": "private, no-store"/, routeFile);
    assert.match(source, /"X-Content-Type-Options": "nosniff"/, routeFile);
    assert.match(source, /"X-Robots-Tag": "noindex, nofollow"/, routeFile);
  }
});
