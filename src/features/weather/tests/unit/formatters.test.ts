import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyComfortTier,
  classifyRainLevel,
  formatBstTimestamp,
  formatComfortTier,
  formatComfortVerdict,
  formatRainLevel,
  formatRainVerdict,
  formatWeatherNumber,
  formatWmoWeatherCode,
  getStaticMockDistrictWeather,
  getStaticMockWeatherOverlay,
  getWeatherDeepLink,
  getWeatherDistrictDisplayName,
  getWmoWeatherLabel,
  toBanglaDigits,
  WMO_WEATHER_CODES,
} from "@/features/weather";

describe("deterministic bilingual weather formatters & static 64-district mock", () => {
  it("converts numbers and timestamps deterministically in EN/BN and Asia/Dhaka (+06:00)", () => {
    assert.equal(toBanglaDigits("42.5%"), "৪২.৫%");
    assert.equal(formatWeatherNumber(38.44, "en", 1), "38.4");
    assert.equal(formatWeatherNumber(38.44, "bn", 1), "৩৮.৪");
    // 2026-07-15T06:00:00Z -> 2026-07-15T12:00:00+06:00
    assert.equal(
      formatBstTimestamp(Date.UTC(2026, 6, 15, 6, 0, 0)),
      "2026-07-15T12:00:00+06:00",
    );
  });

  it("maps every WMO weather code, BMD rain level, and comfort tier to non-empty EN & BN copy", () => {
    for (const code of WMO_WEATHER_CODES) {
      const label = getWmoWeatherLabel(code);
      assert.ok(label.en.length > 0);
      assert.ok(label.bn.length > 0);
      assert.equal(formatWmoWeatherCode(code, "en"), label.en);
      assert.equal(formatWmoWeatherCode(code, "bn"), label.bn);
    }

    // Unknown WMO code fallback stays deterministic and bilingual.
    const fallback = getWmoWeatherLabel(14);
    assert.equal(fallback.en, "Weather Code 14");
    assert.equal(fallback.bn, "আবহাওয়া কোড ১৪");

    assert.equal(classifyRainLevel(0.1), "none");
    assert.equal(classifyRainLevel(0.2), "light");
    assert.equal(classifyRainLevel(88.0), "heavy");
    assert.equal(classifyRainLevel(88.1), "very_heavy");
    assert.equal(formatRainLevel("very_heavy", "bn"), "অতি ভারী বৃষ্টি");

    assert.equal(classifyComfortTier(9.5, 8.0), "cold_wave");
    assert.equal(classifyComfortTier(36.0, 43.2), "extreme_heat");
    assert.equal(formatComfortTier("extreme_heat", "bn"), "চরম গরম");
  });

  it("formats citizen rain and comfort verdicts in English and Bangla", () => {
    const dry = formatRainVerdict({
      rain_level_24h: "none",
      rain_24h_total_mm: 0,
      next_rain_in_hours: null,
      max_rain_prob_24h: 10,
    });
    assert.match(dry.en, /Dry/);
    assert.match(dry.bn, /শুষ্ক/);

    const rainingNow = formatRainVerdict({
      rain_level_24h: "heavy",
      rain_24h_total_mm: 56.4,
      next_rain_in_hours: 0,
      max_rain_prob_24h: 90,
    });
    assert.match(rainingNow.en, /56\.4 mm/);
    assert.match(rainingNow.bn, /৫৬\.৪ মিমি/);

    const laterRain = formatRainVerdict({
      rain_level_24h: "moderate",
      rain_24h_total_mm: 14.2,
      next_rain_in_hours: 5,
      max_rain_prob_24h: 70,
    });
    assert.match(laterRain.en, /next rain in 5h/);
    assert.match(laterRain.bn, /পরবর্তী বৃষ্টি ৫ ঘণ্টায়/);

    const comfort = formatComfortVerdict({
      comfort_tier: "heat_caution",
      temperature_c: 35.2,
      apparent_temperature_c: 40.5,
      relative_humidity_pct: 64,
    });
    assert.match(comfort.en, /Heat Caution — 35\.2°C, feels like 40\.5°C/);
    assert.match(comfort.bn, /তাপ সতর্কতা — ৩৫\.২°সে, অনুভূত ৪০\.৫°সে/);
  });

  it("synthesizes a realistic 64-district static mock with regional climate variation", () => {
    const fixedMs = Date.UTC(2026, 6, 15, 8, 0, 0); // 14:00 BST
    const overlay = getStaticMockWeatherOverlay(fixedMs);
    assert.equal(overlay.districts.length, 64);
    assert.ok(overlay.issued_at.endsWith("+06:00"));
    assert.ok(overlay.window_start.endsWith("+06:00"));

    const sylhet = overlay.districts.find((d) => d.name_en === "Sylhet");
    const rajshahi = overlay.districts.find((d) => d.name_en === "Rajshahi");
    assert.ok(sylhet);
    assert.ok(rajshahi);
    assert.ok(sylhet.rain_24h_total_mm > rajshahi.rain_24h_total_mm);
    assert.equal(sylhet.hourly_24h.length, 24);
    assert.equal(sylhet.hourly_24h[0]?.length, 5);

    const detail = getStaticMockDistrictWeather(sylhet.district_id, fixedMs);
    assert.ok(detail);
    assert.equal(detail.hourly_48h.length, 48);
    assert.equal(getWeatherDistrictDisplayName(detail, "bn"), "সিলেট");
    assert.equal(getStaticMockDistrictWeather("BD9999", fixedMs), null);
    assert.equal(
      getWeatherDeepLink({ metric: "comfort", districtId: "BD3026" }),
      "/?overlay=weather&metric=comfort&district=BD3026",
    );
  });
});
