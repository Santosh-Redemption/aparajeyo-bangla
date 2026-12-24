import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  TravelPinDetailSchema,
  TravelPinsFeatureCollectionSchema,
  TravelSearchResponseSchema,
} from "../../../contract/schemas";
import { seedContractMocks } from "../../../scripts/mocks-to-seed";
import { TRAVEL_ROOT } from "../../../scripts/migrate";
import { createTravelApp } from "../../app";
import { createMemoryTravelCache } from "../../cache";
import { systemClock } from "../../clock";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import { createMemoryRateLimiter } from "../../ratelimit";
import { createPgTravelRepository } from "../../repository";
import { insertFoodPlace, insertTravelPlace, withTempTravelDb } from "../support/pg";

const TEST_KEY_HEX =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const TEST_SALT_HEX =
  "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f";
const TEST_VIEW_SECRET_HEX =
  "404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f";

const GEO = loadGeoDirectory();
const MOCKS_DIR = join(TRAVEL_ROOT, "testdata", "contract_mocks");

function loadMockJson(filename: string): unknown {
  return JSON.parse(readFileSync(join(MOCKS_DIR, filename), "utf8"));
}

function buildPgApp(sql: Parameters<typeof createPgTravelRepository>[0], clock = systemClock) {
  const signer = createImgproxySigner({
    baseUrl: "https://img.aparajeyo.com",
    keyHex: TEST_KEY_HEX,
    saltHex: TEST_SALT_HEX,
    bucket: "travel-media",
  });
  const cache = createMemoryTravelCache(clock);
  const app = createTravelApp({
    config: {
      corsOrigins: ["https://aparajeyo.com"],
      viewHmacSecretHex: TEST_VIEW_SECRET_HEX,
    },
    geo: GEO,
    repo: createPgTravelRepository(sql, clock),
    cache,
    signer,
    clock,
    rateLimiter: createMemoryRateLimiter(clock),
  });
  return { app, cache, signer };
}

