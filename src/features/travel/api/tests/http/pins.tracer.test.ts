import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiErrorResponseSchema, TravelPinsFeatureCollectionSchema } from "../../../contract/schemas";
import type { TravelCategory, TravelPinsFeatureCollection } from "../../../types";
import { createTravelApp, type TravelAppDeps } from "../../app";
import { createMemoryTravelCache } from "../../cache";
import { systemClock } from "../../clock";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import { createMemoryRateLimiter } from "../../ratelimit";
import type { TravelPinRow, TravelRepository } from "../../repository";
import { snapBboxToZ12 } from "../../tiles";
import { createInMemoryTravelRepository } from "../support/memory_repo";

const TEST_KEY_HEX =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const TEST_SALT_HEX =
  "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f";

const TEST_SIGNER = createImgproxySigner({
  baseUrl: "https://img.aparajeyo.com",
  keyHex: TEST_KEY_HEX,
  saltHex: TEST_SALT_HEX,
  bucket: "travel-media",
});

const GEO = loadGeoDirectory();

function makePinRow(
  overrides: Partial<TravelPinRow> & { id: string },
): TravelPinRow {
  return {
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Sample Place",
    name_bn: "নমুনা স্থান",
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
    thumbnail_s3_key: "photos/travel/7a7e1001-0000-4000-8000-000000000001/a1b2c3d4.webp",
    view_count: 0,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
    ...overrides,
  };
}

const SAMPLE_ROWS: readonly TravelPinRow[] = [
  makePinRow({
    id: "7a7e1001-0000-4000-8000-000000000001",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Fort",
    name_bn: "লালবাগ কেল্লা",
    category: "heritage_historical",
    best_seasons: ["winter", "year_round"],
    lng: 90.3882,
    lat: 23.7189,
    is_featured: true,
    has_video: true,
    video_count: 1,
    view_count: 500,
    youtube_view_count: 18000,
    rating: 4.5,
    review_count: 20,
    review_sum: 90,
  }),
  makePinRow({
    id: "7a7e1001-0000-4000-8000-000000000002",
    district_id: "BD2022",
    upazila_id: "BD20220094",
    name_en: "Inani Sea Beach",
    name_bn: "ইনানী সমুদ্র সৈকত",
    category: "beach_coast",
    best_seasons: ["winter", "summer"],
    lng: 92.0478,
    lat: 21.2294,
    is_featured: false,
    has_video: true,
    video_count: 2,
    thumbnail_s3_key: "photos/travel/7a7e1001-0000-4000-8000-000000000002/b2c3d4e5.webp",
    view_count: 1200,
    youtube_view_count: 24000,
    rating: 4.9,
    review_count: 2,
    review_sum: 9.8,
  }),
  makePinRow({
    id: "7a7e1001-0000-4000-8000-000000000003",
    district_id: "BD6091",
    upazila_id: "BD60910041",
    name_en: "Ratargul Swamp Forest",
    name_bn: "রাতারগুল সোয়াম্প ফরেস্ট",
    category: "forest_wildlife",
    best_seasons: ["monsoon"],
    lng: 91.9219,
    lat: 25.0086,
    is_featured: true,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: "photos/travel/7a7e1001-0000-4000-8000-000000000003/c3d4e5f6.webp",
    view_count: 900,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  }),
  makePinRow({
    id: "7a7e1001-0000-4000-8000-000000000004",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Ahsan Manzil",
    name_bn: "আহসান মঞ্জিল",
    category: "museum_landmark",
    best_seasons: ["year_round"],
    lng: 90.4059,
    lat: 23.7086,
    is_featured: false,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 300,
    youtube_view_count: 0,
    rating: 4.2,
    review_count: 10,
    review_sum: 42,
  }),
  makePinRow({
    id: "7a7e1001-0000-4000-8000-000000000005",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: null,
    name_bn: "শহীদ মিনার",
    category: "heritage_historical",
    best_seasons: ["winter"],
    lng: 90.3965,
    lat: 23.7272,
    is_featured: false,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 50,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  }),
  makePinRow({
    id: "7a7e1001-0000-4000-8000-000000000006",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Inactive Spot",
    name_bn: "নিষ্ক্রিয় স্থান",
    category: "other",
    is_featured: true,
    is_active: false,
    has_video: true,
    video_count: 1,
  }),
  makePinRow({
    id: "7a7e1001-0000-4000-8000-000000000007",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Hidden Spot",
    name_bn: "লুকানো স্থান",
    category: "other",
    is_featured: true,
    is_hidden: true,
    has_video: true,
    video_count: 1,
  }),
];

