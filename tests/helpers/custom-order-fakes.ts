/**
 * In-memory stand-ins for the custom order ports (src/lib/custom-orders/ports.ts).
 * `createRequest` has the database's semantics: the request number and the link hash are
 * unique, and the files' upload records are claimed in the same step.
 */
import type {
  CreateRequestResult,
  CustomOrderNotifier,
  CustomRequestStore,
  CustomSizeOption,
  NewRequestRecord,
  PendingUpload,
  PrivateImageStorage,
  PublicDesignRef,
  RequestReceivedNotice,
  UnclaimedUpload,
  UploadUsage,
  UploadUsageQuery,
} from "../../src/lib/custom-orders/ports";
import {
  DEFAULT_CUSTOM_ORDER_SETTINGS,
  type CustomOrderSettingsValues,
} from "../../src/lib/custom-orders/settings";

export interface FakeUploadRow extends PendingUpload {
  id: string;
  objectKey: string;
  deleteTries: number;
  claimedAt: Date | null;
  deletedAt: Date | null;
}

export class FakeCustomRequestStore implements CustomRequestStore {
  settings: CustomOrderSettingsValues = { ...DEFAULT_CUSTOM_ORDER_SETTINGS };
  sizes: CustomSizeOption[] = [
    { variantId: "11111111-1111-4111-8111-111111111111", label: "Small" },
    { variantId: "22222222-2222-4222-8222-222222222222", label: "Medium" },
  ];
  designs: PublicDesignRef[] = [
    { id: "design-1", slug: "wedding-blessing", title: "Wedding Blessing", imageUrl: "/a.webp" },
    { id: "design-2", slug: "parents-gratitude", title: "Parents", imageUrl: "/b.webp" },
  ];
  requests: Array<NewRequestRecord & { id: string }> = [];
  uploads: FakeUploadRow[] = [];
  private nextId = 1;

  async getSettings() {
    return this.settings;
  }
  async listCustomSizeOptions() {
    return this.sizes;
  }
  async findCustomSizeOption(variantId: string) {
    return this.sizes.find((size) => size.variantId === variantId) ?? null;
  }
  async findPublicDesignsBySlugs(slugs: readonly string[]) {
    const found: PublicDesignRef[] = [];
    for (const slug of slugs) {
      const design = this.designs.find((d) => d.slug === slug);
      if (design) found.push(design);
    }
    return found;
  }
  async listReferenceDesigns(limit: number) {
    return this.designs.slice(0, limit);
  }
  /** Makes every count fail, as when the database cannot be reached. */
  failCounts = false;
  /** Makes `completeUpload` fail after the image was stored. */
  failComplete = false;
  private counting() {
    if (this.failCounts) throw new Error("database unavailable");
  }
  async countRecentRequestsForEmail(email: string, since: Date) {
    this.counting();
    return this.requests.filter((r) => r.email === email && r.createdAt.getTime() >= since.getTime()).length;
  }
  async countRequestsSince(since: Date) {
    this.counting();
    return this.requests.filter((r) => r.createdAt.getTime() >= since.getTime()).length;
  }
  async countRequestsForClientSince(clientHash: string, since: Date) {
    this.counting();
    return this.requests.filter((r) => r.clientHash === clientHash && r.createdAt.getTime() >= since.getTime())
      .length;
  }
  async createRequest(record: NewRequestRecord): Promise<CreateRequestResult> {
    const taken = this.requests.some(
      (r) => r.requestNumber === record.requestNumber || r.linkTokenHash === record.linkTokenHash
    );
    if (taken) return { ok: false, reason: "duplicate" };
    const usedKeys = new Set(this.requests.flatMap((r) => r.files.map((file) => file.objectKey)));
    if (record.files.some((file) => usedKeys.has(file.objectKey))) {
      return { ok: false, reason: "file-reused" };
    }
    const id = `request-${this.nextId++}`;
    this.requests.push({ ...record, id });
    const keys = new Set(record.files.map((file) => file.objectKey));
    for (const upload of this.uploads) {
      if (keys.has(upload.objectKey) && upload.claimedAt === null) {
        upload.claimedAt = record.createdAt;
      }
    }
    return { ok: true, id };
  }
  async reserveUpload(upload: PendingUpload) {
    const id = `upload-${this.nextId++}`;
    this.uploads.push({
      ...upload,
      id,
      objectKey: `pending:${id}`,
      deleteTries: 0,
      claimedAt: null,
      deletedAt: null,
    });
    return id;
  }
  async uploadUsage(query: UploadUsageQuery): Promise<UploadUsage> {
    this.counting();
    const day = this.uploads.filter((u) => u.createdAt.getTime() >= query.daySince.getTime());
    const session = this.uploads.filter((u) => u.sessionId === query.sessionId);
    const sessions = new Set(
      this.uploads
        .filter(
          (u) =>
            query.clientHash !== null &&
            u.clientHash === query.clientHash &&
            u.createdAt.getTime() >= query.hourSince.getTime()
        )
        .map((u) => u.sessionId)
    );
    return {
      dayCount: day.length,
      dayBytes: day.reduce((sum, u) => sum + u.sizeBytes, 0),
      sessionCount: session.length,
      sessionPurposeCount: session.filter((u) => u.purpose === query.purpose).length,
      addressSessions: sessions.size,
    };
  }
  async completeUpload(id: string, stored: { objectKey: string; sizeBytes: number }) {
    if (this.failComplete) throw new Error("database unavailable");
    const row = this.uploads.find((u) => u.id === id && !u.claimedAt && !u.deletedAt);
    if (!row) return false;
    row.objectKey = stored.objectKey;
    row.sizeBytes = stored.sizeBytes;
    return true;
  }
  async discardUpload(id: string) {
    this.uploads = this.uploads.filter((u) => u.id !== id || u.claimedAt !== null);
  }
  async trackOrphan(objectKey: string) {
    this.uploads.push({
      id: `upload-${this.nextId++}`,
      sessionId: "orphan",
      purpose: "PHOTO",
      objectKey,
      sizeBytes: 0,
      clientHash: null,
      createdAt: new Date(0),
      deleteTries: 0,
      claimedAt: null,
      deletedAt: null,
    });
  }
  async uploadTotalsSince(since: Date) {
    const rows = this.uploads.filter((u) => u.createdAt.getTime() >= since.getTime());
    return { count: rows.length, bytes: rows.reduce((sum, u) => sum + u.sizeBytes, 0) };
  }
  async listUnclaimedUploads(before: Date, limit: number): Promise<UnclaimedUpload[]> {
    return this.uploads
      .filter((u) => !u.claimedAt && !u.deletedAt && u.createdAt.getTime() < before.getTime())
      .sort((a, b) => a.deleteTries - b.deleteTries || a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, limit)
      .map((u) => ({ id: u.id, objectKey: u.objectKey, createdAt: u.createdAt }));
  }
  async countUnclaimedUploads(before: Date) {
    return this.uploads.filter((u) => !u.claimedAt && !u.deletedAt && u.createdAt.getTime() < before.getTime())
      .length;
  }
  async noteUploadDeleteFailed(ids: readonly string[]) {
    for (const upload of this.uploads) if (ids.includes(upload.id)) upload.deleteTries += 1;
  }
  async markUploadsDeleted(ids: readonly string[], at: Date) {
    let count = 0;
    for (const upload of this.uploads) {
      if (ids.includes(upload.id) && !upload.deletedAt) {
        upload.deletedAt = at;
        count += 1;
      }
    }
    return count;
  }
}

