/**
 * Design help in the database (migration 0013): the daily limit, the count of runs, and the
 * background concepts kept with a custom request. No I/O of its own: the database client is
 * passed in, so the rules can be tested with a stand-in.
 *
 * Three tables of their own; no existing table gains a column. On a database where the
 * migration has not run (or with a client generated before it) every read answers "nothing"
 * and generation is refused with one sentence; no other page is affected. Nothing here runs
 * inside another write's transaction.
 */
import { dailyRunsOrDefault, isValidDailyRuns } from "./limits";
import {
  DEFAULT_GOOGLE_IMAGE_SIZE,
  DEFAULT_PROVIDER_SETTING,
  GOOGLE_IMAGE_SIZES,
  PROVIDER_SETTINGS,
  googleImageSizeOrDefault,
  providerSettingOrDefault,
  type GoogleImageSize,
  type ProviderSetting,
} from "./providers";

export interface ImageSettings {
  provider: ProviderSetting;
  imageSize: GoogleImageSize;
}

/** What one counted run used, for reckoning cost afterwards. Never a prompt or an image. */
export interface RunDetail {
  provider: string;
  model: string;
  imageSize: string | null;
  callsAccepted: number;
  callsTimedOut: number;
  imagesMade: number;
}

type Row = Record<string, unknown>;
interface Delegate {
  count?(args: Row): Promise<number>;
  create?(args: Row): Promise<Row>;
  delete?(args: Row): Promise<unknown>;
  findUnique?(args: Row): Promise<Row | null>;
  findFirst?(args: Row): Promise<Row | null>;
  findMany?(args: Row): Promise<Row[]>;
  update?(args: Row): Promise<unknown>;
  upsert?(args: Row): Promise<unknown>;
}
export interface DesignHelpDb {
  designHelpSettings?: Delegate;
  /** Migration 0014: the image service and size, and what each run used. */
  designHelpImageSettings?: Delegate;
  designHelpRunDetail?: Delegate;
  designHelpRun?: Delegate;
  designRequestConcept?: Delegate;
}

export interface StoredConcept {
  id: string;
  width: number;
  height: number;
  createdAt: Date;
}

export interface ConceptFile {
  id: string;
  requestId: string;
  objectKey: string;
  mimeType: string;
}

export interface ClosedConcept extends ConceptFile {
  status: string;
  closedAt: Date | null;
}

export type ReserveResult =
  | { ok: true; runId: string; usedToday: number }
  | { ok: false; reason: "limit" | "unavailable" };

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[A-Z0-9]{1,10}$/.test(code) ? code : error instanceof Error ? error.name : "UnknownError";
}

