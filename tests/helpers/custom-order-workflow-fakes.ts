/**
 * In-memory stand-ins for the workflow ports (src/lib/custom-orders/workflow-ports.ts).
 * The store keeps the database's rules: a status move, a quote send or accept happens only
 * while the row is still as expected, so of two attempts only one wins.
 */
import { randomUUID } from "node:crypto";
import type { StoreImageResult } from "../../src/lib/custom-orders/ports";
import type { QuoteLine } from "../../src/lib/custom-orders/quote";
import {
  DEFAULT_CUSTOM_ORDER_SETTINGS,
  type CustomOrderSettingsValues,
} from "../../src/lib/custom-orders/settings";
import type { DesignRequestStatus } from "../../src/lib/custom-orders/status";
import { planProofUpload } from "../../src/lib/custom-orders/proof-plan";
import { hashLinkToken } from "../../src/lib/custom-orders/token";
import { proofSetFingerprint, type WorkflowDeps } from "../../src/lib/custom-orders/workflow";
import type {
  CustomOrderWorkflowStore,
  CustomerEmailKind,
  CustomerNotice,
  FounderEmailKind,
  NewEvent,
  PrivateFileStore,
  RequestDetail,
  StatusMove,
  WorkflowNotifier,
} from "../../src/lib/custom-orders/workflow-ports";

export const TOKEN_A = "A".repeat(43);

export function requestDetail(overrides: Partial<RequestDetail> = {}): RequestDetail {
  return {
    id: randomUUID(),
    requestNumber: "TBR-7K2M9QXD",
    tier: "CUSTOM",
    status: "SUBMITTED",
    customerName: "An Nguyen",
    email: "an@example.com",
    sizeLabel: "Small",
    customWidthMm: null,
    customHeightMm: null,
    createdAt: new Date("2026-11-01T12:00:00Z"),
    heldAt: null,
    quoteNeedsReview: false,
    phone: null,
    division: "wedding",
    occasion: null,
    catalogVariantId: "11111111-1111-4111-8111-111111111111",
    sides: "single",
    names: "An & Binh",
    eventDate: null,
    verseText: "A private verse the customer typed",
    language: "vi",
    notes: "Customer note text",
    internalNotes: null,
    closeReason: null,
    linkTokenHash: hashLinkToken(TOKEN_A),
    linkExpiresAt: null,
    acceptedQuoteId: null,
    approvedProofId: null,
    approvedAt: null,
    reminderSentAt: null,
    closedAt: null,
    doubleSidedMultiplierBps: 16000,
    catalogBaseMinor: 9900n,
    paidDepositsMinor: 0n,
    freeSwapsUsed: 0,
    depositPercentAtSubmit: null,
    freePhotoSwapsAtSubmit: null,
    maxPhotoSwapsAtSubmit: null,
    extraPhotoSwaps: 0,
    template: null,
    files: [],
    references: [],
    quotes: [],
    proofs: [],
    changes: [],
    events: [],
    ...overrides,
  };
}

export class FakeWorkflowStore implements CustomOrderWorkflowStore {
  settings: CustomOrderSettingsValues = { ...DEFAULT_CUSTOM_ORDER_SETTINGS };
  requests: RequestDetail[] = [];
  settingsEvents: NewEvent[] = [];
  approvals: Array<{ requestId: string; proofId: string; byEmail: string }> = [];
  uploads: Array<{
    id: string;
    objectKey: string;
    createdAt: Date;
    claimed: boolean;
    deletedAt: Date | null;
    deleteTries?: number;
  }> = [];
  /** Failed delete counts per request, as the database keeps them. */
  deleteTries = new Map<string, number>();
  /** Makes the next link write fail, as when another send won meanwhile. */
  failSetLinkToken = false;

  add(overrides: Partial<RequestDetail> = {}): RequestDetail {
    const detail = requestDetail(overrides);
    this.requests.push(detail);
    return detail;
  }

  private row(id: string): RequestDetail | undefined {
    return this.requests.find((r) => r.id === id);
  }

  private log(row: RequestDetail, event: NewEvent, at: Date) {
    row.events.push({ actor: event.actor, type: event.type, detail: event.detail ?? null, createdAt: at });
  }

  private copy(row: RequestDetail): RequestDetail {
    return structuredClone(row);
  }

