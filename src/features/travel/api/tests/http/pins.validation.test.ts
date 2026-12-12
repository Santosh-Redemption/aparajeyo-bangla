import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ApiErrorResponseSchema,
  TravelPinsFeatureCollectionSchema,
} from "../../../contract/schemas";
import { createTravelApp } from "../../app";
import { createMemoryTravelCache } from "../../cache";
import { systemClock } from "../../clock";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import { createMemoryRateLimiter } from "../../ratelimit";
import type { TravelPinRow, TravelRepository } from "../../repository";
import { createInMemoryTravelRepository } from "../support/memory_repo";

const GEO = loadGeoDirectory();

const SIGNER = createImgproxySigner({
  baseUrl: "https://img.aparajeyo.com",
  keyHex: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  saltHex: "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
  bucket: "travel-media",
});

const SAMPLE_ROWS: readonly TravelPinRow[] = [
  {
    id: "7a7e1001-0000-4000-8000-000000000010",
    district_id: "BD4001",
    upazila_id: "BD40010008",
    name_en: "Sundarbans West Edge",
    name_bn: "সুন্দরবন পশ্চিম প্রান্ত",
    category: "forest_wildlife",
    best_seasons: ["winter"],
    source: "osm",
    lng: 89.2,
    lat: 21.8,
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
  {
    id: "7a7e1001-0000-4000-8000-000000000011",
    district_id: "BD2022",
    upazila_id: "BD20220094",
    name_en: "St. Martin Island",
    name_bn: "সেন্ট মার্টিন দ্বীপ",
    category: "island",
    best_seasons: ["winter"],
    source: "osm",
    lng: 92.321,
    lat: 20.627,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: true,
    video_count: 1,
    thumbnail_s3_key: null,
    view_count: 250,
    youtube_view_count: 4000,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
  {
    id: "7a7e1001-0000-4000-8000-000000000012",
    district_id: "BD2022",
    upazila_id: "BD20220094",
    name_en: "Inani Beach",
    name_bn: "ইনানী সৈকত",
    category: "beach_coast",
    best_seasons: ["winter", "summer"],
    source: "osm",
    lng: 92.0478,
    lat: 21.2294,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: true,
    video_count: 1,
    thumbnail_s3_key: null,
    view_count: 200,
    youtube_view_count: 2000,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
];

function createAppWithCounter() {
  const baseRepo = createInMemoryTravelRepository(SAMPLE_ROWS, "2026-12-01");
  let listPinsCalls = 0;
  const repo: TravelRepository = {
    ...baseRepo,
    async listPins(query) {
      listPinsCalls += 1;
      return baseRepo.listPins(query);
    },
  };
  const app = createTravelApp({
    config: {
      corsOrigins: ["https://aparajeyo.com"],
      viewHmacSecretHex: "404142434445464748494a4b4c4d4e4f",
    },
    geo: GEO,
    repo,
    cache: createMemoryTravelCache(),
    signer: SIGNER,
    clock: systemClock,
    rateLimiter: createMemoryRateLimiter(systemClock),
  });
  return { app, getListPinsCalls: () => listPinsCalls };
}

describe("GET /api/v1/pins boundary validation and canonical cache keys", () => {
  it("accepts exact Bangladesh boundary bbox with span exactly 2.0 degrees", async () => {
    const { app } = createAppWithCounter();
    const res = await app.request(
      "/api/v1/pins?overlay=travel&bbox=87.5,20.0,89.5,22.0",
    );
    assert.equal(res.status, 200);
    const parsed = TravelPinsFeatureCollectionSchema.parse(await res.json());
    assert.deepEqual(
      parsed.features.map((f) => f.properties.id),
      ["7a7e1001-0000-4000-8000-000000000010"],
    );
  });

  it("accepts exact limit boundaries 1 and 5000", async () => {
    const { app } = createAppWithCounter();

    const minRes = await app.request("/api/v1/pins?overlay=travel&limit=1");
    assert.equal(minRes.status, 200);
    const minBody = TravelPinsFeatureCollectionSchema.parse(await minRes.json());
    assert.equal(minBody.features.length, 1);
    assert.equal(minBody.metadata.truncated, true);

    const maxRes = await app.request("/api/v1/pins?overlay=travel&limit=5000");
    assert.equal(maxRes.status, 200);
    const maxBody = TravelPinsFeatureCollectionSchema.parse(await maxRes.json());
    assert.equal(maxBody.features.length, 3);
    assert.equal(maxBody.metadata.truncated, false);
  });

  it("deduplicates duplicate CSV category/season values and shares one cache entry", async () => {
    const { app, getListPinsCalls } = createAppWithCounter();

    const first = await app.request(
      "/api/v1/pins?overlay=travel&category=island&season=winter",
    );
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("X-Cache"), "MISS");
    assert.equal(getListPinsCalls(), 1);

    const duplicate = await app.request(
      "/api/v1/pins?overlay=travel&category=island,island&season=winter,winter",
    );
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.headers.get("X-Cache"), "HIT");
    assert.equal(getListPinsCalls(), 1);
    assert.equal(duplicate.headers.get("ETag"), first.headers.get("ETag"));
  });

  it("canonicalizes reordered CSV categories and shares the same cache entry", async () => {
    const { app, getListPinsCalls } = createAppWithCounter();

    const first = await app.request(
      "/api/v1/pins?overlay=travel&category=island,beach_coast",
    );
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("X-Cache"), "MISS");
    assert.equal(getListPinsCalls(), 1);

    const reordered = await app.request(
      "/api/v1/pins?overlay=travel&category=beach_coast,island",
    );
    assert.equal(reordered.status, 200);
    assert.equal(reordered.headers.get("X-Cache"), "HIT");
    assert.equal(getListPinsCalls(), 1);
    assert.equal(reordered.headers.get("ETag"), first.headers.get("ETag"));

    const body = TravelPinsFeatureCollectionSchema.parse(await reordered.json());
    assert.equal(body.features.length, 2);
  });

  it("accepts and ignores date and mode parameters without fragmenting the cache key", async () => {
    const { app, getListPinsCalls } = createAppWithCounter();

    const first = await app.request("/api/v1/pins?overlay=travel");
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("X-Cache"), "MISS");
    assert.equal(getListPinsCalls(), 1);

    const withTimeParams = await app.request(
      "/api/v1/pins?overlay=travel&date=2026-12-13&mode=live",
    );
    assert.equal(withTimeParams.status, 200);
    assert.equal(withTimeParams.headers.get("X-Cache"), "HIT");
    assert.equal(getListPinsCalls(), 1);
    assert.equal(withTimeParams.headers.get("ETag"), first.headers.get("ETag"));
  });

  it("rejects whitespace-padded limits, trailing-dot bbox numbers, and over-span viewports", async () => {
    const { app, getListPinsCalls } = createAppWithCounter();

    const badUrls: readonly [string, string][] = [
      ["/api/v1/pins?overlay=travel&limit=%205", "INVALID_QUERY"],
      ["/api/v1/pins?overlay=travel&limit=5%20", "INVALID_QUERY"],
      ["/api/v1/pins?overlay=travel&limit=+5", "INVALID_QUERY"],
      ["/api/v1/pins?overlay=travel&bbox=90.,23.7,90.4,23.8", "INVALID_BBOX"],
      ["/api/v1/pins?overlay=travel&bbox=90.3,23.7,90.4,25.7001", "INVALID_BBOX"],
    ];

    for (const [url, expectedCode] of badUrls) {
      const res = await app.request(url);
      assert.equal(res.status, 400, `Expected 400 for ${url}`);
      const parsed = ApiErrorResponseSchema.parse(await res.json());
      assert.equal(parsed.error.code, expectedCode);
    }

    // No validation error ever hit the repository.
    assert.equal(getListPinsCalls(), 0);
  });
});
