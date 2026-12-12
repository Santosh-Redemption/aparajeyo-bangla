import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TravelSearchResponseSchema } from "../../../contract/schemas";
import { createTravelApp } from "../../app";
import { createMemoryTravelCache } from "../../cache";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import { createMemoryRateLimiter } from "../../ratelimit";
import type { TravelPinRow, TravelRepository } from "../../repository";
import {
  createInMemoryTravelRepository,
  type MemoryTravelRepositoryOptions,
} from "../support/memory_repo";

const GEO = loadGeoDirectory();

const SIGNER = createImgproxySigner({
  baseUrl: "https://img.aparajeyo.com",
  keyHex: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  saltHex: "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
  bucket: "travel-media",
});

const TEST_VIEW_HMAC_SECRET = "404142434445464748494a4b4c4d4e4f";

const CORPUS: readonly TravelPinRow[] = [
  {
    id: "7a7e1001-0000-4000-8000-000000000001",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Fort",
    name_bn: "লালবাগ কেল্লা",
    name_norm: "লালবাগ কেল্লা",
    name_roman: "lalbagh fort",
    category: "heritage_historical",
    best_seasons: ["winter", "year_round"],
    source: "osm",
    lng: 90.3882,
    lat: 23.7189,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: true,
    video_count: 1,
    thumbnail_s3_key:
      "photos/travel/7a7e1001-0000-4000-8000-000000000001/a1b2c3d4.webp",
    view_count: 8400,
    youtube_view_count: 25000,
    rating: 4.65,
    review_count: 12,
    review_sum: 56,
  },
  {
    id: "7a7e1001-0000-4000-8000-000000000002",
    district_id: "BD6091",
    upazila_id: "BD60910041",
    name_en: "Ratargul Swamp Forest",
    name_bn: "রাতারগুল সোয়াম্প ফরেস্ট",
    name_norm: "রাতারগুল সোয়াম্প ফরেস্ট",
    name_roman: "ratargul swamp forest",
    category: "forest_wildlife",
    best_seasons: ["monsoon", "winter"],
    source: "osm",
    lng: 91.9219,
    lat: 25.0086,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: true,
    video_count: 2,
    thumbnail_s3_key:
      "photos/travel/7a7e1001-0000-4000-8000-000000000002/b2c3d4e5.webp",
    view_count: 11240,
    youtube_view_count: 42000,
    rating: 4.82,
    review_count: 20,
    review_sum: 96,
  },
  {
    id: "7a7e1001-0000-4000-8000-000000000003",
    district_id: "BD6091",
    upazila_id: "BD60910062",
    name_en: "Khadimnagar National Park",
    name_bn: "খাদিমনগর জাতীয় উদ্যান",
    name_norm: "খাদিমনগর জাতীয় উদ্যান",
    name_roman: "khadimnagar national park",
    category: "forest_wildlife",
    best_seasons: ["winter", "year_round"],
    source: "osm",
    lng: 91.9384,
    lat: 24.9312,
    is_featured: false,
    is_active: true,
    is_hidden: false,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 3180,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
  {
    id: "7a7e1001-0000-4000-8000-000000000004",
    district_id: "BD2022",
    upazila_id: "BD20220024",
    name_en: "Cox's Bazar Sea Beach",
    name_bn: "কক্সবাজার সমুদ্র সৈকত",
    name_norm: "কক্সবাজার সমুদ্র সৈকত",
    name_roman: "coxs bazar sea beach",
    category: "beach_coast",
    best_seasons: ["winter"],
    source: "overture",
    lng: 91.9781,
    lat: 21.4272,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 15000,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
  {
    id: "7a7e1001-0000-4000-8000-000000000005",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Star Mosque",
    name_bn: "তারা মসজিদ",
    name_norm: "তারা মসজিদ",
    name_roman: "star mosque",
    category: "religious_cultural",
    best_seasons: ["year_round"],
    source: "osm",
    lng: 90.4017,
    lat: 23.7152,
    is_featured: false,
    is_active: true,
    is_hidden: false,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 2400,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
  // Invisible rows: hidden, inactive, merged, and non-travel overlay
  {
    id: "7a7e1001-0000-4000-8000-000000000091",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Hidden Annex",
    name_bn: "লুকানো লালবাগ",
    category: "heritage_historical",
    best_seasons: ["winter"],
    source: "osm",
    lng: 90.388,
    lat: 23.719,
    is_featured: false,
    is_active: true,
    is_hidden: true,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 0,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
  {
    id: "7a7e1001-0000-4000-8000-000000000092",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Closed",
    name_bn: "বন্ধ লালবাগ",
    category: "heritage_historical",
    best_seasons: ["winter"],
    source: "osm",
    lng: 90.388,
    lat: 23.719,
    is_featured: false,
    is_active: false,
    is_hidden: false,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 0,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
  {
    id: "7a7e1001-0000-4000-8000-000000000093",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Merged",
    name_bn: "মার্জড লালবাগ",
    category: "heritage_historical",
    best_seasons: ["winter"],
    source: "osm",
    lng: 90.388,
    lat: 23.719,
    is_featured: false,
    is_active: true,
    is_hidden: false,
    merged_into_id: "7a7e1001-0000-4000-8000-000000000001",
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 0,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
  {
    id: "7a7e1001-0000-4000-8000-000000000094",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Biriyani House",
    name_bn: "লালবাগ বিরিয়ানি",
    category: "other",
    best_seasons: [],
    source: "osm",
    lng: 90.388,
    lat: 23.719,
    is_featured: false,
    is_active: true,
    is_hidden: false,
    overlay_type: "food",
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 9999,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
];

function makeSearchApp(
  rows: readonly TravelPinRow[] = CORPUS,
  options: MemoryTravelRepositoryOptions = {},
) {
  const fixedClock = { now: () => new Date("2026-12-01T12:00:00.000Z") };
  const baseRepo = createInMemoryTravelRepository(rows, "2026-12-01", options);
  let searchCalls = 0;
  const repo: TravelRepository = {
    ...baseRepo,
    async searchPlaces(query) {
      searchCalls += 1;
      return baseRepo.searchPlaces(query);
    },
  };
  const cache = createMemoryTravelCache(fixedClock);
  const app = createTravelApp({
    config: {
      corsOrigins: ["https://aparajeyo.com"],
      viewHmacSecretHex: TEST_VIEW_HMAC_SECRET,
    },
    geo: GEO,
    repo,
    cache,
    signer: SIGNER,
    clock: fixedClock,
    rateLimiter: createMemoryRateLimiter(fixedClock),
  });
  return { app, cache, getSearchCalls: () => searchCalls };
}

describe("GET /api/v1/travel/search", () => {
  it("supports free-text English, Bangla, and Banglish queries with relevance scores and signed thumbnails", async () => {
    const { app } = makeSearchApp();

    const enRes = await app.request("/api/v1/travel/search?q=Lalbagh");
    assert.equal(enRes.status, 200);
    const enBody = TravelSearchResponseSchema.parse(await enRes.json());
    assert.equal(enBody.query.q, "lalbagh");
    assert.equal(enBody.query.sort, "relevance");
    assert.equal(enBody.query.limit, 10);
    assert.deepEqual(
      enBody.items.map((item) => item.id),
      ["7a7e1001-0000-4000-8000-000000000001"],
    );
    assert.equal(enBody.items[0]?.rating, 4.7);
    assert.ok((enBody.items[0]?.score ?? 0) >= 0.9);
    const thumbUrl = enBody.items[0]?.thumbnail_url;
    assert.ok(thumbUrl !== null && thumbUrl !== undefined);
    assert.equal(SIGNER.verifySignature(thumbUrl), true);

    const bnRes = await app.request(
      `/api/v1/travel/search?q=${encodeURIComponent("  রাতারগুল \t ")}`,
    );
    assert.equal(bnRes.status, 200);
    const bnBody = TravelSearchResponseSchema.parse(await bnRes.json());
    assert.equal(bnBody.query.q, "রাতারগুল");
    assert.deepEqual(
      bnBody.items.map((item) => item.id),
      ["7a7e1001-0000-4000-8000-000000000002"],
    );
    assert.equal(bnBody.items[0]?.score, 1);

    const banglishRes = await app.request("/api/v1/travel/search?q=ratargul");
    assert.equal(banglishRes.status, 200);
    const banglishBody = TravelSearchResponseSchema.parse(await banglishRes.json());
    assert.deepEqual(
      banglishBody.items.map((item) => item.id),
      ["7a7e1001-0000-4000-8000-000000000002"],
    );
  });

  it("matches bilingual English/Bangla category synonyms with score 1", async () => {
    const { app } = makeSearchApp();

    const forestRes = await app.request("/api/v1/travel/search?q=forest");
    const forestBody = TravelSearchResponseSchema.parse(await forestRes.json());
    // Both forest_wildlife places (including Khadimnagar National Park, whose name lacks "forest")
    // match via category synonym with score 1 ahead of trigram partial match "Lalbagh Fort" (0.3333).
    assert.deepEqual(
      forestBody.items.slice(0, 2).map((item) => [item.id, item.score]),
      [
        ["7a7e1001-0000-4000-8000-000000000002", 1],
        ["7a7e1001-0000-4000-8000-000000000003", 1],
      ],
    );

    const beachRes = await app.request(
      `/api/v1/travel/search?q=${encodeURIComponent("সৈকত")}`,
    );
    const beachBody = TravelSearchResponseSchema.parse(await beachRes.json());
    assert.deepEqual(
      beachBody.items.map((item) => [item.id, item.score]),
      [["7a7e1001-0000-4000-8000-000000000004", 1]],
    );

    const mosqueRes = await app.request(
      `/api/v1/travel/search?q=${encodeURIComponent("মসজিদ")}`,
    );
    const mosqueBody = TravelSearchResponseSchema.parse(await mosqueRes.json());
    assert.deepEqual(
      mosqueBody.items.map((item) => [item.id, item.score]),
      [["7a7e1001-0000-4000-8000-000000000005", 1]],
    );
  });

  it("supports filter-only search without q (sort=default, item.score=null) and AND/OR combinations", async () => {
    const { app } = makeSearchApp();

    const res = await app.request(
      "/api/v1/travel/search?district_id=BD6091&category=forest_wildlife,beach_coast,forest_wildlife&season=monsoon,winter,monsoon",
    );
    assert.equal(res.status, 200);
    const body = TravelSearchResponseSchema.parse(await res.json());
    assert.deepEqual(body.query, {
      q: null,
      district_id: "BD6091",
      upazila_id: null,
      category: ["beach_coast", "forest_wildlife"],
      season: ["monsoon", "winter"],
      sort: "default",
      limit: 10,
    });
    assert.deepEqual(
      body.items.map((item) => [item.id, item.score]),
      [
        ["7a7e1001-0000-4000-8000-000000000003", null],
        ["7a7e1001-0000-4000-8000-000000000002", null],
      ],
    );

    const upazilaRes = await app.request(
      "/api/v1/travel/search?district_id=BD6091&upazila_id=BD60910041",
    );
    assert.equal(upazilaRes.status, 200);
    const upazilaBody = TravelSearchResponseSchema.parse(await upazilaRes.json());
    assert.deepEqual(
      upazilaBody.items.map((item) => item.id),
      ["7a7e1001-0000-4000-8000-000000000002"],
    );
  });

  it("applies custom sort with q intact, respects limit & truncated, and configures similarity threshold", async () => {
    const nearRows: readonly TravelPinRow[] = [
      {
        ...CORPUS[0]!,
        id: "7a7e1001-0000-4000-8000-000000000101",
        name_en: "Lalbagh Alpha",
        name_bn: "লালবাগ আলফা",
        name_norm: "লালবাগ আলফা",
        name_roman: "lalbagh alpha",
        view_count: 100,
        youtube_view_count: 0,
        rating: 4.1,
        review_count: 5,
        review_sum: 21,
      },
      {
        ...CORPUS[0]!,
        id: "7a7e1001-0000-4000-8000-000000000102",
        name_en: "Lalbag Fort Gate",
        name_bn: "লালবাগ গেট",
        name_norm: "লালবাগ গেট",
        name_roman: "lalbag fort gate",
        view_count: 5000,
        youtube_view_count: 0,
        rating: 4.9,
        review_count: 30,
        review_sum: 147,
      },
    ];

    const { app } = makeSearchApp(nearRows);
    const topRatedRes = await app.request(
      "/api/v1/travel/search?q=lalbagh&sort=top_rated&limit=1",
    );
    assert.equal(topRatedRes.status, 200);
    const topRatedBody = TravelSearchResponseSchema.parse(await topRatedRes.json());
    assert.equal(topRatedBody.query.sort, "top_rated");
    assert.equal(topRatedBody.total_count, 1);
    assert.equal(topRatedBody.truncated, true);
    assert.equal(
      topRatedBody.items[0]?.id,
      "7a7e1001-0000-4000-8000-000000000102",
    );
    assert.ok(typeof topRatedBody.items[0]?.score === "number");

    const { app: strictApp } = makeSearchApp(nearRows, {
      wordSimilarityThreshold: 0.9,
    });
    const strictRes = await strictApp.request("/api/v1/travel/search?q=lalbagh");
    const strictBody = TravelSearchResponseSchema.parse(await strictRes.json());
    assert.deepEqual(
      strictBody.items.map((item) => item.name_en),
      ["Lalbagh Alpha"],
    );
  });

  it("returns 200 with empty items on no match and enforces boundary validation errors", async () => {
    const { app } = makeSearchApp();

    const emptyRes = await app.request("/api/v1/travel/search?q=glacier");
    assert.equal(emptyRes.status, 200);
    const emptyBody = TravelSearchResponseSchema.parse(await emptyRes.json());
    assert.equal(emptyBody.total_count, 0);
    assert.equal(emptyBody.truncated, false);
    assert.deepEqual(emptyBody.items, []);

    const q100Res = await app.request(
      `/api/v1/travel/search?q=${"a".repeat(100)}&limit=20`,
    );
    assert.equal(q100Res.status, 200);
    assert.equal(
      TravelSearchResponseSchema.parse(await q100Res.json()).query.limit,
      20,
    );

    const invalidCases: readonly [string, string][] = [
      ["", "INVALID_QUERY"],
      ["q=%20%20%20", "INVALID_QUERY"],
      [`q=${"a".repeat(101)}`, "INVALID_QUERY"],
      ["district_id=BD9999", "INVALID_DISTRICT"],
      ["upazila_id=BD99999999", "INVALID_UPAZILA"],
      ["district_id=BD6091&upazila_id=BD30262000", "INVALID_QUERY"],
      ["district_id=BD3026&sort=relevance", "INVALID_QUERY"],
      ["q=Lalbagh&sort=newest", "INVALID_QUERY"],
      ["q=Lalbagh&limit=0", "INVALID_QUERY"],
      ["q=Lalbagh&limit=21", "INVALID_QUERY"],
      ["q=Lalbagh&limit=1.5", "INVALID_QUERY"],
      ["q=Lalbagh&limit=1e1", "INVALID_QUERY"],
      ["q=Lalbagh&limit=0x10", "INVALID_QUERY"],
      ["category=restaurant", "INVALID_CATEGORY"],
      ["season=autumn", "INVALID_SEASON"],
    ];

    for (const [qs, expectedCode] of invalidCases) {
      const res = await app.request(`/api/v1/travel/search?${qs}`);
      assert.equal(res.status, 400, `Expected 400 for "${qs}"`);
      assert.equal(res.headers.get("Cache-Control"), "no-store");
      const json: unknown = await res.json();
      assert.equal(
        typeof json === "object" &&
          json !== null &&
          "error" in json &&
          typeof json.error === "object" &&
          json.error !== null &&
          "code" in json.error
          ? json.error.code
          : undefined,
        expectedCode,
        `Expected ${expectedCode} for "${qs}"`,
      );
    }
  });

  it("caches search payloads, serves weak ETag / 304, and invalidates on epoch bump", async () => {
    const { app, cache, getSearchCalls } = makeSearchApp();

    const first = await app.request("/api/v1/travel/search?q=Lalbagh", {
      headers: { Origin: "https://aparajeyo.com" },
    });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("X-Cache"), "MISS");
    assert.equal(first.headers.get("Cache-Control"), "public, max-age=60");
    assert.ok(
      (first.headers.get("Access-Control-Expose-Headers") ?? "").includes("ETag"),
    );
    assert.ok((first.headers.get("Vary") ?? "").includes("Origin"));
    const etag = first.headers.get("ETag");
    assert.ok(etag !== null && etag.startsWith('W/"'));
    assert.equal(getSearchCalls(), 1);

    const second = await app.request("/api/v1/travel/search?q=Lalbagh");
    assert.equal(second.status, 200);
    assert.equal(second.headers.get("X-Cache"), "HIT");
    assert.equal(getSearchCalls(), 1);

    const revalidated = await app.request("/api/v1/travel/search?q=Lalbagh", {
      headers: { "If-None-Match": etag },
    });
    assert.equal(revalidated.status, 304);
    assert.equal(await revalidated.text(), "");
    assert.equal(getSearchCalls(), 1);

    await cache.bumpEpoch();
    const afterBump = await app.request("/api/v1/travel/search?q=Lalbagh");
    assert.equal(afterBump.status, 200);
    assert.equal(afterBump.headers.get("X-Cache"), "MISS");
    assert.equal(getSearchCalls(), 2);
  });
});
