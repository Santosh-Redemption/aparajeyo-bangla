import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createWeatherApp } from "../../app";
import { silentLogger } from "../../logger";
import { createMemoryWeatherCache } from "../../valkey";
import { WEATHER_DISTRICTS_64 } from "../../../data/districts64";
import { buildStaticMockWeatherOverlay } from "../../../mockWeather";
import {
  createWeatherService,
  WeatherApiError,
  type WeatherFallbackEvent,
} from "../../../weatherService";

const FIXED_MS = Date.UTC(2026, 6, 15, 6, 0, 0);
const instantSleep = async () => {};

function createLiveHarness() {
  const fixture = buildStaticMockWeatherOverlay(FIXED_MS);
  const cache = createMemoryWeatherCache({
    rawOverlay: JSON.stringify(fixture),
    epoch: 12,
  });
  let failOverlay = false;
  const requests: { url: string; ifNoneMatch: string | null }[] = [];

  const app = createWeatherApp({
    config: { corsAllowedOrigins: ["*"] },
    repo: {
      async readHealth() {
        return { issuedAt: fixture.issued_at };
      },
      async loadOverlay() {
        return fixture;
      },
    },
    cache,
    clock: { now: () => FIXED_MS },
    logger: silentLogger,
  });

  const fetch = async (request: Request): Promise<Response> => {
    requests.push({
      url: request.url,
      ifNoneMatch: request.headers.get("If-None-Match"),
    });
    if (failOverlay) {
      return new Response(
        JSON.stringify({ error: { code: "INTERNAL_ERROR", message: "Upstream fault" } }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    }
    return app.fetch(request);
  };

  return {
    cache,
    requests,
    setFail(next: boolean) {
      failOverlay = next;
    },
    fetch,
  };
}

describe("weatherService Hono RPC client (64-LRU ETag cache, retries, stale-if-error, static mock fallback)", () => {
  it("revalidates with If-None-Match (304) and serves stale-if-error when warm before touching static mock", async () => {
    const harness = createLiveHarness();
    const fallbacks: WeatherFallbackEvent[] = [];
    const service = createWeatherService({
      baseUrl: "http://127.0.0.1:8004",
      fetch: harness.fetch,
      sleep: instantSleep,
      random: () => 0,
      now: () => FIXED_MS,
      onFallback: (e) => fallbacks.push(e),
    });

    const first = await service.getWeatherOverlay();
    assert.equal(first.districts.length, 64);
    assert.equal(harness.requests.length, 1);
    assert.equal(harness.requests[0]?.ifNoneMatch, null);

    // Second call sends If-None-Match: W/"weather-12", receives 304, returns cached 64 districts.
    const second = await service.getWeatherOverlay();
    assert.equal(second.districts.length, 64);
    assert.equal(harness.requests.length, 2);
    assert.equal(harness.requests[1]?.ifNoneMatch, 'W/"weather-12"');
    assert.equal(fallbacks.length, 0);

    // Server fails with 503 -> retries once (2 attempts), then answers from warm ETag cache (stale-if-error).
    harness.setFail(true);
    const stale = await service.getWeatherOverlay();
    assert.equal(stale.districts.length, 64);
    assert.equal(harness.requests.length, 4);
    assert.equal(fallbacks.length, 1);
    assert.equal(fallbacks[0]?.kind, "stale");
  });

  it("enforces the 64-entry LRU ETag capacity and refreshes recency on 304 hits", async () => {
    const harness = createLiveHarness();
    const service = createWeatherService({
      baseUrl: "http://127.0.0.1:8004",
      fetch: harness.fetch,
      cacheCapacity: 64,
      sleep: instantSleep,
      now: () => FIXED_MS,
    });

    // Fill all 64 slots with the 64 district endpoints.
    for (const d of WEATHER_DISTRICTS_64) {
      await service.getDistrictWeather(d.district_id);
    }
    assert.equal(service.cacheSize(), 64);

    // Touch the oldest entry (WEATHER_DISTRICTS_64[0]) via 304 so it becomes most-recently-used.
    const firstCode = WEATHER_DISTRICTS_64[0]!.district_id;
    const secondCode = WEATHER_DISTRICTS_64[1]!.district_id;
    await service.getDistrictWeather(firstCode);

    // Adding a 65th distinct URL (/overlay) evicts `secondCode`, keeping `firstCode` cached.
    await service.getWeatherOverlay();
    assert.equal(service.cacheSize(), 64);

    harness.requests.length = 0;
    await service.getDistrictWeather(firstCode);
    assert.equal(harness.requests[0]?.ifNoneMatch, 'W/"weather-12"');

    await service.getDistrictWeather(secondCode);
    assert.equal(harness.requests[1]?.ifNoneMatch, null);
  });

  it("retries transient GET 5xx or network failure once and succeeds when the retry recovers", async () => {
    const harness = createLiveHarness();
    let attempts = 0;
    const flakyFetch = async (request: Request): Promise<Response> => {
      attempts += 1;
      if (attempts === 1) {
        throw new TypeError("fetch failed: ECONNRESET");
      }
      return harness.fetch(request);
    };

    const service = createWeatherService({
      baseUrl: "http://127.0.0.1:8004",
      fetch: flakyFetch,
      sleep: instantSleep,
      random: () => 0.5,
      now: () => FIXED_MS,
    });

    const detail = await service.getDistrictWeather("BD6091");
    assert.equal(attempts, 2);
    assert.equal(detail.district_id, "BD6091");
    assert.equal(detail.hourly_48h.length, 48);
  });

  it("falls back to the 64-district static mock when NEXT_PUBLIC_WEATHER_API_BASE_URL is unset or unreachable", async () => {
    let networkCalls = 0;
    const unconfiguredEvents: WeatherFallbackEvent[] = [];
    const unconfigured = createWeatherService({
      baseUrl: "",
      fetch: async () => {
        networkCalls += 1;
        throw new Error("should not call network when baseUrl is unset");
      },
      now: () => FIXED_MS,
      onFallback: (e) => unconfiguredEvents.push(e),
    });

    assert.equal(unconfigured.isLiveConfigured(), false);
    const mockOverlay = await unconfigured.getWeatherOverlay();
    assert.equal(mockOverlay.districts.length, 64);
    assert.equal(networkCalls, 0);
    assert.equal(unconfiguredEvents[0]?.kind, "mock");
    if (unconfiguredEvents[0]?.kind === "mock") {
      assert.equal(unconfiguredEvents[0].reason, "unconfigured");
    }

    const mockDhaka = await unconfigured.getDistrictWeather("BD3026");
    assert.equal(mockDhaka.district_id, "BD3026");
    assert.equal(mockDhaka.hourly_48h.length, 48);

    // 400 INVALID_DISTRICT and 404 DISTRICT_NOT_FOUND still reject cleanly in mock mode.
    await assert.rejects(
      () => unconfigured.getDistrictWeather("bad"),
      (err: unknown) => err instanceof WeatherApiError && err.code === "INVALID_DISTRICT",
    );
    await assert.rejects(
      () => unconfigured.getDistrictWeather("BD9999"),
      (err: unknown) => err instanceof WeatherApiError && err.code === "DISTRICT_NOT_FOUND",
    );

    // Configured baseUrl whose server is unreachable on cold cache retries once, then serves static mock.
    let deadCalls = 0;
    const unreachableEvents: WeatherFallbackEvent[] = [];
    const unreachable = createWeatherService({
      baseUrl: "http://127.0.0.1:8004",
      fetch: async () => {
        deadCalls += 1;
        throw new TypeError("connect ECONNREFUSED 127.0.0.1:8004");
      },
      sleep: instantSleep,
      now: () => FIXED_MS,
      onFallback: (e) => unreachableEvents.push(e),
    });

    const recoveredOverlay = await unreachable.getWeatherOverlay();
    assert.equal(recoveredOverlay.districts.length, 64);
    assert.equal(deadCalls, 2); // initial attempt + 1 retry
    assert.equal(unreachableEvents[0]?.kind, "mock");
    if (unreachableEvents[0]?.kind === "mock") {
      assert.equal(unreachableEvents[0].reason, "unreachable");
    }

    // Strict mode (allowMockFallback: false) surfaces UPSTREAM_UNAVAILABLE.
    const strict = createWeatherService({
      baseUrl: "http://127.0.0.1:8004",
      allowMockFallback: false,
      fetch: async () => {
        throw new TypeError("connect ECONNREFUSED 127.0.0.1:8004");
      },
      sleep: instantSleep,
    });
    await assert.rejects(
      () => strict.getWeatherOverlay(),
      (err: unknown) => err instanceof WeatherApiError && err.code === "UPSTREAM_UNAVAILABLE",
    );
  });
});
