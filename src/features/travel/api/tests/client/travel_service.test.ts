import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTravelApp } from "../../app";
import { createMemoryTravelCache } from "../../cache";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import { createMemoryRateLimiter } from "../../ratelimit";
import type { TravelPinDetailRow } from "../../repository";
import { createInMemoryTravelRepository } from "../support/memory_repo";
import {
  createTravelService,
  TravelServiceError,
} from "../../../travelService";
import type { TravelCategory } from "../../../types";

const GEO = loadGeoDirectory();

const SIGNER = createImgproxySigner({
  baseUrl: "https://img.aparajeyo.com",
  keyHex: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  saltHex: "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
  bucket: "travel-media",
});

const BASE_URL = "http://travel.example.test";
const LALBAGH_ID = "7a7e1001-0000-4000-8000-000000000001";
const RATARGUL_ID = "7a7e1001-0000-4000-8000-000000000002";

const SEED_ROWS: readonly TravelPinDetailRow[] = [
  {
    id: LALBAGH_ID,
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Fort",
    name_bn: "লালবাগ কেল্লা",
    name_norm: "লালবাগ কেল্লা",
    name_roman: "lalbagh fort",
    category: "heritage_historical",
    best_seasons: ["winter", "year_round"],
    source: "osm",
    source_id: "way/11223344",
    lng: 90.3882,
    lat: 23.7189,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: true,
    video_count: 1,
    thumbnail_s3_key:
      "photos/travel/7a7e1001-0000-4000-8000-000000000001/a1b2c3d4.webp",
    view_count: 500,
    youtube_view_count: 18000,
    rating: 4.7,
    review_count: 14,
    review_sum: 66,
    description_en: "17th century Mughal fort complex in Old Dhaka.",
    description_bn: "পুরান ঢাকার ১৭শ শতকের মুঘল দুর্গ।",
    address_en: "Lalbagh Road, Dhaka",
    address_bn: "লালবাগ রোড, ঢাকা",
    opening_hours: "Tu-Sa 10:00-17:00",
    entry_fee_note: "BDT 20 local / BDT 200 foreign",
    phone: null,
    website: null,
    photos: [
      {
        s3_key:
          "photos/travel/7a7e1001-0000-4000-8000-000000000001/a1b2c3d4.webp",
        width: 1280,
        height: 853,
        source: "wikimedia",
        author: "Wikimedia Contributor",
        license: "CC BY-SA 4.0",
        license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
        source_page_url: "https://commons.wikimedia.org/wiki/File:Lalbagh.jpg",
      },
    ],
    videos: [
      {
        video_id: "dQw4w9WgXcQ",
        title: "Lalbagh Fort Tour",
        channel_id: "UC1234567890123456789012",
        channel_title: "Dhaka Heritage",
        published_at: "2026-10-15T10:00:00Z",
        duration_seconds: 320,
        start_seconds: 12,
      },
    ],
    updated_at: "2026-12-01T14:30:00+06:00",
  },
  {
    id: RATARGUL_ID,
    district_id: "BD6091",
    upazila_id: "BD60910041",
    name_en: null,
    name_bn: "রাতারগুল",
    name_norm: "রাতারগুল",
    name_roman: "ratargul",
    category: "forest_wildlife",
    best_seasons: ["monsoon"],
    source: "overture",
    source_id: "overture:ratargul",
    lng: 91.9219,
    lat: 25.0086,
    is_featured: false,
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
    description_en: null,
    description_bn: null,
    address_en: null,
    address_bn: null,
    opening_hours: null,
    entry_fee_note: null,
    phone: null,
    website: null,
    photos: [],
    videos: [],
    updated_at: "2026-12-01T14:30:00+06:00",
  },
];

