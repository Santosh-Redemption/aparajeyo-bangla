import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createWeatherApp, WEATHER_CACHE_CONTROL } from "../../app";
import { silentLogger } from "../../logger";
import type { WeatherRepository } from "../../repository";
import { createMemoryWeatherCache } from "../../valkey";
import {
  WeatherApiErrorResponseSchema,
  WeatherDistrictDetailResponseSchema,
  WeatherHealthResponseSchema,
  type WeatherOverlay,
  WeatherOverlayResponseSchema,
} from "../../../contract/schemas";
import { buildStaticMockWeatherOverlay } from "../../../mockWeather";

const FIXED_MS = Date.UTC(2026, 6, 15, 6, 0, 0); // 2026-07-15T12:00:00+06:00

function makeFixtureOverlay(): WeatherOverlay {
  return buildStaticMockWeatherOverlay(FIXED_MS);
}

function makeFakeRepo(options?: {
  overlay?: WeatherOverlay | null;
  shouldThrow?: boolean;
}): WeatherRepository & { loadCalls: number; healthCalls: number } {
  const overlay = options?.overlay === undefined ? makeFixtureOverlay() : options.overlay;
  const shouldThrow = options?.shouldThrow ?? false;
  return {
    loadCalls: 0,
    healthCalls: 0,
    async readHealth() {
      this.healthCalls += 1;
      if (shouldThrow) {
        throw new Error("connect ECONNREFUSED postgres://secret-user:secret-pass@db.internal:5433");
      }
      return { issuedAt: overlay?.issued_at ?? null };
    },
    async loadOverlay() {
      this.loadCalls += 1;
      if (shouldThrow) {
        throw new Error("relation weather_district_summary fault on host db.internal");
      }
      return overlay;
    },
  };
}

