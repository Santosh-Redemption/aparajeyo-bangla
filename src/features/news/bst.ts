/**
 * Pure Asia/Dhaka (Bangladesh Standard Time, fixed UTC+06:00) date, time, and epoch helpers.
 */

const BST_OFFSET_HOURS = 6;
const BST_OFFSET_SECONDS = BST_OFFSET_HOURS * 3600;
const BST_OFFSET_MS = BST_OFFSET_SECONDS * 1000;
const BST_DAY_MS = 24 * 60 * 60 * 1000;

/** Include previous-day late-night news starting 22:00 BST during the first hour of a new day. */
export const NEWS_OVERNIGHT_LOOKBACK_SECONDS = 2 * 3600;
/** Carryover ends after 01:00 BST (minute 60 inclusive). */
export const NEWS_OVERNIGHT_CUTOFF_MINUTE = 60;

export interface NewsTimeWindow {
  /** Inclusive lower bound (Unix epoch seconds). */
  startEpoch: number;
  /** Inclusive upper bound (Unix epoch seconds), or `null` in Live / All Day mode. */
  endEpoch: number | null;
}

/** Returns true when `value` is a valid calendar date in `YYYY-MM-DD` format. */
export function isValidBstDate(value: string | null | undefined): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/** Returns today's calendar date (`YYYY-MM-DD`) in `Asia/Dhaka` (UTC+06:00). */
export function getTodayBstDate(nowMs: number = Date.now()): string {
  const bst = new Date(nowMs + BST_OFFSET_MS);
  const year = bst.getUTCFullYear();
  const month = String(bst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(bst.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Returns yesterday's calendar date (`YYYY-MM-DD`) in `Asia/Dhaka` (UTC+06:00). */
export function getYesterdayBstDate(nowMs: number = Date.now()): string {
  return getTodayBstDate(nowMs - BST_DAY_MS);
}

/** Returns the current minute of the day (`0..1439`) in `Asia/Dhaka` (UTC+06:00). */
export function getCurrentBstMinute(nowMs: number = Date.now()): number {
  const bst = new Date(nowMs + BST_OFFSET_MS);
  return bst.getUTCHours() * 60 + bst.getUTCMinutes();
}

/** Converts an ISO 8601 timestamp string into its `YYYY-MM-DD` calendar date in BST. */
export function isoToBstDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return getTodayBstDate(ms);
}

/**
 * Converts a BST date (`YYYY-MM-DD`) and minute-of-day (`0..1439`) to Unix epoch seconds.
 * Falls back to today's BST date if `date` is malformed.
 */
export function bstDateMinuteToEpoch(date: string, minute: number): number {
  const validDate = isValidBstDate(date) ? date : getTodayBstDate();
  const [y, m, d] = validDate.split('-').map(Number);
  const clampedMinute = Math.max(0, Math.min(1439, Math.round(minute)));
  const midnightUtcSec = Math.floor(Date.UTC(y, m - 1, d, 0, 0, 0) / 1000);
  return midnightUtcSec - BST_OFFSET_SECONDS + clampedMinute * 60;
}

/** Parses `HH:mm` (24h BST) into minute-of-day `0..1439`, or `null` if invalid. */
export function parseBstTimeParam(hhmm: string | null | undefined): number | null {
  if (typeof hhmm !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Formats minute-of-day (`0..1439`) as zero-padded 24h `HH:mm`. */
export function formatBstMinute(minute: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(minute)));
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/** Formats an ISO 8601 timestamp in `Asia/Dhaka` for English or Bangla UI display. */
export function formatBstDateTime(iso: string, lang: 'en' | 'bn'): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
      timeZone: 'Asia/Dhaka',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ms));
  } catch {
    return iso;
  }
}

/**
 * Computes the cumulative BST news visibility window:
 * - Scrubbed to `00:00`–`01:00`: previous day `22:00` BST through the selected minute (`:59`).
 * - Scrubbed to `01:01`–`23:59`: `00:00` of `newsDate` through the selected minute (`:59`).
 * - Live / All Day (`null`): from `22:00` previous day if viewing today during `00:00`–`01:00` BST,
 *   otherwise from `00:00` of `newsDate` with no upper bound.
 */
export function getNewsTimeWindow(
  newsDate: string,
  newsScrubberMinute: number | null,
  nowMs: number = Date.now()
): NewsTimeWindow {
  const validDate = isValidBstDate(newsDate) ? newsDate : getTodayBstDate(nowMs);
  const dayStartEpoch = bstDateMinuteToEpoch(validDate, 0);
  const overnightStartEpoch = dayStartEpoch - NEWS_OVERNIGHT_LOOKBACK_SECONDS;

  if (newsScrubberMinute !== null) {
    const clampedMinute = Math.max(0, Math.min(1439, Math.round(newsScrubberMinute)));
    const endEpoch = bstDateMinuteToEpoch(validDate, clampedMinute) + 59;
    const startEpoch =
      clampedMinute <= NEWS_OVERNIGHT_CUTOFF_MINUTE ? overnightStartEpoch : dayStartEpoch;
    return { startEpoch, endEpoch };
  }

  const isEarlyMorningToday =
    validDate === getTodayBstDate(nowMs) &&
    getCurrentBstMinute(nowMs) <= NEWS_OVERNIGHT_CUTOFF_MINUTE;
  return {
    startEpoch: isEarlyMorningToday ? overnightStartEpoch : dayStartEpoch,
    endEpoch: null,
  };
}

/** Returns true when `eventTimeEpoch` falls inside `window`. */
export function isEpochInNewsWindow(
  eventTimeEpoch: number,
  window: NewsTimeWindow | null | undefined
): boolean {
  if (!window) return true;
  if (eventTimeEpoch < window.startEpoch) return false;
  if (window.endEpoch !== null && eventTimeEpoch > window.endEpoch) return false;
  return true;
}
