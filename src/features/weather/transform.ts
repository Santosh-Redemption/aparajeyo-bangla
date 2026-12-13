import {
  WEATHER_FORECAST_HOURS,
  WEATHER_SUMMARY_WINDOW_HOURS,
} from "./contract/enums";
import type {
  WeatherCompactHourTuple,
  WeatherDistrictDetailResponse,
  WeatherDistrictHourPoint,
  WeatherDistrictSummary,
  WeatherOverlay,
  WeatherOverlayDistrict,
  WeatherOverlayResponse,
} from "./contract/schemas";
import {
  formatBstTimestamp,
  formatComfortVerdict,
  formatRainVerdict,
  getComfortTierLabel,
  getRainLevelLabel,
  getWmoWeatherLabel,
} from "./formatters";

const HOUR_MS = 3_600_000;

/**
 * Picks the start index of the 24h window inside the 48h series.
 * Clamped to `[0, 24]` so slightly older cached snapshots still yield a full 24h tuple array.
 */
export function resolve24hStartIndex(hourlyStartIso: string, referenceEpochMs: number): number {
  const startMs = Date.parse(hourlyStartIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(referenceEpochMs)) return 0;
  const elapsedHours = Math.floor((referenceEpochMs - startMs) / HOUR_MS);
  const maxStart = WEATHER_FORECAST_HOURS - WEATHER_SUMMARY_WINDOW_HOURS;
  if (elapsedHours <= 0) return 0;
  if (elapsedHours >= maxStart) return maxStart;
  return elapsedHours;
}

function mapDistrictToOverlayItem(
  d: WeatherDistrictSummary,
  startIdx: number,
): WeatherOverlayDistrict {
  const hourly24h: WeatherCompactHourTuple[] = [];
  for (let offset = 0; offset < WEATHER_SUMMARY_WINDOW_HOURS; offset += 1) {
    const idx = startIdx + offset;
    hourly24h.push([
      d.rain.precipitation_mm[idx] ?? 0,
      d.rain.precipitation_probability[idx] ?? 0,
      d.comfort.temperature_hourly_c[idx] ?? d.comfort.temperature_c,
      d.comfort.apparent_temperature_hourly_c[idx] ?? d.comfort.apparent_temperature_c,
      d.comfort.weather_code_hourly[idx] ?? d.comfort.weather_code,
    ]);
  }

  return {
    district_id: d.district_id,
    name_en: d.name_en,
    name_bn: d.name_bn,
    centroid: [d.centroid[0], d.centroid[1]],
    next_rain_in_hours: d.rain.next_rain_in_hours,
    rain_24h_total_mm: d.rain.rain_24h_total_mm,
    max_rain_prob_24h: d.rain.max_rain_prob_24h,
    rain_level_24h: d.rain.rain_level_24h,
    temperature_c: d.comfort.temperature_c,
    apparent_temperature_c: d.comfort.apparent_temperature_c,
    relative_humidity_pct: d.comfort.relative_humidity_pct,
    uv_index: d.comfort.uv_index,
    weather_code: d.comfort.weather_code,
    is_day: d.comfort.is_day,
    comfort_tier: d.comfort.comfort_tier,
    hourly_24h: hourly24h,
  };
}

/** Projects the stored 64-district `WeatherOverlay` into the `GET /api/v1/weather/overlay` DTO. */
export function toWeatherOverlayResponse(
  overlay: WeatherOverlay,
  nowEpochMs?: number,
): WeatherOverlayResponse {
  const referenceMs = nowEpochMs ?? Date.parse(overlay.issued_at);
  const startIdx = resolve24hStartIndex(overlay.hourly_start, referenceMs);
  const windowStartMs = Date.parse(overlay.hourly_start) + startIdx * HOUR_MS;

  return {
    overlay: "weather",
    schema_version: 1,
    issued_at: overlay.issued_at,
    window_start: formatBstTimestamp(windowStartMs),
    window_hours: WEATHER_SUMMARY_WINDOW_HOURS,
    timezone: "Asia/Dhaka",
    districts: overlay.districts.map((d) => mapDistrictToOverlayItem(d, startIdx)),
  };
}

/** Projects one district from `WeatherOverlay` into `GET /api/v1/weather/districts/:pcode`, or null if absent. */
export function toWeatherDistrictDetailResponse(
  overlay: WeatherOverlay,
  pcode: string,
): WeatherDistrictDetailResponse | null {
  const found = overlay.districts.find((d) => d.district_id === pcode);
  if (!found) return null;

  const startMs = Date.parse(overlay.hourly_start);
  const hourly48h: WeatherDistrictHourPoint[] = [];
  for (let h = 0; h < WEATHER_FORECAST_HOURS; h += 1) {
    hourly48h.push({
      valid_at: formatBstTimestamp(startMs + h * HOUR_MS),
      precipitation: found.rain.precipitation_mm[h] ?? 0,
      precipitation_probability: found.rain.precipitation_probability[h] ?? 0,
      temperature_2m: found.comfort.temperature_hourly_c[h] ?? found.comfort.temperature_c,
      apparent_temperature:
        found.comfort.apparent_temperature_hourly_c[h] ?? found.comfort.apparent_temperature_c,
      relative_humidity_2m:
        found.comfort.relative_humidity_hourly_pct[h] ?? found.comfort.relative_humidity_pct,
      uv_index: found.comfort.uv_index_hourly[h] ?? found.comfort.uv_index,
      weather_code: found.comfort.weather_code_hourly[h] ?? found.comfort.weather_code,
      is_day: found.comfort.is_day_hourly[h] ?? found.comfort.is_day,
    });
  }

  return {
    overlay: "weather",
    schema_version: 1,
    district_id: found.district_id,
    name_en: found.name_en,
    name_bn: found.name_bn,
    centroid: [found.centroid[0], found.centroid[1]],
    issued_at: overlay.issued_at,
    hourly_start: overlay.hourly_start,
    forecast_hours: WEATHER_FORECAST_HOURS,
    timezone: "Asia/Dhaka",
    verdict: {
      rain_level_24h: found.rain.rain_level_24h,
      rain_label: getRainLevelLabel(found.rain.rain_level_24h),
      rain_24h_total_mm: found.rain.rain_24h_total_mm,
      max_rain_prob_24h: found.rain.max_rain_prob_24h,
      next_rain_in_hours: found.rain.next_rain_in_hours,
      rain_summary: formatRainVerdict({
        rain_level_24h: found.rain.rain_level_24h,
        rain_24h_total_mm: found.rain.rain_24h_total_mm,
        next_rain_in_hours: found.rain.next_rain_in_hours,
        max_rain_prob_24h: found.rain.max_rain_prob_24h,
      }),
      comfort_tier: found.comfort.comfort_tier,
      comfort_label: getComfortTierLabel(found.comfort.comfort_tier),
      temperature_c: found.comfort.temperature_c,
      apparent_temperature_c: found.comfort.apparent_temperature_c,
      relative_humidity_pct: found.comfort.relative_humidity_pct,
      uv_index: found.comfort.uv_index,
      weather_code: found.comfort.weather_code,
      weather_label: getWmoWeatherLabel(found.comfort.weather_code),
      is_day: found.comfort.is_day,
      comfort_summary: formatComfortVerdict({
        comfort_tier: found.comfort.comfort_tier,
        temperature_c: found.comfort.temperature_c,
        apparent_temperature_c: found.comfort.apparent_temperature_c,
        relative_humidity_pct: found.comfort.relative_humidity_pct,
      }),
    },
    hourly_48h: hourly48h,
  };
}
