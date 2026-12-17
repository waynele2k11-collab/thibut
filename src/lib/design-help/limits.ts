/**
 * The daily limit on background generation runs (docs/ORDER_AUTOMATION_PLAN.md, decision D4).
 * Pure. A day is a calendar day in America/Chicago, the business's time zone.
 */

export const DEFAULT_DAILY_RUNS = 10;
export const DAILY_RUNS_MIN = 0;
export const DAILY_RUNS_MAX = 100;
export const DESIGN_HELP_TIME_ZONE = "America/Chicago";

/** The Chicago calendar day of `now`, as YYYY-MM-DD. */
export function chicagoDay(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DESIGN_HELP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function isValidDailyRuns(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= DAILY_RUNS_MIN && value <= DAILY_RUNS_MAX;
}

/** A stored cap, or the default when none is stored or it is out of range. */
export function dailyRunsOrDefault(value: unknown): number {
  return isValidDailyRuns(value) ? value : DEFAULT_DAILY_RUNS;
}

export function runsLeft(cap: number, usedToday: number): number {
  return Math.max(0, cap - Math.max(0, usedToday));
}

export function limitReachedText(cap: number): string {
  return cap === 0
    ? "Background generation is switched off: the daily limit is set to 0 in Custom Orders, Settings."
    : `Today's limit of ${cap} run${cap === 1 ? "" : "s"} is used. It starts again at midnight, Central time. The limit is set in Custom Orders, Settings.`;
}
