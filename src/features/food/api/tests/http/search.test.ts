// GET /api/v1/food/search (contract v0.5, Proposed).
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { FoodSearchResponseSchema } from "../../../contract/schemas";
import { createTestApp, type TestApp } from "../support/app";
import {
  BOGURA, BOGURA_SADAR, brandMenuOf, DHAKA, DHANMONDI, insertImportRun, insertMenu, insertPlace, insertPlaceStats,
  insertReview,
} from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let t: TestApp;

beforeAll(async () => {
  db = connectFileDb();
  await insertImportRun(db.sql);
  t = createTestApp({ databaseUrl: db.url });
});

afterAll(async () => {
  await t.close();
  await db.close();
});

/** Each test starts with no places: the file's own database, so deleting them hurts no one. */
beforeEach(async () => {
  await db.sql`DELETE FROM places`;
});

async function search(query: string) {
  const res = await t.app.request(`/api/v1/food/search?${query}`);
  expect(res.status).toBe(200);
  return FoodSearchResponseSchema.parse(await res.json());
}

test("s1 a district alone returns its places with the envelope, no score and the default sort", async () => {
  const id = await insertPlace(db.sql, { district_id: DHAKA, name_en: "Star Kabab" });
  await insertPlace(db.sql, { district_id: BOGURA, name_en: "Elsewhere" });

  const body = await search(`district_id=${DHAKA}`);

  expect(body.query).toEqual({
    q: null, district_id: DHAKA, upazila_id: null, category: [], cuisine: [], sort: "default", limit: 10,
  });
  expect(body.items.map((item) => [item.id, item.name_en, item.score])).toEqual([[id, "Star Kabab", null]]);
  expect(body.items[0]).toMatchObject({ coordinates: [90.4, 23.8], cuisines: ["bangladeshi"] });
  expect(body).toMatchObject({ total_count: 1, truncated: false, dataset_version: "2026-11-20" });
  expect(body.attribution_text).toContain("OpenStreetMap");
});

async function rejected(query: string) {
  const res = await t.app.request(`/api/v1/food/search?${query}`);
  expect(res.status).toBe(400);
  const body: { error: { code: string } } = await res.json();
  return body.error.code;
}

test("s2 a request without q, district_id, upazila_id, category or cuisine is INVALID_QUERY", async () => {
  expect(await rejected("")).toBe("INVALID_QUERY");
  expect(await rejected("sort=default&limit=5&unknown=1")).toBe("INVALID_QUERY");
  expect(await rejected("q=%20%20")).toBe("INVALID_QUERY"); // blank q is absent
});

test.each([
  ["district_id=BD9999", "INVALID_DISTRICT"],
  ["district_id=", "INVALID_DISTRICT"],
  ["upazila_id=BD99999999", "INVALID_UPAZILA"],
  ["upazila_id=dhanmondi", "INVALID_UPAZILA"],
  [`district_id=${BOGURA}&upazila_id=${DHANMONDI}`, "INVALID_QUERY"], // the upazila is in Dhaka
  ["category=", "INVALID_CATEGORY"],
  ["category=restaurant,bar", "INVALID_CATEGORY"],
  ["cuisine=", "INVALID_CUISINE"],
  ["cuisine=biryani_kacchi,sushi", "INVALID_CUISINE"],
  ["q=pansi&sort=newest", "INVALID_QUERY"],
  ["q=pansi&sort=RELEVANCE", "INVALID_QUERY"],
  ...["1e2", "0x10", "1.5", "-1", "", "0", "21", " 5"].map((limit) => [`q=pansi&limit=${limit}`, "INVALID_QUERY"]),
  [`q=${"a".repeat(101)}`, "INVALID_QUERY"],
])("s9 %s is %s", async (query, code) => {
  expect(await rejected(query)).toBe(code);
});

test("s10 limit takes 1 to 20; q may be 100 characters; a known upazila may come with its district", async () => {
  expect((await search("q=pansi&limit=20")).query.limit).toBe(20);
  expect((await search(`q=${"a".repeat(100)}&limit=1`)).query.limit).toBe(1);
  expect((await search(`district_id=${DHAKA}&upazila_id=${DHANMONDI}`)).query.upazila_id).toBe(DHANMONDI);
  expect((await search(`upazila_id=${BOGURA_SADAR}`)).query.upazila_id).toBe(BOGURA_SADAR);
});

