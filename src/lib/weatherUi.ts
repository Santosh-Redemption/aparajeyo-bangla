import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import { formatBstTimestamp, toBanglaDigits } from '@/features/weather';
import type { Language } from '@/types';

export type WeatherUiMetric = 'rain' | 'temp';

/**
 * Normalizes URL `metric` parameter (`rain` | `temp` | `comfort`).
 * Accepts `comfort` as an alias for `temp` so both `/?overlay=weather&metric=temp`
 * and `/?overlay=weather&metric=comfort` drive the Feels-Like temperature ramp.
 */
export function parseWeatherMetricParam(
  raw: string | null | undefined
): WeatherUiMetric {
  const normalized = raw?.trim().toLowerCase() ?? '';
  if (normalized === 'temp' || normalized === 'comfort') {
    return 'temp';
  }
  return 'rain';
}

/** Parses an optional `hour=<HH>` parameter (`0`..`23` / `00`..`23`) in BST (`Asia/Dhaka`). */
export function parseWeatherHourParam(
  raw: string | null | undefined
): number | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 23) return null;
  return parsed;
}

/** Formats a `0..23` BST hour into zero-padded `HH` for URL serialization. */
export function formatWeatherHourParam(hour: number): string {
  const clamped = ((Math.trunc(hour) % 24) + 24) % 24;
  return String(clamped).padStart(2, '0');
}

/** Extracts the BST (`+06:00`) clock hour (`0..23`) from a serialised BST ISO timestamp. */
export function getBstHourFromIso(bstIso: string): number {
  const match = /T(\d{2}):/.exec(bstIso);
  if (match) {
    const h = Number(match[1]);
    if (Number.isInteger(h) && h >= 0 && h <= 23) return h;
  }
  return getCurrentBstHour();
}

/** Current `Asia/Dhaka` (`+06:00`) clock hour (`0..23`). */
export function getCurrentBstHour(nowMs: number = Date.now()): number {
  return getBstHourFromIso(formatBstTimestamp(nowMs));
}

/**
 * Maps an active BST clock hour (`0..23`, or `null` for live `window_start`)
 * onto its unique index (`0..23`) inside the 24-hour contiguous forecast window.
 */
export function resolveWeatherSlotIndex(
  windowStartIso: string,
  selectedHour: number | null
): number {
  if (selectedHour === null || !Number.isFinite(selectedHour)) return 0;
  const startHour = getBstHourFromIso(windowStartIso);
  const normalized = ((Math.trunc(selectedHour) % 24) + 24) % 24;
  return (((normalized - startHour) % 24) + 24) % 24;
}

/** Maps a 24-hour forecast window index (`0..23`) back to its BST clock hour (`0..23`). */
export function slotIndexToBstHour(
  windowStartIso: string,
  slotIndex: number
): number {
  const startHour = getBstHourFromIso(windowStartIso);
  const clampedSlot = Math.max(0, Math.min(23, Math.trunc(slotIndex)));
  return (startHour + clampedSlot) % 24;
}

/** Formats a BST hour (`0..23`) as `HH:00 BST` in English or Bangla digits. */
export function formatBstHourLabel(hour: number, lang: Language): string {
  const hh = formatWeatherHourParam(hour);
  const timePart = `${hh}:00`;
  return lang === 'bn' ? `${toBanglaDigits(timePart)} BST` : `${timePart} BST`;
}

/** Formats a short compact hour tick (`14:00` / `১৪:০০`) for chart axes. */
export function formatShortBstHour(hour: number, lang: Language): string {
  const hh = formatWeatherHourParam(hour);
  const timePart = `${hh}:00`;
  return lang === 'bn' ? toBanglaDigits(timePart) : timePart;
}

/** Deterministic WMO 4677 weather code to `lucide-react` icon mapper. */
export function getWmoLucideIcon(code: number, isDay = true): LucideIcon {
  if (code === 0 || code === 1) return isDay ? Sun : Moon;
  if (code === 2) return isDay ? CloudSun : CloudMoon;
  if (code === 3) return Cloud;
  if (code === 45 || code === 48) return CloudFog;
  if (code >= 51 && code <= 57) return CloudDrizzle;
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return CloudRain;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return CloudSnow;
  if (code >= 95) return CloudLightning;
  return Cloud;
}

/** A load failed and there is nothing real to show (no live or cached overlay). */
export function isWeatherForecastUnavailable(
  overlay: unknown,
  status: { loading: boolean; error: string | null }
): boolean {
  return !overlay && !status.loading && Boolean(status.error);
}
