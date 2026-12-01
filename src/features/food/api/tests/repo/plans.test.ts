/// <reference types="bun" />
// Index usage is the performance contract (Guide §10 Slice 4.2), so this is the one place that
// asserts on query plans. It explains the statements the repository really sends, and looks only at
// the index names in their plans.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import postgres from "postgres";
import { createFoodRepository, type FoodRepository } from "../../repository";
import { snapToZ12TileRange } from "../../tiles";
import { createTestDb, type TestDb } from "../support/db";
import { DHAKA, seedGeo } from "../support/fixtures";

setDefaultTimeout(180_000);

type Statement = { text: string; parameters: unknown[] };

let db: TestDb;
let recorded: postgres.Sql;
let repo: FoodRepository;
let placeWithPhotos: string;
const sent: Statement[] = [];

beforeAll(async () => {
  db = await createTestDb();
  await db.migrate();
  await seedGeo(db.sql);
  await seedPlans(db.sql);
  const [row] = await db.sql<{ place_id: string }[]>`SELECT place_id FROM place_photos LIMIT 1`;
  placeWithPhotos = row!.place_id;
  recorded = postgres(db.url, {
    max: 1,
    onnotice: () => {},
    debug: (_connection, text, parameters) => void sent.push({ text, parameters }),
  });
  await recorded`SELECT 1`; // the driver's own start-up queries are not the repository's
  repo = createFoodRepository(recorded);
});
afterAll(async () => {
  await recorded?.end();
  await db?.drop();
});

/**
 * 20,000 food places over 64 districts and most of the country, 1 in 200 of them featured, each with
 * one photo: large and selective enough that the planner has a reason to use an index.
 */
async function seedPlans(sql: postgres.Sql): Promise<void> {
  await sql.unsafe(`
    INSERT INTO geo_districts (id, name_en, name_bn, geom)
    SELECT 'BD90' || lpad(n::text, 2, '0'), 'District ' || n, 'District ' || n,
           (SELECT geom FROM geo_districts WHERE id = '${DHAKA}')
    FROM generate_series(1, 63) AS n;

    INSERT INTO places (overlay_type, source, source_id, district_id, geom, name_en, name_norm,
                        category, cuisines, source_license, is_featured)
    SELECT 'food', 'osm', 'node/' || n,
           CASE WHEN n % 64 = 0 THEN '${DHAKA}' ELSE 'BD90' || lpad((n % 64)::text, 2, '0') END,
           ST_SetSRID(ST_MakePoint(88.0 + (n % 200) * 0.0225, 21.0 + (n / 200) * 0.05), 4326),
           'Kitchen ' || n, 'kitchen ' || n, 'restaurant', '{bangladeshi}', 'ODbL-1.0', n % 200 = 0
    FROM generate_series(1, 20000) AS n;

    INSERT INTO place_photos (place_id, s3_key, sha256, source, author, license, license_url,
                              source_page_url, width, height)
    SELECT id, 'photos/food/' || id || '.jpg', encode(sha256(convert_to(id::text, 'UTF8')), 'hex'),
           'wikimedia', 'Author', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/',
           'https://commons.wikimedia.org/wiki/File:Example.jpg', 800, 600
    FROM places;

    ANALYZE geo_districts, geo_upazilas, places, place_photos;
  `);
}

interface PlanNode {
  "Index Name"?: string;
  Plans?: PlanNode[];
}

const indexNames = (node: PlanNode): string[] => [
  ...(node["Index Name"] ? [node["Index Name"]] : []),
  ...(node.Plans ?? []).flatMap(indexNames),
];

/** The indexes in the plans of every statement `call` makes the repository send. */
async function indexesUsedBy(call: () => Promise<unknown>): Promise<string[]> {
  sent.length = 0;
  await call();
  const used: string[] = [];
  for (const { text, parameters } of [...sent]) {
    const [row] = await db.sql.unsafe(`EXPLAIN (FORMAT JSON) ${text}`, parameters as string[]);
    used.push(...indexNames(row!["QUERY PLAN"][0].Plan));
  }
  return used;
}

test("c1 a bbox scope uses the effective-geometry index", async () => {
  const tiles = snapToZ12TileRange([90.4, 23.8, 90.45, 23.85]);

  const used = await indexesUsedBy(() => repo.findPins({ kind: "bbox", tiles }));

  expect(used).toContain("places_food_eff_geom_gix");
});

test("c2 a district scope uses the district index", async () => {
  const used = await indexesUsedBy(() => repo.findPins({ kind: "district", id: DHAKA }));

  expect(used).toContain("places_food_district_ix");
});

test("c3 the featured scope uses the featured index", async () => {
  const used = await indexesUsedBy(() => repo.findPins({ kind: "featured" }));

  expect(used).toContain("places_food_featured_ix");
});

test("c4 detail photos use the (place_id, sort_order) index", async () => {
  const used = await indexesUsedBy(() => repo.findDetail(placeWithPhotos));

  expect(used).toContain("place_photos_place_idx");
});