  async getSettings() {
    return { ...this.settings };
  }
  async saveSettings(values: CustomOrderSettingsValues, event: NewEvent) {
    this.settings = { ...values };
    this.settingsEvents.push(event);
  }
  async listRequests(filter: {
    status: DesignRequestStatus | null;
    tier?: "CUSTOM" | "PERSONALIZED" | null;
    page: number;
    pageSize: number;
  }) {
    const all = this.requests
      .filter((r) => !filter.status || r.status === filter.status)
      .filter((r) => !filter.tier || r.tier === filter.tier)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const start = (filter.page - 1) * filter.pageSize;
    return { rows: all.slice(start, start + filter.pageSize).map((r) => this.copy(r)), total: all.length };
  }
  async getRequest(id: string) {
    const row = this.row(id);
    return row ? this.copy(row) : null;
  }
  async findRequestByTokenHash(tokenHash: string) {
    const row = this.requests.find((r) => r.linkTokenHash === tokenHash);
    return row ? this.copy(row) : null;
  }
  async updateBrief(
    requestId: string,
    allowed: readonly DesignRequestStatus[],
    patch: Parameters<CustomOrderWorkflowStore["updateBrief"]>[2],
    event: NewEvent
  ) {
    const row = this.row(requestId);
    if (!row || !allowed.includes(row.status)) return false;
    Object.assign(row, patch);
    if (row.quotes.some((q) => q.status === "SENT" || q.status === "ACCEPTED")) row.quoteNeedsReview = true;
    this.log(row, event, new Date());
    return true;
  }
  async saveInternalNotes(requestId: string, notes: string | null, event: NewEvent) {
    const row = this.row(requestId);
    if (!row) return false;
    row.internalNotes = notes;
    this.log(row, event, new Date());
    return true;
  }
  async saveDraftQuote(
    requestId: string,
    allowed: readonly DesignRequestStatus[],
    lines: QuoteLine[],
    totalMinor: bigint,
    event: NewEvent
  ) {
    const row = this.row(requestId);
    if (!row || !allowed.includes(row.status)) return null;
    const newest = [...row.quotes].sort((a, b) => b.version - a.version)[0];
    this.log(row, event, new Date());
    if (newest && newest.status === "DRAFT") {
      newest.lines = lines;
      newest.totalMinor = totalMinor;
      return { id: newest.id, version: newest.version };
    }
    const quote = {
      id: randomUUID(),
      version: (newest?.version ?? 0) + 1,
      lines,
      totalMinor,
      status: "DRAFT" as const,
      sentAt: null,
      acceptedAt: null,
    };
    row.quotes.push(quote);
    return { id: quote.id, version: quote.version };
  }

  /** Checks first, writes after: nothing is half-applied when a check fails. */
  private extras(
    row: RequestDetail,
    extras: Pick<StatusMove, "newTokenHash" | "sendQuoteId" | "acceptQuoteId" | "supersedeSentQuotes">,
    at: Date
  ): boolean {
    const toSend = extras.sendQuoteId ? row.quotes.find((q) => q.id === extras.sendQuoteId) : null;
    if (extras.sendQuoteId && toSend?.status !== "DRAFT") return false;
    const toAccept = extras.acceptQuoteId ? row.quotes.find((q) => q.id === extras.acceptQuoteId) : null;
    if (extras.acceptQuoteId && (toAccept?.status !== "SENT" || extras.supersedeSentQuotes)) return false;
    if (extras.supersedeSentQuotes) {
      for (const q of row.quotes) if (q.status === "SENT") q.status = "SUPERSEDED";
    }
    if (toSend) {
      for (const q of row.quotes) if (q.status === "SENT") q.status = "SUPERSEDED";
      toSend.status = "SENT";
      toSend.sentAt = at;
      row.quoteNeedsReview = false;
    }
    if (toAccept) {
      for (const q of row.quotes) if (q.status === "ACCEPTED") q.status = "SUPERSEDED";
      toAccept.status = "ACCEPTED";
      toAccept.acceptedAt = at;
      row.acceptedQuoteId = toAccept.id;
    }
    if (extras.newTokenHash) row.linkTokenHash = extras.newTokenHash;
    return true;
  }

