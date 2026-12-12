import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ApiErrorResponseSchema,
  TravelPinDetailSchema,
} from "../../../contract/schemas";
import { createTravelApp } from "../../app";
import { buildDetailCacheKey, createMemoryTravelCache } from "../../cache";
import { systemClock } from "../../clock";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import { createMemoryRateLimiter } from "../../ratelimit";
import type { TravelPinDetailRow, TravelRepository } from "../../repository";
import { createInMemoryTravelRepository } from "../support/memory_repo";

const GEO = loadGeoDirectory();

const SIGNER = createImgproxySigner({
  baseUrl: "https://img.aparajeyo.com",
  keyHex: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  saltHex: "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
  bucket: "travel-media",
});

const RICH_ID = "7a7e1001-0000-4000-8000-000000000001";
const MINIMAL_ID = "7a7e1001-0000-4000-8000-000000000002";
const INACTIVE_ID = "7a7e1001-0000-4000-8000-000000000003";
const HIDDEN_ID = "7a7e1001-0000-4000-8000-000000000004";
const MERGED_ID = "7a7e1001-0000-4000-8000-000000000005";
const FOOD_ID = "7a7e1001-0000-4000-8000-000000000006";

const SEED_ROWS: readonly TravelPinDetailRow[] = [
  {
    id: RICH_ID,
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Fort",
    name_bn: "লালবাগ কেল্লা",
    category: "heritage_historical",
    best_seasons: ["winter", "year_round"],
    source: "osm",
    source_id: "way/48102934",
    lng: 90.3882,
    lat: 23.7189,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: true,
    video_count: 2,
    thumbnail_s3_key:
      "photos/travel/7a7e1001-0000-4000-8000-000000000001/a1b2c3d4.webp",
    view_count: 18450,
    youtube_view_count: 18000,
    rating: 4.64,
    review_count: 12,
    review_sum: 55.7,
    description_en: "17th-century incomplete Mughal fort complex on the Buriganga River.",
    description_bn: "বুড়িগঙ্গা নদীর তীরে অবস্থিত সপ্তদশ শতাব্দীর মুঘল দুর্গ।",
    address_en: "Lalbagh Road, Old Dhaka, Dhaka 1211",
    address_bn: "লালবাগ রোড, পুরান ঢাকা, ঢাকা ১২১১",
    opening_hours: "Tu-Sa 09:00-17:00",
    entry_fee_note: "BDT 30 (domestic), BDT 400 (foreign visitors)",
    phone: "+880-2-55550123",
    website: "https://archaeology.gov.bd/lalbagh-fort",
    photos: [
      {
        s3_key:
          "photos/travel/7a7e1001-0000-4000-8000-000000000001/a1b2c3d4.webp",
        width: 1920,
        height: 1280,
        source: "wikimedia",
        author: "Azim Khan Ronnie",
        license: "CC BY-SA 4.0",
        license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
        source_page_url:
          "https://commons.wikimedia.org/wiki/File:Lalbagh_Fort_Dhaka.jpg",
      },
    ],
    videos: [
      {
        video_id: "dQw4w9WgXcQ",
        title: "Exploring Lalbagh Fort in Old Dhaka",
        channel_id: "UCabcdefghijklmnopqrstuv",
        channel_title: "Bengal Footsteps",
        published_at: new Date("2026-10-05T20:30:00.000Z"),
        duration_seconds: 642,
        start_seconds: 120,
      },
      {
        video_id: "9bZkp7q19f0",
        title: "Mughal Architecture Guide",
        channel_id: "UC1234567890abcdefghijkl",
        channel_title: "Heritage BD",
        published_at: "2026-09-10T14:00:00+06:00",
        duration_seconds: 410,
        start_seconds: null,
      },
    ],
    updated_at: new Date("2026-11-20T20:15:30.000Z"),
  },
  {
    id: MINIMAL_ID,
    district_id: "BD2084",
    upazila_id: null,
    name_en: null,
    name_bn: "কাপ্তাই হ্রদ ঝুলন্ত সেতু ঘাট",
    category: "river_haor",
    best_seasons: [],
    source: "overture",
    source_id: "08f12345-6789-4abc-def0-1234567890ab",
    lng: 92.1985,
    lat: 22.6324,
    is_featured: false,
    is_active: true,
    is_hidden: false,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 0,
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
  {
    id: INACTIVE_ID,
    district_id: "BD3026",
    upazila_id: null,
    name_en: "Inactive Place",
    name_bn: null,
    category: "other",
    best_seasons: [],
    source: "osm",
    source_id: "node/9991",
    lng: 90.4,
    lat: 23.7,
    is_featured: true,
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
  {
    id: HIDDEN_ID,
    district_id: "BD3026",
    upazila_id: null,
    name_en: "Hidden Place",
    name_bn: null,
    category: "other",
    best_seasons: [],
    source: "osm",
    source_id: "node/9992",
    lng: 90.4,
    lat: 23.7,
    is_featured: true,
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
  {
    id: MERGED_ID,
    district_id: "BD3026",
    upazila_id: null,
    name_en: "Merged Duplicate",
    name_bn: null,
    category: "other",
    best_seasons: [],
    source: "osm",
    source_id: "node/9993",
    lng: 90.4,
    lat: 23.7,
    is_featured: false,
    is_active: true,
    is_hidden: false,
    merged_into_id: RICH_ID,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 0,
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
  {
    id: FOOD_ID,
    district_id: "BD3026",
    upazila_id: null,
    name_en: "Food Overlay Place",
    name_bn: null,
    category: "other",
    best_seasons: [],
    source: "osm",
    source_id: "node/9994",
    lng: 90.4,
    lat: 23.7,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    overlay_type: "food",
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 0,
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

function buildApp() {
  const baseRepo = createInMemoryTravelRepository(SEED_ROWS, "2026-12-01");
  let detailCalls = 0;
  const repo: TravelRepository = {
    ...baseRepo,
    async getPinDetail(id) {
      detailCalls += 1;
      return baseRepo.getPinDetail(id);
    },
  };
  const cache = createMemoryTravelCache();
  const app = createTravelApp({
    config: {
      corsOrigins: ["https://aparajeyo.com"],
      viewHmacSecretHex: "404142434445464748494a4b4c4d4e4f",
    },
    geo: GEO,
    repo,
    cache,
    signer: SIGNER,
    clock: systemClock,
    rateLimiter: createMemoryRateLimiter(systemClock),
  });
  return { app, cache, getDetailCalls: () => detailCalls };
}

describe("GET /api/v1/pins/travel/:id", () => {
  it("hydrates full OSM detail with signed imgproxy pairs, ordered videos, attribution, and +06:00 timestamps", async () => {
    const { app } = buildApp();
    const res = await app.request(`/api/v1/pins/travel/${RICH_ID.toUpperCase()}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Cache-Control"), "public, max-age=300");

    const dto = TravelPinDetailSchema.parse(await res.json());
    assert.equal(dto.id, RICH_ID);
    assert.equal(dto.district_name_en, "Dhaka");
    assert.equal(dto.upazila_name_en, "Dhaka South City Corporation");
    assert.equal(dto.best_seasons.join(","), "winter,year_round");
    assert.equal(dto.entry_fee_note, "BDT 30 (domestic), BDT 400 (foreign visitors)");
    assert.equal(dto.rating, 4.6);
    assert.equal(dto.review_count, 12);
    assert.equal(dto.updated_at, "2026-11-21T02:15:30+06:00");
    assert.equal(dto.videos[0]?.published_at, "2026-10-06T02:30:00+06:00");
    assert.deepEqual(dto.youtube_video_ids, ["dQw4w9WgXcQ", "9bZkp7q19f0"]);
    assert.deepEqual(dto.osm_attribution, {
      text: "© OpenStreetMap contributors",
      url: "https://www.openstreetmap.org/copyright",
      license: "ODbL-1.0",
    });

    const photo = dto.photos[0];
    assert.ok(photo !== undefined);
    assert.equal(SIGNER.verifySignature(photo.thumb_url), true);
    assert.equal(SIGNER.verifySignature(photo.url), true);
    assert.ok(photo.thumb_url.includes("/rs:fit:320:0/"));
    assert.ok(photo.url.includes("/rs:fit:1280:0/"));
  });

  it("hydrates minimal Overture detail cleanly with CDLA-Permissive-2.0 and null review stats", async () => {
    const { app } = buildApp();
    const res = await app.request(`/api/v1/pins/travel/${MINIMAL_ID}`);
    assert.equal(res.status, 200);

    const dto = TravelPinDetailSchema.parse(await res.json());
    assert.equal(dto.name_en, null);
    assert.equal(dto.upazila_id, null);
    assert.equal(dto.upazila_name_en, null);
    assert.deepEqual(dto.photos, []);
    assert.deepEqual(dto.videos, []);
    assert.deepEqual(dto.youtube_video_ids, []);
    assert.deepEqual(dto.best_seasons, []);
    assert.equal(dto.rating, null);
    assert.equal(dto.review_count, null);
    assert.equal(dto.view_count, 0);
    assert.deepEqual(dto.osm_attribution, {
      text: "© Overture Maps Foundation",
      url: "https://overturemaps.org/",
      license: "CDLA-Permissive-2.0",
    });
  });

  it("rejects non-UUID-v4 IDs with 400 INVALID_ID", async () => {
    const { app, getDetailCalls } = buildApp();
    const badIds = [
      "not-a-uuid",
      "11111111-1111-1111-8111-111111111111", // UUID v1
      "00000000-0000-0000-0000-000000000000", // nil UUID
      "7a7e1001-0000-4000-8000-000000000001'%20OR%201=1",
    ];
    for (const badId of badIds) {
      const res = await app.request(`/api/v1/pins/travel/${badId}`);
      assert.equal(res.status, 400, `Expected 400 for ${badId}`);
      assert.equal(res.headers.get("Cache-Control"), "no-store");
      assert.equal(
        ApiErrorResponseSchema.parse(await res.json()).error.code,
        "INVALID_ID",
      );
    }
    assert.equal(getDetailCalls(), 0);
  });

  it("returns 404 TRAVEL_PLACE_NOT_FOUND for unknown, inactive, hidden, merged, and food places without caching 404s", async () => {
    const { app, cache } = buildApp();
    const missingIds = [
      "7a7e1001-0000-4000-8000-00000000ffff",
      INACTIVE_ID,
      HIDDEN_ID,
      MERGED_ID,
      FOOD_ID,
    ];
    for (const missingId of missingIds) {
      const res = await app.request(`/api/v1/pins/travel/${missingId}`);
      assert.equal(res.status, 404, `Expected 404 for ${missingId}`);
      assert.equal(res.headers.get("Cache-Control"), "no-store");
      assert.equal(
        ApiErrorResponseSchema.parse(await res.json()).error.code,
        "TRAVEL_PLACE_NOT_FOUND",
      );
      const cachedEntry = await cache.get(
        buildDetailCacheKey({
          datasetVersion: "2026-12-01",
          epoch: 0,
          id: missingId,
        }),
      );
      assert.equal(cachedEntry, null);
    }
  });

  it("caches 200 detail responses, serves 304 on If-None-Match, and invalidates on epoch bump", async () => {
    const { app, cache, getDetailCalls } = buildApp();

    const first = await app.request(`/api/v1/pins/travel/${RICH_ID}`, {
      headers: { Origin: "https://aparajeyo.com" },
    });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("X-Cache"), "MISS");
    assert.equal(first.headers.get("Cache-Control"), "public, max-age=300");
    assert.equal(first.headers.get("Access-Control-Expose-Headers"), "ETag");
    assert.ok(first.headers.get("Vary")?.includes("Origin"));
    assert.equal(getDetailCalls(), 1);

    const etag = first.headers.get("ETag");
    assert.ok(etag !== null && /^W\/"[0-9a-f]+"$/.test(etag));

    const hit = await app.request(`/api/v1/pins/travel/${RICH_ID}`);
    assert.equal(hit.status, 200);
    assert.equal(hit.headers.get("X-Cache"), "HIT");
    assert.equal(hit.headers.get("ETag"), etag);
    assert.equal(getDetailCalls(), 1);

    const notModified = await app.request(`/api/v1/pins/travel/${RICH_ID}`, {
      headers: {
        Origin: "https://aparajeyo.com",
        "If-None-Match": etag,
      },
    });
    assert.equal(notModified.status, 304);
    assert.equal(await notModified.text(), "");
    assert.equal(notModified.headers.get("ETag"), etag);
    assert.equal(getDetailCalls(), 1);

    await cache.bumpEpoch();
    const afterBump = await app.request(`/api/v1/pins/travel/${RICH_ID}`);
    assert.equal(afterBump.status, 200);
    assert.equal(afterBump.headers.get("X-Cache"), "MISS");
    assert.equal(getDetailCalls(), 2);
  });
});
