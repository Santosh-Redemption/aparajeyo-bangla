import { z } from "zod";
import {
  COMFORT_TIERS,
  RAIN_LEVELS,
  WEATHER_DISTRICT_COUNT,
  WEATHER_ERROR_CODES,
  WEATHER_FORECAST_HOURS,
  WEATHER_SUMMARY_WINDOW_HOURS,
} from "./enums";

export const ADM2_PCODE_RE = /^BD\d{4}$/;
export const BST_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?\+06:00$/;

export const DistrictIdSchema = z.string().regex(ADM2_PCODE_RE);
export const BstTimestampSchema = z.string().regex(BST_ISO_RE);
export const LngLatSchema = z.tuple([z.number().gte(88).lte(93), z.number().gte(20.5).lte(26.8)]);

const PrecipitationMmSchema = z.number().gte(0);
const ProbabilityPctSchema = z.number().int().gte(0).lte(100);
const TemperatureCSchema = z.number().gte(-10).lte(60);
const UvIndexSchema = z.number().gte(0).lte(20);
const WmoCodeSchema = z.number().int().gte(0).lte(99);

export const BilingualTextSchema = z.object({
  en: z.string().min(1),
  bn: z.string().min(1),
});

/** One forecast hour for one district (row of weather_district_hourly). */
export const WeatherHourSchema = z.object({
  district_id: DistrictIdSchema,
  valid_at: BstTimestampSchema,
  temperature_2m: TemperatureCSchema,
  apparent_temperature: TemperatureCSchema,
  relative_humidity_2m: ProbabilityPctSchema,
  precipitation: PrecipitationMmSchema,
  precipitation_probability: ProbabilityPctSchema,
  uv_index: UvIndexSchema,
  weather_code: WmoCodeSchema,
  is_day: z.boolean(),
});

const hourlySeries = <T extends z.ZodType>(item: T) => z.array(item).length(WEATHER_FORECAST_HOURS);
const windowSeries = <T extends z.ZodType>(item: T) => z.array(item).length(WEATHER_SUMMARY_WINDOW_HOURS);

/** Rain Forecast (বৃষ্টিপাতের পূর্বাভাস). Hourly arrays start at `hourly_start`, one entry per hour. */
export const WeatherRainSummarySchema = z.object({
  /** Hours from the current hour to the first rain hour; 0 = raining now; null = no rain in 48 h. */
  next_rain_in_hours: z.number().int().gte(0).lt(WEATHER_FORECAST_HOURS).nullable(),
  rain_24h_total_mm: PrecipitationMmSchema,
  max_rain_prob_24h: ProbabilityPctSchema,
  rain_level_24h: z.enum(RAIN_LEVELS),
  precipitation_mm: hourlySeries(PrecipitationMmSchema),
  precipitation_probability: hourlySeries(ProbabilityPctSchema),
});

/** Temperature & Feels-Like Comfort (তাপমাত্রা ও অনুভূত তাপমাত্রা), current hour + 48h series. */
export const WeatherComfortSummarySchema = z.object({
  temperature_c: TemperatureCSchema,
  apparent_temperature_c: TemperatureCSchema,
  relative_humidity_pct: ProbabilityPctSchema,
  uv_index: UvIndexSchema,
  weather_code: WmoCodeSchema,
  is_day: z.boolean(),
  comfort_tier: z.enum(COMFORT_TIERS),
  temperature_hourly_c: hourlySeries(TemperatureCSchema),
  apparent_temperature_hourly_c: hourlySeries(TemperatureCSchema),
  relative_humidity_hourly_pct: hourlySeries(ProbabilityPctSchema),
  uv_index_hourly: hourlySeries(UvIndexSchema),
  weather_code_hourly: hourlySeries(WmoCodeSchema),
  is_day_hourly: hourlySeries(z.boolean()),
});

export const WeatherDistrictSummarySchema = z.object({
  district_id: DistrictIdSchema,
  name_en: z.string().min(1),
  name_bn: z.string().min(1),
  centroid: LngLatSchema,
  rain: WeatherRainSummarySchema,
  comfort: WeatherComfortSummarySchema,
});

/** The 64-district payload cached in Valkey at `weather:overlay:v1` by `weather_sync.py`. */
export const WeatherOverlaySchema = z.object({
  overlay: z.literal("weather"),
  schema_version: z.literal(1),
  issued_at: BstTimestampSchema,
  hourly_start: BstTimestampSchema,
  forecast_hours: z.literal(WEATHER_FORECAST_HOURS),
  timezone: z.literal("Asia/Dhaka"),
  model: z.literal("best_match"),
  districts: z.array(WeatherDistrictSummarySchema).length(WEATHER_DISTRICT_COUNT),
}).refine(
  (o) => new Set(o.districts.map((d) => d.district_id)).size === o.districts.length,
  { message: "district_id values must be unique" },
);

// --------------------------------------------------------------------------- HTTP Serving DTOs (Phase 2)

/** Compact 24h hourly tuple `[precip_mm, precip_prob, temp_c, apparent_c, weather_code]`. */
export const WeatherCompactHourTupleSchema = z.tuple([
  PrecipitationMmSchema,
  ProbabilityPctSchema,
  TemperatureCSchema,
  TemperatureCSchema,
  WmoCodeSchema,
]);

