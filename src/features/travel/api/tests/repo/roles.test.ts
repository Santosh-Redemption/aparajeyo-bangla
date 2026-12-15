import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { asRole, insertTravelPlace, withTempTravelDb } from "../support/pg";

const INSUFFICIENT_PRIVILEGE = "42501";

function isInsufficientPrivilege(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === INSUFFICIENT_PRIVILEGE;
}

describe("Travel PostgreSQL RBAC roles", () => {
  it("travel_api reads public tables and ugc.place_stats, records views via function, and cannot mutate tables", async () => {
    await withTempTravelDb(async (sql) => {
      const placeId = await insertTravelPlace(sql);
      const visitorHash = "c".repeat(64);

      await asRole(sql, "travel_api", async (tx) => {
        const distances = await tx<{ readonly d: number }[]>`
          SELECT ST_Distance(eff_geom::geography, eff_geom::geography)::float8 AS d
          FROM public.places
          WHERE id = ${placeId}
        `;
        assert.equal(distances.length, 1);

        for (const table of [
          "place_photos",
          "youtube_channels",
          "youtube_videos",
          "video_place_matches",
          "geo_districts",
          "geo_upazilas",
          "sync_runs",
        ]) {
          await tx`SELECT 1 FROM ${tx(table)} LIMIT 1`;
        }

        const [recorded] = await tx<{ readonly ok: boolean }[]>`
          SELECT ugc.record_travel_view(${placeId}, ${visitorHash}, '2026-12-13T12') AS ok
        `;
        assert.equal(recorded?.ok, true);

        const [stats] = await tx<{ readonly n: number }[]>`
          SELECT view_count::int AS n FROM ugc.place_stats WHERE place_id = ${placeId}
        `;
        assert.equal(stats?.n, 1);
      });

      const forbiddenMutations = [
        () => asRole(sql, "travel_api", (tx) => tx`UPDATE public.places SET is_hidden = true`),
        () => asRole(sql, "travel_api", (tx) => tx`DELETE FROM public.places WHERE id = ${placeId}`),
        () => asRole(sql, "travel_api", (tx) => tx`DELETE FROM public.place_photos`),
        () =>
          asRole(
            sql,
            "travel_api",
            (tx) =>
              tx`INSERT INTO ugc.travel_view_dedup (place_id, visitor_hash, hour_bucket) VALUES (${placeId}, ${"d".repeat(64)}, '2026-12-13T12')`,
          ),
        () => asRole(sql, "travel_api", (tx) => tx`UPDATE ugc.place_stats SET app_view_count = 999`),
      ];

      for (const attempt of forbiddenMutations) {
        await assert.rejects(attempt, isInsufficientPrivilege);
      }
    });
  });

  it("travel_worker writes POI/reject tables and refreshes travel YouTube views without touching geo or ugc tables", async () => {
    await withTempTravelDb(async (sql) => {
      await asRole(sql, "travel_worker", async (tx) => {
        const [place] = await tx<{ readonly id: string }[]>`
          INSERT INTO public.places (
            overlay_type, source, source_id, district_id, geom, name_en, name_norm, category, cuisines, source_license
          )
          VALUES (
            'travel', 'osm', 'way/42', 'BD6091', ST_SetSRID(ST_MakePoint(91.93, 25.01), 4326),
            'Ratargul Swamp Forest', 'ratargul swamp forest', 'forest_wildlife', '{}', 'ODbL-1.0'
          )
          RETURNING id
        `;
        assert.ok(place?.id);

        await tx`
          INSERT INTO public.travel_import_rejects (source, source_id, reason)
          VALUES ('osm', 'node/99', 'outside_admin_polygons')
        `;

        await tx`SELECT ugc.refresh_travel_youtube_view_counts()`;
        await tx`CREATE TABLE travel_osm_stage.staging_test (id int)`;
      });

      const forbidden = [
        () => asRole(sql, "travel_worker", (tx) => tx`UPDATE public.geo_districts SET name_en = 'Tampered'`),
        () => asRole(sql, "travel_worker", (tx) => tx`UPDATE ugc.place_stats SET youtube_view_count = 100`),
        () => asRole(sql, "travel_worker", (tx) => tx`SELECT 1 FROM ugc.place_reviews`),
        () => asRole(sql, "travel_worker", (tx) => tx`CREATE TABLE public.forbidden_tbl (id int)`),
      ];

      for (const attempt of forbidden) {
        await assert.rejects(attempt, isInsufficientPrivilege);
      }
    });
  });

  it("directus_travel updates only allowlisted moderation columns and cannot touch protected fields or delete rows", async () => {
    await withTempTravelDb(async (sql) => {
      const placeId = await insertTravelPlace(sql);

      await asRole(sql, "directus_travel", async (tx) => {
        await tx`
          UPDATE public.places
          SET name_en_override = 'Curated Name', is_hidden = true, is_featured = true
          WHERE id = ${placeId}
        `;
        await tx`
          INSERT INTO public.youtube_channels (channel_id, title, overlay_type, is_active)
          VALUES (${`UC${"d".repeat(22)}`}, 'Travel Curator', 'travel', true)
        `;
        await tx`
          UPDATE public.youtube_channels
          SET title = 'Travel Curator Updated', is_active = false
          WHERE channel_id = ${`UC${"d".repeat(22)}`}
        `;
      });

      const [updated] = await sql<{ readonly eff_name_en: string; readonly is_hidden: boolean; readonly is_featured: boolean }[]>`
        SELECT eff_name_en, is_hidden, is_featured FROM public.places WHERE id = ${placeId}
      `;
      assert.equal(updated?.eff_name_en, "Curated Name");
      assert.equal(updated?.is_hidden, true);
      assert.equal(updated?.is_featured, true);

      const forbidden = [
        () => asRole(sql, "directus_travel", (tx) => tx`UPDATE public.places SET source_id = 'tampered' WHERE id = ${placeId}`),
        () => asRole(sql, "directus_travel", (tx) => tx`UPDATE public.places SET category = 'island' WHERE id = ${placeId}`),
        () => asRole(sql, "directus_travel", (tx) => tx`UPDATE public.places SET overlay_type = 'food' WHERE id = ${placeId}`),
        () => asRole(sql, "directus_travel", (tx) => tx`DELETE FROM public.places WHERE id = ${placeId}`),
      ];

      for (const attempt of forbidden) {
        await assert.rejects(attempt, isInsufficientPrivilege);
      }
    });
  });
});
