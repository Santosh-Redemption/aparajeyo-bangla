// v0.9 (spec §9.4; plan Task 11): the responses that may hold community prices, in a real Valkey.
import { afterAll, beforeAll, expect, test } from "vitest";
import { FoodPlaceMenuResponseSchema, FoodSearchResponseSchema } from "../../../contract/schemas";
import { fixedClock } from "../support/clock";
import { storePrice } from "../support/community_prices";
import { dhakaDay, draft, dishPriceClient, type DishPriceClient, newIp, newToken, saved } from "../support/dish_prices";
import { insertImportRun, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";
import { createFileValkey, type FileValkey } from "../support/valkey";

const clock = fixedClock(Date.now());
let db: FileDb;
let valkey: FileValkey;
let c: DishPriceClient;

beforeAll(async () => {
  db = connectFileDb();
  valkey = await createFileValkey(19);
  await insertImportRun(db.sql);
  c = dishPriceClient({ databaseUrl: db.url, valkeyUrl: valkey.url, clock });
});

afterAll(async () => {
  await c.close();
  await valkey.drop();
  await db.close();
});

const today = () => dhakaDay(clock.now());
const aPlace = () => insertPlace(db.sql);

async function read(path: string, app = c.main) {
  const res = await app.app.request(path);
  expect(res.status, await res.clone().text()).toBe(200);
  return { xCache: res.headers.get("X-Cache"), etag: res.headers.get("ETag"), body: await res.json() as unknown };
}

async function menu(id: string, app = c.main) {
  const { body, ...rest } = await read(`/api/v1/pins/food/${id}/menu?include=community`, app);
  const { community } = FoodPlaceMenuResponseSchema.parse(body);
  return { ...rest, mode: community!.mode, prices: community!.sections.flatMap((s) => s.items.map((d) => d.price_bdt)) };
}

async function searchPrices(dish: string, app = c.main) {
  const { body, xCache } = await read(`/api/v1/food/search?include_community=true&dish=${dish}`, app);
  const { items } = FoodSearchResponseSchema.parse(body);
  return { xCache, prices: items.flatMap((i) => (i.community_dishes ?? []).map((d) => d.price_bdt)) };
}

test("c1 community responses have keys of their own with a 300 s TTL; the v0.8 keys are unchanged", async () => {
  const id = await aPlace();
  await storePrice(db.sql, id, { name: "Tehari", price: 160, on: today() });
  await valkey.client.flushdb();

  await read(`/api/v1/pins/food/${id}/menu`);
  await menu(id);
  await read("/api/v1/food/search?dish=tehari");
  await searchPrices("tehari");

  const keys = await valkey.client.keys("food:v2:*");
  const menus = keys.filter((k) => k.startsWith("food:v2:menu:")).sort();
  expect(menus).toEqual([`food:v2:menu:0:${id}`, `food:v2:menu:0:c0:on:${id}`].sort());
  const searches = keys.filter((k) => k.startsWith("food:v2:search:"));
  const ttls = await Promise.all(searches.map((k) => valkey.client.ttl(k)));
  expect(ttls.map((ttl) => (ttl > 300 ? "v0.8" : "community")).sort()).toEqual(["community", "v0.8"]);
  expect(await valkey.client.ttl(`food:v2:menu:0:c0:on:${id}`)).toBeLessThanOrEqual(300);
  expect(await valkey.client.ttl(`food:v2:menu:0:${id}`)).toBeGreaterThan(300);
});

test("c2 a create, a hiding report and a self-delete are seen at the next read; a confirmation waits for the TTL", async () => {
  const id = await aPlace();
  const author = { token: newToken(), ip: newIp() };
  expect((await menu(id)).prices).toEqual([]);
  expect((await searchPrices("khichuri")).prices).toEqual([]);

  const price = await saved(await c.create(id, draft({ dish_name: "Khichuri", price_bdt: 90, observed_on: today() }), author));

  expect(await menu(id)).toMatchObject({ xCache: "MISS", prices: [90] });
  expect(await searchPrices("khichuri")).toEqual({ xCache: "MISS", prices: [90] });

  expect((await c.confirm(price.id)).status).toBe(200);
  expect(await menu(id)).toMatchObject({ xCache: "HIT", prices: [90] });

  for (let reporter = 0; reporter < 3; reporter++) expect((await c.report(price.id)).status).toBe(200);
  expect(await menu(id)).toMatchObject({ xCache: "MISS", prices: [] });
  expect(await searchPrices("khichuri")).toEqual({ xCache: "MISS", prices: [] });

  const second = await saved(await c.create(id, draft({ dish_name: "Borhani", price_bdt: 70, observed_on: today() }), author));
  expect((await menu(id)).prices).toEqual([70]);
  expect((await c.remove(second.id, author)).status).toBe(204);
  expect(await menu(id)).toMatchObject({ xCache: "MISS", prices: [] });
  // No community write emptied the v0.8 caches.
  expect(await valkey.client.get("food:epoch")).toBeNull();
});

test("c3 a restart with another mode never serves the old mode's entry", async () => {
  const id = await aPlace();
  await storePrice(db.sql, id, { name: "Haleem", price: 130, on: today() });
  expect((await menu(id)).prices).toEqual([130]);
  expect((await searchPrices("haleem")).prices).toEqual([130]);

  const off = c.appWith({ communityMenusMode: "off" });

  expect(await menu(id, off)).toMatchObject({ xCache: "MISS", mode: "off", prices: [] });
  expect(await searchPrices("haleem", off)).toEqual({ xCache: "MISS", prices: [] });
});

test("c4 with Valkey down, community content is produced uncached and is correct", async () => {
  const id = await aPlace();
  await storePrice(db.sql, id, { name: "Falooda", price: 220, on: today() });
  const down = c.appWith({ valkeyUrl: "redis://127.0.0.1:1/0" });

  expect(await menu(id, down)).toMatchObject({ xCache: "MISS", prices: [220] });
  expect(await searchPrices("falooda", down)).toEqual({ xCache: "MISS", prices: [220] });
  await storePrice(db.sql, id, { name: "Jilapi", price: 180, on: today() });
  expect(await menu(id, down)).toMatchObject({ xCache: "MISS", prices: [180, 220] });
});

test("c5 no raw dish text reaches a key", async () => {
  await valkey.client.flushdb();
  const hostile = "zzqhostile*' ; DROP TABLE";

  await searchPrices(encodeURIComponent(hostile));

  const keys = await valkey.client.keys("*");
  expect(keys.length).toBeGreaterThan(0);
  expect(keys.filter((k) => /zzq|drop/i.test(k))).toEqual([]);
});
