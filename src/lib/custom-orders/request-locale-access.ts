/**
 * Reading and writing the language a request was sent in, against whatever database client
 * it is given. Pure of any import, so the tests run it with a client that has the table, one
 * that lacks it, and one whose database refuses. request-locale-store.ts gives it the real
 * client.
 *
 * Every function answers, whatever happens: a request whose language cannot be stored or
 * read is an English request. Nothing here throws and nothing here is part of another write.
 */
import { siteLocaleOr, type SiteLocale } from "./request-locale";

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
  };
}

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
  load(requestId: string): Promise<SiteLocale>;
  loadByNumber(requestNumber: string): Promise<SiteLocale>;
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

  return {
    async save(requestId, locale) {
      try {
        await table().upsert({ where: { requestId }, create: { requestId, locale }, update: { locale } });
      } catch (error: unknown) {
        report("stored", error);
      }
    },
    async load(requestId) {
      try {
        const row = await table().findUnique({ where: { requestId }, select: { locale: true } });
        return siteLocaleOr(row?.locale);
      } catch (error: unknown) {
        report("read", error);
        return "en";
      }
    },
    async loadByNumber(requestNumber) {
      try {
        const row = await table().findFirst({ where: { request: { requestNumber } }, select: { locale: true } });
        return siteLocaleOr(row?.locale);
      } catch (error: unknown) {
        report("read", error);
        return "en";
      }
    },
  };
}
