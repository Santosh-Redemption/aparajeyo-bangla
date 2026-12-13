import {
  type BilingualLabel,
  COMFORT_THRESHOLDS_C,
  COMFORT_TIER_LABELS,
  type ComfortTier,
  RAIN_LEVEL_LABELS,
  RAIN_LEVEL_THRESHOLDS_MM,
  type RainLevel,
  WMO_CODE_LABELS,
  type WmoWeatherCode,
} from "./contract/enums";

export type WeatherLanguage = "en" | "bn";

const BANGLA_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"] as const;
const BST_OFFSET_MS = 6 * 3_600_000;

/** Converts ASCII digits `0-9` into Bangla digits `০-৯`, keeping signs and decimals intact. */
export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}

/** Formats a finite number in English or Bangla digits with optional fixed decimal places. */
export function formatWeatherNumber(
  value: number,
  lang: WeatherLanguage,
  fractionDigits?: number,
): string {
  const formatted =
    fractionDigits !== undefined ? value.toFixed(fractionDigits) : String(Math.round(value * 10) / 10);
  return lang === "bn" ? toBanglaDigits(formatted) : formatted;
}

/** Formats any epoch millisecond timestamp deterministically in `Asia/Dhaka` (`+06:00`). */
export function formatBstTimestamp(epochMs: number): string {
  if (!Number.isFinite(epochMs)) {
    throw new RangeError("Timestamp must be a finite epoch millisecond value.");
  }
  const shifted = new Date(Math.trunc(epochMs) + BST_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  const yyyy = shifted.getUTCFullYear();
  const mm = pad(shifted.getUTCMonth() + 1);
  const dd = pad(shifted.getUTCDate());
  const hh = pad(shifted.getUTCHours());
  const mi = pad(shifted.getUTCMinutes());
  const ss = pad(shifted.getUTCSeconds());
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+06:00`;
}

/** Deterministic comfort tier classifier matching `weather_sync.classify_comfort`. */
export function classifyComfortTier(tempC: number, apparentC: number): ComfortTier {
  if (!Number.isFinite(tempC) || !Number.isFinite(apparentC)) {
    throw new RangeError(`Non-finite temperature values: temp=${tempC}, apparent=${apparentC}`);
  }
  if (tempC <= COMFORT_THRESHOLDS_C.cold_wave_max_temp) return "cold_wave";
  if (tempC <= COMFORT_THRESHOLDS_C.cool_max_temp) return "cool";
  if (apparentC >= COMFORT_THRESHOLDS_C.extreme_heat_min_apparent) return "extreme_heat";
  if (apparentC >= COMFORT_THRESHOLDS_C.heat_caution_min_apparent) return "heat_caution";
  if (apparentC >= COMFORT_THRESHOLDS_C.muggy_min_apparent) return "muggy";
  return "comfortable";
}

/** Deterministic BMD 24-hour rainfall classifier matching `weather_sync.classify_rain_level`. */
export function classifyRainLevel(totalMm: number): RainLevel {
  if (!Number.isFinite(totalMm) || totalMm < 0) {
    throw new RangeError(`Invalid 24 h rainfall total: ${totalMm}`);
  }
  if (totalMm < RAIN_LEVEL_THRESHOLDS_MM.light_min) return "none";
  if (totalMm < RAIN_LEVEL_THRESHOLDS_MM.moderate_min) return "light";
  if (totalMm < RAIN_LEVEL_THRESHOLDS_MM.moderately_heavy_min) return "moderate";
  if (totalMm < RAIN_LEVEL_THRESHOLDS_MM.heavy_min) return "moderately_heavy";
  if (totalMm <= RAIN_LEVEL_THRESHOLDS_MM.heavy_max) return "heavy";
  return "very_heavy";
}

function isKnownWmoCode(code: number): code is WmoWeatherCode {
  return Object.prototype.hasOwnProperty.call(WMO_CODE_LABELS, code);
}

/** Deterministic WMO 4677 weather code to `{ en, bn }` label with safe fallback for unlisted codes. */
export function getWmoWeatherLabel(code: number): BilingualLabel {
  if (isKnownWmoCode(code)) {
    return WMO_CODE_LABELS[code];
  }
  if (code >= 95) return WMO_CODE_LABELS[95];
  if (code >= 80) return WMO_CODE_LABELS[80];
  if (code >= 61) return WMO_CODE_LABELS[61];
  if (code >= 51) return WMO_CODE_LABELS[51];
  if (code >= 45) return WMO_CODE_LABELS[45];
  return {
    en: `Weather Code ${code}`,
    bn: `আবহাওয়া কোড ${toBanglaDigits(code)}`,
  };
}

export function formatWmoWeatherCode(code: number, lang: WeatherLanguage): string {
  return getWmoWeatherLabel(code)[lang];
}

export function getRainLevelLabel(level: RainLevel): BilingualLabel {
  return RAIN_LEVEL_LABELS[level];
}

export function formatRainLevel(level: RainLevel, lang: WeatherLanguage): string {
  return RAIN_LEVEL_LABELS[level][lang];
}

export function getComfortTierLabel(tier: ComfortTier): BilingualLabel {
  return COMFORT_TIER_LABELS[tier];
}

export function formatComfortTier(tier: ComfortTier, lang: WeatherLanguage): string {
  return COMFORT_TIER_LABELS[tier][lang];
}

export function getWeatherDistrictDisplayName(
  district: { readonly name_en: string; readonly name_bn: string },
  lang: WeatherLanguage,
): string {
  return lang === "bn" ? district.name_bn || district.name_en : district.name_en || district.name_bn;
}

export interface RainVerdictInput {
  readonly rain_level_24h: RainLevel;
  readonly rain_24h_total_mm: number;
  readonly next_rain_in_hours: number | null;
  readonly max_rain_prob_24h: number;
}

/** Deterministic bilingual citizen rain verdict summary (`en` + `bn`). */
export function formatRainVerdict(input: RainVerdictInput): BilingualLabel {
  const label = RAIN_LEVEL_LABELS[input.rain_level_24h];
  const mmEn = formatWeatherNumber(input.rain_24h_total_mm, "en", 1);
  const mmBn = formatWeatherNumber(input.rain_24h_total_mm, "bn", 1);
  const probEn = formatWeatherNumber(input.max_rain_prob_24h, "en", 0);
  const probBn = formatWeatherNumber(input.max_rain_prob_24h, "bn", 0);

  if (input.next_rain_in_hours === null && input.rain_level_24h === "none") {
    return {
      en: `${label.en} — no rain expected in the next 48h (max chance ${probEn}%).`,
      bn: `${label.bn} — আগামী ৪৮ ঘণ্টায় বৃষ্টির সম্ভাবনা নেই (সর্বোচ্চ সম্ভাবনা ${probBn}%)।`,
    };
  }
  if (input.next_rain_in_hours === 0) {
    return {
      en: `${label.en} — rain likely now; ${mmEn} mm over 24h (up to ${probEn}% chance).`,
      bn: `${label.bn} — এখন বৃষ্টির সম্ভাবনা; ২৪ ঘণ্টায় ${mmBn} মিমি (সর্বোচ্চ ${probBn}% সম্ভাবনা)।`,
    };
  }
  if (input.next_rain_in_hours !== null) {
    const hrsEn = formatWeatherNumber(input.next_rain_in_hours, "en", 0);
    const hrsBn = formatWeatherNumber(input.next_rain_in_hours, "bn", 0);
    return {
      en: `${label.en} — next rain in ${hrsEn}h; ${mmEn} mm over 24h (up to ${probEn}% chance).`,
      bn: `${label.bn} — পরবর্তী বৃষ্টি ${hrsBn} ঘণ্টায়; ২৪ ঘণ্টায় ${mmBn} মিমি (সর্বোচ্চ ${probBn}% সম্ভাবনা)।`,
    };
  }
  return {
    en: `${label.en} — ${mmEn} mm over 24h (up to ${probEn}% chance).`,
    bn: `${label.bn} — ২৪ ঘণ্টায় ${mmBn} মিমি (সর্বোচ্চ ${probBn}% সম্ভাবনা)।`,
  };
}

export interface ComfortVerdictInput {
  readonly comfort_tier: ComfortTier;
  readonly temperature_c: number;
  readonly apparent_temperature_c: number;
  readonly relative_humidity_pct: number;
}

/** Deterministic bilingual citizen temperature & feels-like comfort verdict (`en` + `bn`). */
export function formatComfortVerdict(input: ComfortVerdictInput): BilingualLabel {
  const label = COMFORT_TIER_LABELS[input.comfort_tier];
  const tempEn = formatWeatherNumber(input.temperature_c, "en", 1);
  const tempBn = formatWeatherNumber(input.temperature_c, "bn", 1);
  const appEn = formatWeatherNumber(input.apparent_temperature_c, "en", 1);
  const appBn = formatWeatherNumber(input.apparent_temperature_c, "bn", 1);
  const humEn = formatWeatherNumber(input.relative_humidity_pct, "en", 0);
  const humBn = formatWeatherNumber(input.relative_humidity_pct, "bn", 0);

  return {
    en: `${label.en} — ${tempEn}°C, feels like ${appEn}°C (${humEn}% humidity).`,
    bn: `${label.bn} — ${tempBn}°সে, অনুভূত ${appBn}°সে (আর্দ্রতা ${humBn}%)।`,
  };
}
