/// <reference types="bun" />
// Index usage is the performance contract (Guide §10 Slice 4.2), so this is the one place that
// asserts on query plans. It explains the statements the repository really sends, and looks only at
// the index names in their plans.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import postgres from "postgres";
import type { FoodCuisine, FoodSearchEcho } from "../../../types";
import { type CommunityRepository, createCommunityRepository, type PostPosition, type PostsQuery } from "../../community_repository";
import { createFoodRepository, type FoodRepository } from "../../repository";
import { snapToZ12TileRange } from "../../tiles";
import { createTestDb, type TestDb } from "../support/db";
import { DHAKA, seedGeo } from "../support/fixtures";

setDefaultTimeout(180_000);

type Statement = { text: string; parameters: unknown[] };

let db: TestDb;
let recorded: postgres.Sql;
let repo: FoodRepository;
let community: CommunityRepository;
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
  community = createCommunityRepository(recorded);
});
afterAll(async () => {
  await recorded?.end();
  await db?.drop();
});

/**
 * 20,000 food places over 64 districts and most of the country, 1 in 200 of them featured, each with
 * one photo: large and selective enough that the planner has a reason to use an index. For search,
 * 1 in 500 is a "zindabazar" place and 1 in 100 serves biryani_kacchi.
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
           'Kitchen ' || n, CASE WHEN n % 500 = 0 THEN 'zindabazar ' ELSE 'kitchen ' END || n, 'restaurant',
           CASE WHEN n % 100 = 0 THEN '{biryani_kacchi}' ELSE '{bangladeshi}' END::text[], 'ODbL-1.0',
           n % 200 = 0
    FROM generate_series(1, 20000) AS n;

    INSERT INTO place_photos (place_id, s3_key, sha256, source, author, license, license_url,
                              source_page_url, width, height)
    SELECT id, 'photos/food/' || id || '.jpg', encode(sha256(convert_to(id::text, 'UTF8')), 'hex'),
           'wikimedia', 'Author', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/',
           'https://commons.wikimedia.org/wiki/File:Example.jpg', 800, 600
    FROM places;

    -- 20,000 posts, half of them in Dhaka and 1 in 10 still pending, by 2,000 authors.
    INSERT INTO ugc.community_posts (client_id, district_id, type, title, author_token_hash, moderation_status,
                                     vote_count, created_at, last_activity_at)
    SELECT gen_random_uuid(), CASE WHEN n % 2 = 0 THEN '${DHAKA}' ELSE 'BD90' || lpad((n % 64)::text, 2, '0') END,
           'question', 'Question ' || n, 'author-' || n % 2000, CASE WHEN n % 10 = 1 THEN 'pending' ELSE 'approved' END,
           n % 50, now() - n * interval '1 minute', now() - (n % 9000) * interval '1 minute'
    FROM generate_series(1, 20000) AS n;

    -- 50 menus of 1,000 dishes, linked to 5,000 places; 1 dish in 2,000 is a "zarda".
    INSERT INTO menu_sources (id, feed, brand, scope, host, menu_url, prices_may_vary, status, last_ok_at)
    SELECT 'plan' || n, 'plan' || n, 'Plan ' || n, 'brand', 'plan.example.test', 'https://plan.example.test/menu',
           false, 'ok', now()
    FROM generate_series(1, 50) AS n;
    INSERT INTO menu_items (menu_source_id, item_key, dish_name_en, dish_name_norm, dish_name_roman, price_bdt,
                            position, source_url, first_seen_at, observed_at)
    SELECT 'plan' || (n % 50 + 1), encode(sha256(convert_to('plan' || n, 'UTF8')), 'hex')::varchar(40),
           'Dish ' || n, CASE WHEN n % 2000 = 0 THEN 'zarda ' ELSE 'dish ' END || n,
           CASE WHEN n % 2000 = 0 THEN 'zarda ' ELSE 'dish ' END || n, 100, n / 50,
           'https://plan.example.test/menu', now(), now()
    FROM generate_series(1, 50000) AS n;
    INSERT INTO place_menu_links (place_id, menu_source_id, linked_by)
    SELECT id, 'plan' || (row_number() OVER (ORDER BY id) % 50 + 1), 'website_hosts'
    FROM places ORDER BY id LIMIT 5000;

    -- v0.9: 20,000 community prices, one each at the first places; 1 in 2,000 is a "zarda".
    INSERT INTO ugc.community_dish_prices (client_id, place_id, category, dish_name_en, dish_key, dish_name_norm,
                                           dish_name_roman, price_bdt, observed_on, author_token_hash, moderation_status)
    SELECT gen_random_uuid(), id, 'other', name, name, name, name, 100, current_date, 'plan-author', 'approved'
    FROM (SELECT id, CASE WHEN n % 2000 = 0 THEN 'zarda ' ELSE 'dish ' END || n AS name
          FROM (SELECT id, row_number() OVER (ORDER BY id) AS n FROM places) AS numbered) AS prices;

    ANALYZE geo_districts, geo_upazilas, places, place_photos, ugc.community_posts, menu_sources, menu_items,
            place_menu_links, ugc.community_dish_prices;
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

/**
 * The indexes in the plans of every statement `call` makes the repository send. With `indexable`, sequential
 * scans are priced out: the plan then shows which indexes the statement's predicates can use at all.
 */
