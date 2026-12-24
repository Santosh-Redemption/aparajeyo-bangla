import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { z } from "zod";
import { TRAVEL_ROOT } from "../../../scripts/migrate";
import { insertFoodPlace, insertTravelPlace, withTempTravelDb } from "../support/pg";

const CHECK_VIOLATION = "23514";

function isCheckViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === CHECK_VIOLATION;
}

const TravelEnumsJsonSchema = z.object({
  categories: z.array(z.string()),
  seasons: z.array(z.string()),
});

describe("Travel PostGIS migrations 0001 through 0003", () => {
  it("matches contract/travel_enums.json 1-to-1 in SQL category and season checks", async () => {
    const enumsJson = TravelEnumsJsonSchema.parse(
      JSON.parse(readFileSync(join(TRAVEL_ROOT, "contract", "travel_enums.json"), "utf8")),
    );

    await withTempTravelDb(async (sql) => {
      const [catConstraint] = await sql<{ readonly def: string }[]>`
        SELECT pg_get_constraintdef(c.oid) AS def
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = 'places'
          AND c.conname = 'places_travel_category_chk'
      `;
      assert.ok(catConstraint, "places_travel_category_chk must exist");
      for (const category of enumsJson.categories) {
        assert.equal(
          catConstraint.def.includes(`'${category}'`),
          true,
          `Missing Travel category '${category}' in places_travel_category_chk`,
        );
      }

      const [seasonsFn] = await sql<{ readonly def: string }[]>`
        SELECT pg_get_functiondef(p.oid) AS def
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'is_valid_travel_seasons'
      `;
      assert.ok(seasonsFn, "public.is_valid_travel_seasons must exist");
      for (const season of enumsJson.seasons) {
        assert.equal(
          seasonsFn.def.includes(`'${season}'`),
          true,
          `Missing Travel season '${season}' in is_valid_travel_seasons`,
        );
      }
    });
  });

  it("enforces Travel category, empty cuisines, and best_seasons while leaving Food unaffected", async () => {
    await withTempTravelDb(async (sql) => {
      const validTravelId = await insertTravelPlace(sql, {
        category: "hill_nature",
        cuisines: [],
        tags: { best_seasons: ["winter", "monsoon"] },
      });
      assert.ok(validTravelId);

      // Missing or empty best_seasons in tags is allowed
      await insertTravelPlace(sql, { tags: {} });
      await insertTravelPlace(sql, { tags: { best_seasons: [] } });

      // Food rows continue working alongside Travel constraints
      const foodId = await insertFoodPlace(sql);
      assert.ok(foodId);

      // Invalid Travel category rejected
      await assert.rejects(() => insertTravelPlace(sql, { category: "restaurant" }), isCheckViolation);

      // Non-empty cuisines rejected on Travel places
      await assert.rejects(() => insertTravelPlace(sql, { cuisines: ["bangladeshi"] }), isCheckViolation);

      // Invalid best_seasons values rejected
      for (const badTags of [
        { best_seasons: ["autumn"] },
        { best_seasons: "winter" },
        { best_seasons: null },
        { best_seasons: [123] },
      ]) {
        await assert.rejects(() => insertTravelPlace(sql, { tags: badTags }), isCheckViolation);
      }
    });
  });

  it("creates all 6 places_travel_* partial indexes and travel_import_rejects", async () => {
    await withTempTravelDb(async (sql) => {
      const indexRows = await sql<{ readonly indexname: string }[]>`
        SELECT indexname
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'places'
          AND indexname LIKE 'places_travel_%'
        ORDER BY indexname
      `;
      assert.deepEqual(
        indexRows.map((r) => r.indexname),
        [
          "places_travel_district_ix",
          "places_travel_eff_geom_gix",
          "places_travel_featured_ix",
          "places_travel_national_ix",
          "places_travel_photo_sync_ix",
          "places_travel_seasons_gin",
        ],
      );

      const [run] = await sql<{ readonly id: number }[]>`
        INSERT INTO public.sync_runs (source, dataset_version, imported_count, status)
        VALUES ('travel_poi_import', '2026-12-13', 0, 'succeeded')
        RETURNING id
      `;
      assert.ok(run);

      await sql`
        INSERT INTO public.travel_import_rejects (run_id, source, source_id, reason, payload)
        VALUES (${run.id}, 'osm', 'node/123', 'no_name', ${sql.json({ raw: true })})
      `;
    });
  });

  it("deduplicates views per hour via ugc.record_travel_view and protects missing/hidden/food IDs", async () => {
    await withTempTravelDb(async (sql) => {
      const activeTravelId = await insertTravelPlace(sql);
      const hiddenTravelId = await insertTravelPlace(sql, { is_hidden: true });
      const inactiveTravelId = await insertTravelPlace(sql, { is_active: false });
      const foodId = await insertFoodPlace(sql);
      const visitorA = "a".repeat(64);
      const visitorB = "b".repeat(64);

      const [r1] = await sql<{ readonly ok: boolean }[]>`
        SELECT ugc.record_travel_view(${activeTravelId}, ${visitorA}, '2026-12-13T10') AS ok
      `;
      const [r2] = await sql<{ readonly ok: boolean }[]>`
        SELECT ugc.record_travel_view(${activeTravelId}, ${visitorA}, '2026-12-13T10') AS ok
      `;
      const [r3] = await sql<{ readonly ok: boolean }[]>`
        SELECT ugc.record_travel_view(${activeTravelId}, ${visitorA}, '2026-12-13T11') AS ok
      `;
      const [r4] = await sql<{ readonly ok: boolean }[]>`
        SELECT ugc.record_travel_view(${activeTravelId}, ${visitorB}, '2026-12-13T10') AS ok
      `;

      assert.equal(r1?.ok, true);
      assert.equal(r2?.ok, false);
      assert.equal(r3?.ok, true);
      assert.equal(r4?.ok, true);

      const [stats] = await sql<{ readonly app_view_count: number; readonly view_count: number }[]>`
        SELECT app_view_count::int AS app_view_count, view_count::int AS view_count
        FROM ugc.place_stats
        WHERE place_id = ${activeTravelId}
      `;
      assert.equal(stats?.app_view_count, 3);
      assert.equal(stats?.view_count, 3);

      // Missing, hidden, inactive, and food places must silently return false without writing stats
      for (const nonTargetId of [
        "00000000-0000-4000-8000-000000000999",
        hiddenTravelId,
        inactiveTravelId,
        foodId,
      ]) {
        const [res] = await sql<{ readonly ok: boolean }[]>`
          SELECT ugc.record_travel_view(${nonTargetId}, ${visitorA}, '2026-12-13T10') AS ok
        `;
        assert.equal(res?.ok, false);
      }

      const [otherStatsCount] = await sql<{ readonly count: number }[]>`
        SELECT count(*)::int AS count
        FROM ugc.place_stats
        WHERE place_id IN (${hiddenTravelId}, ${inactiveTravelId}, ${foodId})
      `;
      assert.equal(otherStatsCount?.count, 0);
    });
  });

  it("allocates Travel YouTube view counts without altering Food rows in ugc.place_stats", async () => {
    await withTempTravelDb(async (sql) => {
      const travelA = await insertTravelPlace(sql, { name_en: "Sajek Valley", name_norm: "sajek valley" });
      const travelB = await insertTravelPlace(sql, { name_en: "Kaptai Lake", name_norm: "kaptai lake" });
      const hiddenTravel = await insertTravelPlace(sql, { is_hidden: true });
      const foodPlace = await insertFoodPlace(sql);

      // Pre-existing Food YouTube view share must remain completely untouched
      await sql`
        INSERT INTO ugc.place_stats (place_id, youtube_view_count)
        VALUES (${foodPlace}, 999)
      `;

      await sql`
        INSERT INTO public.youtube_channels (channel_id, uploads_playlist_id, title, overlay_type)
        VALUES (${`UC${"t".repeat(22)}`}, ${`UU${"t".repeat(22)}`}, 'BD Travel Vlogs', 'travel')
      `;
      await sql`
        INSERT INTO public.youtube_videos
          (video_id, channel_id, title, published_at, duration_seconds, view_count, last_verified_at)
        VALUES ('vidTravel01', ${`UC${"t".repeat(22)}`}, 'Rangamati Trip', now(), 600, 100, now())
      `;
      await sql`
        INSERT INTO public.video_place_matches (video_id, place_id, confidence, method, status)
        VALUES
          ('vidTravel01', ${travelA}, 0.95, 'chapter', 'approved'),
          ('vidTravel01', ${travelB}, 0.90, 'title_fuzzy', 'auto_approved'),
          ('vidTravel01', ${hiddenTravel}, 0.85, 'manual', 'approved')
      `;

      await sql`SELECT ugc.refresh_travel_youtube_view_counts()`;

      const rows = await sql<{ readonly place_id: string; readonly youtube_view_count: number }[]>`
        SELECT place_id, youtube_view_count::int AS youtube_view_count
        FROM ugc.place_stats
        WHERE place_id IN (${travelA}, ${travelB}, ${hiddenTravel}, ${foodPlace})
      `;
      const byId = new Map(rows.map((r) => [r.place_id, r.youtube_view_count]));
      assert.equal(byId.get(travelA), 50);
      assert.equal(byId.get(travelB), 50);
      assert.equal(byId.get(hiddenTravel), undefined);
      assert.equal(byId.get(foodPlace), 999);

      // Remove travelA's match and refresh -> travelA resets to 0, travelB becomes 100, food stays 999
      await sql`DELETE FROM public.video_place_matches WHERE place_id = ${travelA}`;
      await sql`SELECT ugc.refresh_travel_youtube_view_counts()`;

      const after = await sql<{ readonly place_id: string; readonly youtube_view_count: number }[]>`
        SELECT place_id, youtube_view_count::int AS youtube_view_count
        FROM ugc.place_stats
        WHERE place_id IN (${travelA}, ${travelB}, ${foodPlace})
      `;
      const afterById = new Map(after.map((r) => [r.place_id, r.youtube_view_count]));
      assert.equal(afterById.get(travelA), 0);
      assert.equal(afterById.get(travelB), 100);
      assert.equal(afterById.get(foodPlace), 999);
    });
  });
});
