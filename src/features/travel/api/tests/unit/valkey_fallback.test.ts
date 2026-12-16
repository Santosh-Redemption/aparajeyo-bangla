import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TravelPinsFeatureCollectionSchema,
  TravelSearchResponseSchema,
} from "../../../contract/schemas";
import { createTravelApp } from "../../app";
import { systemClock } from "../../clock";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import type { TravelPinRow } from "../../repository";
import {
  createValkeyRateLimiter,
  createValkeyTravelCache,
  type RespClient,
} from "../../valkey";
import { createInMemoryTravelRepository } from "../support/memory_repo";

const GEO = loadGeoDirectory();

const TEST_SIGNER = createImgproxySigner({
  baseUrl: "https://img.aparajeyo.com",
  keyHex: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  saltHex: "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
  bucket: "travel-media",
});

const SAMPLE_ROWS: readonly TravelPinRow[] = [
  {
    id: "7a7e1001-0000-4000-8000-000000000001",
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
    view_count: 10,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
];

function createFailingRespClient(errorMessage: string): RespClient {
  const fail = (): Promise<never> => Promise.reject(new Error(errorMessage));
  return {
    ping: fail,
    get: fail,
    set: fail,
    setNx: fail,
    incr: fail,
    expire: fail,
    ttl: fail,
    del: fail,
    quit: async () => {},
  };
}

describe("Valkey cache and rate limiter graceful degradation", () => {
  it("falls back to repo and returns 200/204 when Valkey is unreachable", async () => {
    const originalWarn = console.warn;
    const warnings: string[] = [];
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map((arg) => String(arg)).join(" "));
    };

    try {
      const brokenClient = createFailingRespClient("ECONNREFUSED 127.0.0.1:6379");
      const cache = createValkeyTravelCache(brokenClient);
      const rateLimiter = createValkeyRateLimiter(brokenClient);
      const repo = createInMemoryTravelRepository(SAMPLE_ROWS, "2026-12-01");

      const app = createTravelApp({
        config: {
          corsOrigins: ["https://aparajeyo.com"],
          viewHmacSecretHex: "404142434445464748494a4b4c4d4e4f",
        },
        geo: GEO,
        repo,
        cache,
        signer: TEST_SIGNER,
        clock: systemClock,
        rateLimiter,
      });

      const pinsRes = await app.request("/api/v1/pins?overlay=travel");
      assert.equal(pinsRes.status, 200);
      assert.equal(pinsRes.headers.get("X-Cache"), "MISS");
      const pinsBody = TravelPinsFeatureCollectionSchema.parse(await pinsRes.json());
      assert.equal(pinsBody.features.length, 1);

      const searchRes = await app.request("/api/v1/travel/search?q=Lalbagh");
      assert.equal(searchRes.status, 200);
      const searchBody = TravelSearchResponseSchema.parse(await searchRes.json());
      assert.equal(searchBody.items.length, 1);

      const viewRes = await app.request(
        "/api/v1/pins/travel/7a7e1001-0000-4000-8000-000000000001/view",
        { method: "POST" },
      );
      assert.equal(viewRes.status, 204);

      assert.ok(warnings.some((line) => line.includes("cache.getEpoch")));
      assert.ok(warnings.some((line) => line.includes("cache.get")));
      assert.ok(warnings.some((line) => line.includes("cache.set")));
      assert.ok(warnings.some((line) => line.includes("ratelimit.consume")));
    } finally {
      console.warn = originalWarn;
    }
  });
});
