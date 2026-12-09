// Resolver (CONTEXT: Pipeline), date part: the Plan's time_range → BST calendar dates. The Planner
// never sees a clock, so a relative time ("yesterday") is resolved here, against today in BST.
import { addDays, bstDate, daysBetween } from "./clock";
import type { RelativeTime, TimeRange } from "./llm/port";

export interface DateRange {
  /** YYYY-MM-DD (BST), inclusive. */
  from: string;
  /** YYYY-MM-DD (BST), inclusive. */
  to: string;
}

/** Days back from today (inclusive) each relative time covers. "This week" is the last 7 days. */
const RELATIVE: Record<RelativeTime, { fromDaysAgo: number; toDaysAgo: number }> = {
  today: { fromDaysAgo: 0, toDaysAgo: 0 },
  yesterday: { fromDaysAgo: 1, toDaysAgo: 1 },
  this_week: { fromDaysAgo: 6, toDaysAgo: 0 },
};

/** News: the window searched when the Question names no time (News v2.4 default, last 7 BST days). */
const NEWS_DEFAULT_DAYS = 7;

/** The dates the Question asks about, or null when it names no time. */
export function resolveTimeRange(range: TimeRange | null | undefined, now: Date): DateRange | null {
  if (!range) return null;
  if ("relative" in range) {
    const today = bstDate(now);
    const { fromDaysAgo, toDaysAgo } = RELATIVE[range.relative];
    return { from: addDays(today, -fromDaysAgo), to: addDays(today, -toDaysAgo) };
  }
  return { from: range.from, to: range.to };
}

/** News stale_data: the Question asks only about days after today (BST), which no news covers yet. */
export function startsAfterToday(asked: DateRange | null, now: Date): boolean {
  return asked !== null && asked.from > bstDate(now);
}

/** News v2.4 searches at most 30 days at a time (to − from ≤ 29). */
export const NEWS_MAX_DAYS = 30;

export interface NewsWindow extends DateRange {
  /** True when the Question asked for more than NEWS_MAX_DAYS and the start was moved up. */
  clamped: boolean;
}

/**
 * The News search window: the Question's dates, or the last 7 BST days when it names none. It
 * ends today at the latest (later days have no news; v2.4 rejects them). A range still longer
 * than 30 days keeps its end and is cut to the 30 days before it (the Answer says so).
 * Call startsAfterToday first: a range wholly after today has no window.
 */
export function newsWindow(asked: DateRange | null, now: Date): NewsWindow {
  const today = bstDate(now);
  if (!asked) return { from: addDays(today, -(NEWS_DEFAULT_DAYS - 1)), to: today, clamped: false };
  const to = asked.to > today ? today : asked.to;
  if (daysBetween(asked.from, to) < NEWS_MAX_DAYS) return { from: asked.from, to, clamped: false };
  return { from: addDays(to, -(NEWS_MAX_DAYS - 1)), to, clamped: true };
}