/** One district item in `GET /api/v1/weather/overlay`. */
export const WeatherOverlayDistrictSchema = z.object({
  district_id: DistrictIdSchema,
  name_en: z.string().min(1),
  name_bn: z.string().min(1),
  centroid: LngLatSchema,
  next_rain_in_hours: z.number().int().gte(0).lt(WEATHER_FORECAST_HOURS).nullable(),
  rain_24h_total_mm: PrecipitationMmSchema,
  max_rain_prob_24h: ProbabilityPctSchema,
  rain_level_24h: z.enum(RAIN_LEVELS),
  temperature_c: TemperatureCSchema,
  apparent_temperature_c: TemperatureCSchema,
  relative_humidity_pct: ProbabilityPctSchema,
  uv_index: UvIndexSchema,
  weather_code: WmoCodeSchema,
  is_day: z.boolean(),
  comfort_tier: z.enum(COMFORT_TIERS),
  hourly_24h: windowSeries(WeatherCompactHourTupleSchema),
});

/** Response schema for `GET /api/v1/weather/overlay`. */
export const WeatherOverlayResponseSchema = z.object({
  overlay: z.literal("weather"),
  schema_version: z.literal(1),
  issued_at: BstTimestampSchema,
  window_start: BstTimestampSchema,
  window_hours: z.literal(WEATHER_SUMMARY_WINDOW_HOURS),
  timezone: z.literal("Asia/Dhaka"),
  districts: z.array(WeatherOverlayDistrictSchema).length(WEATHER_DISTRICT_COUNT),
}).refine(
  (o) => new Set(o.districts.map((d) => d.district_id)).size === o.districts.length,
  { message: "district_id values must be unique" },
);

/** Structured bilingual verdict tokens & copy for `GET /api/v1/weather/districts/:pcode`. */
export const WeatherDistrictVerdictSchema = z.object({
  rain_level_24h: z.enum(RAIN_LEVELS),
  rain_label: BilingualTextSchema,
  rain_24h_total_mm: PrecipitationMmSchema,
  max_rain_prob_24h: ProbabilityPctSchema,
  next_rain_in_hours: z.number().int().gte(0).lt(WEATHER_FORECAST_HOURS).nullable(),
  rain_summary: BilingualTextSchema,
  comfort_tier: z.enum(COMFORT_TIERS),
  comfort_label: BilingualTextSchema,
  temperature_c: TemperatureCSchema,
  apparent_temperature_c: TemperatureCSchema,
  relative_humidity_pct: ProbabilityPctSchema,
  uv_index: UvIndexSchema,
  weather_code: WmoCodeSchema,
  weather_label: BilingualTextSchema,
  is_day: z.boolean(),
  comfort_summary: BilingualTextSchema,
});

/** One point in the 48h series returned by `GET /api/v1/weather/districts/:pcode`. */
export const WeatherDistrictHourPointSchema = z.object({
  valid_at: BstTimestampSchema,
  precipitation: PrecipitationMmSchema,
  precipitation_probability: ProbabilityPctSchema,
  temperature_2m: TemperatureCSchema,
  apparent_temperature: TemperatureCSchema,
  relative_humidity_2m: ProbabilityPctSchema,
  uv_index: UvIndexSchema,
  weather_code: WmoCodeSchema,
  is_day: z.boolean(),
});

/** Response schema for `GET /api/v1/weather/districts/:pcode` (strictly weather-only). */
export const WeatherDistrictDetailResponseSchema = z.object({
  overlay: z.literal("weather"),
  schema_version: z.literal(1),
  district_id: DistrictIdSchema,
  name_en: z.string().min(1),
  name_bn: z.string().min(1),
  centroid: LngLatSchema,
  issued_at: BstTimestampSchema,
  hourly_start: BstTimestampSchema,
  forecast_hours: z.literal(WEATHER_FORECAST_HOURS),
  timezone: z.literal("Asia/Dhaka"),
  verdict: WeatherDistrictVerdictSchema,
  hourly_48h: hourlySeries(WeatherDistrictHourPointSchema),
});

/** Response schema for `GET /api/v1/weather/health`. */
export const WeatherHealthResponseSchema = z.object({
  status: z.enum(["ok", "down"]),
  overlay: z.literal("weather"),
  db: z.enum(["ok", "down"]),
  cache: z.enum(["ok", "degraded"]),
  epoch: z.number().int().nonnegative().nullable(),
  issued_at: BstTimestampSchema.nullable(),
});

/** Error envelope returned by all non-2xx Hono Weather API responses. */
export const WeatherApiErrorResponseSchema = z.object({
  error: z.object({
    code: z.enum(WEATHER_ERROR_CODES),
    message: z.string().min(1),
  }),
});

export type BilingualText = z.infer<typeof BilingualTextSchema>;
export type WeatherHour = z.infer<typeof WeatherHourSchema>;
export type WeatherRainSummary = z.infer<typeof WeatherRainSummarySchema>;
export type WeatherComfortSummary = z.infer<typeof WeatherComfortSummarySchema>;
export type WeatherDistrictSummary = z.infer<typeof WeatherDistrictSummarySchema>;
export type WeatherOverlay = z.infer<typeof WeatherOverlaySchema>;
export type WeatherCompactHourTuple = z.infer<typeof WeatherCompactHourTupleSchema>;
export type WeatherOverlayDistrict = z.infer<typeof WeatherOverlayDistrictSchema>;
export type WeatherOverlayResponse = z.infer<typeof WeatherOverlayResponseSchema>;
export type WeatherDistrictVerdict = z.infer<typeof WeatherDistrictVerdictSchema>;
export type WeatherDistrictHourPoint = z.infer<typeof WeatherDistrictHourPointSchema>;
export type WeatherDistrictDetailResponse = z.infer<typeof WeatherDistrictDetailResponseSchema>;
export type WeatherHealthResponse = z.infer<typeof WeatherHealthResponseSchema>;
export type WeatherApiErrorResponse = z.infer<typeof WeatherApiErrorResponseSchema>;