/** A place as the importer records it: name_norm and name_roman are its match keys (workers/food_shared). */
async function named(name: { en?: string; bn?: string; norm: string; roman: string }, extra: Record<string, string | boolean | string[]> = {}) {
  return await insertPlace(db.sql, {
    name_en: name.en ?? null, name_bn: name.bn ?? null, name_norm: name.norm, name_roman: name.roman, ...extra,
  });
}

test("s3 a Bangla q matches name_norm by word similarity and leaves other places out", async () => {
  const panshi = await named({ bn: "পানসী রেস্তোরাঁ", norm: "পানসী", roman: "pansi" });
  await named({ bn: "স্টার কাবাব", norm: "স্টার কাবাব", roman: "star kabab" });

  const body = await search(`q=${encodeURIComponent("পানসী")}`);

  expect(body.items.map((item) => item.id)).toEqual([panshi]);
  expect(body.items[0]!.score).toBeGreaterThanOrEqual(0.3);
  expect(body.query.q).toBe("পানসী");
});

test("s4 a Latin q in any case and spacing matches name_roman, and the echo shows it normalized", async () => {
  const panshi = await named({ bn: "পানসী রেস্তোরাঁ", norm: "পানসী", roman: "pansi restoran" });
  await named({ en: "Star Kabab", norm: "star kabab", roman: "star kabab" });

  const body = await search(`q=${encodeURIComponent("  PANSI \t ")}`);

  expect(body.items.map((item) => item.id)).toEqual([panshi]);
  expect(body.query.q).toBe("pansi");
});

test.each(["kacchi", "কাচ্চি", "Kacchi  Biryani", "biryani_kacchi"])(
  "s5 q=%s names a cuisine: places with it match with score 1, whatever their name",
  async (q) => {
    const razzak = await named({ en: "Hotel Al-Razzak", norm: "hotel al razzak", roman: "hotel al razzak" }, {
      cuisines: ["bangladeshi", "biryani_kacchi"],
    });
    await named({ en: "Star Kabab", norm: "star kabab", roman: "star kabab" }, { cuisines: ["kebab_grill"] });

    const body = await search(`q=${encodeURIComponent(q)}`);

    expect(body.items.map((item) => [item.id, item.score])).toEqual([[razzak, 1]]);
  },
);

test("s6 with q the default sort is relevance: score first, then popularity, then name", async () => {
  const quiet = await named({ en: "Pansi Alpha", norm: "pansi alpha", roman: "pansi alpha" });
  const busy = await named({ en: "Pansi Zeta", norm: "pansi zeta", roman: "pansi zeta" });
  await insertPlaceStats(db.sql, busy, { app_view_count: 500 });
  const near = await named({ en: "Pansy Garden", norm: "pansy garden", roman: "pansy garden" });

  const body = await search("q=pansi");

  expect(body.query.sort).toBe("relevance");
  expect(body.items.map((item) => item.id)).toEqual([busy, quiet, near]);
  expect(body.items[2]!.score).toBeLessThan(1);
  expect(await rejected(`district_id=${DHAKA}&sort=relevance`)).toBe("INVALID_QUERY");
});

test("s6b the threshold is configuration: a stricter one drops the near match", async () => {
  await named({ en: "Pansi", norm: "pansi", roman: "pansi" });
  await named({ en: "Pansy Garden", norm: "pansy garden", roman: "pansy garden" });
  const strict = createTestApp({ databaseUrl: db.url, wordSimilarity: 0.9 });

  const res = await strict.app.request("/api/v1/food/search?q=pansi");
  await strict.close();

  const { items } = FoodSearchResponseSchema.parse(await res.json());
  expect(items.map((item) => item.name_en)).toEqual(["Pansi"]);
  expect((await search("q=pansi")).items).toHaveLength(2);
});

test("s7 q with another sort keeps that sort's v0.4 order, and still returns the score", async () => {
  const exact = await named({ en: "Pansi", norm: "pansi", roman: "pansi" });
  const rated = await named({ en: "Pansy Garden", norm: "pansy garden", roman: "pansy garden" });
  await insertPlaceStats(db.sql, rated, { review_count: 20, review_sum: 96 });

  const body = await search("q=pansi&sort=top_rated");

  expect(body.query.sort).toBe("top_rated");
  expect(body.items.map((item) => item.id)).toEqual([rated, exact]);
  expect(body.items.map((item) => item.score)).toEqual([expect.any(Number), 1]);
});

