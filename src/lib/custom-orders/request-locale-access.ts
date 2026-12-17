/**
 * Reading and writing a request's language (the wording its customer ticked), against
 * whatever database client it is given. No database import of its own, so the tests run it
 * with a client that has the table, one that lacks it, and one whose database refuses.
 * request-locale-store.ts gives it the real client.
 *
 * Every function answers, whatever happens: a request whose language cannot be stored or
 * read is an English request (or, for the admin, "not recorded"). Nothing here throws and
 * nothing here is part of another write.
 */
import { consentLocaleFromEvent } from "./consent-event";
import { isSiteLocale, siteLocaleOr, type SiteLocale } from "./request-locale";

/**
 * The DesignRequestLocale table (migration 0012), named by hand so this type-checks against
 * a database client generated before the table existed (tests/language-versions-b.test.ts
 * checks the names against prisma/schema.prisma).
 */
export interface RequestLocaleDb {
  designRequestLocale?: {
    upsert(args: {
      where: { requestId: string };
      create: { requestId: string; locale: SiteLocale };
      update: { locale: SiteLocale };
    }): Promise<unknown>;
    findUnique(args: {
      where: { requestId: string };
      select: { locale: true };
    }): Promise<{ locale: string } | null>;
    findFirst(args: {
      where: { request: { requestNumber: string } };
      select: { locale: true };
    }): Promise<{ locale: string } | null>;
    /** Optional so a client written for the first three still fits (the admin's list). */
    findMany?(args: {
      where: { requestId: { in: string[] } };
      select: { requestId: true; locale: true };
    }): Promise<{ requestId: string; locale: string }[]>;
  };
  /**
   * The request's "submitted" event, read only: the fallback when a request has no row above
   * (the row is written after the request, on its own, so it can be lost). An existing table.
   */
  designRequestEvent?: {
    findFirst(args: {
      where:
        | { requestId: string; type: { in: string[] } }
        | { request: { requestNumber: string }; type: { in: string[] } };
      orderBy: { createdAt: "asc" };
      select: { requestId: true; detail: true };
    }): Promise<{ requestId: string | null; detail: unknown } | null>;
  };
}

/** The two events that record which wording a customer ticked. */
export const SUBMITTED_EVENT_TYPES = ["REQUEST_SUBMITTED", "PERSONALIZED_SUBMITTED"];

/** P2021: the table does not exist. P2022: a column does not exist. */
const MISSING_CODES = new Set(["P2021", "P2022"]);
export const REQUEST_LOCALE_MISSING_LOG =
  "[CustomOrders] The request language table (DesignRequestLocale) is missing: apply migration 0012, then run prisma generate. Until then every request is treated as English.";
export const REQUEST_LOCALE_HOLD_MS = 60_000;

export function requestLocaleFailedLog(action: "read" | "stored", code: string): string {
  return `[CustomOrders] The request language could not be ${action} (error code ${code}).`;
}

function failureCode(error: unknown): { code: string; missing: boolean } {
  if (error instanceof NoTable) return { code: "client-without-table", missing: true };
  const code =
    typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code
      : "unknown";
  return { code, missing: MISSING_CODES.has(code) };
}

class NoTable extends Error {}

export interface RequestLocaleAccess {
  save(requestId: string, locale: SiteLocale): Promise<void>;
  /** The request's language; English when nothing at all is recorded. */
  load(requestId: string): Promise<SiteLocale>;
  loadByNumber(requestNumber: string): Promise<SiteLocale>;
  /** The same, but null when nothing is recorded: what the admin shows as "not recorded". */
  find(requestId: string): Promise<SiteLocale | null>;
  /** The stored rows of many requests at once (the admin's list). Rows only, no fallback. */
  findMany(requestIds: string[]): Promise<Map<string, SiteLocale>>;
}

export function requestLocaleAccess(
  db: () => RequestLocaleDb,
  log: (line: string) => void,
  now: () => number = Date.now
): RequestLocaleAccess {
  let missingLoggedAt: number | null = null;

  // One fixed line, never anything about the request. A missing table is said at most once
  // a minute; any other failure is said each time, with its code only.
  const report = (action: "read" | "stored", error: unknown) => {
    const failure = failureCode(error);
    if (!failure.missing) {
      log(requestLocaleFailedLog(action, failure.code));
      return;
    }
    const at = now();
    if (missingLoggedAt !== null && at - missingLoggedAt < REQUEST_LOCALE_HOLD_MS) return;
    missingLoggedAt = at;
    log(REQUEST_LOCALE_MISSING_LOG);
  };

  const table = () => {
    const found = db().designRequestLocale;
    if (!found) throw new NoTable();
    return found;
  };

  const save = async (requestId: string, locale: SiteLocale) => {
    try {
      await table().upsert({ where: { requestId }, create: { requestId, locale }, update: { locale } });
    } catch (error: unknown) {
      report("stored", error);
    }
  };

  /**
   * No row: the language the request's own "submitted" event recorded (review B-L2). When
   * the event has one, the row is written back, so the next read is one query again. That
   * write is on its own, outside any transaction, and never throws (`save` above).
   */
  const fromEvent = async (
    where: { requestId: string } | { request: { requestNumber: string } }
  ): Promise<SiteLocale | null> => {
    try {
      const events = db().designRequestEvent;
      if (!events) return null;
      const event = await events.findFirst({
        where: { ...where, type: { in: SUBMITTED_EVENT_TYPES } },
        orderBy: { createdAt: "asc" },
        select: { requestId: true, detail: true },
      });
      const recorded = consentLocaleFromEvent(event?.detail);
      if (recorded && event?.requestId) await save(event.requestId, recorded);
      return recorded;
    } catch (error: unknown) {
      report("read", error);
      return null;
    }
  };

  const find = async (requestId: string): Promise<SiteLocale | null> => {
    try {
      const row = await table().findUnique({ where: { requestId }, select: { locale: true } });
      if (row) return siteLocaleOr(row.locale);
    } catch (error: unknown) {
      report("read", error);
      return null;
    }
    return fromEvent({ requestId });
  };

  return {
    save,
    find,
    async load(requestId) {
      return (await find(requestId)) ?? "en";
    },
    async loadByNumber(requestNumber) {
      try {
        const row = await table().findFirst({ where: { request: { requestNumber } }, select: { locale: true } });
        if (row) return siteLocaleOr(row.locale);
      } catch (error: unknown) {
        report("read", error);
        return "en";
      }
      return (await fromEvent({ request: { requestNumber } })) ?? "en";
    },
    async findMany(requestIds) {
      const found = new Map<string, SiteLocale>();
      if (requestIds.length === 0) return found;
      try {
        const rows = (await table().findMany?.({
          where: { requestId: { in: requestIds } },
          select: { requestId: true, locale: true },
        })) ?? [];
        for (const row of rows) if (isSiteLocale(row.locale)) found.set(row.requestId, row.locale);
      } catch (error: unknown) {
        report("read", error);
      }
      return found;
    },
  };
}