export function designHelpAccess(getDb: () => DesignHelpDb, log: (line: string) => void) {
  const note = (what: string, error: unknown) => log(`[DesignHelp] ${what} failed: ${errorCode(error)}`);

  return {
    /** The daily limit; the default when none is stored or the table cannot be read. */
    async loadDailyRuns(): Promise<number> {
      try {
        const row = await getDb().designHelpSettings?.findUnique?.({ where: { id: 1 }, select: { dailyRuns: true } });
        return dailyRunsOrDefault(row?.dailyRuns);
      } catch (error) {
        note("reading the daily limit", error);
        return dailyRunsOrDefault(undefined);
      }
    },

    async saveDailyRuns(value: number): Promise<boolean> {
      if (!isValidDailyRuns(value)) return false;
      try {
        const table = getDb().designHelpSettings;
        if (!table?.upsert) return false;
        await table.upsert({ where: { id: 1 }, create: { id: 1, dailyRuns: value }, update: { dailyRuns: value } });
        return true;
      } catch (error) {
        note("saving the daily limit", error);
        return false;
      }
    },

    /**
     * The image service and size (migration 0014). "Automatic" and 2K when nothing is stored,
     * or when the table is not there yet: generation works the same without that migration.
     */
    async loadImageSettings(): Promise<ImageSettings> {
      try {
        const row = await getDb().designHelpImageSettings?.findUnique?.({ where: { id: 1 }, select: { provider: true, imageSize: true } });
        return { provider: providerSettingOrDefault(row?.provider), imageSize: googleImageSizeOrDefault(row?.imageSize) };
      } catch (error) {
        note("reading the image service setting", error);
        return { provider: DEFAULT_PROVIDER_SETTING, imageSize: DEFAULT_GOOGLE_IMAGE_SIZE };
      }
    },

    async saveImageSettings(value: { provider: unknown; imageSize: unknown }): Promise<boolean> {
      if (!(PROVIDER_SETTINGS as readonly unknown[]).includes(value.provider)) return false;
      if (!(GOOGLE_IMAGE_SIZES as readonly unknown[]).includes(value.imageSize)) return false;
      const data = { provider: value.provider as string, imageSize: value.imageSize as string };
      try {
        const table = getDb().designHelpImageSettings;
        if (!table?.upsert) return false;
        await table.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data, select: { id: true } });
        return true;
      } catch (error) {
        note("saving the image service setting", error);
        return false;
      }
    },

    /** Writes down what a counted run used. Never throws; without migration 0014 it is skipped. */
    async recordRun(runId: string, detail: RunDetail): Promise<void> {
      try {
        await getDb().designHelpRunDetail?.create?.({ data: { runId, ...detail }, select: { runId: true } });
      } catch (error) {
        note("writing down what a run used", error);
      }
    },

    /** Runs counted for `day`, or null when they cannot be counted. */
    async usedOn(day: string): Promise<number | null> {
      try {
        const table = getDb().designHelpRun;
        if (!table?.count) return null;
        return await table.count({ where: { day } });
      } catch (error) {
        note("counting today's runs", error);
        return null;
      }
    },

    /**
     * Takes one of the day's runs before the image service is called. The run is written
     * first and counted after, so two presses at once cannot both slip under the limit: the
     * one that finds itself over gives its place back.
     */
    async reserveRun(input: { adminId: string; day: string; requestId: string | null; cap: number }): Promise<ReserveResult> {
      try {
        const table = getDb().designHelpRun;
        if (!table?.count || !table.create || !table.delete) return { ok: false, reason: "unavailable" };
        if ((await table.count({ where: { day: input.day } })) >= input.cap) return { ok: false, reason: "limit" };
        const row = await table.create({
          data: { adminId: input.adminId, day: input.day, requestId: input.requestId },
          select: { id: true },
        });
        const runId = String(row.id);
        const used = await table.count({ where: { day: input.day } });
        if (used > input.cap) {
          await table.delete({ where: { id: runId } });
          return { ok: false, reason: "limit" };
        }
        return { ok: true, runId, usedToday: used };
      } catch (error) {
        note("reserving a run", error);
        return { ok: false, reason: "unavailable" };
      }
    },

    /** Gives a run back when nothing was made. Never throws. */
    async cancelRun(runId: string): Promise<void> {
      try {
        await getDb().designHelpRun?.delete?.({ where: { id: runId } });
      } catch (error) {
        note("giving a run back", error);
      }
    },

    async saveConcept(input: {
      requestId: string;
      runId: string;
      objectKey: string;
      mimeType: string;
      width: number;
      height: number;
      sizeBytes: number;
    }): Promise<string | null> {
      try {
        const row = await getDb().designRequestConcept?.create?.({ data: input, select: { id: true } });
        return row ? String(row.id) : null;
      } catch (error) {
        note("saving a concept", error);
        return null;
      }
    },

    /** The concepts of a request that can still be shown, newest first. */
    async listConcepts(requestId: string): Promise<StoredConcept[]> {
      try {
        const rows =
          (await getDb().designRequestConcept?.findMany?.({
            where: { requestId, discardedAt: null, deletedAt: null },
            orderBy: { createdAt: "desc" },
            take: 60,
            select: { id: true, width: true, height: true, createdAt: true },
          })) ?? [];
        return rows.map((row) => ({
          id: String(row.id),
          width: Number(row.width),
          height: Number(row.height),
          createdAt: row.createdAt as Date,
        }));
      } catch (error) {
        note("listing concepts", error);
        return [];
      }
    },

    /** One concept of that request that can still be shown; null for anything else. */
    async findConcept(requestId: string, conceptId: string): Promise<ConceptFile | null> {
      try {
        const row = await getDb().designRequestConcept?.findFirst?.({
          where: { id: conceptId, requestId, discardedAt: null, deletedAt: null },
          select: { id: true, requestId: true, objectKey: true, mimeType: true },
        });
        return row
          ? { id: String(row.id), requestId: String(row.requestId), objectKey: String(row.objectKey), mimeType: String(row.mimeType) }
          : null;
      } catch (error) {
        note("reading a concept", error);
        return null;
      }
    },

    /** Marks a concept discarded; `fileGone` also records that its stored file was removed. */
    async markDiscarded(conceptId: string, now: Date, fileGone: boolean): Promise<boolean> {
      try {
        const table = getDb().designRequestConcept;
        if (!table?.update) return false;
        await table.update({ where: { id: conceptId }, data: { discardedAt: now, ...(fileGone ? { deletedAt: now } : {}) } });
        return true;
      } catch (error) {
        note("discarding a concept", error);
        return false;
      }
    },

    async markDeleted(conceptId: string, now: Date): Promise<void> {
      try {
        await getDb().designRequestConcept?.update?.({ where: { id: conceptId }, data: { deletedAt: now } });
      } catch (error) {
        note("marking a concept deleted", error);
      }
    },

    /** Every concept of a request whose stored file still exists (discarded ones included). */
    async listFilesOf(requestId: string): Promise<ConceptFile[]> {
      try {
        const rows =
          (await getDb().designRequestConcept?.findMany?.({
            where: { requestId, deletedAt: null },
            take: 200,
            select: { id: true, requestId: true, objectKey: true, mimeType: true },
          })) ?? [];
        return rows.map((row) => ({
          id: String(row.id),
          requestId: String(row.requestId),
          objectKey: String(row.objectKey),
          mimeType: String(row.mimeType),
        }));
      } catch (error) {
        note("listing concept files", error);
        return [];
      }
    },

    /**
     * Stored concept files whose request is past its retention date, oldest first. The status
     * and date rule is in the query itself (closed without an order before one date, or
     * delivered before another), so a block of files that are not yet due can never hide the
     * ones that are. `skip` steps past files that would not delete.
     */
    async listDueFiles(
      cutoffs: { withoutOrderBefore: Date; deliveredBefore: Date },
      skip: number,
      take: number
    ): Promise<ClosedConcept[]> {
      try {
        const rows =
          (await getDb().designRequestConcept?.findMany?.({
            where: {
              deletedAt: null,
              OR: [
                { request: { status: { in: ["CANCELLED", "DECLINED", "EXPIRED"] }, closedAt: { lt: cutoffs.withoutOrderBefore } } },
                { request: { status: "DELIVERED", closedAt: { lt: cutoffs.deliveredBefore } } },
              ],
            },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            skip,
            take,
            select: {
              id: true,
              requestId: true,
              objectKey: true,
              mimeType: true,
              request: { select: { status: true, closedAt: true } },
            },
          })) ?? [];
        return rows.map((row) => {
          const request = (row.request ?? {}) as { status?: unknown; closedAt?: unknown };
          return {
            id: String(row.id),
            requestId: String(row.requestId),
            objectKey: String(row.objectKey),
            mimeType: String(row.mimeType),
            status: String(request.status ?? ""),
            closedAt: request.closedAt instanceof Date ? request.closedAt : null,
          };
        });
      } catch (error) {
        note("listing concepts of closed requests", error);
        return [];
      }
    },
  };
}

export type DesignHelpAccess = ReturnType<typeof designHelpAccess>;
