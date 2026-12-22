// v0.9 (spec §7.2, §9.3; plan Task 12): GET /api/v1/food/search?include_community=true.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { FoodSearchResponseSchema } from "../../../contract/schemas";
import type { CommunityMenusMode, FoodSearchItem } from "../../../types";
import { searchKey } from "../../valkey";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { storePrice } from "../support/community_prices";
import { asFoodApi } from "../support/dish_prices";
import { brandMenuOf, insertImportRun, insertMenu, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

const clock = fixedClock(Date.parse("2026-12-20T06:00:00Z"));
let db: FileDb;
const apps = new Map<CommunityMenusMode, TestApp>();

/** An official tehari at 180, and under it a community one at 150 that rule P1 closes. */
const OFFICIAL = "5ea4c900-0000-4000-8000-000000000001";
/** No menu: community prices only. */
const COMMUNITY = "5ea4c900-0000-4000-8000-000000000002";

/** v0.8 answers, recorded from the code before v0.9 read community prices: the key, and the body's sha1. */
const GOLDEN: Record<string, { key: string; bodySha1: string }> = {
  "dish=tehari": { key: "food:v2:search:2026-11-20:0:7f2b2d43f60ea1b9", bodySha1: "34d3c04764cb2b1af403d09140800e760df3e2a0" },
  "dish=tehari&max_price_bdt=200": { key: "food:v2:search:2026-11-20:0:441c90a4ee09e62f", bodySha1: "0b51fdeb1cd76a9aa9fb1221f9ebd4f62e4cc706" },
  "max_price_bdt=200": { key: "food:v2:search:2026-11-20:0:b9176e350e7954ba", bodySha1: "efc6569b3cfd3df4671626d4f8c40dc34f903003" },
  "q=kitchen&dish=tehari": { key: "food:v2:search:2026-11-20:0:be905bcd82d4a24e", bodySha1: "eea625b49f2e3f9aafa6543300a5cfabe5027ed9" },
};

beforeAll(async () => {
  db = connectFileDb();
  await insertImportRun(db.sql);
  for (const mode of ["on", "read_only", "off"] as const) {
    apps.set(mode, createTestApp({ databaseUrl: asFoodApi(db.url), clock, communityMenusMode: mode }));
  }
  await insertPlace(db.sql, { id: OFFICIAL, name_en: "Official Kitchen", name_norm: "official kitchen" });
  await insertMenu(db.sql, OFFICIAL, brandMenuOf("officialbrand", [["Tehari", 180]], new Date("2026-12-01T06:00:00Z")));
  await storePrice(db.sql, OFFICIAL, { name: "Tehari", option: "Half", price: 150, on: "2026-12-10" });
  await insertPlace(db.sql, { id: COMMUNITY, name_en: "Bazar Kitchen", name_norm: "bazar kitchen" });
  await storePrice(db.sql, COMMUNITY, { name: "Tehari", option: "Half", servings: 1, price: 160, on: "2026-12-10", confirmations: 3 });
});

afterAll(async () => {
  for (const app of apps.values()) await app.close();
  await db.close();
});

const get = (query: string, mode: CommunityMenusMode = "on") => apps.get(mode)!.app.request(`/api/v1/food/search?${query}`);

async function search(query: string, mode: CommunityMenusMode = "on") {
  const res = await get(query, mode);
  expect(res.status, await res.clone().text()).toBe(200);
  return FoodSearchResponseSchema.parse(await res.json());
}

const dishes = (list: { name_en: string | null; name_bn: string | null; price_bdt: number }[] | undefined) =>
  list?.map((d) => [d.name_en ?? d.name_bn, d.price_bdt]);
const resultOf = (item: FoodSearchItem) =>
  ({ id: item.id, official: dishes(item.matched_dishes), community: dishes(item.community_dishes) });

test.each(Object.keys(GOLDEN))("c1 %s keeps its v0.8 echo, key, body and ETag", async (query) => {
  for (const mode of ["on", "read_only", "off"] as const) {
    const res = await get(query, mode);
    const text = await res.text();
    const body = FoodSearchResponseSchema.parse(JSON.parse(text));
    const bodySha1 = createHash("sha1").update(text).digest("hex");

    expect({ key: searchKey({ datasetVersion: body.dataset_version, epoch: 0, query: body.query }), bodySha1 }).toEqual(GOLDEN[query]);
    expect(res.headers.get("ETag")).toBe(`W/"${bodySha1}"`);
    expect(text).not.toContain("community");
  }
});

test("c2 include_community=true finds community-only places, and never puts a community price in matched_dishes", async () => {
  const body = await search("include_community=true&dish=tehari&max_price_bdt=200&sort=default");

  expect(body.query).toMatchObject({ dish: "tehari", max_price_bdt: 200, include_community: true });
  expect(body.items.map(resultOf)).toEqual([
    { id: COMMUNITY, official: [], community: [["Tehari", 160]] },
    { id: OFFICIAL, official: [["Tehari", 180]], community: [] },
  ]);
  expect(body.items[0]!.community_dishes![0]).toEqual({
    tier: "community", name_en: "Tehari", name_bn: null, option: "Half", servings: 1, price_bdt: 160,
    observed_on: "2026-12-10", confirmations: 3,
  });
  expect(body.items[0]!.score).toBe(1);
});

test("c3 include_community takes only true; mode off echoes it and omits community_dishes", async () => {
  for (const value of ["yes", "false", "1", ""]) {
    const res = await get(`dish=tehari&include_community=${value}`);
    expect([res.status, (await res.json()).error.code]).toEqual([400, "INVALID_QUERY"]);
  }
  // It is no filter of its own.
  expect((await get("include_community=true")).status).toBe(400);

  const off = await search("include_community=true&dish=tehari", "off");
  const readOnly = await search("include_community=true&dish=tehari", "read_only");
  const byName = await search("include_community=true&q=kitchen");

  expect(off.query.include_community).toBe(true);
  expect(off.items.map(resultOf)).toEqual([{ id: OFFICIAL, official: [["Tehari", 180]], community: undefined }]);
  expect(readOnly.items.map((i) => i.id).sort()).toEqual([OFFICIAL, COMMUNITY]);
  expect(byName.items).toHaveLength(2);
  expect(byName.items.every((i) => i.matched_dishes === undefined && i.community_dishes === undefined)).toBe(true);
});

test("c3b without dish, a price cap picks the cheapest current community prices, at most 3", async () => {
  const placeId = await insertPlace(db.sql, { name_en: "Snack Corner", name_norm: "snack corner" });
  for (const [name, price] of [["Singara", 15], ["Samosa", 20], ["Puri", 25], ["Fuchka", 30]] as const) {
    await storePrice(db.sql, placeId, { name, price, on: "2026-12-10" });
  }

  const body = await search("include_community=true&max_price_bdt=40");

  expect(body.items.map(resultOf)).toEqual([
    { id: placeId, official: [], community: [["Singara", 15], ["Samosa", 20], ["Puri", 25]] },
  ]);
  expect(body.items[0]!.score).toBeNull();
});

test("c4 stale, pending, superseded, banned and P1-closed prices never match, and only the current price counts", async () => {
  const placeId = await insertPlace(db.sql, { name_en: "Quiet Corner", name_norm: "quiet corner" });
  const zarda = { name: "Zarda", price: 50 };
  await storePrice(db.sql, placeId, { ...zarda, on: "2026-09-01" });
  await storePrice(db.sql, placeId, { ...zarda, on: "2026-12-10", status: "pending" });
  await storePrice(db.sql, placeId, { ...zarda, on: "2026-12-10", columns: { superseded_at: "2026-12-11T12:00:00+06:00" } });
  await storePrice(db.sql, placeId, { ...zarda, on: "2026-12-10", author: "banned-searcher" });
  await db.sql`INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by) VALUES ('banned-searcher', 'spam', 'moderator')`;
  await storePrice(db.sql, OFFICIAL, { ...zarda, on: "2026-12-10" });
  // Cheap once, dear now: the older price does not satisfy the cap.
  await storePrice(db.sql, placeId, { name: "Firni", price: 40, on: "2026-12-01" });
  await storePrice(db.sql, placeId, { name: "Firni", price: 90, on: "2026-12-12" });

  expect((await search("include_community=true&dish=zarda")).items).toEqual([]);
  expect((await search("include_community=true&dish=firni&max_price_bdt=60")).items).toEqual([]);
  expect((await search("include_community=true&dish=firni")).items.map(resultOf)).toEqual([
    { id: placeId, official: [], community: [["Firni", 90]] },
  ]);
});

// Task 13 c1, the HTTP half. The worker's own test pins what it writes for this name ("কাচ্চি" → "kachchi").
test("t13 a Bangla dish name is found in Banglish once the backfill has filled dish_name_roman", async () => {
  const placeId = await insertPlace(db.sql, { name_en: "Puran Kitchen", name_norm: "puran kitchen" });
  const id = await storePrice(db.sql, placeId, { name: "কাচ্চি", price: 250, on: "2026-12-10" });
  const found = async () => (await search("include_community=true&dish=kacchi")).items.map(resultOf);

  expect(await found()).toEqual([]);
  await db.sql`UPDATE ugc.community_dish_prices SET dish_name_roman = 'kachchi' WHERE id = ${id}`;

  expect(await found()).toEqual([{ id: placeId, official: [], community: [["কাচ্চি", 250]] }]);
});