test("s11 hidden and inactive places never match; limit cuts the list and sets truncated", async () => {
  await named({ en: "Pansi Hidden", norm: "pansi hidden", roman: "pansi hidden" }, { is_hidden: true });
  await named({ en: "Pansi Closed", norm: "pansi closed", roman: "pansi closed" }, { is_active: false });
  const first = await named({ en: "Pansi A", norm: "pansi a", roman: "pansi a" });
  const second = await named({ en: "Pansi B", norm: "pansi b", roman: "pansi b" });

  const all = await search("q=pansi&sort=default");
  const cut = await search("q=pansi&sort=default&limit=1");

  expect(all.items.map((item) => item.id)).toEqual([first, second]);
  expect(all).toMatchObject({ total_count: 2, truncated: false });
  expect(cut.items.map((item) => item.id)).toEqual([first]);
  expect(cut).toMatchObject({ total_count: 1, truncated: true });
  expect(await search("q=nothing%20like%20it")).toMatchObject({ items: [], total_count: 0, truncated: false });
});

test("s12 rating and view_count come from ugc.place_stats; no review text is searched or sent", async () => {
  const id = await named({ en: "Pansi", norm: "pansi", roman: "pansi" });
  await insertPlaceStats(db.sql, id, { app_view_count: 7, youtube_view_count: 5 });
  await insertReview(db.sql, id, { rating: 4, comment: "Secret sauce comment", author_name: "Guest Writer" });
  await named({ en: "Quiet Corner", norm: "quiet corner", roman: "quiet corner" });

  const res = await t.app.request("/api/v1/food/search?q=pansi");
  const text = await res.text();
  const byComment = await search("q=secret%20sauce");

  const [item] = FoodSearchResponseSchema.parse(JSON.parse(text)).items;
  expect(item).toMatchObject({ id, view_count: 12, rating: 4 });
  expect(text).not.toMatch(/Secret sauce|Guest Writer|comment|author_name|review_count/);
  expect(byComment.items).toEqual([]);
});

test("s8 upazila_id, category and cuisine combine with AND; values inside one filter with OR", async () => {
  const at = (name: string, upazila: string | null, category: string, cuisines: string[]) =>
    insertPlace(db.sql, { name_en: name, upazila_id: upazila, category, cuisines });
  const kacchi = await at("A Kacchi", DHANMONDI, "restaurant", ["biryani_kacchi"]);
  const burger = await at("B Burger", DHANMONDI, "cafe", ["western"]);
  await at("C Kabab", null, "restaurant", ["kebab_grill"]);
  await at("D Pitha", DHANMONDI, "street_food", ["pitha"]);
  await at("E Chinese", DHANMONDI, "restaurant", ["chinese_thai"]);

  const body = await search(
    `upazila_id=${DHANMONDI}&category=restaurant,cafe&cuisine=western,biryani_kacchi,western`,
  );

  expect(body.items.map((item) => item.id)).toEqual([kacchi, burger]);
  expect(body.query).toMatchObject({
    upazila_id: DHANMONDI, category: ["cafe", "restaurant"], cuisine: ["biryani_kacchi", "western"],
  });
});

// v0.8 (spec §9.3): dish and max_price_bdt, for the chatbot.

const SEEN = new Date();

async function placeWithMenu(brand: string, dishes: [string, number][], place = {}, roman = {}) {
  const id = await insertPlace(db.sql, { district_id: DHAKA, name_en: `${brand} place`, ...place });
  await insertMenu(db.sql, id, brandMenuOf(brand, dishes, SEEN), { roman });
  return id;
}

const dishesOf = (item: { matched_dishes?: { name_en: string | null; name_bn: string | null; price_bdt: number }[] }) =>
  (item.matched_dishes ?? []).map((d) => [d.name_en ?? d.name_bn, d.price_bdt]);

test("d1 dish filters places and returns up to 3 matched dishes", async () => {
  const burgers = await placeWithMenu("d1burgers", [
    ["Fries", 159], ["Beef Burger", 459], ["Chicken Burger", 379], ["Veggie Burger", 259], ["Burger Combo", 598],
  ]);
  await placeWithMenu("d1rice", [["Plain Rice", 60], ["Fried Rice", 220]]);
  await insertPlace(db.sql, { district_id: DHAKA, name_en: "Burger Barn" }); // a name match, but no menu

  const body = await search(`dish=burger&district_id=${DHAKA}`);

  expect(body.query).toEqual({
    q: null, district_id: DHAKA, upazila_id: null, category: [], cuisine: [], sort: "default", limit: 10,
    dish: "burger",
  });
  expect(body.items.map((item) => item.id)).toEqual([burgers]);
  expect(dishesOf(body.items[0]!)).toEqual([["Veggie Burger", 259], ["Chicken Burger", 379], ["Beef Burger", 459]]);
  expect(body.items[0]!.matched_dishes![0]).toMatchObject({
    brand: "d1burgers", prices_may_vary: false, option: null, servings: null,
  });
  expect(body.items[0]!.matched_dishes![0]!.observed_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+06:00$/);
  expect(body.items[0]!.score).toBeGreaterThan(0.5);
});