function buildTestApp(
  rows: readonly TravelPinRow[] = SAMPLE_ROWS,
  overrides?: Partial<TravelAppDeps>,
) {
  const baseRepo = createInMemoryTravelRepository(rows, "2026-12-01");
  const cache = createMemoryTravelCache();
  const deps: TravelAppDeps = {
    config: {
      corsOrigins: ["https://aparajeyobangla.com"],
      viewHmacSecretHex: "404142434445464748494a4b4c4d4e4f",
    },
    geo: GEO,
    repo: baseRepo,
    cache,
    signer: TEST_SIGNER,
    clock: systemClock,
    rateLimiter: createMemoryRateLimiter(systemClock),
    ...overrides,
  };
  return { app: createTravelApp(deps), deps };
}

async function parsePinsJson(res: Response): Promise<TravelPinsFeatureCollection> {
  const json: unknown = await res.json();
  const parsed = TravelPinsFeatureCollectionSchema.parse(json);
  for (const feature of parsed.features) {
    if (feature.properties.thumbnail_url !== null) {
      assert.equal(TEST_SIGNER.verifySignature(feature.properties.thumbnail_url), true);
    }
  }
  return parsed;
}

describe("GET /api/v1/travel/health", () => {
  it("returns 200 ok with overlay travel", async () => {
    const { app } = buildTestApp();
    const res = await app.request("/api/v1/travel/health");
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: "ok", overlay: "travel" });
  });
});