describe("Hono Weather API HTTP routes (/api/v1/weather/*)", () => {
  it("serves GET /api/v1/weather/overlay from warm Valkey with 64 districts, 24h 5-tuples, weak ETag, and 304", async () => {
    const fixture = makeFixtureOverlay();
    const repo = makeFakeRepo({ overlay: fixture });
    const cache = createMemoryWeatherCache({
      rawOverlay: JSON.stringify(fixture),
      epoch: 42,
    });
    const app = createWeatherApp({
      config: { corsAllowedOrigins: ["http://localhost:3000"] },
      repo,
      cache,
      clock: { now: () => FIXED_MS + 2 * 3_600_000 },
      logger: silentLogger,
    });

    const res = await app.request("http://localhost:8004/api/v1/weather/overlay", {
      headers: { Origin: "http://localhost:3000" },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("ETag"), 'W/"weather-42"');
    assert.equal(res.headers.get("Cache-Control"), WEATHER_CACHE_CONTROL);
    assert.equal(res.headers.get("X-Cache"), "HIT");
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "http://localhost:3000");
    assert.match(res.headers.get("Access-Control-Expose-Headers") ?? "", /ETag/);
    assert.equal(repo.loadCalls, 0);

    const parsed = WeatherOverlayResponseSchema.parse(await res.json());
    assert.equal(parsed.districts.length, 64);
    assert.equal(parsed.window_start, "2026-07-15T14:00:00+06:00");
    assert.equal(parsed.districts[0]?.hourly_24h.length, 24);
    assert.equal(parsed.districts[0]?.hourly_24h[0]?.length, 5);

    // Matching If-None-Match returns 304 Not Modified with empty body.
    const notModified = await app.request("http://localhost:8004/api/v1/weather/overlay", {
      headers: {
        Origin: "http://localhost:3000",
        "If-None-Match": 'W/"weather-10", W/"weather-42"',
      },
    });
    assert.equal(notModified.status, 304);
    assert.equal(await notModified.text(), "");
    assert.equal(notModified.headers.get("ETag"), 'W/"weather-42"');
    assert.equal(notModified.headers.get("Cache-Control"), WEATHER_CACHE_CONTROL);

    // After INCR weather:epoch, the ETag rotates and the old tag gets a fresh 200.
    cache.bumpEpoch();
    const afterBump = await app.request("http://localhost:8004/api/v1/weather/overlay", {
      headers: { "If-None-Match": 'W/"weather-42"' },
    });
    assert.equal(afterBump.status, 200);
    assert.equal(afterBump.headers.get("ETag"), 'W/"weather-43"');
  });

  it("falls back to PostgreSQL and warms Valkey when Valkey is cold, and still serves when Valkey is down", async () => {
    const fixture = makeFixtureOverlay();
    const repo = makeFakeRepo({ overlay: fixture });
    const cache = createMemoryWeatherCache({ rawOverlay: null, epoch: 0, reachable: true });
    const app = createWeatherApp({
      config: { corsAllowedOrigins: ["*"] },
      repo,
      cache,
      clock: { now: () => FIXED_MS },
      logger: silentLogger,
    });

    // Cold miss -> reads PG once and warms Valkey to epoch 1.
    const miss = await app.request("http://localhost:8004/api/v1/weather/overlay");
    assert.equal(miss.status, 200);
    assert.equal(miss.headers.get("X-Cache"), "MISS");
    assert.equal(miss.headers.get("ETag"), 'W/"weather-1"');
    assert.equal(repo.loadCalls, 1);

    // Next request is a warm Valkey HIT (no second PG load).
    const hit = await app.request("http://localhost:8004/api/v1/weather/overlay");
    assert.equal(hit.status, 200);
    assert.equal(hit.headers.get("X-Cache"), "HIT");
    assert.equal(repo.loadCalls, 1);

    // Valkey goes down -> degrades gracefully to PG with deterministic issued_at weak ETag.
    cache.setReachable(false);
    const degraded = await app.request("http://localhost:8004/api/v1/weather/overlay");
    assert.equal(degraded.status, 200);
    assert.equal(degraded.headers.get("X-Cache"), "MISS");
    assert.match(degraded.headers.get("ETag") ?? "", /^W\/"weather-\d+"$/);
    assert.equal(repo.loadCalls, 2);
  });

  it("serves GET /api/v1/weather/districts/:pcode with 48h series & bilingual verdict, rejecting invalid/unknown codes", async () => {
    const fixture = makeFixtureOverlay();
    const app = createWeatherApp({
      config: { corsAllowedOrigins: ["http://localhost:3000"] },
      repo: makeFakeRepo({ overlay: fixture }),
      cache: createMemoryWeatherCache({ rawOverlay: JSON.stringify(fixture), epoch: 7 }),
      clock: { now: () => FIXED_MS },
      logger: silentLogger,
    });

    const ok = await app.request("http://localhost:8004/api/v1/weather/districts/BD3026");
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("ETag"), 'W/"weather-7"');
    assert.equal(ok.headers.get("Cache-Control"), WEATHER_CACHE_CONTROL);

    const rawJson = (await ok.json()) as Record<string, unknown>;
    // Strictly weather-only: zero Product A alerts fields.
    assert.equal("alerts" in rawJson, false);
    const detail = WeatherDistrictDetailResponseSchema.parse(rawJson);
    assert.equal(detail.district_id, "BD3026");
    assert.equal(detail.name_en, "Dhaka");
    assert.equal(detail.hourly_48h.length, 48);
    assert.ok(detail.verdict.rain_label.en.length > 0);
    assert.ok(detail.verdict.rain_label.bn.length > 0);
    assert.ok(detail.verdict.comfort_summary.bn.length > 0);

    // 304 revalidation on :pcode
    const notMod = await app.request("http://localhost:8004/api/v1/weather/districts/BD3026", {
      headers: { "If-None-Match": 'W/"weather-7"' },
    });
    assert.equal(notMod.status, 304);

    // Invalid format -> 400 INVALID_DISTRICT
    for (const bad of ["dhaka", "BD302", "BD30260", "bd3026"]) {
      const badRes = await app.request(`http://localhost:8004/api/v1/weather/districts/${bad}`);
      assert.equal(badRes.status, 400);
      const err = WeatherApiErrorResponseSchema.parse(await badRes.json());
      assert.equal(err.error.code, "INVALID_DISTRICT");
    }

    // Valid ADM2 format not in Bangladesh -> 404 DISTRICT_NOT_FOUND
    const unknownRes = await app.request("http://localhost:8004/api/v1/weather/districts/BD9999");
    assert.equal(unknownRes.status, 404);
    const notFoundErr = WeatherApiErrorResponseSchema.parse(await unknownRes.json());
    assert.equal(notFoundErr.error.code, "DISTRICT_NOT_FOUND");
  });

  it("reports GET /api/v1/weather/health accurately (200 ok, 200 degraded cache, 503 db down) without leaking secrets", async () => {
    const fixture = makeFixtureOverlay();
    const cache = createMemoryWeatherCache({ rawOverlay: JSON.stringify(fixture), epoch: 9 });
    const healthyApp = createWeatherApp({
      config: { corsAllowedOrigins: ["http://localhost:3000"] },
      repo: makeFakeRepo({ overlay: fixture }),
      cache,
      clock: { now: () => FIXED_MS },
      logger: silentLogger,
    });

    const okRes = await healthyApp.request("http://localhost:8004/api/v1/weather/health");
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get("Cache-Control"), "no-store");
    const okBody = WeatherHealthResponseSchema.parse(await okRes.json());
    assert.equal(okBody.status, "ok");
    assert.equal(okBody.db, "ok");
    assert.equal(okBody.cache, "ok");
    assert.equal(okBody.epoch, 9);

    cache.setReachable(false);
    const degRes = await healthyApp.request("http://localhost:8004/api/v1/weather/health");
    assert.equal(degRes.status, 200);
    const degBody = WeatherHealthResponseSchema.parse(await degRes.json());
    assert.equal(degBody.status, "ok");
    assert.equal(degBody.cache, "degraded");

    const brokenRepo = makeFakeRepo({ shouldThrow: true });
    const downApp = createWeatherApp({
      config: { corsAllowedOrigins: ["http://localhost:3000"] },
      repo: brokenRepo,
      cache,
      clock: { now: () => FIXED_MS },
      logger: silentLogger,
    });

    const downRes = await downApp.request("http://localhost:8004/api/v1/weather/health");
    assert.equal(downRes.status, 503);
    const downBody = WeatherHealthResponseSchema.parse(await downRes.json());
    assert.equal(downBody.status, "down");
    assert.equal(downBody.db, "down");

    // Unhandled DB error on /overlay returns sanitized 500 without leaking connection strings.
    const crashRes = await downApp.request("http://localhost:8004/api/v1/weather/overlay");
    assert.equal(crashRes.status, 500);
    const crashText = await crashRes.text();
    assert.equal(crashText.includes("secret-pass"), false);
    assert.equal(crashText.includes("db.internal"), false);
  });
});
