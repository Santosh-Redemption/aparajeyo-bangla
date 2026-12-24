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
import {
  RAIN_LEVEL_THRESHOLDS_MM,
  formatBstTimestamp,
  formatRainLevel,
  formatRainVerdict,
  formatWeatherNumber,
  toBanglaDigits,
  type RainVerdictInput,
} from '@/features/weather';
import { formatBanglaTime } from '@/components/map/banglaTime';
import { t } from '@/i18n/map';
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

/**
 * True when the visitor's clock is not on Bangladesh time (UTC+6). Only then does a time need to
 * say whose it is. `offsetMinutes` is `Date#getTimezoneOffset()`: minutes behind UTC.
 */
export function isOutsideDhakaTime(offsetMinutes = new Date().getTimezoneOffset()): boolean {
  return offsetMinutes !== -360;
}

/** Formats a Dhaka hour (`0..23`) as `HH:00`, naming Dhaka time for visitors elsewhere. */
export function formatBstHourLabel(hour: number, lang: Language, offsetMinutes?: number): string {
  const time = formatShortBstHour(hour, lang);
  return isOutsideDhakaTime(offsetMinutes) ? `${time} · ${t('time.dhaka', lang)}` : time;
}

/** "Now", or how long from now and the Dhaka clock hour: "In 3h · 7 AM". */
export function formatWeatherOffsetLabel(
  offsetHours: number,
  hour: number,
  lang: Language
): string {
  if (offsetHours <= 0) return t('weather.now', lang);
  const offset = formatWeatherNumber(offsetHours, lang, 0);
  if (lang === 'bn') return `${offset} ঘণ্টা পর · ${formatBanglaTime(hour)}`;
  return `In ${offset}h · ${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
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

export type RainLikelihood = 'unlikely' | 'slight' | 'likely' | 'expected';

/** Words for a rain probability: under 20 unlikely, under 50 slight, up to 80 likely. */
export function rainLikelihood(probabilityPct: number): RainLikelihood {
  if (probabilityPct < 20) return 'unlikely';
  if (probabilityPct < 50) return 'slight';
  if (probabilityPct <= 80) return 'likely';
  return 'expected';
}

const RAIN_PHRASE: Record<RainLikelihood, Record<Language, string>> = {
  unlikely: { en: 'rain unlikely', bn: 'বৃষ্টির সম্ভাবনা কম' },
  slight: { en: 'slight chance of rain', bn: 'বৃষ্টির সামান্য সম্ভাবনা' },
  likely: { en: 'rain likely', bn: 'বৃষ্টির সম্ভাবনা বেশি' },
  expected: { en: 'rain expected', bn: 'বৃষ্টির প্রবল সম্ভাবনা' },
};

/** Keeps an amount and its unit on one line. */
const joinRainUnit = (text: string) => text.replace(/ (mm|মিমি)/g, '\u00A0$1');

/** The "Next Rain" tile. */
export function formatNextRain(
  nextRainInHours: number | null,
  probabilityPct: number,
  lang: Language
): string {
  if (nextRainInHours === null) return t('weather.nextRainNone', lang);
  const level = rainLikelihood(probabilityPct);
  if (level === 'unlikely') return t('weather.nextRainUnlikely', lang);
  if (nextRainInHours > 0) {
    return t('weather.nextRainHours', lang, {
      h: formatWeatherNumber(nextRainInHours, lang, 0),
    });
  }
  if (level === 'slight') return t('weather.nextRainNowSlight', lang);
  return t(level === 'likely' ? 'weather.nextRainNow' : 'weather.nextRainNowExpected', lang);
}

/**
 * The rain sentence on the district card. Built here rather than taken from `rain_summary`,
 * which says "likely" whatever the probability is.
 */
export function formatRainOutlook(verdict: RainVerdictInput, lang: Language): string {
  const next = verdict.next_rain_in_hours;
  if (next === null) return joinRainUnit(formatRainVerdict(verdict)[lang]);

  const level = formatRainLevel(verdict.rain_level_24h, lang);
  const phrase = RAIN_PHRASE[rainLikelihood(verdict.max_rain_prob_24h)][lang];
  const mm = formatWeatherNumber(verdict.rain_24h_total_mm, lang, 1);
  const pct = formatWeatherNumber(verdict.max_rain_prob_24h, lang, 0);
  const hours = formatWeatherNumber(next, lang, 0);
  return joinRainUnit(
    lang === 'bn'
      ? `${level} — ${next === 0 ? 'এখন' : `${hours} ঘণ্টায়`} ${phrase}; ২৪ ঘণ্টায় ${mm} মিমি (সর্বোচ্চ ${pct}% সম্ভাবনা)।`
      : `${level} — ${phrase} ${next === 0 ? 'now' : `in ${hours}h`}; ${mm} mm over 24h (up to ${pct}% chance).`
  );
}

/** Legend under the hourly chart's rain bars. */
export function formatRainBarsLegend(maxMm: number, lang: Language): string {
  const name = lang === 'bn' ? 'বৃষ্টি (বার)' : 'Rain (bars)';
  const zero = formatWeatherNumber(0, lang, 0);
  const max = formatWeatherNumber(maxMm, lang, 1);
  return joinRainUnit(`${name}: ${zero}–${max} ${lang === 'bn' ? 'মিমি' : 'mm'}`);
}

/** True when every loaded district expects less than light rain over the next 24 hours. */
export function isDryRainOutlook(
  overlay: { districts: readonly { rain_24h_total_mm: number }[] } | null
): boolean {
  if (!overlay || overlay.districts.length === 0) return false;
  return overlay.districts.every(
    (d) => d.rain_24h_total_mm < RAIN_LEVEL_THRESHOLDS_MM.light_min
  );
}

/** A load failed and there is nothing real to show (no live or cached overlay). */
export function isWeatherForecastUnavailable(
  overlay: unknown,
  status: { loading: boolean; error: string | null }
): boolean {
  return !overlay && !status.loading && Boolean(status.error);
}