  async moveStatus(move: StatusMove) {
    const row = this.row(move.requestId);
    if (!row || row.status !== move.from) return false;
    if (move.expectTokenHash && row.linkTokenHash !== move.expectTokenHash) return false;
    if (move.expectNotHeld && row.heldAt) return false;
    if (move.photoSwap) {
      const swap = move.photoSwap;
      if (row.freeSwapsUsed !== swap.expectFreeSwapsUsed || swap.files.length === 0) return false;
      // One stored image belongs to one request, as the database's unique column insists.
      const used = new Set(this.requests.flatMap((r) => r.files.map((file) => file.objectKey)));
      if (swap.files.some((file) => used.has(file.objectKey))) return false;
    }
    if (move.expectNoSentQuote && row.quotes.some((q) => q.status === "SENT")) return false;
    if (move.expectLatestSentProof) {
      const expected = move.expectLatestSentProof;
      const live = row.proofs.filter((p) => p.sentAt && !p.deletedAt);
      const shown = live.filter((p) => p.version === expected.version);
      const hasExpectedId = shown.some((p) => p.id === expected.id);
      if (!hasExpectedId || live.some((p) => p.version > expected.version)) return false;
      if (expected.fingerprint && proofSetFingerprint(shown) !== expected.fingerprint) {
        return false;
      }
    }
    if (move.sendProofVersion !== undefined) {
      const ready = row.proofs.filter((p) => p.version === move.sendProofVersion && !p.sentAt && !p.deletedAt);
      if (ready.length < 1) return false;
      if (move.sendProofCount !== undefined && ready.length !== move.sendProofCount) return false;
    }
    if (!this.extras(row, move, move.at)) return false;
    row.status = move.to;
    if (move.closeReason !== undefined) row.closeReason = move.closeReason;
    if (move.closing) {
      row.closedAt = move.closing.closedAt;
      row.linkExpiresAt = move.closing.linkExpiresAt;
    }
    if (move.sendProofVersion !== undefined) {
      for (const p of row.proofs) if (p.version === move.sendProofVersion && !p.sentAt) p.sentAt = move.at;
      for (const c of row.changes) if (c.status === "OPEN" || c.status === "PAID") c.status = "DONE";
    }
    if (move.approval) {
      row.approvedProofId = move.approval.proofId;
      row.approvedAt = move.at;
      this.approvals.push({ requestId: row.id, ...move.approval });
    }
    if (move.clearApproval) {
      row.approvedProofId = null;
      row.approvedAt = null;
    }
    if (move.photoSwap) {
      const swap = move.photoSwap;
      for (const file of row.files) {
        if (file.purpose === "PHOTO" && !file.replacedAt) file.replacedAt = move.at;
      }
      for (const file of swap.files) {
        row.files.push({
          id: file.id,
          purpose: "PHOTO",
          objectKey: file.objectKey,
          mimeType: file.mimeType,
          width: file.width,
          height: file.height,
          sizeBytes: file.sizeBytes,
          deletedAt: null,
          replacedAt: null,
          createdAt: move.at,
        });
      }
      if (swap.free) row.freeSwapsUsed = swap.expectFreeSwapsUsed + 1;
      row.changes.push({
        id: randomUUID(),
        proofId: swap.proofId,
        comment: swap.comment,
        status: "OPEN",
        createdAt: move.at,
        free: swap.free,
        newPhotoId: swap.files[0].id,
      });
    }
    if (move.change) {
      row.changes.push({
        id: randomUUID(),
        proofId: move.change.proofId,
        comment: move.change.comment,
        status: "OPEN",
        createdAt: move.at,
      });
    }
    this.log(row, move.event, move.at);
    return true;
  }
  async touchRequest(
    requestId: string,
    expected: DesignRequestStatus,
    extras: Pick<
      StatusMove,
      | "newTokenHash"
      | "sendQuoteId"
      | "acceptQuoteId"
      | "supersedeSentQuotes"
      | "expectTokenHash"
      | "expectNotHeld"
    >,
    at: Date,
    event: NewEvent
  ) {
    const row = this.row(requestId);
    if (!row || row.status !== expected) return false;
    if (extras.expectTokenHash && row.linkTokenHash !== extras.expectTokenHash) return false;
    if (extras.expectNotHeld && row.heldAt) return false;
    if (!this.extras(row, extras, at)) return false;
    this.log(row, event, at);
    return true;
  }
  async setLinkToken(requestId: string, expectHash: string, newHash: string, at: Date, event: NewEvent) {
    const row = this.row(requestId);
    if (!row || row.linkTokenHash !== expectHash || this.failSetLinkToken) return false;
    row.linkTokenHash = newHash;
    this.log(row, event, at);
    return true;
  }
  async releaseHeld(requestId: string, at: Date, event: NewEvent) {
    const row = this.row(requestId);
    if (!row || !row.heldAt) return false;
    row.heldAt = null;
    // As the database store does: the wait for an answer begins at the release.
    row.reminderSentAt = null;
    for (const quote of row.quotes) if (quote.status === "SENT") quote.sentAt = at;
    this.log(row, event, at);
    return true;
  }
  async grantExtraPhotoSwap(requestId: string, allowed: readonly DesignRequestStatus[], at: Date, event: NewEvent) {
    const row = this.row(requestId);
    if (!row || row.tier !== "PERSONALIZED" || !allowed.includes(row.status)) return false;
    row.extraPhotoSwaps += 1;
    this.log(row, event, at);
    return true;
  }
  async countHeld() {
    return this.requests.filter((r) => r.heldAt).length;
  }
  async addProof(
    requestId: string,
    allowed: readonly DesignRequestStatus[],
    proof: { side: "front" | "back"; objectKey: string; mimeType: string; sha256: string },
    event: NewEvent
  ) {
    const row = this.row(requestId);
    if (!row || !allowed.includes(row.status)) return null;
    // The same rule the database store uses (proof-plan.ts).
    const plan = planProofUpload(row.proofs.filter((p) => !p.deletedAt), proof.side);
    if (plan.replace) row.proofs = row.proofs.filter((p) => p.id !== plan.replace?.id);
    const created = {
      id: randomUUID(),
      version: plan.version,
      side: proof.side,
      objectKey: proof.objectKey,
      mimeType: proof.mimeType,
      sha256: proof.sha256,
      sentAt: null,
      deletedAt: null,
      createdAt: new Date(),
    };
    row.proofs.push(created);
    this.log(row, event, created.createdAt);
    return { id: created.id, version: created.version, replacedObjectKey: plan.replace?.objectKey ?? null };
  }
  async removeUnsentProof(requestId: string, proofId: string, event: NewEvent) {
    const row = this.row(requestId);
    const proof = row?.proofs.find((p) => p.id === proofId && !p.sentAt);
    if (!row || !proof) return null;
    row.proofs = row.proofs.filter((p) => p !== proof);
    this.log(row, event, new Date());
    return proof.objectKey;
  }
  private filesOf(row: RequestDetail) {
    return {
      requestId: row.id,
      status: row.status,
      closedAt: row.closedAt,
      approvedProofId: row.approvedProofId,
      files: row.files.filter((f) => !f.deletedAt).map((f) => ({ id: f.id, objectKey: f.objectKey })),
      proofs: row.proofs.filter((p) => !p.deletedAt).map((p) => ({ id: p.id, objectKey: p.objectKey })),
    };
  }
  async listClosedRequestsWithFiles(statuses: readonly DesignRequestStatus[], closedBefore: Date, limit: number) {
    return this.requests
      .filter((r) => statuses.includes(r.status) && r.closedAt && r.closedAt.getTime() <= closedBefore.getTime())
      .map((r) => this.filesOf(r))
      .filter((r) => r.files.length + r.proofs.length > 0)
      .sort((a, b) => (this.deleteTries.get(a.requestId) ?? 0) - (this.deleteTries.get(b.requestId) ?? 0))
      .slice(0, limit);
  }
  async countClosedRequestsWithFiles(statuses: readonly DesignRequestStatus[], closedBefore: Date) {
    return (await this.listClosedRequestsWithFiles(statuses, closedBefore, Number.MAX_SAFE_INTEGER)).length;
  }
  async noteRequestDeleteFailed(requestId: string) {
    this.deleteTries.set(requestId, (this.deleteTries.get(requestId) ?? 0) + 1);
  }
  async getRequestFiles(requestId: string) {
    const row = this.row(requestId);
    return row ? this.filesOf(row) : null;
  }
  async markFilesDeleted(requestId: string, fileIds: readonly string[], proofIds: readonly string[], at: Date, event: NewEvent) {
    const row = this.row(requestId);
    if (!row) return;
    for (const f of row.files) if (fileIds.includes(f.id)) f.deletedAt = at;
    for (const p of row.proofs) if (proofIds.includes(p.id)) p.deletedAt = at;
    this.log(row, event, at);
  }
  async listAwaitingDeposit(limit: number) {
    return this.requests
      .filter((r) => r.status === "AWAITING_DEPOSIT" && !r.heldAt)
      .slice(0, limit)
      .map((r) => ({
        id: r.id,
        requestNumber: r.requestNumber,
        tier: r.tier,
        email: r.email,
        customerName: r.customerName,
        waitingSince: r.quotes.find((q) => q.status === "SENT")?.sentAt ?? null,
        reminderSentAt: r.reminderSentAt,
      }));
  }
  async markReminderSent(requestId: string, newTokenHash: string, at: Date, event: NewEvent) {
    const row = this.row(requestId);
    if (!row || row.status !== "AWAITING_DEPOSIT" || row.reminderSentAt || row.heldAt) return false;
    row.reminderSentAt = at;
    row.linkTokenHash = newTokenHash;
    this.log(row, event, at);
    return true;
  }
  async listUnclaimedUploads(before: Date, limit: number) {
    return this.uploads
      .filter((u) => !u.claimed && !u.deletedAt && u.createdAt.getTime() < before.getTime())
      .sort((a, b) => (a.deleteTries ?? 0) - (b.deleteTries ?? 0))
      .slice(0, limit)
      .map((u) => ({ id: u.id, objectKey: u.objectKey }));
  }
  async countUnclaimedUploads(before: Date) {
    return this.uploads.filter((u) => !u.claimed && !u.deletedAt && u.createdAt.getTime() < before.getTime()).length;
  }
  async noteUploadDeleteFailed(ids: readonly string[]) {
    for (const u of this.uploads) if (ids.includes(u.id)) u.deleteTries = (u.deleteTries ?? 0) + 1;
  }
  async trackOrphan(objectKey: string) {
    this.uploads.push({ id: randomUUID(), objectKey, createdAt: new Date(0), claimed: false, deletedAt: null });
  }
  async markUploadsDeleted(ids: readonly string[], at: Date) {
    let count = 0;
    for (const u of this.uploads) {
      if (ids.includes(u.id) && !u.deletedAt) {
        u.deletedAt = at;
        count += 1;
      }
    }
    return count;
  }
}

