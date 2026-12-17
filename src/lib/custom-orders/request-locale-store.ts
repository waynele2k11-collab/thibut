import "server-only";
import prisma from "@/lib/prisma";
import type { SiteLocale } from "./request-locale";
import { requestLocaleAccess, type RequestLocaleDb } from "./request-locale-access";

/**
 * A request's language (the wording its customer ticked on the form), in the database
 * (table DesignRequestLocale, migration 0012).
 *
 * A table of its own, not a column on DesignRequest, on purpose: every page and action of
 * custom orders reads DesignRequest rows whole, so a new column there would break all of
 * them on a database where the migration has not run yet. This way the request path never
 * touches the new table. Only the functions below do, each on its own, outside any
 * transaction, and none of them ever throws: without the table, or with a database client
 * generated before it, a request simply has no remembered language, which reads as English.
 */
const access = requestLocaleAccess(
  () => prisma as unknown as RequestLocaleDb,
  (line) => console.error(line)
);

/** Remembers the language of a request. Never throws. */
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

/** The language of a request, or null when none is recorded (the admin's page). Never throws. */
export function findRequestSiteLocale(requestId: string): Promise<SiteLocale | null> {
  return access.find(requestId);
}

/** The stored languages of many requests (the admin's list). Never throws. */
export function findRequestSiteLocales(requestIds: string[]): Promise<Map<string, SiteLocale>> {
  return access.findMany(requestIds);
}