function createRealAppHarness() {
  let tick = Date.parse("2026-12-01T12:00:00.000Z");
  const clock = { now: () => new Date(tick) };
  const repo = createInMemoryTravelRepository(SEED_ROWS, "2026-12-01");
  const app = createTravelApp({
    config: {
      corsOrigins: ["https://aparajeyo.com"],
      viewHmacSecretHex: "404142434445464748494a4b4c4d4e4f",
    },
    geo: GEO,
    repo,
    cache: createMemoryTravelCache(clock),
    signer: SIGNER,
    clock,
    rateLimiter: createMemoryRateLimiter(clock),
  });

  return {
    app,
    advanceHour: () => {
      tick += 3_600_000;
    },
  };
}

describe("createTravelService (Seam S9 wired to real Travel API)", () => {
  it("fetches GeoJSON pins across national, district, bbox, and filter scopes", async () => {
    const { app } = createRealAppHarness();
    const service = createTravelService({
      baseUrl: BASE_URL,
      fetch: (req) => app.fetch(req),
    });

    const national = await service.getTravelPins();
    assert.deepEqual(
      national.features.map((f) => f.id),
      [LALBAGH_ID, RATARGUL_ID],
    );

    const sylhet = await service.getTravelPins({
      districtId: "BD6091",
      seasons: ["monsoon"],
      hasVideo: false,
      sort: "most_viewed",
      limit: 5,
    });
    assert.deepEqual(
      sylhet.features.map((f) => f.id),
      [RATARGUL_ID],
    );

    const bbox = await service.getTravelPins({
      bbox: "90.3,23.6,90.5,23.8",
      categories: ["heritage_historical"],
    });
    assert.deepEqual(
      bbox.features.map((f) => f.id),
      [LALBAGH_ID],
    );
  });

  it("hydrates full and minimal pin details and maps 400/404 responses to TravelServiceError", async () => {
    const { app } = createRealAppHarness();
    const service = createTravelService({
      baseUrl: BASE_URL,
      fetch: (req) => app.fetch(req),
    });

    const full = await service.getTravelPinDetail(LALBAGH_ID);
    assert.equal(full.id, LALBAGH_ID);
    assert.equal(full.osm_attribution.license, "ODbL-1.0");
    assert.equal(full.videos.length, 1);

    const minimal = await service.getTravelPinDetail(RATARGUL_ID);
    assert.equal(minimal.id, RATARGUL_ID);
    assert.equal(minimal.name_en, null);
    assert.equal(minimal.osm_attribution.license, "CDLA-Permissive-2.0");

    await assert.rejects(
      () => service.getTravelPinDetail("7a7e1001-0000-4000-8000-00000000ffff"),
      (err: unknown) =>
        err instanceof TravelServiceError &&
        err.code === "TRAVEL_PLACE_NOT_FOUND" &&
        err.status === 404,
    );

    await assert.rejects(
      () => service.getTravelPinDetail("not/a-uuid"),
      (err: unknown) =>
        err instanceof TravelServiceError &&
        err.code === "INVALID_ID" &&
        err.status === 400,
    );
  });

  it("executes bilingual searchTravelPlaces and preserves server INVALID_UPAZILA errors", async () => {
    const { app } = createRealAppHarness();
    const service = createTravelService({
      baseUrl: BASE_URL,
      fetch: (req) => app.fetch(req),
    });

    const found = await service.searchTravelPlaces({ q: "রাতারগুল" });
    assert.deepEqual(
      found.items.map((item) => item.id),
      [RATARGUL_ID],
    );

    const empty = await service.searchTravelPlaces({ q: "glacier" });
    assert.equal(empty.total_count, 0);
    assert.deepEqual(empty.items, []);

    await assert.rejects(
      () => service.searchTravelPlaces({ upazilaId: "BD99999999" }),
      (err: unknown) =>
        err instanceof TravelServiceError &&
        err.code === "INVALID_UPAZILA" &&
        err.status === 400,
    );
  });

  it("revalidates via ETag 304, evicts LRU entries at maxCacheEntries, and resets on clearCache()", async () => {
    const { app } = createRealAppHarness();
    const exchanges: Array<{ ifNoneMatch: string | null; status: number }> = [];

    const service = createTravelService({
      baseUrl: BASE_URL,
      maxCacheEntries: 2,
      fetch: async (req) => {
        const ifNoneMatch = req.headers.get("If-None-Match");
        const res = await app.fetch(req);
        exchanges.push({ ifNoneMatch, status: res.status });
        return res;
      },
    });

    const a1 = await service.getTravelPins({ districtId: "BD3026" });
    const b1 = await service.getTravelPinDetail(LALBAGH_ID);
    const a2 = await service.getTravelPins({ districtId: "BD3026" }); // promotes A; B becomes LRU
    assert.deepEqual(a2, a1);
    assert.equal(exchanges[2]?.status, 304);
    assert.ok((exchanges[2]?.ifNoneMatch ?? "").startsWith('W/"'));

    // C evicts B (not A)
    await service.searchTravelPlaces({ q: "Lalbagh" });
    const a3 = await service.getTravelPins({ districtId: "BD3026" });
    assert.deepEqual(a3, a1);
    assert.equal(exchanges[4]?.status, 304);

    // B was evicted, so fetching B goes unconditionally (no If-None-Match -> 200)
    const b2 = await service.getTravelPinDetail(LALBAGH_ID);
    assert.deepEqual(b2, b1);
    assert.equal(exchanges[5]?.ifNoneMatch, null);
    assert.equal(exchanges[5]?.status, 200);

    service.clearCache();
    await service.getTravelPinDetail(LALBAGH_ID);
    assert.equal(exchanges[6]?.ifNoneMatch, null);
    assert.equal(exchanges[6]?.status, 200);
  });

  it("rejects invalid filter inputs client-side without touching upstream fetch", async () => {
    const { app } = createRealAppHarness();
    let calls = 0;
    const service = createTravelService({
      baseUrl: BASE_URL,
      fetch: (req) => {
        calls += 1;
        return app.fetch(req);
      },
    });

    const invalidCategory = "not_a_category" as unknown as TravelCategory;
    await assert.rejects(
      () => service.getTravelPins({ categories: [invalidCategory] }),
      (err: unknown) =>
        err instanceof TravelServiceError && err.code === "INVALID_CATEGORY",
    );
    await assert.rejects(
      () => service.getTravelPins({ categories: [] }),
      (err: unknown) =>
        err instanceof TravelServiceError && err.code === "INVALID_CATEGORY",
    );
    await assert.rejects(
      () => service.searchTravelPlaces({ seasons: [] }),
      (err: unknown) =>
        err instanceof TravelServiceError && err.code === "INVALID_SEASON",
    );
    await assert.rejects(
      () => service.searchTravelPlaces({ q: "Lalbagh", limit: 21 }),
      (err: unknown) =>
        err instanceof TravelServiceError && err.code === "INVALID_QUERY",
    );

    assert.equal(calls, 0);
  });

  it("sends fire-and-forget view beacons without throwing on errors or rate limits", async () => {
    const { app, advanceHour } = createRealAppHarness();
    const service = createTravelService({
      baseUrl: BASE_URL,
      fetch: (req) => app.fetch(req),
    });

    const before = await service.getTravelPinDetail(LALBAGH_ID);
    await service.recordTravelPinView(LALBAGH_ID);
    advanceHour();
    await service.recordTravelPinView(LALBAGH_ID);

    // Bypass cache via search or clearCache to observe incremented view_count
    service.clearCache();
    const after = await service.getTravelPinDetail(LALBAGH_ID);
    assert.ok(after.view_count > before.view_count);

    // Invalid IDs and network faults must never reject
    await service.recordTravelPinView("not-a-uuid");
    const offline = createTravelService({
      baseUrl: BASE_URL,
      fetch: async () => {
        throw new TypeError("offline");
      },
    });
    await offline.recordTravelPinView(LALBAGH_ID);
  });
});