export class FakeFiles implements PrivateFileStore {
  stored = new Map<string, Uint8Array>();
  removed: string[] = [];
  refuse = new Set<string>();
  async read(objectKey: string) {
    return this.stored.get(objectKey) ?? null;
  }
  async remove(objectKey: string) {
    if (this.refuse.has(objectKey)) return false;
    this.stored.delete(objectKey);
    this.removed.push(objectKey);
    return true;
  }
}

export class FakeWorkflowNotifier implements WorkflowNotifier {
  configured = true;
  /** Makes the mail service refuse customer emails, as when an address bounces at once. */
  refuseCustomer = false;
  customerMail: Array<{ kind: CustomerEmailKind; notice: CustomerNotice }> = [];
  founderMail: Array<{ kind: FounderEmailKind; requestNumber: string }> = [];
  async customer(kind: CustomerEmailKind, notice: CustomerNotice) {
    if (!this.configured || this.refuseCustomer) return { sent: false };
    this.customerMail.push({ kind, notice });
    return { sent: true };
  }
  async founder(kind: FounderEmailKind, requestNumber: string) {
    if (!this.configured) return { sent: false };
    this.founderMail.push({ kind, requestNumber });
    return { sent: true };
  }
}

export interface Harness {
  deps: WorkflowDeps;
  store: FakeWorkflowStore;
  files: FakeFiles;
  notifier: FakeWorkflowNotifier;
  clock: { now: Date };
  /** Tokens handed out by `newLink`, oldest first. */
  tokens: string[];
}