test("d2 a Banglish dish matches a Bangla-only item", async () => {
  const kacchi = await placeWithMenu("d2kacchi", [["বাসমতি কাচ্চি", 330]], {}, { "বাসমতি কাচ্চি": "basmati kacchi" });

  const latin = await search("dish=Kacchi");
  const bangla = await search("dish=%E0%A6%95%E0%A6%BE%E0%A6%9A%E0%A7%8D%E0%A6%9A%E0%A6%BF"); // কাচ্চি

  expect(latin.items.map((item) => [item.id, dishesOf(item)])).toEqual([[kacchi, [["বাসমতি কাচ্চি", 330]]]]);
  expect(bangla.items.map((item) => item.id)).toEqual([kacchi]);
});

test("d3 max_price_bdt keeps places with a dish at or under the price", async () => {
  const cheap = await placeWithMenu("d3cheap", [["Basmati Kacchi", 330], ["Kacchi Half", 270], ["Kacchi Platter", 980]]);
  await placeWithMenu("d3dear", [["Royal Kacchi", 450], ["Lemonade", 90]]);

  const both = await search("dish=kacchi&max_price_bdt=400");
  const priceOnly = await search(`max_price_bdt=100&district_id=${DHAKA}`);

  expect(both.query).toMatchObject({ dish: "kacchi", max_price_bdt: 400 });
  expect(both.items.map((item) => [item.id, dishesOf(item)])).toEqual([
    [cheap, [["Kacchi Half", 270], ["Basmati Kacchi", 330]]],
  ]);
  // Without dish, the cheapest served items under the price.
  expect(priceOnly.items.map((item) => dishesOf(item))).toEqual([[["Lemonade", 90]]]);
  expect(priceOnly.items[0]!.score).toBeNull();
});

test.each([
  ...["9", "1e3", "50001", "0x10", "", " 400", "400.0"].map((price) => [`dish=kacchi&max_price_bdt=${price}`]),
  [`dish=${"a".repeat(61)}`],
  ["max_price_bdt=400&sort=relevance"], // relevance needs text to rank by
])("d3b %s is INVALID_QUERY", async (query) => {
  expect(await rejected(query)).toBe("INVALID_QUERY");
});

test("d3c dish alone is a filter, blank dish is absent, and dish allows relevance", async () => {
  await placeWithMenu("d3ckacchi", [["Kacchi", 330]]);

  expect((await search("dish=kacchi")).items).toHaveLength(1);
  expect((await search("dish=kacchi&sort=relevance")).query.sort).toBe("relevance");
  expect(await rejected("dish=%20%20")).toBe("INVALID_QUERY");
});

test("d4 hostile dish text is safe", async () => {
  await placeWithMenu("d4menu", [["Kacchi", 330]]);
  const hostile = `'%:"${"ক".repeat(56)}`;

  const res = await t.app.request(`/api/v1/food/search?dish=${encodeURIComponent(hostile)}`);

  expect(res.status).toBe(200);
  expect(FoodSearchResponseSchema.parse(await res.json()).query.dish).toBe(hostile);
});

test("d5 a stale or inactive menu matches nothing", async () => {
  const stale = await insertPlace(db.sql, { district_id: DHAKA });
  await insertMenu(db.sql, stale, brandMenuOf("d5stale", [["Kacchi", 330]], new Date(Date.now() - 61 * 86_400_000)));
  const inactive = await insertPlace(db.sql, { district_id: DHAKA });
  await insertMenu(db.sql, inactive, brandMenuOf("d5inactive", [["Kacchi", 330]], SEEN), { inactive: ["Kacchi"] });

  expect((await search("dish=kacchi")).items).toEqual([]);
});

test("d6 twenty places come back with their dishes from one request", async () => {
  const ids = [];
  for (let n = 0; n < 20; n++) ids.push(await placeWithMenu(`d6brand${n}`, [[`Kacchi ${n}`, 300 + n]]));

  const body = await search("dish=kacchi&limit=20");

  expect(body.items).toHaveLength(20);
  expect(body.items.every((item) => item.matched_dishes?.length === 1)).toBe(true);
});
