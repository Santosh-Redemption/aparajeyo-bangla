/**
 * Weather overlay enums (Phase 1 & 2). Mirrors contract/weather_enums.json, which the Python worker reads.
 * Change both files together, then refresh contract/contract.lock.
 */

export const WEATHER_METRICS = ["rain", "comfort"] as const;

/** Temperature & feels-like comfort tiers, coldest to hottest. */
export const COMFORT_TIERS = [
  "cold_wave", "cool", "comfortable", "muggy", "heat_caution", "extreme_heat",
] as const;

/**
 * Tier rules, evaluated in order (°C):
 * temp <= 10 cold_wave; temp <= 18 cool; then by apparent temperature:
 * < 32 comfortable; < 38 muggy; < 42 heat_caution; >= 42 extreme_heat.
 */
export const COMFORT_THRESHOLDS_C = {
  cold_wave_max_temp: 10,
  cool_max_temp: 18,
  muggy_min_apparent: 32,
  heat_caution_min_apparent: 38,
  extreme_heat_min_apparent: 42,
} as const;

/** BMD 24-hour rainfall categories with gapless decimal boundaries. */
export const RAIN_LEVELS = [
  "none", "light", "moderate", "moderately_heavy", "heavy", "very_heavy",
] as const;

/**
 * Rules on the 24 h total rounded to 0.1 mm:
 * < 0.2 none; < 11 light; < 23 moderate; < 44 moderately_heavy; <= 88 heavy; > 88 very_heavy.
 */
export const RAIN_LEVEL_THRESHOLDS_MM = {
  light_min: 0.2,
  moderate_min: 11,
  moderately_heavy_min: 23,
  heavy_min: 44,
  heavy_max: 88,
} as const;

/** An hour counts as rain when precipitation >= 0.1 mm or probability >= 50 %. */
export const RAIN_EVENT = { min_precipitation_mm: 0.1, min_probability_pct: 50 } as const;

export const WEATHER_FORECAST_HOURS = 48;
export const WEATHER_SUMMARY_WINDOW_HOURS = 24;
export const WEATHER_DISTRICT_COUNT = 64;

/** Closed error codes returned by the Hono Weather API (`{ error: { code, message } }`). */
export const WEATHER_ERROR_CODES = [
  "INVALID_DISTRICT",
  "DISTRICT_NOT_FOUND",
  "WEATHER_UNAVAILABLE",
  "NOT_FOUND",
  "INTERNAL_ERROR",
] as const;

/** Standard Open-Meteo WMO 4677 weather interpretation codes. */
export const WMO_WEATHER_CODES = [
  0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99,
] as const;

export type WeatherMetric = (typeof WEATHER_METRICS)[number];
export type ComfortTier = (typeof COMFORT_TIERS)[number];
export type RainLevel = (typeof RAIN_LEVELS)[number];
export type WeatherErrorCode = (typeof WEATHER_ERROR_CODES)[number];
export type WmoWeatherCode = (typeof WMO_WEATHER_CODES)[number];
export type BilingualLabel = { readonly en: string; readonly bn: string };

export const WEATHER_METRIC_LABELS: Record<WeatherMetric, BilingualLabel> = {
  rain: { en: "Rain Forecast", bn: "বৃষ্টিপাতের পূর্বাভাস" },
  comfort: { en: "Temperature & Feels-Like", bn: "তাপমাত্রা ও অনুভূত তাপমাত্রা" },
};

export const COMFORT_TIER_LABELS: Record<ComfortTier, BilingualLabel> = {
  cold_wave: { en: "Cold Wave", bn: "শৈত্যপ্রবাহ" },
  cool: { en: "Cool", bn: "শীতল" },
  comfortable: { en: "Comfortable", bn: "আরামদায়ক" },
  muggy: { en: "Muggy", bn: "ভ্যাপসা গরম" },
  heat_caution: { en: "Heat Caution", bn: "তাপ সতর্কতা" },
  extreme_heat: { en: "Extreme Heat", bn: "চরম গরম" },
};

export const RAIN_LEVEL_LABELS: Record<RainLevel, BilingualLabel> = {
  none: { en: "Dry", bn: "শুষ্ক" },
  light: { en: "Light Rain", bn: "হালকা বৃষ্টি" },
  moderate: { en: "Moderate Rain", bn: "মাঝারি বৃষ্টি" },
  moderately_heavy: { en: "Moderately Heavy", bn: "মাঝারি ভারী বৃষ্টি" },
  heavy: { en: "Heavy Rain", bn: "ভারী বৃষ্টি" },
  very_heavy: { en: "Very Heavy Rain", bn: "অতি ভারী বৃষ্টি" },
};

export const WMO_CODE_LABELS: Record<WmoWeatherCode, BilingualLabel> = {
  0: { en: "Clear Sky", bn: "পরিষ্কার আকাশ" },
  1: { en: "Mainly Clear", bn: "প্রায় পরিষ্কার আকাশ" },
  2: { en: "Partly Cloudy", bn: "আংশিক মেঘলা" },
  3: { en: "Overcast", bn: "মেঘাচ্ছন্ন" },
  45: { en: "Fog", bn: "কুয়াশা" },
  48: { en: "Dense Rime Fog", bn: "ঘন কুয়াশা" },
  51: { en: "Light Drizzle", bn: "হালকা গুঁড়ি গুঁড়ি বৃষ্টি" },
  53: { en: "Moderate Drizzle", bn: "মাঝারি গুঁড়ি গুঁড়ি বৃষ্টি" },
  55: { en: "Dense Drizzle", bn: "ঘন গুঁড়ি গুঁড়ি বৃষ্টি" },
  56: { en: "Light Freezing Drizzle", bn: "হালকা হিমশীতল গুঁড়ি বৃষ্টি" },
  57: { en: "Dense Freezing Drizzle", bn: "ঘন হিমশীতল গুঁড়ি বৃষ্টি" },
  61: { en: "Slight Rain", bn: "সামান্য বৃষ্টি" },
  63: { en: "Moderate Rain", bn: "মাঝারি বৃষ্টি" },
  65: { en: "Heavy Rain", bn: "ভারী বৃষ্টি" },
  66: { en: "Light Freezing Rain", bn: "হালকা হিমশীতল বৃষ্টি" },
  67: { en: "Heavy Freezing Rain", bn: "ভারী হিমশীতল বৃষ্টি" },
  71: { en: "Slight Snowfall", bn: "সামান্য তুষারপাত" },
  73: { en: "Moderate Snowfall", bn: "মাঝারি তুষারপাত" },
  75: { en: "Heavy Snowfall", bn: "ভারী তুষারপাত" },
  77: { en: "Snow Grains", bn: "তুষার কণা" },
  80: { en: "Light Rain Showers", bn: "হালকা দমকা বৃষ্টি" },
  81: { en: "Moderate Rain Showers", bn: "মাঝারি দমকা বৃষ্টি" },
  82: { en: "Heavy Rain Showers", bn: "প্রবল বর্ষণ" },
  85: { en: "Light Snow Showers", bn: "হালকা দমকা তুষারপাত" },
  86: { en: "Heavy Snow Showers", bn: "ভারী দমকা তুষারপাত" },
  95: { en: "Thunderstorm", bn: "বজ্রসহ বৃষ্টি" },
  96: { en: "Thunderstorm with Light Hail", bn: "হালকা শিলাবৃষ্টিসহ বজ্রঝড়" },
  99: { en: "Thunderstorm with Heavy Hail", bn: "ভারী শিলাবৃষ্টিসহ বজ্রঝড়" },
};
