import assert from "node:assert/strict";
import { describe, it } from "node:test";
import postgres from "postgres";
import { z } from "zod";
import { loadGeoDirectory } from "../../geo";
import { createPgTravelRepository } from "../../repository";
import { parseTravelPinsQuery } from "../../validation";
import { withTempTravelDb } from "../support/pg";

const GEO = loadGeoDirectory();

interface RecordedStatement {
  readonly text: string;
  readonly parameters: readonly unknown[];
}

interface ExplainPlanNode {
  readonly "Node Type": string;
  readonly "Index Name"?: string;
  readonly Plans?: readonly ExplainPlanNode[];
}

const ExplainPlanNodeSchema: z.ZodType<ExplainPlanNode> = z.lazy(() =>
  z.object({
    "Node Type": z.string(),
    "Index Name": z.string().optional(),
    Plans: z.array(ExplainPlanNodeSchema).optional(),
  }),
);

const ExplainResultRowSchema = z.object({
  "QUERY PLAN": z.array(
    z.object({
      Plan: ExplainPlanNodeSchema,
    }),
  ),
});

function collectNodeMetrics(
  node: ExplainPlanNode,
  indexNames: string[] = [],
  nodeTypes: string[] = [],
): { readonly indexNames: readonly string[]; readonly nodeTypes: readonly string[] } {
  nodeTypes.push(node["Node Type"]);
  if (node["Index Name"] !== undefined) {
    indexNames.push(node["Index Name"]);
  }
  for (const child of node.Plans ?? []) {
    collectNodeMetrics(child, indexNames, nodeTypes);
  }
  return { indexNames, nodeTypes };
}

function toSafeExplainParameters(
  params: readonly unknown[],
): postgres.ParameterOrJSON<never>[] {
  const safe: postgres.ParameterOrJSON<never>[] = [];
  for (const value of params) {
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null ||
      value instanceof Date
    ) {
      safe.push(value);
      continue;
    }
    if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
      safe.push([...value]);
      continue;
    }
    throw new Error(`Unsupported EXPLAIN parameter type: ${typeof value}`);
  }
  return safe;
}

async function seedSyntheticPlacesForExplain(sql: postgres.Sql): Promise<void> {
  await sql.unsafe(`
    -- 600 synthetic Travel rows spread across 6 Bangladesh districts, with rare monsoon/bbox selectivity
    INSERT INTO public.places (
      overlay_type, source, source_id, district_id, upazila_id,
      geom, name_en, name_bn, name_norm, name_roman, category, cuisines,
      tags, source_license, youtube_video_ids, is_active, is_hidden, is_featured
    )
    SELECT
      'travel',
      'osm',
      'node/travel-explain-' || n,
      (ARRAY['BD3026', 'BD2022', 'BD6091', 'BD4047', 'BD1004', 'BD1006'])[1 + (n % 6)],
      NULL,
      ST_SetSRID(
        ST_MakePoint(
          CASE WHEN n <= 6 THEN 90.38 + (n * 0.005) ELSE 88.20 + ((n % 100) * 0.04) END,
          CASE WHEN n <= 6 THEN 23.70 + (n * 0.005) ELSE 21.10 + ((n / 100.0) * 0.8) END
        ),
        4326
      ),
      'Travel Spot ' || n,
      'ভ্রমণ স্থান ' || n,
      'travel spot ' || n,
      'travel spot ' || n,
      'heritage_historical',
      '{}'::text[],
      CASE
        WHEN n % 100 = 1 THEN '{"best_seasons": ["monsoon"]}'::jsonb
        WHEN n % 2 = 0 THEN '{"best_seasons": ["winter"]}'::jsonb
        ELSE '{"best_seasons": ["year_round"]}'::jsonb
      END,
      'ODbL-1.0',
      CASE WHEN n % 25 = 0 THEN ARRAY['dQw4w9WgXcQ'] ELSE '{}'::text[] END,
      true,
      false,
      (n % 4 = 0)
    FROM generate_series(1, 600) AS n;

    -- 200 synthetic Food rows in overlapping districts and bbox to verify partial Travel indexes isolate overlays
    INSERT INTO public.places (
      overlay_type, source, source_id, district_id, upazila_id,
      geom, name_en, name_bn, name_norm, name_roman, category, cuisines,
      tags, source_license, youtube_video_ids, is_active, is_hidden, is_featured
    )
    SELECT
      'food',
      'osm',
      'node/food-explain-' || n,
      (ARRAY['BD3026', 'BD2022', 'BD6091', 'BD4047'])[1 + (n % 4)],
      NULL,
      ST_SetSRID(ST_MakePoint(90.37 + ((n % 10) * 0.005), 23.70 + ((n % 10) * 0.004)), 4326),
      'Food Spot ' || n,
      'খাবার স্থান ' || n,
      'food spot ' || n,
      'food spot ' || n,
      'restaurant',
      ARRAY['bangladeshi']::text[],
      '{}'::jsonb,
      'ODbL-1.0',
      '{}'::text[],
      true,
      false,
      (n % 3 = 0)
    FROM generate_series(1, 200) AS n;

    INSERT INTO ugc.place_stats (place_id, app_view_count, youtube_view_count, review_count, review_sum)
    SELECT id, 10, 0, 0, 0
    FROM public.places
    WHERE source_id LIKE 'node/travel-explain-%';

    ANALYZE public.places;
    ANALYZE ugc.place_stats;
  `);
}

