/**
 * "Accept artist applications": the admin's switch for the public form at /artists/apply
 * (migration 0024; review of stage A1, L4). No I/O of its own: the database client is passed
 * in, so the rules can be tested with a stand-in. The same shape as the online payments
 * switch (src/lib/payments/payment-settings.ts).
 *
 * One row per environment (production, preview, development): a save made on one never
 * changes another, even when they share a database. Every change is appended to a history.
 *
 * The default is OPEN: without the table, without a row, or with a client generated before
 * the migration, applications are open exactly as they were before the switch existed. When
 * the switch IS there and cannot be read for any other reason, the answer is CLOSED for that
 * request: a switch the administrator turned off must not open itself during a moment of
 * database trouble.
 */
import type { PaymentsEnvironment } from "../payments/online-payments";

type Row = Record<string, unknown>;
interface Delegate {
  create?(args: Row): Promise<unknown>;
  findUnique?(args: Row): Promise<Row | null>;
  findMany?(args: Row): Promise<Row[]>;
  upsert?(args: Row): Promise<unknown>;
}
export interface ApplicationSwitchDb {
  artistApplicationSettings?: Delegate;
  artistApplicationSettingsChange?: Delegate;
}

export interface ApplicationSwitchRead {
  open: boolean;
  /** False when the position could not be read from a table. */
  stored: boolean;
  /** Why it is not stored: the migration has not run (open), or the read failed (closed). */
  problem?: "not-migrated" | "read-failed";
}

export interface ApplicationSwitchChange {
  fromOpen: boolean;
  toOpen: boolean;
  adminId: string;
  createdAt: Date;
}

export interface ApplicationSwitchStore {
  load(environment: PaymentsEnvironment): Promise<ApplicationSwitchRead>;
  /** Saves the position of one environment and appends the change to its history. */
  save(environment: PaymentsEnvironment, open: boolean, adminId: string): Promise<boolean>;
  recentChanges(environment: PaymentsEnvironment, limit: number): Promise<ApplicationSwitchChange[]>;
}

export const APPLICATION_SWITCH_MIGRATION_TEXT =
  "The switch could not be saved. Database migration 0024 (artist application switch) may not be applied yet. Until it is, applications are open.";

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

export function applicationSwitchStore(getDb: () => ApplicationSwitchDb, log: (line: string) => void): ApplicationSwitchStore {
  const note = (what: string, error: unknown) => log(`[ArtistApplications] ${what} failed: ${errorCode(error)}`);

  async function load(environment: PaymentsEnvironment): Promise<ApplicationSwitchRead> {
    try {
      const table = getDb().artistApplicationSettings;
      if (!table?.findUnique) return { open: true, stored: false, problem: "not-migrated" };
      const row = await table.findUnique({ where: { environment }, select: { open: true } });
      // No row yet for this environment: open, and it can be saved. Only a stored `false` closes.
      return { open: row?.open !== false, stored: true };
    } catch (error) {
      if (tableMissing(error)) return { open: true, stored: false, problem: "not-migrated" };
      note("reading the applications switch", error);
      return { open: false, stored: false, problem: "read-failed" };
    }
  }

  return {
    load,

    async save(environment, open, adminId): Promise<boolean> {
      if (typeof open !== "boolean") return false;
      const before = await load(environment);
      if (!before.stored) return false;
      const data = { open, updatedBy: adminId };
      try {
        const table = getDb().artistApplicationSettings;
        if (!table?.upsert) return false;
        await table.upsert({ where: { environment }, create: { environment, ...data }, update: data, select: { environment: true } });
      } catch (error) {
        note("saving the applications switch", error);
        return false;
      }
      log(`[ArtistApplications] Applications switched ${before.open ? "on" : "off"} -> ${open ? "on" : "off"} in ${environment} by admin ${adminId}`);
      try {
        await getDb().artistApplicationSettingsChange?.create?.({
          data: { environment, fromOpen: before.open, toOpen: open, adminId },
          select: { id: true },
        });
      } catch (error) {
        note("writing the change of the applications switch to its history", error);
      }
      return true;
    },

    async recentChanges(environment, limit): Promise<ApplicationSwitchChange[]> {
      try {
        const rows = await getDb().artistApplicationSettingsChange?.findMany?.({
          where: { environment },
          orderBy: { createdAt: "desc" },
          take: Math.max(1, Math.min(50, Math.trunc(limit))),
          select: { fromOpen: true, toOpen: true, adminId: true, createdAt: true },
        });
        return (rows ?? []).map((row) => ({
          fromOpen: row.fromOpen === true,
          toOpen: row.toOpen === true,
          adminId: String(row.adminId),
          createdAt: asDate(row.createdAt),
        }));
      } catch (error) {
        if (!tableMissing(error)) note("reading the history of the applications switch", error);
        return [];
      }
    },
  };
}
