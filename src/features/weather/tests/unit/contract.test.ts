import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  COMFORT_THRESHOLDS_C,
  COMFORT_TIER_LABELS,
  COMFORT_TIERS,
  RAIN_EVENT,
  RAIN_LEVEL_LABELS,
  RAIN_LEVEL_THRESHOLDS_MM,
  RAIN_LEVELS,
  WEATHER_DISTRICT_COUNT,
  WEATHER_FORECAST_HOURS,
  WEATHER_SUMMARY_WINDOW_HOURS,
  WeatherHourSchema,
  WeatherOverlaySchema,
} from "@/features/weather";

const CONTRACT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "contract");

describe("weather contract (Zod 4 & lock parity)", () => {
  it("matches every SHA-256 entry in contract.lock", () => {
    const lockText = readFileSync(join(CONTRACT_DIR, "contract.lock"), "utf8").trim();
    const lines = lockText.split(/\r?\n/);
    assert.equal(lines.length, 3);

    for (const line of lines) {
      const [expectedHash, relPath] = line.trim().split(/\s+/);
      const actualHash = createHash("sha256")
        .update(readFileSync(join(CONTRACT_DIR, relPath)))
        .digest("hex");
      assert.equal(actualHash, expectedHash);
    }
  });

  it("keeps enums.ts and weather_enums.json identical", () => {
    const json = JSON.parse(readFileSync(join(CONTRACT_DIR, "weather_enums.json"), "utf8"));
    assert.deepEqual(json.comfort_tiers, [...COMFORT_TIERS]);
    assert.deepEqual(json.comfort_thresholds_c, COMFORT_THRESHOLDS_C);
    assert.deepEqual(json.rain_levels, [...RAIN_LEVELS]);
    assert.deepEqual(json.rain_level_thresholds_mm, RAIN_LEVEL_THRESHOLDS_MM);
    assert.deepEqual(json.rain_event, RAIN_EVENT);
    assert.equal(json.forecast_hours, WEATHER_FORECAST_HOURS);
    assert.equal(json.summary_window_hours, WEATHER_SUMMARY_WINDOW_HOURS);
    assert.equal(json.district_count, WEATHER_DISTRICT_COUNT);

    for (const tier of COMFORT_TIERS) {
      assert.ok(COMFORT_TIER_LABELS[tier].en.length > 0);
      assert.ok(COMFORT_TIER_LABELS[tier].bn.length > 0);
    }
    for (const level of RAIN_LEVELS) {
      assert.ok(RAIN_LEVEL_LABELS[level].en.length > 0);
      assert.ok(RAIN_LEVEL_LABELS[level].bn.length > 0);
    }
  });

  it("validates 64-district Asia/Dhaka overlay and rejects UTC or duplicate districts", () => {
    const districts = Array.from({ length: 64 }, (_, idx) => ({
      district_id: `BD${String(1001 + idx).padStart(4, "0")}`,
      name_en: `District ${idx + 1}`,
      name_bn: `জেলা ${idx + 1}`,
      centroid: [90.4, 23.7] as [number, number],
      rain: {
        next_rain_in_hours: 0,
        rain_24h_total_mm: 96.0,
        max_rain_prob_24h: 90,
        rain_level_24h: "very_heavy" as const,
        precipitation_mm: Array<number>(48).fill(4.0),
        precipitation_probability: Array<number>(48).fill(90),
      },
      comfort: {
        temperature_c: 39.0,
        apparent_temperature_c: 44.0,
        relative_humidity_pct: 52,
        uv_index: 10.5,
        weather_code: 1,
        is_day: true,
        comfort_tier: "extreme_heat" as const,
        temperature_hourly_c: Array<number>(48).fill(39.0),
        apparent_temperature_hourly_c: Array<number>(48).fill(44.0),
        relative_humidity_hourly_pct: Array<number>(48).fill(52),
        uv_index_hourly: Array<number>(48).fill(10.5),
        weather_code_hourly: Array<number>(48).fill(1),
        is_day_hourly: Array<boolean>(48).fill(true),
      },
    }));

    const parsed = WeatherOverlaySchema.safeParse({
      overlay: "weather",
      schema_version: 1,
      issued_at: "2026-07-15T12:00:00+06:00",
      hourly_start: "2026-07-15T00:00:00+06:00",
      forecast_hours: 48,
      timezone: "Asia/Dhaka",
      model: "best_match",
      districts,
    });
    assert.equal(parsed.success, true);

    const utcHour = WeatherHourSchema.safeParse({
      district_id: "BD3026",
      valid_at: "2026-07-15T06:00:00Z",
      temperature_2m: 9.0,
      apparent_temperature: 7.5,
      relative_humidity_2m: 85,
      precipitation: 0,
      precipitation_probability: 5,
      uv_index: 0,
      weather_code: 45,
      is_day: false,
    });
    assert.equal(utcHour.success, false);

    const duplicateDistricts = [...districts];
    duplicateDistricts[63] = duplicateDistricts[0];
    const dup = WeatherOverlaySchema.safeParse({
      overlay: "weather",
      schema_version: 1,
      issued_at: "2026-07-15T12:00:00+06:00",
      hourly_start: "2026-07-15T00:00:00+06:00",
      forecast_hours: 48,
      timezone: "Asia/Dhaka",
      model: "best_match",
      districts: duplicateDistricts,
    });
    assert.equal(dup.success, false);
  });
});