async function explainPlacesQuery(
  dbSql: postgres.Sql,
  dbUrl: string,
  runRepoCall: (repo: ReturnType<typeof createPgTravelRepository>) => Promise<unknown>,
): Promise<{ readonly indexNames: readonly string[]; readonly nodeTypes: readonly string[] }> {
  const sent: RecordedStatement[] = [];
  const recordedSql = postgres(dbUrl, {
    max: 1,
    onnotice: () => {},
    debug: (_connection, text, parameters) => {
      sent.push({ text, parameters });
    },
  });

  try {
    await recordedSql`SELECT 1`;
    sent.length = 0;

    const repo = createPgTravelRepository(recordedSql);
    await runRepoCall(repo);

    const placeSelects = sent.filter(
      (stmt) => /^\s*SELECT/i.test(stmt.text) && stmt.text.includes("FROM public.places"),
    );
    assert.equal(placeSelects.length, 1, "Expected exactly 1 SELECT against public.places");
    const target = placeSelects[0];
    assert.ok(target);

    const safeParams = toSafeExplainParameters(target.parameters);
    const rows = await dbSql.begin(async (tx) => {
      await tx`SET LOCAL enable_seqscan = off`;
      return await tx.unsafe(`EXPLAIN (FORMAT JSON) ${target.text}`, safeParams);
    });

    const parsed = ExplainResultRowSchema.parse(rows[0]);
    const planRoot = parsed["QUERY PLAN"][0]?.Plan;
    assert.ok(planRoot, "Expected root Plan node in EXPLAIN (FORMAT JSON)");
    return collectNodeMetrics(planRoot);
  } finally {
    await recordedSql.end();
  }
}

describe("PostGIS partial index EXPLAIN verification (live Docker PostGIS)", () => {
  it("uses all 4 partial Travel indexes for national featured/video, district, bbox, and season queries", async () => {
    await withTempTravelDb(async (sql, dbUrl) => {
      await seedSyntheticPlacesForExplain(sql);

      // 1. National scope -> places_travel_national_ix (use limit: 50 so Postgres prefers ordered Index Scan over bitmap+sort on 600 synthetic rows)
      const nationalPlan = await explainPlacesQuery(sql, dbUrl, (repo) =>
        repo.listPins(parseTravelPinsQuery({ overlay: "travel", limit: "50" }, GEO)),
      );
      assert.equal(
        nationalPlan.indexNames.includes("places_travel_national_ix"),
        true,
        `Expected places_travel_national_ix in ${JSON.stringify(nationalPlan)}`,
      );
      assert.equal(
        nationalPlan.nodeTypes.some((t) => t === "Index Scan" || t === "Bitmap Index Scan"),
        true,
      );

      // 2. District scope -> places_travel_district_ix
      const districtPlan = await explainPlacesQuery(sql, dbUrl, (repo) =>
        repo.listPins(
          parseTravelPinsQuery({ overlay: "travel", district_id: "BD3026" }, GEO),
        ),
      );
      assert.equal(
        districtPlan.indexNames.includes("places_travel_district_ix"),
        true,
        `Expected places_travel_district_ix in ${JSON.stringify(districtPlan)}`,
      );
      assert.equal(
        districtPlan.nodeTypes.some((t) => t === "Index Scan" || t === "Bitmap Index Scan"),
        true,
      );

      // 3. Bbox ST_Intersects scope -> places_travel_eff_geom_gix
      const bboxPlan = await explainPlacesQuery(sql, dbUrl, (repo) =>
        repo.listPins(
          parseTravelPinsQuery({ overlay: "travel", bbox: "90.36,23.69,90.43,23.74" }, GEO),
        ),
      );
      assert.equal(
        bboxPlan.indexNames.includes("places_travel_eff_geom_gix"),
        true,
        `Expected places_travel_eff_geom_gix in ${JSON.stringify(bboxPlan)}`,
      );
      assert.equal(
        bboxPlan.nodeTypes.some((t) => t === "Index Scan" || t === "Bitmap Index Scan"),
        true,
      );

      // 4. Season tags -> 'best_seasons' filter -> places_travel_seasons_gin
      const seasonPlan = await explainPlacesQuery(sql, dbUrl, (repo) =>
        repo.listPins(
          parseTravelPinsQuery({ overlay: "travel", season: "monsoon" }, GEO),
        ),
      );
      assert.equal(
        seasonPlan.indexNames.includes("places_travel_seasons_gin"),
        true,
        `Expected places_travel_seasons_gin in ${JSON.stringify(seasonPlan)}`,
      );
      assert.equal(
        seasonPlan.nodeTypes.some((t) => t === "Index Scan" || t === "Bitmap Index Scan"),
        true,
      );
    });
  });
});
