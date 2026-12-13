import {
  type ComfortTier,
  type RainLevel,
  WEATHER_DISTRICT_COUNT,
  WEATHER_FORECAST_HOURS,
} from "../contract/enums";
import {
  type WeatherDistrictSummary,
  type WeatherOverlay,
  WeatherOverlaySchema,
} from "../contract/schemas";
import { formatBstTimestamp } from "../formatters";
import type { PgPool } from "./db";

export interface WeatherDbHealth {
  readonly issuedAt: string | null;
}

export interface WeatherRepository {
  readHealth(): Promise<WeatherDbHealth>;
  loadOverlay(): Promise<WeatherOverlay | null>;
}

interface SummaryRow {
  readonly district_id: string;
  readonly name_en: string;
  readonly name_bn: string;
  readonly lon: number;
  readonly lat: number;
  readonly issued_at: Date | string;
  readonly hourly_start: Date | string;
  readonly next_rain_in_hours: number | null;
  readonly rain_24h_total_mm: number;
  readonly max_rain_prob_24h: number;
  readonly rain_level_24h: RainLevel;
  readonly temperature_c: number;
  readonly apparent_temperature_c: number;
  readonly relative_humidity_pct: number;
  readonly uv_index: number;
  readonly weather_code: number;
  readonly is_day: boolean;
  readonly comfort_tier: ComfortTier;
}

interface HourlyRow {
  readonly district_id: string;
  readonly valid_at: Date | string;
  readonly temperature_2m: number;
  readonly apparent_temperature: number;
  readonly relative_humidity_2m: number;
  readonly precipitation: number;
  readonly precipitation_probability: number;
  readonly uv_index: number;
  readonly weather_code: number;
  readonly is_day: boolean;
}

const round1 = (value: number) => Math.round(Number(value) * 10) / 10;
const round4 = (value: number) => Math.round(Number(value) * 10_000) / 10_000;
const toEpochMs = (value: Date | string) =>
  value instanceof Date ? value.getTime() : Date.parse(value);

export function createWeatherRepository(sql: PgPool): WeatherRepository {
  return {
    async readHealth(): Promise<WeatherDbHealth> {
      const rows = await sql<{ readonly issued_at: Date | string | null }[]>`
        SELECT MAX(issued_at) AS issued_at FROM weather_district_summary
      `;
      const raw = rows[0]?.issued_at ?? null;
      return {
        issuedAt: raw === null ? null : formatBstTimestamp(toEpochMs(raw)),
      };
    },

    async loadOverlay(): Promise<WeatherOverlay | null> {
      const summaryRows = await sql<SummaryRow[]>`
        SELECT
          district_id,
          name_en,
          name_bn,
          ST_X(centroid)::double precision AS lon,
          ST_Y(centroid)::double precision AS lat,
          issued_at,
          hourly_start,
          next_rain_in_hours,
          rain_24h_total_mm,
          max_rain_prob_24h,
          rain_level_24h,
          temperature_c,
          apparent_temperature_c,
          relative_humidity_pct,
          uv_index,
          weather_code,
          is_day,
          comfort_tier
        FROM weather_district_summary
        ORDER BY district_id ASC
      `;

      if (summaryRows.length !== WEATHER_DISTRICT_COUNT) {
        return null;
      }

      const hourlyStartMs = toEpochMs(summaryRows[0].hourly_start);
      const issuedAtMs = toEpochMs(summaryRows[0].issued_at);
      const hourlyEndMs = hourlyStartMs + WEATHER_FORECAST_HOURS * 3_600_000;

      const hourlyRows = await sql<HourlyRow[]>`
        SELECT
          district_id,
          valid_at,
          temperature_2m,
          apparent_temperature,
          relative_humidity_2m,
          precipitation,
          precipitation_probability,
          uv_index,
          weather_code,
          is_day
        FROM weather_district_hourly
        WHERE valid_at >= ${new Date(hourlyStartMs)}
          AND valid_at < ${new Date(hourlyEndMs)}
        ORDER BY district_id ASC, valid_at ASC
      `;

      const byDistrict = new Map<string, HourlyRow[]>();
      for (const row of hourlyRows) {
        const list = byDistrict.get(row.district_id);
        if (list) list.push(row);
        else byDistrict.set(row.district_id, [row]);
      }

      const districts: WeatherDistrictSummary[] = [];
      for (const s of summaryRows) {
        const hours = byDistrict.get(s.district_id);
        if (!hours || hours.length !== WEATHER_FORECAST_HOURS) {
          return null;
        }
        districts.push({
          district_id: s.district_id,
          name_en: s.name_en,
          name_bn: s.name_bn,
          centroid: [round4(s.lon), round4(s.lat)],
          rain: {
            next_rain_in_hours:
              s.next_rain_in_hours === null ? null : Number(s.next_rain_in_hours),
            rain_24h_total_mm: round1(s.rain_24h_total_mm),
            max_rain_prob_24h: Math.round(Number(s.max_rain_prob_24h)),
            rain_level_24h: s.rain_level_24h,
            precipitation_mm: hours.map((h) => round1(h.precipitation)),
            precipitation_probability: hours.map((h) =>
              Math.round(Number(h.precipitation_probability)),
            ),
          },
          comfort: {
            temperature_c: round1(s.temperature_c),
            apparent_temperature_c: round1(s.apparent_temperature_c),
            relative_humidity_pct: Math.round(Number(s.relative_humidity_pct)),
            uv_index: round1(s.uv_index),
            weather_code: Math.round(Number(s.weather_code)),
            is_day: Boolean(s.is_day),
            comfort_tier: s.comfort_tier,
            temperature_hourly_c: hours.map((h) => round1(h.temperature_2m)),
            apparent_temperature_hourly_c: hours.map((h) => round1(h.apparent_temperature)),
            relative_humidity_hourly_pct: hours.map((h) =>
              Math.round(Number(h.relative_humidity_2m)),
            ),
            uv_index_hourly: hours.map((h) => round1(h.uv_index)),
            weather_code_hourly: hours.map((h) => Math.round(Number(h.weather_code))),
            is_day_hourly: hours.map((h) => Boolean(h.is_day)),
          },
        });
      }

      return WeatherOverlaySchema.parse({
        overlay: "weather",
        schema_version: 1,
        issued_at: formatBstTimestamp(issuedAtMs),
        hourly_start: formatBstTimestamp(hourlyStartMs),
        forecast_hours: WEATHER_FORECAST_HOURS,
        timezone: "Asia/Dhaka",
        model: "best_match",
        districts,
      });
    },
  };
}