async function indexesUsedBy(call: () => Promise<unknown>, { indexable = false } = {}): Promise<string[]> {
  sent.length = 0;
  await call();
  const used: string[] = [];
  for (const { text, parameters } of [...sent]) {
    if (!/^\s*SELECT/i.test(text)) continue; // BEGIN and COMMIT around a search have no plan
    const [row] = await db.sql.begin(async (tx) => {
      if (indexable) await tx`SET LOCAL enable_seqscan = off`;
      return await tx.unsafe(`EXPLAIN (FORMAT JSON) ${text}`, parameters as string[]);
    });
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
  const used = await indexesUsedBy(() => repo.findDetail(placeWithPhotos, new Date()));

  expect(used).toContain("place_photos_place_idx");
});

const searchQuery = (q: string | null, cuisine: FoodCuisine[] = []): FoodSearchEcho => ({
  q, district_id: null, upazila_id: null, category: [], cuisine, sort: q === null ? "default" : "relevance", limit: 10,
});

// Search (contract v0.5). On these 20,000 narrow rows a sequential scan costs about as much as the GIN
// indexes, so the plan would test the fixture's size. What the repository controls, and what is tested, is
// that its predicates are the indexable forms: `<%` (not word_similarity(...) >= t) and `&&` (not = ANY).
test("c5 a nationwide name search can use the trigram indexes through the <% operator", async () => {
  const used = await indexesUsedBy(
    () => repo.findSearch(searchQuery("zindabazar"), { wordSimilarity: 0.3, namedCuisine: null, servedSince: new Date() }),
    { indexable: true },
  );

  expect(used).toEqual(expect.arrayContaining(["places_name_trgm", "places_roman_trgm"]));
});

test("c6 a nationwide cuisine filter can use the cuisines GIN index", async () => {
  const byFilter = await indexesUsedBy(
    () => repo.findSearch(searchQuery(null, ["biryani_kacchi"]), { wordSimilarity: 0.3, namedCuisine: null, servedSince: new Date() }),
    { indexable: true },
  );

  expect(byFilter).toContain("places_food_cuisines_gin");
});

// A cuisine named by q is one arm of an OR with the two name matches. Each arm is indexable, but whether a
// BitmapOr of three GIN scans beats one pass over the partial district index is the planner's call on the
// real table's size, not this fixture's; so the statement's form is what is checked here.
test("c7 a cuisine named by q is matched with the indexable && operator, never = ANY", async () => {
  sent.length = 0;
  await repo.findSearch(searchQuery("kacchi"), {
    wordSimilarity: 0.3, namedCuisine: "biryani_kacchi", servedSince: new Date(),
  });

  const search = sent.map((s) => s.text).find((text) => text.includes("FROM places p"));
  expect(search).toMatch(/p\.cuisines && ARRAY\[\$\d+\]::text\[\]/);
  expect(search).not.toMatch(/= ANY \(p\.cuisines\)/);
});

// Dish search (v0.8, spec §9.3) picks each place's dishes in a LATERAL, which no trigram index can serve: it
// is the uncorrelated pre-filter of the places that have a matching dish that must be able to use them.
test("c9 a nationwide dish search can use the menu items' trigram indexes", async () => {
  const used = await indexesUsedBy(
    () => repo.findSearch(
      { ...searchQuery(null), dish: "zarda" },
      { wordSimilarity: 0.6, namedCuisine: null, servedSince: new Date(Date.now() - 86_400_000) },
    ),
    { indexable: true },
  );

  expect(used).toEqual(expect.arrayContaining(["menu_items_norm_trgm", "menu_items_roman_trgm"]));
});

// v0.9 (spec §9.3): the same for the community prices, and still one statement, with no query per place.
test("c9b a dish search with community prices can use their trigram indexes, in one statement", async () => {
  const used = await indexesUsedBy(
    () => repo.findSearch(
      { ...searchQuery(null), dish: "zarda", include_community: true },
      { wordSimilarity: 0.6, namedCuisine: null, servedSince: new Date(Date.now() - 86_400_000), communitySince: new Date(0) },
    ),
    { indexable: true },
  );

  expect(used).toEqual(expect.arrayContaining([
    "menu_items_norm_trgm", "community_dish_prices_norm_trgm", "community_dish_prices_roman_trgm",
  ]));
  expect(sent.filter((s) => s.text.includes("FROM places p"))).toHaveLength(1);
});

// The district community (contract v0.7, C-08).
const AT = "2026-12-10T08:00:00.000000Z";
const ID = "c0de7001-0000-4000-8000-000000000001";
const feed = (query: Pick<PostsQuery, "sort"> & Partial<PostsQuery>): PostsQuery =>
  ({ districtId: DHAKA, viewer: "author-2", type: null, isOpen: false, isMine: false, limit: 20, after: null, ...query });
const POSITIONS: PostPosition[] = [
  { sort: "activity", activity: AT, created: AT, id: ID },
  { sort: "newest", created: AT, id: ID },
  { sort: "top", votes: 25, created: AT, id: ID },
];

test.each(POSITIONS)("c8 the first and the later pages of the community feed use the index of their order (%j)", async (after) => {
  const { sort } = after;

  for (const query of [feed({ sort }), feed({ sort, after }), feed({ sort, after, isOpen: true, type: "question" })]) {
    expect(await indexesUsedBy(() => community.findPosts(query))).toContain(`community_posts_${sort}_idx`);
  }
});

test("c8 an author's own posts use the author index in every order", async () => {
  for (const after of POSITIONS) {
    const used = await indexesUsedBy(() => community.findPosts(feed({ sort: after.sort, after, isMine: true })));
    expect(used).toContain("community_posts_author_idx");
  }
});
