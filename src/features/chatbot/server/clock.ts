// Asia/Dhaka is UTC+06:00 all year (no DST).
const BST_OFFSET_MS = 6 * 60 * 60 * 1000;

/** ISO 8601 in Asia/Dhaka with a "+06:00" offset, to the second. */
export function toBstIso(date: Date): string {
  return new Date(date.getTime() + BST_OFFSET_MS).toISOString().slice(0, 19) + "+06:00";
}

/** The BST calendar date (YYYY-MM-DD) of an instant. */
export function bstDate(date: Date): string {
  return toBstIso(date).slice(0, 10);
}

/** The BST wall-clock time (HH:mm) of an instant. */
export function bstTime(date: Date): string {
  return toBstIso(date).slice(11, 16);
}

/** A YYYY-MM-DD date moved by whole days. */
export function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from one YYYY-MM-DD date to another (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Whole seconds from an instant until the next BST midnight (when the Daily LLM Ledger resets). */
export function secondsUntilBstMidnight(date: Date): number {
  const nextDay = Date.parse(`${addDays(bstDate(date), 1)}T00:00:00+06:00`);
  return Math.ceil((nextDay - date.getTime()) / 1000);
}
