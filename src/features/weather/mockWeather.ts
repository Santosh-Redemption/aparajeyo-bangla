import {
  RAIN_EVENT,
  WEATHER_FORECAST_HOURS,
  WEATHER_SUMMARY_WINDOW_HOURS,
} from "./contract/enums";
import {
  type WeatherDistrictDetailResponse,
  WeatherDistrictDetailResponseSchema,
  type WeatherDistrictSummary,
  type WeatherOverlay,
  type WeatherOverlayResponse,
  WeatherOverlayResponseSchema,
  WeatherOverlaySchema,
} from "./contract/schemas";
import { WEATHER_DISTRICTS_64, type WeatherDistrictMeta } from "./data/districts64";
import {
  classifyComfortTier,
  classifyRainLevel,
  formatBstTimestamp,
} from "./formatters";
import {
  toWeatherDistrictDetailResponse,
  toWeatherOverlayResponse,
} from "./transform";

const HOUR_MS = 3_600_000;
const BST_OFFSET_MS = 6 * HOUR_MS;

const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

interface RegionalClimateProfile {
  readonly baseTempC: number;
  readonly diurnalSwingC: number;
  readonly humidityBiasPct: number;
  readonly apparentOffsetC: number;
  readonly peakRainMm: number;
  readonly rainStartOffsetHours: number;
  readonly rainDurationHours: number;
}

/**
 * Deterministic regional Bangladesh climate profile derived from a district's ADM2_PCODE and coordinates:
 * - Sylhet / haor northeast (`BD60*`): frequent showers, moderate-to-heavy rainfall, cooler cloudy afternoons.
 * - Rajshahi / western dry zone (`lon < 89.3 && lat > 23.6`): hot afternoons, high apparent heat, low rain.
 * - Northern sub-Himalayan belt (`lat > 25.4`): milder temperatures, crisp mornings.
 * - Coastal Bay of Bengal belt (`lat < 22.8`): humid muggy air and coastal afternoon showers.
 * - Central floodplains (Dhaka / Mymensingh / Cumilla): warm humid with scattered passing showers.
 */
function profileForDistrict(d: WeatherDistrictMeta, index: number): RegionalClimateProfile {
  const [lon, lat] = d.centroid;
  const phase = index % 5;

  if (d.district_id.startsWith("BD60")) {
    return {
      baseTempC: 27.6 + (phase - 2) * 0.3,
      diurnalSwingC: 3.4,
      humidityBiasPct: 88,
      apparentOffsetC: 4.8,
      peakRainMm: 4.2 + (index % 3) * 1.4,
      rainStartOffsetHours: index % 2,
      rainDurationHours: 14,
    };
  }
  if (lon < 89.3 && lat > 23.6 && lat <= 25.4) {
    return {
      baseTempC: 33.8 + (phase - 2) * 0.4,
      diurnalSwingC: 4.8,
      humidityBiasPct: 58,
      apparentOffsetC: 5.4,
      peakRainMm: 0,
      rainStartOffsetHours: 36,
      rainDurationHours: 0,
    };
  }
  if (lat > 25.4) {
    return {
      baseTempC: 24.5 + (phase - 2) * 0.5,
      diurnalSwingC: 4.2,
      humidityBiasPct: 68,
      apparentOffsetC: 1.6,
      peakRainMm: phase === 0 ? 0.6 : 0,
      rainStartOffsetHours: 8,
      rainDurationHours: phase === 0 ? 3 : 0,
    };
  }
  if (lat < 22.8) {
    return {
      baseTempC: 30.2 + (phase - 2) * 0.3,
      diurnalSwingC: 3.6,
      humidityBiasPct: 82,
      apparentOffsetC: 5.8,
      peakRainMm: 1.6 + (index % 3) * 0.8,
      rainStartOffsetHours: 2 + (index % 4),
      rainDurationHours: 6,
    };
  }
  return {
    baseTempC: 30.8 + (phase - 2) * 0.35,
    diurnalSwingC: 4.1,
    humidityBiasPct: 74,
    apparentOffsetC: 4.4,
    peakRainMm: phase <= 1 ? 1.1 : 0,
    rainStartOffsetHours: 4 + (index % 5),
    rainDurationHours: phase <= 1 ? 4 : 0,
  };
}

function bstHourOfDay(epochMs: number): number {
  return new Date(epochMs + BST_OFFSET_MS).getUTCHours();
}

