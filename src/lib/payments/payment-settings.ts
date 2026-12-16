/**
 * The online payments switch in the database (migration 0018). No I/O of its own: the
 * database client is passed in, so the rules can be tested with a stand-in.
 *
 * One row per environment (production, preview, development): a save made on one never
 * changes another, even when they share a database. Every change is appended to a history.
 *
 * Fail closed: without the table, without a row, with a client generated before the
 * migration, or when a read fails for any reason, the position is Off.
 */
import {
  PAYMENTS_MODES,
  paymentsModeOrOff,
  type PaymentsEnvironment,
  type PaymentsMode,
  type WebhookSkipReason,
} from "./online-payments";

type Row = Record<string, unknown>;
interface Delegate {
  create?(args: Row): Promise<unknown>;
  findUnique?(args: Row): Promise<Row | null>;
  findMany?(args: Row): Promise<Row[]>;
  upsert?(args: Row): Promise<unknown>;
}
export interface PaymentsDb {
  paymentSettings?: Delegate;
  paymentSettingsChange?: Delegate;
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

export interface SwitchChange {
  fromMode: string;
  toMode: string;
  adminId: string;
  createdAt: Date;
}

export interface PaymentSettingsStore {
  loadMode(environment: PaymentsEnvironment): Promise<PaymentsModeRead>;
  /** Saves the position of one environment and appends the change to its history. */
  saveMode(environment: PaymentsEnvironment, mode: unknown, adminId: string): Promise<boolean>;
  recentChanges(environment: PaymentsEnvironment, limit: number): Promise<SwitchChange[]>;
  recordSkippedWebhook(
    environment: PaymentsEnvironment,
    event: { id: string; type: string; livemode: boolean },
    reason: WebhookSkipReason
  ): Promise<void>;
  recentSkippedWebhooks(environment: PaymentsEnvironment, limit: number): Promise<SkippedWebhook[]>;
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

const asDate = (value: unknown): Date => (value instanceof Date ? value : new Date(String(value)));
const capped = (limit: number): number => Math.max(1, Math.min(50, Math.trunc(limit)));

export function paymentSettingsStore(getDb: () => PaymentsDb, log: (line: string) => void): PaymentSettingsStore {
  const note = (what: string, error: unknown) => log(`[Payments] ${what} failed: ${errorCode(error)}`);

  async function loadMode(environment: PaymentsEnvironment): Promise<PaymentsModeRead> {
    try {
      const table = getDb().paymentSettings;
      if (!table?.findUnique) return { mode: "OFF", stored: false, problem: "not-migrated" };
      const row = await table.findUnique({ where: { environment }, select: { mode: true } });
      // No row yet for this environment: Off, and it can be saved.
      return { mode: paymentsModeOrOff(row?.mode), stored: true };
    } catch (error) {
      if (tableMissing(error)) return { mode: "OFF", stored: false, problem: "not-migrated" };
      note("reading the online payments switch", error);
      return { mode: "OFF", stored: false, problem: "read-failed" };
    }
  }

  return {
    loadMode,

    async saveMode(environment, mode, adminId): Promise<boolean> {
      if (!(PAYMENTS_MODES as readonly unknown[]).includes(mode)) return false;
      const before = await loadMode(environment);
      if (!before.stored) return false;
      const data = { mode: mode as string, updatedBy: adminId };
      try {
        const table = getDb().paymentSettings;
        if (!table?.upsert) return false;
        await table.upsert({ where: { environment }, create: { environment, ...data }, update: data, select: { environment: true } });
      } catch (error) {
        note("saving the online payments switch", error);
        return false;
      }
      // Said once in the server log, and kept: who, where, from what to what. No secret.
      log(`[Payments] Online payments switched ${before.mode} -> ${String(mode)} in ${environment} by admin ${adminId}`);
      try {
        await getDb().paymentSettingsChange?.create?.({
          data: { environment, fromMode: before.mode, toMode: mode as string, adminId },
          select: { id: true },
        });
      } catch (error) {
        note("writing the change of the switch to its history", error);
      }
      return true;
    },

    async recentChanges(environment, limit): Promise<SwitchChange[]> {
      try {
        const rows = await getDb().paymentSettingsChange?.findMany?.({
          where: { environment },
          orderBy: { createdAt: "desc" },
          take: capped(limit),
          select: { fromMode: true, toMode: true, adminId: true, createdAt: true },
        });
        return (rows ?? []).map((row) => ({
          fromMode: String(row.fromMode),
          toMode: String(row.toMode),
          adminId: String(row.adminId),
          createdAt: asDate(row.createdAt),
        }));
      } catch (error) {
        if (!tableMissing(error)) note("reading the history of the switch", error);
        return [];
      }
    },

    /** Never throws: Stripe is answered the same whether or not this could be written down. */
    async recordSkippedWebhook(environment, event, reason): Promise<void> {
      try {
        await getDb().paymentWebhookSkip?.create?.({
          data: {
            environment,
            eventId: String(event.id).slice(0, 255),
            eventType: String(event.type).slice(0, 100),
            livemode: event.livemode === true,
            reason,
          },
          select: { id: true },
        });
      } catch (error) {
        // P2002: Stripe sent the same message again; it is already written down.
        const code = (error as { code?: unknown } | null)?.code;
        if (code !== "P2002" && !tableMissing(error)) note("writing down a skipped payment message", error);
      }
    },

    async recentSkippedWebhooks(environment, limit): Promise<SkippedWebhook[]> {
      try {
        const rows = await getDb().paymentWebhookSkip?.findMany?.({
          where: { environment },
          orderBy: { createdAt: "desc" },
          take: capped(limit),
          select: { eventId: true, eventType: true, livemode: true, reason: true, createdAt: true },
        });
        return (rows ?? []).map((row) => ({
          eventId: String(row.eventId),
          eventType: String(row.eventType),
          livemode: row.livemode === true,
          reason: String(row.reason),
          createdAt: asDate(row.createdAt),
        }));
      } catch (error) {
        if (!tableMissing(error)) note("reading skipped payment messages", error);
        return [];
      }
    },
  };
}
