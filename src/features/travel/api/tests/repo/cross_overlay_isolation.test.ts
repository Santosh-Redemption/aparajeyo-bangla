import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadGeoDirectory } from "../../geo";
import { createPgTravelRepository } from "../../repository";
import {
  parseTravelPinsQuery,
  parseTravelSearchQuery,
} from "../../validation";
import {
  insertTravelPlace,
  withTempTravelDb,
} from "../support/pg";

const GEO = loadGeoDirectory();

describe("Travel cross-overlay, visibility, and parallel temp-DB isolation", () => {
  it("excludes Food places and hidden, inactive, and merged Travel places across all repo methods", async () => {
    await withTempTravelDb(async (sql) => {
      const repo = createPgTravelRepository(sql);

      // 1. Valid active, visible, featured Travel place in Dhaka (Lalbagh)
      const validTravelId = await insertTravelPlace(sql, {
        source_id: "node/valid-travel-lalbagh",
        district_id: "BD3026",
        upazila_id: "BD30262000",
        name_en: "Lalbagh Heritage Garden",
        name_bn: "লালবাগ ঐতিহ্য উদ্যান",
        name_norm: "lalbagh heritage garden",
        category: "heritage_historical",
        tags: { best_seasons: ["winter"] },
        is_featured: true,
      });

      // 2. Active, featured Food place in the exact same district, bbox, season, and name prefix
      const foodPlaceId = await insertTravelPlace(sql, {
        overlay_type: "food",
        source_id: "node/active-food-lalbagh",
        district_id: "BD3026",
        upazila_id: "BD30262000",
        name_en: "Lalbagh Kebab",
        name_bn: "লালবাগ কাবাব",
        name_norm: "lalbagh kebab",
        category: "restaurant",
        cuisines: ["bangladeshi"],
        tags: { best_seasons: ["winter"] },
        is_featured: true,
      });

      // 3. Hidden Travel place
      const hiddenTravelId = await insertTravelPlace(sql, {
        source_id: "node/hidden-travel-lalbagh",
        district_id: "BD3026",
        upazila_id: "BD30262000",
        name_en: "Lalbagh Hidden Spot",
        name_bn: "লালবাগ লুকানো স্থান",
        name_norm: "lalbagh hidden spot",
        category: "heritage_historical",
        tags: { best_seasons: ["winter"] },
        is_hidden: true,
        is_featured: true,
      });

      // 4. Inactive Travel place (missed_imports = 2 -> derived is_active = false)
      const inactiveTravelId = await insertTravelPlace(sql, {
        source_id: "node/inactive-travel-lalbagh",
        district_id: "BD3026",
        upazila_id: "BD30262000",
        name_en: "Lalbagh Inactive Spot",
        name_bn: "লালবাগ নিষ্ক্রিয় স্থান",
        name_norm: "lalbagh inactive spot",
        category: "heritage_historical",
        tags: { best_seasons: ["winter"] },
        is_active: false,
        is_featured: true,
      });

      // 5. Merged Travel place (merged_into = validTravelId -> derived is_active = false)
      const mergedTravelId = await insertTravelPlace(sql, {
        source_id: "node/merged-travel-lalbagh",
        district_id: "BD3026",
        upazila_id: "BD30262000",
        name_en: "Lalbagh Merged Spot",
        name_bn: "লালবাগ একীভূত স্থান",
        name_norm: "lalbagh merged spot",
        category: "heritage_historical",
        tags: { best_seasons: ["winter"] },
        is_featured: true,
      });

      // Place all 5 rows at identical coordinates in Old Dhaka and mark mergedTravelId merged
      await sql`
        UPDATE public.places
        SET geom = ST_SetSRID(ST_MakePoint(90.3881, 23.7189), 4326),
            name_roman = CASE
              WHEN id = ${foodPlaceId}::uuid THEN 'lalbagh kebab'
              WHEN id = ${hiddenTravelId}::uuid THEN 'lalbagh hidden spot'
              WHEN id = ${inactiveTravelId}::uuid THEN 'lalbagh inactive spot'
              WHEN id = ${mergedTravelId}::uuid THEN 'lalbagh merged spot'
              ELSE 'lalbagh heritage garden'
            END,
            merged_into = CASE
              WHEN id = ${mergedTravelId}::uuid THEN ${validTravelId}::uuid
              ELSE NULL
            END
      `;

      // Seed initial stats for all 5 places and YouTube video matches for Travel & Food
      await sql`
        INSERT INTO public.youtube_channels (channel_id, title, overlay_type)
        VALUES
          ('UCtravelIsolationChannel1', 'Travel Isolation Channel', 'travel'),
          ('UCfoodIsolationChannel001', 'Food Isolation Channel', 'food')
      `;
      await sql`
        INSERT INTO public.youtube_videos (
          video_id, channel_id, title, published_at, duration_seconds, view_count, is_available, last_verified_at
        )
        VALUES
          ('isoVidTrv01', 'UCtravelIsolationChannel1', 'Lalbagh Travel Vlog', '2026-11-01T10:00:00Z', 300, 12000, true, '2026-12-01T00:00:00Z'),
          ('isoVidFod01', 'UCfoodIsolationChannel001', 'Lalbagh Food Vlog', '2026-11-01T10:00:00Z', 240, 88000, true, '2026-12-01T00:00:00Z')
      `;
      await sql`
        INSERT INTO public.video_place_matches (video_id, place_id, method, confidence, status)
        VALUES
          ('isoVidTrv01', ${validTravelId}::uuid, 'manual', 1.0, 'approved'),
          ('isoVidFod01', ${foodPlaceId}::uuid, 'manual', 1.0, 'approved')
      `;
      await sql`
        INSERT INTO ugc.place_stats (place_id, app_view_count, youtube_view_count, review_count, review_sum)
        VALUES
          (${validTravelId}::uuid, 100, 0, 0, 0),
          (${foodPlaceId}::uuid, 500, 777, 2, 10),
          (${hiddenTravelId}::uuid, 200, 0, 0, 0),
          (${inactiveTravelId}::uuid, 300, 0, 0, 0),
          (${mergedTravelId}::uuid, 400, 0, 0, 0)
      `;

      // Check listPins across national, district, and bbox scopes
      const nationalPins = await repo.listPins(
        parseTravelPinsQuery({ overlay: "travel" }, GEO),
      );
      assert.deepEqual(
        nationalPins.rows.map((r) => r.id),
        [validTravelId],
      );

      const districtPins = await repo.listPins(
        parseTravelPinsQuery({ overlay: "travel", district_id: "BD3026" }, GEO),
      );
      assert.deepEqual(
        districtPins.rows.map((r) => r.id),
        [validTravelId],
      );

      const bboxPins = await repo.listPins(
        parseTravelPinsQuery(
          { overlay: "travel", bbox: "90.35,23.68,90.42,23.75", season: "winter" },
          GEO,
        ),
      );
      assert.deepEqual(
        bboxPins.rows.map((r) => r.id),
        [validTravelId],
      );

      // Check getPinDetail returns null for Food, hidden, inactive, and merged Travel IDs
      assert.ok((await repo.getPinDetail(validTravelId)) !== null);
      assert.equal(await repo.getPinDetail(foodPlaceId), null);
      assert.equal(await repo.getPinDetail(hiddenTravelId), null);
      assert.equal(await repo.getPinDetail(inactiveTravelId), null);
      assert.equal(await repo.getPinDetail(mergedTravelId), null);

      // Check searchPlaces across text query and pure district/season filter query
      const textSearch = await repo.searchPlaces(
        parseTravelSearchQuery({ q: "Lalbagh" }, GEO),
      );
      assert.deepEqual(
        textSearch.rows.map((r) => r.id),
        [validTravelId],
      );

      const kebabSearch = await repo.searchPlaces(
        parseTravelSearchQuery({ q: "Kebab" }, GEO),
      );
      assert.deepEqual(kebabSearch.rows, []);

      const filterSearch = await repo.searchPlaces(
        parseTravelSearchQuery({ district_id: "BD3026", season: "winter" }, GEO),
      );
      assert.deepEqual(
        filterSearch.rows.map((r) => r.id),
        [validTravelId],
      );

      // Check recordView rejects Food, hidden, inactive, and merged Travel IDs with zero dedup/stats writes
      const visitorHash = "a".repeat(64);
      const hourBucket = "2026-12-01T14";
      for (const excludedId of [foodPlaceId, hiddenTravelId, inactiveTravelId, mergedTravelId]) {
        await repo.recordView({
          placeId: excludedId,
          visitorHash,
          hourBucket,
        });
      }

      const dedupRows = await sql<{ readonly place_id: string }[]>`
        SELECT place_id::text AS place_id FROM ugc.travel_view_dedup
      `;
      assert.deepEqual([...dedupRows], []);

      const statsAfterViews = await sql<{ readonly place_id: string; readonly app_view_count: number }[]>`
        SELECT place_id::text AS place_id, app_view_count::integer AS app_view_count
        FROM ugc.place_stats
        ORDER BY app_view_count ASC
      `;
      assert.deepEqual([...statsAfterViews], [
        { place_id: validTravelId, app_view_count: 100 },
        { place_id: hiddenTravelId, app_view_count: 200 },
        { place_id: inactiveTravelId, app_view_count: 300 },
        { place_id: mergedTravelId, app_view_count: 400 },
        { place_id: foodPlaceId, app_view_count: 500 },
      ]);

      // Check ugc.refresh_travel_youtube_view_counts() updates Travel only, leaving Food untouched
      await sql`SELECT ugc.refresh_travel_youtube_view_counts()`;
      const ytStats = await sql<{ readonly place_id: string; readonly youtube_view_count: number }[]>`
        SELECT place_id::text AS place_id, youtube_view_count::integer AS youtube_view_count
        FROM ugc.place_stats
        WHERE place_id IN (${validTravelId}::uuid, ${foodPlaceId}::uuid)
      `;
      const ytByPlace = new Map(ytStats.map((r) => [r.place_id, r.youtube_view_count]));
      assert.equal(ytByPlace.get(validTravelId), 12000);
      assert.equal(ytByPlace.get(foodPlaceId), 777);
    });
  });

  it("isolates 3 concurrent withTempTravelDb databases without cross-contamination", async () => {
    const workers = [1, 2, 3].map((workerIndex) =>
      withTempTravelDb(async (sql) => {
        const repo = createPgTravelRepository(sql);
        const placeId = await insertTravelPlace(sql, {
          source_id: "node/parallel-conflict-shared-source-id",
          district_id: "BD3026",
          upazila_id: "BD30262000",
          name_en: `Parallel Spot ${workerIndex}`,
          name_bn: `সমান্তরাল স্থান ${workerIndex}`,
          name_norm: `parallel spot ${workerIndex}`,
          is_featured: true,
        });
        for (let i = 0; i < workerIndex; i += 1) {
          await repo.recordView({
            placeId,
            visitorHash: String(i).repeat(64).slice(0, 64),
            hourBucket: "2026-12-01T15",
          });
        }
        const pins = await repo.listPins(
          parseTravelPinsQuery({ overlay: "travel", district_id: "BD3026" }, GEO),
        );
        return {
          workerIndex,
          names: pins.rows.map((r) => r.name_en),
          viewCount: pins.rows[0]?.view_count ?? -1,
        };
      }),
    );

    const results = await Promise.all(workers);
    assert.deepEqual(results, [
      { workerIndex: 1, names: ["Parallel Spot 1"], viewCount: 1 },
      { workerIndex: 2, names: ["Parallel Spot 2"], viewCount: 2 },
      { workerIndex: 3, names: ["Parallel Spot 3"], viewCount: 3 },
    ]);
  });
});