function buildDistrictMockSummary(
  d: WeatherDistrictMeta,
  index: number,
  hourlyStartMs: number,
  currentIdx: number,
): WeatherDistrictSummary {
  const profile = profileForDistrict(d, index);

  const precip: number[] = [];
  const prob: number[] = [];
  const temp: number[] = [];
  const apparent: number[] = [];
  const humidity: number[] = [];
  const uv: number[] = [];
  const wmo: number[] = [];
  const isDay: boolean[] = [];

  for (let h = 0; h < WEATHER_FORECAST_HOURS; h += 1) {
    const hourEpochMs = hourlyStartMs + h * HOUR_MS;
    const bstHour = bstHourOfDay(hourEpochMs);
    const dayFlag = bstHour >= 6 && bstHour < 18;
    // Peak warmth around 14:00 BST, coolest around 05:00 BST.
    const diurnalWave = Math.sin(((bstHour - 8) / 24) * 2 * Math.PI);
    const tC = round1(profile.baseTempC + profile.diurnalSwingC * diurnalWave);
    const hum = Math.round(clamp(profile.humidityBiasPct - diurnalWave * 11, 35, 97));

    const relFromCurrent = h - currentIdx;
    const inRainBand =
      profile.rainDurationHours > 0 &&
      relFromCurrent >= profile.rainStartOffsetHours &&
      relFromCurrent < profile.rainStartOffsetHours + profile.rainDurationHours;

    const bandProgress = inRainBand
      ? (relFromCurrent - profile.rainStartOffsetHours + 1) / (profile.rainDurationHours + 1)
      : 0;
    const rainMm = inRainBand
      ? round1(Math.max(0.3, profile.peakRainMm * Math.sin(bandProgress * Math.PI)))
      : 0;
    const rainProb = inRainBand
      ? Math.round(clamp(55 + bandProgress * 35, 55, 92))
      : Math.round(clamp(profile.peakRainMm > 0 ? 22 : 8, 5, 40));

    const appC = round1(tC + profile.apparentOffsetC * (hum / 80) - (rainMm > 1 ? 1.1 : 0));
    const solarCurve = dayFlag ? Math.sin(((bstHour - 6) / 12) * Math.PI) : 0;
    const uvVal = round1(clamp(solarCurve * (rainMm > 0 ? 4.5 : 9.5), 0, 12));

    let code = dayFlag ? 1 : 0;
    if (rainMm >= 4.0) code = 65;
    else if (rainMm >= 1.2) code = 63;
    else if (rainMm > 0) code = 61;
    else if (hum >= 82) code = 3;
    else if (hum >= 70) code = 2;

    precip.push(rainMm);
    prob.push(rainProb);
    temp.push(tC);
    apparent.push(appC);
    humidity.push(hum);
    uv.push(uvVal);
    wmo.push(code);
    isDay.push(dayFlag);
  }

  let nextRainInHours: number | null = null;
  for (let h = currentIdx; h < WEATHER_FORECAST_HOURS; h += 1) {
    if (
      precip[h] >= RAIN_EVENT.min_precipitation_mm ||
      prob[h] >= RAIN_EVENT.min_probability_pct
    ) {
      nextRainInHours = h - currentIdx;
      break;
    }
  }

  const windowPrecip = precip.slice(currentIdx, currentIdx + WEATHER_SUMMARY_WINDOW_HOURS);
  const windowProb = prob.slice(currentIdx, currentIdx + WEATHER_SUMMARY_WINDOW_HOURS);
  const rain24hTotal = round1(windowPrecip.reduce((acc, v) => acc + v, 0));
  const maxRainProb24h = Math.max(...windowProb);

  return {
    district_id: d.district_id,
    name_en: d.name_en,
    name_bn: d.name_bn,
    centroid: [d.centroid[0], d.centroid[1]],
    rain: {
      next_rain_in_hours: nextRainInHours,
      rain_24h_total_mm: rain24hTotal,
      max_rain_prob_24h: maxRainProb24h,
      rain_level_24h: classifyRainLevel(rain24hTotal),
      precipitation_mm: precip,
      precipitation_probability: prob,
    },
    comfort: {
      temperature_c: temp[currentIdx],
      apparent_temperature_c: apparent[currentIdx],
      relative_humidity_pct: humidity[currentIdx],
      uv_index: uv[currentIdx],
      weather_code: wmo[currentIdx],
      is_day: isDay[currentIdx],
      comfort_tier: classifyComfortTier(temp[currentIdx], apparent[currentIdx]),
      temperature_hourly_c: temp,
      apparent_temperature_hourly_c: apparent,
      relative_humidity_hourly_pct: humidity,
      uv_index_hourly: uv,
      weather_code_hourly: wmo,
      is_day_hourly: isDay,
    },
  };
}

let cachedBucketHour: number | null = null;
let cachedOverlay: WeatherOverlay | null = null;

/**
 * Synthesizes a realistic, deterministic 64-district `WeatherOverlay` in `Asia/Dhaka` (`+06:00`),
 * memoized per BST hour bucket and validated against `WeatherOverlaySchema`.
 */
export function buildStaticMockWeatherOverlay(nowEpochMs: number = Date.now()): WeatherOverlay {
  const bucketHour = Math.floor(nowEpochMs / HOUR_MS);
  if (cachedOverlay !== null && cachedBucketHour === bucketHour) {
    return cachedOverlay;
  }

  const hourlyStartMs = bucketHour * HOUR_MS;
  const issuedAtMs = hourlyStartMs;
  const districts = WEATHER_DISTRICTS_64.map((d, idx) =>
    buildDistrictMockSummary(d, idx, hourlyStartMs, 0),
  );

  const built = WeatherOverlaySchema.parse({
    overlay: "weather",
    schema_version: 1,
    issued_at: formatBstTimestamp(issuedAtMs),
    hourly_start: formatBstTimestamp(hourlyStartMs),
    forecast_hours: WEATHER_FORECAST_HOURS,
    timezone: "Asia/Dhaka",
    model: "best_match",
    districts,
  });

  cachedBucketHour = bucketHour;
  cachedOverlay = built;
  return built;
}

/** Realistic 64-district fallback for `GET /api/v1/weather/overlay`. */
export function getStaticMockWeatherOverlay(
  nowEpochMs: number = Date.now(),
): WeatherOverlayResponse {
  const overlay = buildStaticMockWeatherOverlay(nowEpochMs);
  return WeatherOverlayResponseSchema.parse(toWeatherOverlayResponse(overlay, nowEpochMs));
}

/** Realistic fallback for `GET /api/v1/weather/districts/:pcode` (returns null for unknown ADM2 codes). */
export function getStaticMockDistrictWeather(
  pcode: string,
  nowEpochMs: number = Date.now(),
): WeatherDistrictDetailResponse | null {
  const overlay = buildStaticMockWeatherOverlay(nowEpochMs);
  const detail = toWeatherDistrictDetailResponse(overlay, pcode);
  return detail === null ? null : WeatherDistrictDetailResponseSchema.parse(detail);
}
