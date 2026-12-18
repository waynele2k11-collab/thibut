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
import { dailyAiUpscalesOrDefault, isValidDailyAiUpscales, type StartUpscale, type UpscaleMode, type UpscaleSource, type UpscaleSourceKind } from "./upscale";
import {
  DEFAULT_GOOGLE_IMAGE_SIZE,
  DEFAULT_PROVIDER_SETTING,
  GOOGLE_OFFERED_SIZES,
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

/**
 * The stored settings, or "could not be read". Only a missing table (migration 0014 not
 * applied) or a missing row reads as the defaults; any other failure is not a setting.
 */
export type ImageSettingsRead = { ok: true; settings: ImageSettings } | { ok: false };

/** A generated image that belongs to no request: kept for a day at most, for one admin. */
export interface TempImageFile {
  id: string;
  adminId: string;
  objectKey: string;
  mimeType: string;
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
  updateMany?(args: Row): Promise<{ count: number }>;
  deleteMany?(args: Row): Promise<{ count: number }>;
  upsert?(args: Row): Promise<unknown>;
}
export interface DesignHelpDb {
  designHelpSettings?: Delegate;
  /** Migration 0014: the image service and size, and what each run used. */
  designHelpImageSettings?: Delegate;
  designHelpRunDetail?: Delegate;
  /** Migration 0015: generated images of runs that belong to no Custom request. */
  designHelpTempImage?: Delegate;
  designHelpRun?: Delegate;
  designRequestConcept?: Delegate;
  /** Migration 0016: the daily limit on AI upscales, and each upscale that was made. */
  designHelpUpscaleSettings?: Delegate;
  designHelpUpscale?: Delegate;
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

/** Prisma's codes for "that table or column is not in the database". */
function tableMissing(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "P2021" || code === "P2022";
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[A-Z0-9]{1,10}$/.test(code) ? code : error instanceof Error ? error.name : "UnknownError";
}

function sourceOf(row: Row): Omit<UpscaleSource, "kind" | "requestId"> {
  return {
    id: String(row.id),
    runId: String(row.runId),
    objectKey: String(row.objectKey),
    mimeType: String(row.mimeType),
    width: Number(row.width),
    height: Number(row.height),
    sizeBytes: Number(row.sizeBytes),
  };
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
     * The image service and size (migration 0014). "Automatic" and 2K when no row is stored,
     * or when the table is not there yet (generation works the same without that migration).
     * Any other failure answers "could not be read": a chosen service must never turn into
     * Automatic because one read failed.
     */
    async loadImageSettings(): Promise<ImageSettingsRead> {
      const defaults: ImageSettings = { provider: DEFAULT_PROVIDER_SETTING, imageSize: DEFAULT_GOOGLE_IMAGE_SIZE };
      try {
        const table = getDb().designHelpImageSettings;
        // A database client generated before the table existed.
        if (!table?.findUnique) return { ok: true, settings: defaults };
        const row = await table.findUnique({ where: { id: 1 }, select: { provider: true, imageSize: true } });
        return { ok: true, settings: { provider: providerSettingOrDefault(row?.provider), imageSize: googleImageSizeOrDefault(row?.imageSize) } };
      } catch (error) {
        if (tableMissing(error)) return { ok: true, settings: defaults };
        note("reading the image service setting", error);
        return { ok: false };
      }
    },

    async saveImageSettings(value: { provider: unknown; imageSize: unknown }): Promise<boolean> {
      if (!(PROVIDER_SETTINGS as readonly unknown[]).includes(value.provider)) return false;
      if (!(GOOGLE_OFFERED_SIZES as readonly unknown[]).includes(value.imageSize)) return false;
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

    /**
     * How many entries of the usage log name this model since `since` (the "Translate to
     * Vietnamese" button counts its presses of the last 24 hours with it). Null when the log
     * cannot be read (migration 0014 is not applied, or the read failed): the caller then
     * sends nothing, so a failed read never becomes "no presses yet".
     */
    async countRunDetailsSince(model: string, since: Date): Promise<number | null> {
      try {
        const table = getDb().designHelpRunDetail;
        if (!table?.count) return null;
        return await table.count({ where: { model, createdAt: { gte: since } } });
      } catch (error) {
        if (!tableMissing(error)) note("counting the usage log", error);
        return null;
      }
    },

    /** True when images that belong to no request can be kept (migration 0015 is applied). */
    async tempImagesAvailable(): Promise<boolean> {
      try {
        const table = getDb().designHelpTempImage;
        if (!table?.findFirst || !table.create) return false;
        await table.findFirst({ where: { id: "00000000-0000-0000-0000-000000000000" }, select: { id: true } });
        return true;
      } catch (error) {
        if (!tableMissing(error)) note("looking for the temporary image table", error);
        return false;
      }
    },

    async saveTempImage(input: {
      adminId: string;
      runId: string;
      objectKey: string;
      mimeType: string;
      width: number;
      height: number;
      sizeBytes: number;
    }): Promise<string | null> {
      try {
        const row = await getDb().designHelpTempImage?.create?.({ data: input, select: { id: true } });
        return row ? String(row.id) : null;
      } catch (error) {
        note("saving a temporary image", error);
        return null;
      }
    },

    /** One temporary image, for the admin who made it only; null for anyone or anything else. */
    async findTempImage(adminId: string, imageId: string): Promise<TempImageFile | null> {
      try {
        const row = await getDb().designHelpTempImage?.findFirst?.({
          where: { id: imageId, adminId, deletedAt: null },
          select: { id: true, adminId: true, objectKey: true, mimeType: true },
        });
        return row ? { id: String(row.id), adminId: String(row.adminId), objectKey: String(row.objectKey), mimeType: String(row.mimeType) } : null;
      } catch (error) {
        note("reading a temporary image", error);
        return null;
      }
    },

    async markTempDeleted(imageId: string, now: Date): Promise<boolean> {
      try {
        const table = getDb().designHelpTempImage;
        if (!table?.update) return false;
        await table.update({ where: { id: imageId }, data: { deletedAt: now }, select: { id: true } });
        return true;
      } catch (error) {
        note("marking a temporary image deleted", error);
        return false;
      }
    },

    /** That admin's temporary images from earlier runs whose files still exist. */
    async listEarlierTempImages(adminId: string, exceptRunId: string): Promise<TempImageFile[]> {
      return this.listTempImages({ adminId, runId: { not: exceptRunId }, deletedAt: null }, 0, 60, "listing earlier temporary images");
    },

    /** Temporary images made before `before` whose files still exist, oldest first. */
    async listOldTempImages(before: Date, skip: number, take: number): Promise<TempImageFile[]> {
      return this.listTempImages({ createdAt: { lt: before }, deletedAt: null }, skip, take, "listing old temporary images");
    },

    async listTempImages(where: Row, skip: number, take: number, what: string): Promise<TempImageFile[]> {
      try {
        const rows =
          (await getDb().designHelpTempImage?.findMany?.({
            where,
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            skip,
            take,
            select: { id: true, adminId: true, objectKey: true, mimeType: true },
          })) ?? [];
        return rows.map((row) => ({ id: String(row.id), adminId: String(row.adminId), objectKey: String(row.objectKey), mimeType: String(row.mimeType) }));
      } catch (error) {
        if (!tableMissing(error)) note(what, error);
        return [];
      }
    },

    // ── Upscale (migration 0016) ─────────────────────────────────────────────

    /** True when upscales can be written down (migration 0016 is applied). */
    async upscaleAvailable(): Promise<boolean> {
      try {
        const table = getDb().designHelpUpscale;
        if (!table?.count || !table.create || !table.delete) return false;
        await table.count({ where: { day: "0000-00-00" } });
        return true;
      } catch (error) {
        if (!tableMissing(error)) note("looking for the upscale table", error);
        return false;
      }
    },

    /**
     * The daily limit on AI upscales. The default when none was ever saved or the table is not
     * there yet (then no upscale is possible anyway); a stored 0 is 0, which means off. Null
     * when it could not be read for any other reason: the caller then makes no AI upscale,
     * so a failed read can never raise a limit the admin lowered.
     */
    async loadDailyAiUpscales(): Promise<number | null> {
      try {
        const row = await getDb().designHelpUpscaleSettings?.findUnique?.({ where: { id: 1 }, select: { dailyAiUpscales: true } });
        if (!row) return dailyAiUpscalesOrDefault(undefined);
        return isValidDailyAiUpscales(row.dailyAiUpscales) ? row.dailyAiUpscales : null;
      } catch (error) {
        if (tableMissing(error)) return dailyAiUpscalesOrDefault(undefined);
        note("reading the AI upscale limit", error);
        return null;
      }
    },

    async saveDailyAiUpscales(value: number): Promise<boolean> {
      if (!isValidDailyAiUpscales(value)) return false;
      try {
        const table = getDb().designHelpUpscaleSettings;
        if (!table?.upsert) return false;
        await table.upsert({ where: { id: 1 }, create: { id: 1, dailyAiUpscales: value }, update: { dailyAiUpscales: value }, select: { id: true } });
        return true;
      } catch (error) {
        note("saving the AI upscale limit", error);
        return false;
      }
    },

    /** AI upscales counted for `day`, or null when they cannot be counted. */
    async aiUpscalesUsedOn(day: string): Promise<number | null> {
      try {
        const table = getDb().designHelpUpscale;
        if (!table?.count) return null;
        return await table.count({ where: { day, mode: "ai" } });
      } catch (error) {
        if (!tableMissing(error)) note("counting today's AI upscales", error);
        return null;
      }
    },

    /**
     * Writes an upscale down before anything is made. An AI one takes one of the day's places
     * the same way a run does (written first, counted after, so two presses at once cannot both
     * slip under the limit); a free one is written down and never counted.
     */
    async startUpscale(input: {
      adminId: string;
      day: string;
      mode: UpscaleMode;
      sourceKind: UpscaleSourceKind;
      sourceId: string;
      requestId: string | null;
      sourceWidth: number;
      sourceHeight: number;
      model: string | null;
      cap: number | null;
    }): Promise<StartUpscale> {
      try {
        const table = getDb().designHelpUpscale;
        if (!table?.count || !table.create || !table.delete) return { ok: false, reason: "unavailable" };
        const counts = input.mode === "ai" && input.cap !== null;
        const where = { day: input.day, mode: "ai" };
        if (counts && (await table.count({ where })) >= input.cap!) return { ok: false, reason: "limit" };
        const { cap: _cap, ...data } = input;
        void _cap;
        const row = await table.create({ data, select: { id: true } });
        const upscaleId = String(row.id);
        if (!counts) return { ok: true, upscaleId, usedToday: 0 };
        const used = await table.count({ where });
        if (used > input.cap!) {
          await table.delete({ where: { id: upscaleId } });
          return { ok: false, reason: "limit" };
        }
        return { ok: true, upscaleId, usedToday: used };
      } catch (error) {
        note("writing an upscale down", error);
        return { ok: false, reason: "unavailable" };
      }
    },

    /** Takes an upscale back when nothing was made and nothing was charged. Never throws. */
    async cancelUpscale(upscaleId: string): Promise<void> {
      try {
        await getDb().designHelpUpscale?.delete?.({ where: { id: upscaleId } });
      } catch (error) {
        note("taking an upscale back", error);
      }
    },

    /** Links an upscale to the image it made. Never throws. */
    async finishUpscale(
      upscaleId: string,
      result: { resultKind: UpscaleSourceKind; resultId: string; resultWidth: number; resultHeight: number }
    ): Promise<void> {
      try {
        await getDb().designHelpUpscale?.update?.({ where: { id: upscaleId }, data: result, select: { id: true } });
      } catch (error) {
        note("recording an upscale's result", error);
      }
    },

    /**
     * With "Delete expired files": the notes of upscales older than `before` go. They hold ids,
     * sizes and names only; today's count never needs them that long. Never throws.
     */
    async pruneUpscales(before: Date): Promise<number> {
      try {
        const result = await getDb().designHelpUpscale?.deleteMany?.({ where: { createdAt: { lt: before } } });
        return result?.count ?? 0;
      } catch (error) {
        if (!tableMissing(error)) note("removing old upscale notes", error);
        return 0;
      }
    },

    /** A request's files were deleted: its upscale notes no longer name the request. Never throws. */
    async detachUpscalesOfRequest(requestId: string): Promise<void> {
      try {
        await getDb().designHelpUpscale?.updateMany?.({ where: { requestId }, data: { requestId: null } });
      } catch (error) {
        if (!tableMissing(error)) note("detaching a request's upscale notes", error);
      }
    },

    /** A concept's file was deleted: upscale notes made from it or as it no longer name its request. Never throws. */
    async detachUpscalesOfConcept(conceptId: string): Promise<void> {
      try {
        await getDb().designHelpUpscale?.updateMany?.({
          where: { requestId: { not: null }, OR: [{ sourceId: conceptId }, { resultId: conceptId }] },
          data: { requestId: null },
        });
      } catch (error) {
        if (!tableMissing(error)) note("detaching a concept's upscale notes", error);
      }
    },

    /**
     * A generated image as the source of an upscale: a concept of that request that can still
     * be shown, or a temporary image of that admin's own. Anything else is null. These are the
     * only two tables read, so a customer's photo, a proof or a cutout can never be a source.
     */
    async findUpscaleSource(kind: UpscaleSourceKind, id: string, adminId: string, requestId: string | null): Promise<UpscaleSource | null> {
      const select = { id: true, runId: true, objectKey: true, mimeType: true, width: true, height: true, sizeBytes: true };
      try {
        if (kind === "concept") {
          if (!requestId) return null;
          const row = await getDb().designRequestConcept?.findFirst?.({
            where: { id, requestId, discardedAt: null, deletedAt: null },
            select: { ...select, requestId: true },
          });
          return row ? { ...sourceOf(row), kind: "concept", requestId: String(row.requestId) } : null;
        }
        const row = await getDb().designHelpTempImage?.findFirst?.({ where: { id, adminId, deletedAt: null }, select });
        return row ? { ...sourceOf(row), kind: "temp", requestId: null } : null;
      } catch (error) {
        note("reading an upscale's source", error);
        return null;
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