export function harness(options: { payments?: boolean; email?: boolean } = {}): Harness {
  const store = new FakeWorkflowStore();
  const files = new FakeFiles();
  const notifier = new FakeWorkflowNotifier();
  notifier.configured = options.email ?? true;
  const clock = { now: new Date("2026-11-10T12:00:00Z") };
  const tokens: string[] = [];
  let stored = 0;
  const deps: WorkflowDeps = {
    store,
    notifier,
    files,
    now: () => clock.now,
    paymentsConfigured: options.payments ?? false,
    emailConfigured: options.email ?? true,
    storeProof: async (bytes): Promise<StoreImageResult> => {
      stored += 1;
      const objectKey = `custom-request-proofs/proof-${stored}.webp`;
      files.stored.set(objectKey, bytes);
      return {
        ok: true,
        image: { objectKey, mimeType: "image/webp", sha256: `sha-${stored}`, width: 800, height: 800, sizeBytes: bytes.length },
      };
    },
    findSizeOption: async (variantId) =>
      variantId === "11111111-1111-4111-8111-111111111111" ? { variantId, label: "Small" } : null,
    newLink: () => {
      const token = String.fromCharCode(66 + tokens.length).repeat(43);
      tokens.push(token);
      return { token, tokenHash: hashLinkToken(token) };
    },
  };
  return { deps, store, files, notifier, clock, tokens };
}