describe("createPgTravelRepository & seedContractMocks (live PostGIS)", () => {
  it("seeds contract mocks idempotently and round-trips pins and details with mock parity", async () => {
    const expectedPins = TravelPinsFeatureCollectionSchema.parse(
      loadMockJson("travel_pins.geojson.json"),
    );
    const expectedLalbagh = TravelPinDetailSchema.parse(
      loadMockJson("travel_pin_detail.json"),
    );
    const expectedKaptai = TravelPinDetailSchema.parse(
      loadMockJson("travel_pin_detail_minimal.json"),
    );
    const expectedSearch = TravelSearchResponseSchema.parse(
      loadMockJson("travel_search.json"),
    );
    const expectedKhadimnagar = expectedSearch.items.find(
      (r) => r.id === "7a7e5001-0000-4000-8000-000000000002",
    );
    assert.ok(expectedKhadimnagar);

    await withTempTravelDb(async (sql) => {
      const firstSeed = await seedContractMocks(sql, GEO);
      const secondSeed = await seedContractMocks(sql, GEO);

      assert.deepEqual(secondSeed, firstSeed);
      assert.equal(firstSeed.placeCount, 7);

      const foodId = await insertFoodPlace(sql);
      const { app, signer } = buildPgApp(sql);

      // 1. National pins round-trip (returns all 7 seeded active Travel POIs, featured/video first)
      const pinsRes = await app.request("/api/v1/pins?overlay=travel");
      assert.equal(pinsRes.status, 200);
      const pinsBody = TravelPinsFeatureCollectionSchema.parse(await pinsRes.json());
      assert.equal(pinsBody.metadata.total_count, 7);
      assert.equal(pinsBody.metadata.truncated, false);
      assert.equal(pinsBody.metadata.dataset_version, "2026-12-01");

      const expectedById = new Map(
        expectedPins.features.map((f) => [f.id, f]),
      );
      for (const actual of pinsBody.features) {
        if (actual.id === expectedKhadimnagar.id) {
          assert.deepEqual(actual.geometry, {
            type: "Point",
            coordinates: expectedKhadimnagar.coordinates,
          });
          assert.equal(actual.properties.district_id, expectedKhadimnagar.district_id);
          assert.equal(actual.properties.upazila_id, expectedKhadimnagar.upazila_id);
          assert.equal(actual.properties.name_en, expectedKhadimnagar.name_en);
          assert.equal(actual.properties.name_bn, expectedKhadimnagar.name_bn);
          assert.equal(actual.properties.category, expectedKhadimnagar.category);
          assert.equal(actual.properties.has_video, false);
          assert.equal(actual.properties.source, expectedKhadimnagar.source);
          continue;
        }
        const expected = expectedById.get(actual.id);
        assert.ok(expected, `Unexpected pin id ${actual.id}`);
        assert.deepEqual(actual.geometry, expected.geometry);
        assert.equal(actual.properties.district_id, expected.properties.district_id);
        assert.equal(actual.properties.upazila_id, expected.properties.upazila_id);
        assert.equal(actual.properties.name_en, expected.properties.name_en);
        assert.equal(actual.properties.name_bn, expected.properties.name_bn);
        assert.equal(actual.properties.category, expected.properties.category);
        assert.equal(actual.properties.has_video, expected.properties.has_video);
        assert.equal(actual.properties.source, expected.properties.source);
        assert.equal(actual.properties.view_count, expected.properties.view_count);
        assert.equal(actual.properties.rating, expected.properties.rating);
        if (expected.properties.thumbnail_url === null) {
          assert.equal(actual.properties.thumbnail_url, null);
        } else {
          assert.ok(actual.properties.thumbnail_url !== null);
          assert.equal(signer.verifySignature(actual.properties.thumbnail_url), true);
        }
      }

      // 2. Full detail round-trip (Lalbagh Fort)
      const detailRes = await app.request(`/api/v1/pins/travel/${expectedLalbagh.id}`);
      assert.equal(detailRes.status, 200);
      const detailBody = TravelPinDetailSchema.parse(await detailRes.json());
      assert.equal(detailBody.district_name_en, expectedLalbagh.district_name_en);
      assert.equal(detailBody.district_name_bn, expectedLalbagh.district_name_bn);
      assert.equal(detailBody.upazila_name_en, expectedLalbagh.upazila_name_en);
      assert.equal(detailBody.upazila_name_bn, expectedLalbagh.upazila_name_bn);
      assert.deepEqual(detailBody.coordinates, expectedLalbagh.coordinates);
      assert.equal(detailBody.name_en, expectedLalbagh.name_en);
      assert.equal(detailBody.name_bn, expectedLalbagh.name_bn);
      assert.deepEqual(detailBody.best_seasons, expectedLalbagh.best_seasons);
      assert.equal(detailBody.description_en, expectedLalbagh.description_en);
      assert.equal(detailBody.description_bn, expectedLalbagh.description_bn);
      assert.equal(detailBody.address_en, expectedLalbagh.address_en);
      assert.equal(detailBody.address_bn, expectedLalbagh.address_bn);
      assert.equal(detailBody.opening_hours, expectedLalbagh.opening_hours);
      assert.equal(detailBody.entry_fee_note, expectedLalbagh.entry_fee_note);
      assert.equal(detailBody.phone, expectedLalbagh.phone);
      assert.equal(detailBody.website, expectedLalbagh.website);
      assert.deepEqual(detailBody.youtube_video_ids, expectedLalbagh.youtube_video_ids);
      assert.deepEqual(detailBody.videos, expectedLalbagh.videos);
      assert.deepEqual(detailBody.osm_attribution, expectedLalbagh.osm_attribution);
      assert.equal(detailBody.view_count, expectedLalbagh.view_count);
      assert.equal(detailBody.rating, expectedLalbagh.rating);
      assert.equal(detailBody.review_count, expectedLalbagh.review_count);
      assert.equal(detailBody.updated_at, expectedLalbagh.updated_at);
      assert.equal(detailBody.photos.length, expectedLalbagh.photos.length);
      for (const [idx, photo] of detailBody.photos.entries()) {
        assert.equal(signer.verifySignature(photo.thumb_url), true);
        assert.equal(signer.verifySignature(photo.url), true);
        assert.deepEqual(photo.credit, expectedLalbagh.photos[idx]?.credit);
      }

      // 3. Minimal Overture detail round-trip (Kaptai Lake)
      const minimalRes = await app.request(`/api/v1/pins/travel/${expectedKaptai.id}`);
      assert.equal(minimalRes.status, 200);
      const minimalBody = TravelPinDetailSchema.parse(await minimalRes.json());
      assert.equal(minimalBody.name_en, null);
      assert.equal(minimalBody.name_bn, expectedKaptai.name_bn);
      assert.deepEqual(minimalBody.photos, []);
      assert.deepEqual(minimalBody.videos, []);
      assert.deepEqual(minimalBody.osm_attribution, expectedKaptai.osm_attribution);
      assert.equal(minimalBody.view_count, 0);
      assert.equal(minimalBody.rating, null);
      assert.equal(minimalBody.review_count, null);

      // 4. Food place isolation on travel detail route
      const foodRes = await app.request(`/api/v1/pins/travel/${foodId}`);
      assert.equal(foodRes.status, 404);
    });
  });

  it("executes bbox ST_Intersects, category/season/has_video filters, top_rated, and limit truncation", async () => {
    await withTempTravelDb(async (sql) => {
      await seedContractMocks(sql, GEO);

      const ratedId = await insertTravelPlace(sql, {
        source_id: "node/99000011",
        district_id: "BD3026",
        upazila_id: "BD30262000",
        name_en: "Ahsan Manzil",
        name_bn: "আহসান মঞ্জিল",
        name_norm: "আহসান মঞ্জিল",
        category: "heritage_historical",
        tags: { best_seasons: ["winter"] },
        is_featured: true,
      });
      await sql`
        UPDATE public.places
        SET geom = ST_SetSRID(ST_MakePoint(90.4060, 23.7086), 4326),
            name_roman = 'ahsan manzil'
        WHERE id = ${ratedId}::uuid
      `;
      await sql`
        INSERT INTO ugc.place_stats (place_id, app_view_count, youtube_view_count, review_count, review_sum)
        VALUES (${ratedId}::uuid, 5000, 0, 4, 18)
      `;

      const { app } = buildPgApp(sql);

      // Bbox in Old Dhaka should intersect Lalbagh Fort and Ahsan Manzil via places_travel_eff_geom_gix
      const bboxRes = await app.request(
        "/api/v1/pins?overlay=travel&bbox=90.36,23.69,90.43,23.74&sort=top_rated",
      );
      assert.equal(bboxRes.status, 200);
      const bboxBody = TravelPinsFeatureCollectionSchema.parse(await bboxRes.json());
      assert.equal(bboxBody.metadata.total_count, 2);
      assert.equal(bboxBody.features[0]?.id, ratedId);
      assert.equal(bboxBody.features[0]?.properties.rating, 4.5);
      assert.equal(bboxBody.features[1]?.properties.name_en, "Lalbagh Fort");

      // JSONB season filter (?|)
      const monsoonRes = await app.request(
        "/api/v1/pins?overlay=travel&season=monsoon",
      );
      assert.equal(monsoonRes.status, 200);
      const monsoonBody = TravelPinsFeatureCollectionSchema.parse(await monsoonRes.json());
      assert.deepEqual(
        monsoonBody.features.map((f) => f.properties.name_en),
        ["Ratargul Swamp Forest"],
      );

      // has_video=true excludes Kaptai Lake, Khadimnagar & Ahsan Manzil; has_video=false returns those 3
      const videoTrueRes = await app.request(
        "/api/v1/pins?overlay=travel&has_video=true",
      );
      assert.equal(videoTrueRes.status, 200);
      const videoTrueBody = TravelPinsFeatureCollectionSchema.parse(
        await videoTrueRes.json(),
      );
      assert.equal(videoTrueBody.metadata.total_count, 5);
      assert.equal(
        videoTrueBody.features.every((f) => f.properties.has_video),
        true,
      );

      const videoFalseRes = await app.request(
        "/api/v1/pins?overlay=travel&has_video=false",
      );
      assert.equal(videoFalseRes.status, 200);
      const videoFalseBody = TravelPinsFeatureCollectionSchema.parse(
        await videoFalseRes.json(),
      );
      assert.equal(videoFalseBody.metadata.total_count, 3);
      assert.equal(
        videoFalseBody.features.every((f) => !f.properties.has_video),
        true,
      );
      assert.deepEqual(
        videoFalseBody.features.map((f) => f.properties.name_bn).sort(),
        ["আহসান মঞ্জিল", "কাপ্তাই হ্রদ ঝুলন্ত সেতু ঘাট", "খাদিমনগর জাতীয় উদ্যান"],
      );

      // Limit + truncated check
      const limitedRes = await app.request(
        "/api/v1/pins?overlay=travel&sort=most_viewed&limit=2",
      );
      assert.equal(limitedRes.status, 200);
      const limitedBody = TravelPinsFeatureCollectionSchema.parse(
        await limitedRes.json(),
      );
      assert.equal(limitedBody.metadata.total_count, 2);
      assert.equal(limitedBody.metadata.truncated, true);
      assert.equal(limitedBody.features[0]?.properties.name_en, "Inani Sea Beach");
      assert.equal(limitedBody.features[1]?.properties.name_en, "Lalbagh Fort");
    });
  });

  it("runs bilingual pg_trgm and synonym search in PostGIS", async () => {
    await withTempTravelDb(async (sql) => {
      await seedContractMocks(sql, GEO);
      const { app } = buildPgApp(sql);

      // English pg_trgm search
      const enRes = await app.request("/api/v1/travel/search?q=Lalbagh");
      assert.equal(enRes.status, 200);
      const enBody = TravelSearchResponseSchema.parse(await enRes.json());
      assert.equal(enBody.items[0]?.name_en, "Lalbagh Fort");
      assert.ok((enBody.items[0]?.score ?? 0) >= 0.3);

      // Bangla pg_trgm search
      const bnRes = await app.request(
        `/api/v1/travel/search?q=${encodeURIComponent("লালবাগ")}`,
      );
      assert.equal(bnRes.status, 200);
      const bnBody = TravelSearchResponseSchema.parse(await bnRes.json());
      assert.equal(bnBody.items[0]?.name_en, "Lalbagh Fort");
      assert.ok((bnBody.items[0]?.score ?? 0) >= 0.3);

      // English category synonym match ("fort" -> heritage_historical)
      const synEnRes = await app.request("/api/v1/travel/search?q=fort");
      assert.equal(synEnRes.status, 200);
      const synEnBody = TravelSearchResponseSchema.parse(await synEnRes.json());
      assert.equal(synEnBody.items[0]?.category, "heritage_historical");
      assert.equal(synEnBody.items[0]?.score, 1);

      // Bangla category synonym match ("সৈকত" -> beach_coast)
      const synBnRes = await app.request(
        `/api/v1/travel/search?q=${encodeURIComponent("সৈকত")}`,
      );
      assert.equal(synBnRes.status, 200);
      const synBnBody = TravelSearchResponseSchema.parse(await synBnRes.json());
      assert.equal(synBnBody.items[0]?.name_en, "Inani Sea Beach");
      assert.equal(synBnBody.items[0]?.score, 1);

      // District + season + synonym query matching both Sylhet forest POIs
      const sylhetRes = await app.request(
        "/api/v1/travel/search?q=forest&district_id=BD6091&season=monsoon,winter",
      );
      assert.equal(sylhetRes.status, 200);
      const sylhetBody = TravelSearchResponseSchema.parse(await sylhetRes.json());
      assert.equal(sylhetBody.total_count, 2);
      assert.equal(sylhetBody.items[0]?.name_en, "Ratargul Swamp Forest");
      assert.equal(sylhetBody.items[1]?.name_en, "Khadimnagar National Park");

      // Empty search parity
      const emptyRes = await app.request(
        "/api/v1/travel/search?q=glacier&district_id=BD4047&category=hill_nature",
      );
      assert.equal(emptyRes.status, 200);
      const emptyBody = TravelSearchResponseSchema.parse(await emptyRes.json());
      assert.equal(emptyBody.total_count, 0);
      assert.deepEqual(emptyBody.items, []);
      assert.equal(emptyBody.truncated, false);
    });
  });

  it("increments ugc.place_stats once per IP-hour via POST /view and reflects on detail refresh", async () => {
    await withTempTravelDb(async (sql) => {
      await seedContractMocks(sql, GEO);
      const fixedNow = new Date("2026-12-01T14:15:00Z");
      const { app, cache } = buildPgApp(sql, { now: () => fixedNow });
      const lalbaghId = "7a7e1001-0000-4000-8000-000000000001";

      // First view from IP 1 -> 18450 -> 18451
      const v1 = await app.request(`/api/v1/pins/travel/${lalbaghId}/view`, {
        method: "POST",
        headers: { "x-forwarded-for": "203.0.113.10" },
      });
      assert.equal(v1.status, 204);

      // Duplicate view from same IP in same hour -> deduplicated (still 18451)
      const v2 = await app.request(`/api/v1/pins/travel/${lalbaghId}/view`, {
        method: "POST",
        headers: { "x-forwarded-for": "203.0.113.10" },
      });
      assert.equal(v2.status, 204);

      // Distinct IP in same hour -> 18452
      const v3 = await app.request(`/api/v1/pins/travel/${lalbaghId}/view`, {
        method: "POST",
        headers: { "x-forwarded-for": "203.0.113.11" },
      });
      assert.equal(v3.status, 204);

      await cache.bumpEpoch();
      const detailRes = await app.request(`/api/v1/pins/travel/${lalbaghId}`);
      assert.equal(detailRes.status, 200);
      const detail = TravelPinDetailSchema.parse(await detailRes.json());
      assert.equal(detail.view_count, 18452);
    });
  });
});