describe("GET /api/v1/pins?overlay=travel", () => {
  it("national view returns all active non-hidden travel POIs ordered by featured/video and honors 2,000 cap + truncated", async () => {
    const { app } = buildTestApp();
    const res = await app.request("/api/v1/pins?overlay=travel");
    assert.equal(res.status, 200);
    const body = await parsePinsJson(res);
    assert.equal(body.metadata.overlay, "travel");
    assert.equal(body.metadata.district_id, null);
    assert.equal(body.metadata.truncated, false);
    assert.deepEqual(
      body.features.map((f) => f.properties.id),
      [
        "7a7e1001-0000-4000-8000-000000000001", // featured + 1 video
        "7a7e1001-0000-4000-8000-000000000003", // featured + 0 videos
        "7a7e1001-0000-4000-8000-000000000002", // not featured + has_video
        "7a7e1001-0000-4000-8000-000000000004", // not featured + no video (Ahsan Manzil)
        "7a7e1001-0000-4000-8000-000000000005", // not featured + no video (null/শহীদ মিনার)
      ],
    );

    // 2,005 unfeatured, non-video active Travel rows plus inactive/hidden/merged/food rows:
    // national scope must still return 2,000 active Travel rows with truncated: true.
    const bulkRows: TravelPinRow[] = [
      ...Array.from({ length: 2005 }, (_, i) => {
        const hex = String(i + 1).padStart(12, "0");
        return makePinRow({
          id: `7a7e1001-0000-4000-8000-${hex}`,
          name_en: `Pin ${String(i + 1).padStart(4, "0")}`,
          is_featured: false,
          has_video: false,
          video_count: 0,
          thumbnail_s3_key: null,
        });
      }),
      makePinRow({
        id: "7a7e1001-0000-4000-8000-999999999901",
        name_en: "AAA Inactive",
        is_active: false,
        is_featured: true,
      }),
      makePinRow({
        id: "7a7e1001-0000-4000-8000-999999999902",
        name_en: "AAA Hidden",
        is_hidden: true,
        is_featured: true,
      }),
      makePinRow({
        id: "7a7e1001-0000-4000-8000-999999999903",
        name_en: "AAA Merged",
        merged_into_id: "7a7e1001-0000-4000-8000-000000000001",
        is_featured: true,
      }),
      makePinRow({
        id: "7a7e1001-0000-4000-8000-999999999904",
        name_en: "AAA Food Row",
        overlay_type: "food",
        is_featured: true,
      }),
    ];
    const { app: bulkApp } = buildTestApp(bulkRows);
    const bulkRes = await bulkApp.request("/api/v1/pins?overlay=travel");
    assert.equal(bulkRes.status, 200);
    const bulkBody = await parsePinsJson(bulkRes);
    assert.equal(bulkBody.metadata.total_count, 2000);
    assert.equal(bulkBody.features.length, 2000);
    assert.equal(bulkBody.metadata.truncated, true);
    assert.equal(
      bulkBody.features.some((f) => f.properties.name_en?.startsWith("AAA ")),
      false,
    );
  });

  it("district_id view returns all active non-hidden pins in district ignoring is_featured and enforces 5,000 cap", async () => {
    const { app } = buildTestApp();
    const res = await app.request("/api/v1/pins?overlay=travel&district_id=BD3026");
    assert.equal(res.status, 200);
    const body = await parsePinsJson(res);
    assert.equal(body.metadata.district_id, "BD3026");
    assert.equal(body.metadata.truncated, false);
    // Scoped default sort orders by name_en ASC NULLS LAST -> Ahsan Manzil, Lalbagh Fort, null/শহীদ মিনার.
    assert.deepEqual(
      body.features.map((f) => f.properties.id),
      [
        "7a7e1001-0000-4000-8000-000000000004",
        "7a7e1001-0000-4000-8000-000000000001",
        "7a7e1001-0000-4000-8000-000000000005",
      ],
    );

    const bulkDistrictRows: TravelPinRow[] = Array.from({ length: 5002 }, (_, i) => {
      const hex = String(i + 1).padStart(12, "0");
      const categories: readonly TravelCategory[] = ["park_resort", "other"];
      return makePinRow({
        id: `7a7e2002-0000-4000-8000-${hex}`,
        district_id: "BD3026",
        name_en: `District Spot ${String(i + 1).padStart(4, "0")}`,
        category: categories[i % 2] ?? "other",
        is_featured: false,
        thumbnail_s3_key: null,
      });
    });
    const { app: bulkApp } = buildTestApp(bulkDistrictRows);
    const bulkRes = await bulkApp.request("/api/v1/pins?overlay=travel&district_id=BD3026");
    assert.equal(bulkRes.status, 200);
    const bulkBody = await parsePinsJson(bulkRes);
    assert.equal(bulkBody.features.length, 5000);
    assert.equal(bulkBody.metadata.total_count, 5000);
    assert.equal(bulkBody.metadata.truncated, true);
  });

  it("bbox view snaps outward to z12 tiles and excludes pins outside the snapped envelope", async () => {
    // Request a tight box covering only Dhaka (90.38,23.70,90.41,23.73), well inside z12.
    const snapped = snapBboxToZ12([90.38, 23.7, 90.41, 23.73]);
    // Place one pin just outside the raw box yet inside the snapped envelope, and one well outside.
    const edgeLng = (90.41 + snapped.maxLng) / 2;
    const rows: TravelPinRow[] = [
      makePinRow({
        id: "7a7e1001-0000-4000-8000-000000000011",
        name_en: "Inside Snapped z12",
        lng: edgeLng,
        lat: 23.71,
        thumbnail_s3_key: null,
      }),
      makePinRow({
        id: "7a7e1001-0000-4000-8000-000000000012",
        name_en: "Outside Snapped z12",
        lng: snapped.maxLng + 0.05,
        lat: 23.71,
        thumbnail_s3_key: null,
      }),
    ];
    const { app } = buildTestApp(rows);
    const res = await app.request(
      "/api/v1/pins?overlay=travel&bbox=90.38,23.7,90.41,23.73",
    );
    assert.equal(res.status, 200);
    const body = await parsePinsJson(res);
    assert.deepEqual(
      body.features.map((f) => f.properties.id),
      ["7a7e1001-0000-4000-8000-000000000011"],
    );
  });

  it("supports category, season, has_video=true vs false, and ignores date and mode", async () => {
    const { app } = buildTestApp();

    // Single category
    const beachRes = await app.request(
      "/api/v1/pins?overlay=travel&category=beach_coast&date=2026-12-01&mode=live",
    );
    const beachBody = await parsePinsJson(beachRes);
    assert.deepEqual(
      beachBody.features.map((f) => f.properties.id),
      ["7a7e1001-0000-4000-8000-000000000002"],
    );

    // Comma-OR category + district
    const multiCatRes = await app.request(
      "/api/v1/pins?overlay=travel&district_id=BD3026&category=museum_landmark,heritage_historical",
    );
    const multiCatBody = await parsePinsJson(multiCatRes);
    assert.equal(multiCatBody.features.length, 3);

    // Season comma-OR
    const seasonRes = await app.request(
      "/api/v1/pins?overlay=travel&season=monsoon,summer",
    );
    const seasonBody = await parsePinsJson(seasonRes);
    assert.deepEqual(
      seasonBody.features.map((f) => f.properties.id),
      [
        "7a7e1001-0000-4000-8000-000000000003", // featured + monsoon
        "7a7e1001-0000-4000-8000-000000000002", // has_video + summer
      ],
    );

    // has_video=true excludes non-video featured Ratargul
    const vidTrueRes = await app.request("/api/v1/pins?overlay=travel&has_video=true");
    const vidTrueBody = await parsePinsJson(vidTrueRes);
    assert.deepEqual(
      vidTrueBody.features.map((f) => f.properties.id),
      [
        "7a7e1001-0000-4000-8000-000000000001",
        "7a7e1001-0000-4000-8000-000000000002",
      ],
    );

    // has_video=false excludes video POIs and keeps non-video active travel POIs
    const vidFalseRes = await app.request("/api/v1/pins?overlay=travel&has_video=false");
    const vidFalseBody = await parsePinsJson(vidFalseRes);
    assert.deepEqual(
      vidFalseBody.features.map((f) => f.properties.id),
      [
        "7a7e1001-0000-4000-8000-000000000003",
        "7a7e1001-0000-4000-8000-000000000004",
        "7a7e1001-0000-4000-8000-000000000005",
      ],
    );
  });

  it("implements most_viewed, most_popular, top_rated, tie-breakers, and post-sort limit + truncated", async () => {
    const { app } = buildTestApp();

    // most_viewed across all active national travel pins
    const viewedRes = await app.request("/api/v1/pins?overlay=travel&sort=most_viewed");
    const viewedBody = await parsePinsJson(viewedRes);
    assert.deepEqual(
      viewedBody.features.map((f) => f.properties.id),
      [
        "7a7e1001-0000-4000-8000-000000000002", // 1200
        "7a7e1001-0000-4000-8000-000000000003", // 900
        "7a7e1001-0000-4000-8000-000000000001", // 500
        "7a7e1001-0000-4000-8000-000000000004", // 300
        "7a7e1001-0000-4000-8000-000000000005", // 50
      ],
    );

    // most_popular: Lalbagh (20 reviews + 18k YT) > Inani (2 reviews + 24k YT) > Ahsan Manzil (10 reviews) > Ratargul (0 reviews, 900 views) > Shaheed Minar (0 reviews, 50 views)
    const popRes = await app.request("/api/v1/pins?overlay=travel&sort=most_popular");
    const popBody = await parsePinsJson(popRes);
    assert.deepEqual(
      popBody.features.map((f) => f.properties.id),
      [
        "7a7e1001-0000-4000-8000-000000000001",
        "7a7e1001-0000-4000-8000-000000000002",
        "7a7e1001-0000-4000-8000-000000000004",
        "7a7e1001-0000-4000-8000-000000000003",
        "7a7e1001-0000-4000-8000-000000000005",
      ],
    );

    // top_rated: Bayesian shrinks Lalbagh (20 reviews, 4.5 -> ~4.30) above Inani & Ahsan Manzil,
    // and unreviewed places (Ratargul, then Shaheed Minar) sort last.
    const ratedRes = await app.request("/api/v1/pins?overlay=travel&sort=top_rated");
    const ratedBody = await parsePinsJson(ratedRes);
    assert.deepEqual(
      ratedBody.features.map((f) => f.properties.id),
      [
        "7a7e1001-0000-4000-8000-000000000001",
        "7a7e1001-0000-4000-8000-000000000004",
        "7a7e1001-0000-4000-8000-000000000002",
        "7a7e1001-0000-4000-8000-000000000003",
        "7a7e1001-0000-4000-8000-000000000005",
      ],
    );

    // limit applied after sort sets truncated: true when more match
    const limitRes = await app.request(
      "/api/v1/pins?overlay=travel&sort=most_viewed&limit=2",
    );
    const limitBody = await parsePinsJson(limitRes);
    assert.equal(limitBody.metadata.total_count, 2);
    assert.equal(limitBody.metadata.truncated, true);
    assert.deepEqual(
      limitBody.features.map((f) => f.properties.id),
      [
        "7a7e1001-0000-4000-8000-000000000002",
        "7a7e1001-0000-4000-8000-000000000003",
      ],
    );
  });

  it("returns 200 with empty features when no pins match", async () => {
    const { app } = buildTestApp();
    const res = await app.request("/api/v1/pins?overlay=travel&category=island");
    assert.equal(res.status, 200);
    const body = await parsePinsJson(res);
    assert.equal(body.features.length, 0);
    assert.equal(body.metadata.total_count, 0);
    assert.equal(body.metadata.truncated, false);
  });

  it("sets weak ETag, Cache-Control, CORS headers, serves 304 on If-None-Match, caches in memory, and invalidates on epoch bump", async () => {
    const baseRepo = createInMemoryTravelRepository(SAMPLE_ROWS, "2026-12-01");
    let listCalls = 0;
    const countingRepo: TravelRepository = {
      ...baseRepo,
      async listPins(query) {
        listCalls += 1;
        return baseRepo.listPins(query);
      },
    };
    const { app, deps } = buildTestApp(SAMPLE_ROWS, { repo: countingRepo });

    const firstRes = await app.request("/api/v1/pins?overlay=travel", {
      headers: { Origin: "https://aparajeyobangla.com" },
    });
    assert.equal(firstRes.status, 200);
    assert.equal(listCalls, 1);
    assert.equal(firstRes.headers.get("Cache-Control"), "public, max-age=60");
    assert.equal(firstRes.headers.get("Access-Control-Expose-Headers"), "ETag");
    assert.equal(
      firstRes.headers.get("Access-Control-Allow-Origin"),
      "https://aparajeyobangla.com",
    );
    assert.ok(firstRes.headers.get("Vary")?.includes("Origin"));
    assert.equal(firstRes.headers.get("X-Cache"), "MISS");

    const etag = firstRes.headers.get("ETag");
    assert.ok(etag !== null && /^W\/"[0-9a-f]+"$/.test(etag));
    await parsePinsJson(firstRes);

    // Second request should hit cache without touching repo.listPins
    const hitRes = await app.request("/api/v1/pins?overlay=travel");
    assert.equal(hitRes.status, 200);
    assert.equal(listCalls, 1);
    assert.equal(hitRes.headers.get("X-Cache"), "HIT");
    assert.equal(hitRes.headers.get("ETag"), etag);

    // Conditional GET returns 304 with empty body and retained cache/ETag headers
    const notModifiedRes = await app.request("/api/v1/pins?overlay=travel", {
      headers: {
        Origin: "https://aparajeyobangla.com",
        "If-None-Match": etag,
      },
    });
    assert.equal(notModifiedRes.status, 304);
    assert.equal(await notModifiedRes.text(), "");
    assert.equal(listCalls, 1);
    assert.equal(notModifiedRes.headers.get("ETag"), etag);
    assert.equal(notModifiedRes.headers.get("Cache-Control"), "public, max-age=60");
    assert.equal(
      notModifiedRes.headers.get("Access-Control-Allow-Origin"),
      "https://aparajeyobangla.com",
    );

    // Bumping epoch invalidates cached response cleanly
    await deps.cache.bumpEpoch();
    const afterBumpRes = await app.request("/api/v1/pins?overlay=travel");
    assert.equal(afterBumpRes.status, 200);
    assert.equal(afterBumpRes.headers.get("X-Cache"), "MISS");
    assert.equal(listCalls, 2);

    // CORS preflight OPTIONS works cleanly
    const preflightRes = await app.request("/api/v1/pins", {
      method: "OPTIONS",
      headers: {
        Origin: "https://aparajeyobangla.com",
        "Access-Control-Request-Method": "GET",
      },
    });
    assert.equal(preflightRes.status, 204);
    assert.equal(
      preflightRes.headers.get("Access-Control-Allow-Origin"),
      "https://aparajeyobangla.com",
    );
  });

  it("rejects invalid query parameters with strict contract error codes and never leaks internal 500 errors", async () => {
    const { app } = buildTestApp();
    const invalidCases: readonly [string, string][] = [
      ["/api/v1/pins", "INVALID_QUERY"],
      ["/api/v1/pins?overlay=food", "INVALID_QUERY"],
      ["/api/v1/pins?overlay=travel&district_id=BD3026&bbox=90.3,23.7,90.4,23.8", "INVALID_QUERY"],
      ["/api/v1/pins?overlay=travel&district_id=BD9999", "INVALID_DISTRICT"],
      ["/api/v1/pins?overlay=travel&bbox=87.0,23.7,90.4,23.8", "INVALID_BBOX"],
      ["/api/v1/pins?overlay=travel&bbox=90.0,23.0,92.5,24.0", "INVALID_BBOX"],
      ["/api/v1/pins?overlay=travel&bbox=90.5,23.0,90.4,24.0", "INVALID_BBOX"],
      ["/api/v1/pins?overlay=travel&category=street_food", "INVALID_CATEGORY"],
      ["/api/v1/pins?overlay=travel&category=", "INVALID_CATEGORY"],
      ["/api/v1/pins?overlay=travel&season=autumn", "INVALID_SEASON"],
      ["/api/v1/pins?overlay=travel&has_video=TRUE", "INVALID_QUERY"],
      ["/api/v1/pins?overlay=travel&sort=MOST_VIEWED", "INVALID_QUERY"],
      ["/api/v1/pins?overlay=travel&limit=0x10", "INVALID_QUERY"],
      ["/api/v1/pins?overlay=travel&limit=1e2", "INVALID_QUERY"],
      ["/api/v1/pins?overlay=travel&limit=5001", "INVALID_QUERY"],
      ["/api/v1/pins?overlay=travel&limit=0", "INVALID_QUERY"],
    ];

    for (const [url, expectedCode] of invalidCases) {
      const res = await app.request(url);
      assert.equal(res.status, 400, `Expected 400 for ${url}`);
      const parsed = ApiErrorResponseSchema.parse(await res.json());
      assert.equal(parsed.error.code, expectedCode, `Unexpected code for ${url}`);
    }

    // Unknown route -> 404 NOT_FOUND
    const notFoundRes = await app.request("/api/v1/travel/does-not-exist");
    assert.equal(notFoundRes.status, 404);
    assert.equal(ApiErrorResponseSchema.parse(await notFoundRes.json()).error.code, "NOT_FOUND");

    // Repository failure -> 500 INTERNAL_ERROR without leaking SQL/secret text
    const baseFailingRepo = createInMemoryTravelRepository(SAMPLE_ROWS, "2026-12-01");
    const failingRepo: TravelRepository = {
      ...baseFailingRepo,
      listPins: async () => {
        throw new Error("SELECT * FROM secret_table FAILED: postgres://user:pass@host/db");
      },
    };
    const { app: failingApp } = buildTestApp(SAMPLE_ROWS, { repo: failingRepo });
    const errRes = await failingApp.request("/api/v1/pins?overlay=travel");
    assert.equal(errRes.status, 500);
    const errText = await errRes.text();
    assert.equal(errText.includes("secret_table"), false);
    assert.equal(errText.includes("postgres://"), false);
    const parsedErr = ApiErrorResponseSchema.parse(JSON.parse(errText));
    assert.equal(parsedErr.error.code, "INTERNAL_ERROR");
  });
});
