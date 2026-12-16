/**
 * The online payments switch in the database (migration 0018). No I/O of its own: the
 * database client is passed in, so the rules can be tested with a stand-in.
 *
 * Fail closed: without the table, without a row, with a client generated before the
 * migration, or when a read fails for any reason, the position is Off.
 */
import { PAYMENTS_MODES, paymentsModeOrOff, type PaymentsMode, type WebhookSkipReason } from "./online-payments";

type Row = Record<string, unknown>;
interface Delegate {
  create?(args: Row): Promise<unknown>;
  findUnique?(args: Row): Promise<Row | null>;
  findMany?(args: Row): Promise<Row[]>;
  upsert?(args: Row): Promise<unknown>;
}
export interface PaymentsDb {
  paymentSettings?: Delegate;
  paymentWebhookSkip?: Delegate;
}

/** `stored` is false when the position could not be read from a table (so it reads as Off). */
export interface PaymentsModeRead {
  mode: PaymentsMode;
  stored: boolean;
  /** Why it is not stored: the migration has not run, or the read failed. */
  problem?: "not-migrated" | "read-failed";
}

export interface SkippedWebhook {
  eventId: string;
  eventType: string;
  livemode: boolean;
  reason: string;
  createdAt: Date;
}

export interface PaymentSettingsStore {
  loadMode(): Promise<PaymentsModeRead>;
  saveMode(mode: unknown, adminId: string): Promise<boolean>;
  recordSkippedWebhook(event: { id: string; type: string; livemode: boolean }, reason: WebhookSkipReason): Promise<void>;
  recentSkippedWebhooks(limit: number): Promise<SkippedWebhook[]>;
}

/** Prisma's codes for "that table or column is not in the database". */
function tableMissing(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "P2021" || code === "P2022";
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[A-Z0-9]{1,10}$/.test(code) ? code : error instanceof Error ? error.name : "UnknownError";
}

export function paymentSettingsStore(getDb: () => PaymentsDb, log: (line: string) => void): PaymentSettingsStore {
  const note = (what: string, error: unknown) => log(`[Payments] ${what} failed: ${errorCode(error)}`);

  return {
    async loadMode(): Promise<PaymentsModeRead> {
      try {
        const table = getDb().paymentSettings;
        if (!table?.findUnique) return { mode: "OFF", stored: false, problem: "not-migrated" };
        const row = await table.findUnique({ where: { id: 1 }, select: { mode: true } });
        // No row yet is the migration's own default: Off, and it can be saved.
        return { mode: paymentsModeOrOff(row?.mode), stored: true };
      } catch (error) {
        if (tableMissing(error)) return { mode: "OFF", stored: false, problem: "not-migrated" };
        note("reading the online payments switch", error);
        return { mode: "OFF", stored: false, problem: "read-failed" };
      }
    },

    async saveMode(mode: unknown, adminId: string): Promise<boolean> {
      if (!(PAYMENTS_MODES as readonly unknown[]).includes(mode)) return false;
      const data = { mode: mode as string, updatedBy: adminId };
      try {
        const table = getDb().paymentSettings;
        if (!table?.upsert) return false;
        await table.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data, select: { id: true } });
        return true;
      } catch (error) {
        note("saving the online payments switch", error);
        return false;
      }
    },

    /** Never throws: Stripe is answered the same whether or not this could be written down. */
    async recordSkippedWebhook(event, reason): Promise<void> {
      const eventId = String(event.id).slice(0, 255);
      const data = { eventId, eventType: String(event.type).slice(0, 100), livemode: event.livemode === true, reason };
      try {
        // Stripe sends a message again until it is acknowledged: one row per message.
        await getDb().paymentWebhookSkip?.upsert?.({ where: { eventId }, create: data, update: {}, select: { id: true } });
      } catch (error) {
        if (!tableMissing(error)) note("writing down a skipped payment message", error);
      }
    },

    async recentSkippedWebhooks(limit: number): Promise<SkippedWebhook[]> {
      try {
        const rows = await getDb().paymentWebhookSkip?.findMany?.({
          orderBy: { createdAt: "desc" },
          take: Math.max(1, Math.min(50, Math.trunc(limit))),
          select: { eventId: true, eventType: true, livemode: true, reason: true, createdAt: true },
        });
        return (rows ?? []).map((row) => ({
          eventId: String(row.eventId),
          eventType: String(row.eventType),
          livemode: row.livemode === true,
          reason: String(row.reason),
          createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(String(row.createdAt)),
        }));
      } catch (error) {
        if (!tableMissing(error)) note("reading skipped payment messages", error);
        return [];
      }
    },
  };
}