export class FakeImageStorage implements PrivateImageStorage {
  configured = true;
  failWith: "unavailable" | "invalid" | null = null;
  stored: Array<{ objectKey: string; purpose: string; bytes: number }> = [];
  isConfigured() {
    return this.configured;
  }
  async storeImage(bytes: Uint8Array, purpose: "PHOTO" | "REFERENCE") {
    if (this.failWith) {
      return { ok: false as const, reason: this.failWith, message: "refused" };
    }
    const objectKey = `private://${purpose.toLowerCase()}/${this.stored.length + 1}.webp`;
    this.stored.push({ objectKey, purpose, bytes: bytes.length });
    return {
      ok: true as const,
      image: {
        objectKey,
        mimeType: "image/webp" as const,
        sha256: "a".repeat(64),
        width: 1200,
        height: 900,
        sizeBytes: bytes.length,
      },
    };
  }
}

export class FakeNotifier implements CustomOrderNotifier {
  sent: RequestReceivedNotice[] = [];
  emailed = false;
  async requestReceived(notice: RequestReceivedNotice) {
    this.sent.push(notice);
    return { emailedCustomer: this.emailed };
  }
}

/** A complete, valid form as `readCustomRequestFormData` would produce it. */
export function validForm(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    division: "personal",
    occasion: "parents-family",
    sizeChoice: "11111111-1111-4111-8111-111111111111",
    otherWidth: "",
    otherHeight: "",
    otherUnit: "in",
    sides: "single",
    names: "",
    eventDate: "",
    verseChoice: "none",
    verseId: "",
    verseText: "",
    language: "en",
    notes: "",
    customerName: "Lan Nguyen",
    email: "lan@example.com",
    phone: "",
    uploadSession: "",
    photoTickets: [],
    referenceTickets: [],
    referenceDesigns: [],
    consentRights: "on",
    consentPhoto: "on",
    consentTerms: "on",
    ...overrides,
  };
}

const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01];

/** Bytes that start like a JPEG, padded to `length`. */
export function jpegBytes(length = 2048): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set(JPEG_HEAD.slice(0, Math.min(JPEG_HEAD.length, length)));
  return bytes;
}
