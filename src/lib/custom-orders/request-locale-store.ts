import "server-only";
import prisma from "@/lib/prisma";
import type { SiteLocale } from "./request-locale";
import { requestLocaleAccess, type RequestLocaleDb } from "./request-locale-access";

/**
 * The language of the address a request was sent from, in the database (table
 * DesignRequestLocale, migration 0012).
 *
 * A table of its own, not a column on DesignRequest, on purpose: every page and action of
 * custom orders reads DesignRequest rows whole, so a new column there would break all of
 * them on a database where the migration has not run yet. This way the request path never
 * touches the new table. Only the three functions below do, each on its own, outside any
 * transaction, and none of them ever throws: without the table, or with a database client
 * generated before it, a request simply has no remembered language, which reads as English.
 */
const access = requestLocaleAccess(
  () => prisma as unknown as RequestLocaleDb,
  (line) => console.error(line)
);

/** Remembers the site language of a request. Never throws. */
export function saveRequestSiteLocale(requestId: string, locale: SiteLocale): Promise<void> {
  return access.save(requestId, locale);
}

/** The site language of a request by its id; English when none is stored. Never throws. */
export function loadRequestSiteLocale(requestId: string): Promise<SiteLocale> {
  return access.load(requestId);
}

/** The same by request number (what an email notice carries). Never throws. */
export function loadRequestSiteLocaleByNumber(requestNumber: string): Promise<SiteLocale> {
  return access.loadByNumber(requestNumber);
}
