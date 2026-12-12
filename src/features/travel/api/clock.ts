/** Clock abstraction for deterministic cache expiry and Dhaka timestamps. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function toDhakaShiftedUtc(date: Date): Date {
  const ms = date.getTime();
  if (!Number.isFinite(ms)) {
    throw new RangeError("Invalid Date provided to Dhaka time formatter");
  }
  return new Date(ms + DHAKA_OFFSET_MS);
}

/** Formats a Date as YYYY-MM-DD in Asia/Dhaka (+06:00). */
export function formatDhakaDate(date: Date): string {
  const shifted = toDhakaShiftedUtc(date);
  const year = String(shifted.getUTCFullYear()).padStart(4, "0");
  const month = pad2(shifted.getUTCMonth() + 1);
  const day = pad2(shifted.getUTCDate());
  return `${year}-${month}-${day}`;
}

/** Formats a Date as strict ISO 8601 in Asia/Dhaka (+06:00). */
export function formatDhakaIso(date: Date): string {
  const shifted = toDhakaShiftedUtc(date);
  const datePart = formatDhakaDate(date);
  const hours = pad2(shifted.getUTCHours());
  const minutes = pad2(shifted.getUTCMinutes());
  const seconds = pad2(shifted.getUTCSeconds());
  return `${datePart}T${hours}:${minutes}:${seconds}+06:00`;
}
