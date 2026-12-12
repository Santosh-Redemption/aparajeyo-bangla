import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTravelApp } from "../../app";
import { createMemoryTravelCache } from "../../cache";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import { createMemoryRateLimiter } from "../../ratelimit";
import type { TravelPinRow } from "../../repository";
import { createInMemoryTravelRepository } from "../support/memory_repo";
import {
  createTravelService,
  TravelServiceError,
  type TravelStaleFallbackInfo,
} from "../../../travelService";

const GEO = loadGeoDirectory();

const SIGNER = createImgproxySigner({
  baseUrl: "https://img.aparajeyo.com",
  keyHex: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  saltHex: "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
  bucket: "travel-media",
});

const BASE_URL = "http://travel.example.test";
const LALBAGH_ID = "7a7e1001-0000-4000-8000-000000000001";

const SAMPLE_ROWS: readonly TravelPinRow[] = [
  {
    id: LALBAGH_ID,
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Fort",
    name_bn: "লালবাগ কেল্লা",
    category: "heritage_historical",
    best_seasons: ["winter"],
    source: "osm",
    lng: 90.3882,
    lat: 23.7189,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 100,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
];

function createApp() {
  const clock = { now: () => new Date("2026-12-01T12:00:00.000Z") };
  return createTravelApp({
    config: {
      corsOrigins: ["https://aparajeyo.com"],
      viewHmacSecretHex: "404142434445464748494a4b4c4d4e4f",
    },
    geo: GEO,
    repo: createInMemoryTravelRepository(SAMPLE_ROWS, "2026-12-01"),
    cache: createMemoryTravelCache(clock),
    signer: SIGNER,
    clock,
    rateLimiter: createMemoryRateLimiter(clock),
  });
}

describe("createTravelService resilience (retry, jitter, stale-if-error, timeouts, Zod guards)", () => {
  it("retries once with 200-400ms jitter on network error and succeeds on 2nd attempt", async () => {
    const app = createApp();
    const sleeps: number[] = [];
    let calls = 0;

    const service = createTravelService({
      baseUrl: BASE_URL,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      random: () => 0.5,
      fetch: async (req) => {
        calls += 1;
        if (calls === 1) throw new TypeError("transient socket hangup");
        return app.fetch(req);
      },
    });

    const pins = await service.getTravelPins({ districtId: "BD3026" });
    assert.equal(calls, 2);
    assert.deepEqual(sleeps, [300]);
    assert.equal(pins.features[0]?.id, LALBAGH_ID);
  });

  it("retries once on HTTP 500 and fails with INTERNAL_ERROR on a second 500", async () => {
    const app = createApp();
    const sleeps: number[] = [];
    let failCount = 1;
    let calls = 0;

    const make500 = () =>
      Response.json(
        { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
        { status: 500 },
      );

    const service = createTravelService({
      baseUrl: BASE_URL,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      random: () => 0,
      fetch: async (req) => {
        calls += 1;
        if (failCount > 0) {
          failCount -= 1;
          return make500();
        }
        return app.fetch(req);
      },
    });

    const recovered = await service.getTravelPins({ districtId: "BD3026" });
    assert.equal(recovered.features.length, 1);
    assert.equal(calls, 2);
    assert.deepEqual(sleeps, [200]);

    // Exhausted retries on cold entry -> throws 500 INTERNAL_ERROR without 3rd call
    calls = 0;
    failCount = 5;
    await assert.rejects(
      () => service.getTravelPins({ districtId: "BD6091" }),
      (err: unknown) =>
        err instanceof TravelServiceError &&
        err.code === "INTERNAL_ERROR" &&
        err.status === 500,
    );
    assert.equal(calls, 2);
  });

  it("does NOT retry 400 or 404 responses", async () => {
    const app = createApp();
    let calls = 0;
    let slept = false;

    const service = createTravelService({
      baseUrl: BASE_URL,
      sleep: async () => {
        slept = true;
      },
      fetch: (req) => {
        calls += 1;
        return app.fetch(req);
      },
    });

    await assert.rejects(
      () => service.getTravelPinDetail("7a7e1001-0000-4000-8000-00000000ffff"),
      (err: unknown) =>
        err instanceof TravelServiceError &&
        err.code === "TRAVEL_PLACE_NOT_FOUND" &&
        err.status === 404,
    );
    assert.equal(calls, 1);
    assert.equal(slept, false);

    calls = 0;
    await assert.rejects(
      () => service.getTravelPinDetail("bad-id"),
      (err: unknown) =>
        err instanceof TravelServiceError &&
        err.code === "INVALID_ID" &&
        err.status === 400,
    );
    assert.equal(calls, 1);
    assert.equal(slept, false);
  });

  it("serves stale cached payload on upstream network/500 failure and calls onStaleFallback once", async () => {
    const app = createApp();
    const staleEvents: TravelStaleFallbackInfo[] = [];
    const faults: Array<() => Response> = [];

    const service = createTravelService({
      baseUrl: BASE_URL,
      sleep: async () => {},
      onStaleFallback: (info) => {
        staleEvents.push(info);
      },
      fetch: async (req) => {
        const nextFault = faults.shift();
        if (nextFault) return nextFault();
        return app.fetch(req);
      },
    });

    const warm = await service.getTravelPins({ districtId: "BD3026" });

    // Network down on both retry attempts -> serves stale & fires onStaleFallback
    faults.push(
      () => {
        throw new TypeError("ECONNRESET");
      },
      () => {
        throw new TypeError("ECONNRESET");
      },
    );
    const staleAfterNet = await service.getTravelPins({ districtId: "BD3026" });
    assert.deepEqual(staleAfterNet, warm);
    assert.equal(staleEvents.length, 1);
    assert.equal(staleEvents[0]?.error.code, "UPSTREAM_UNAVAILABLE");

    // 404 clears cache entry; subsequent network down must fail cold rather than serving stale
    faults.push(
      () =>
        Response.json(
          { error: { code: "NOT_FOUND", message: "Removed." } },
          { status: 404 },
        ),
      () => {
        throw new TypeError("offline");
      },
      () => {
        throw new TypeError("offline");
      },
    );
    await assert.rejects(
      () => service.getTravelPins({ districtId: "BD3026" }),
      (err: unknown) =>
        err instanceof TravelServiceError && err.status === 404,
    );
    await assert.rejects(
      () => service.getTravelPins({ districtId: "BD3026" }),
      (err: unknown) =>
        err instanceof TravelServiceError &&
        err.code === "UPSTREAM_UNAVAILABLE" &&
        err.status === 0,
    );
    assert.equal(staleEvents.length, 1);
  });

  it("throws UPSTREAM_UNAVAILABLE (status 0) when upstream hangs past timeoutMs", async () => {
    const service = createTravelService({
      baseUrl: BASE_URL,
      timeoutMs: 40,
      sleep: async () => {},
      fetch: () => new Promise<Response>(() => {}),
    });

    await assert.rejects(
      () => service.getTravelPins({ districtId: "BD3026" }),
      (err: unknown) =>
        err instanceof TravelServiceError &&
        err.code === "UPSTREAM_UNAVAILABLE" &&
        err.status === 0,
    );
  });

  it("throws TravelServiceError when a 200 payload violates Zod schema or contains invalid JSON", async () => {
    const badJsonService = createTravelService({
      baseUrl: BASE_URL,
      fetch: async () =>
        new Response("not-valid-json", {
          status: 200,
          headers: { "Content-Type": "application/json", ETag: 'W/"corrupt"' },
        }),
    });

    await assert.rejects(
      () => badJsonService.getTravelPins(),
      (err: unknown) =>
        err instanceof TravelServiceError && err.code === "INTERNAL_ERROR",
    );

    const wrongOverlayService = createTravelService({
      baseUrl: BASE_URL,
      fetch: async () =>
        Response.json(
          {
            type: "FeatureCollection",
            metadata: { overlay: "news" },
            features: [],
          },
          { status: 200, headers: { ETag: 'W/"badschema"' } },
        ),
    });

    await assert.rejects(
      () => wrongOverlayService.getTravelPins(),
      (err: unknown) =>
        err instanceof TravelServiceError && err.code === "INTERNAL_ERROR",
    );
  });
});
