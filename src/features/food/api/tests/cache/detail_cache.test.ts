import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { brandMenuOf, insertMenu, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";
import { createFileValkey, type FileValkey } from "../support/valkey";

const clock = fixedClock();

let db: FileDb;
let valkey: FileValkey;
let t: TestApp;
let placeId: string;

beforeAll(async () => {
  db = connectFileDb();
  valkey = await createFileValkey(14);
  placeId = await insertPlace(db.sql);
  t = createTestApp({ databaseUrl: db.url, valkeyUrl: valkey.url, clock });
});

afterAll(async () => {
  await t.close();
  await valkey.drop();
  await db.close();
});

async function getDetail() {
  const res = await t.app.request(`/api/v1/pins/food/${placeId}`);
  await res.arrayBuffer();
  return { status: res.status, xCache: res.headers.get("X-Cache"), etag: res.headers.get("ETag") };
}

test("a hidden place disappears after an epoch bump, and the 404 is not cached", async () => {
  const miss = await getDetail();
  await db.sql`UPDATE places SET is_hidden = true WHERE id = ${placeId}`;
  const hit = await getDetail();

  expect(miss).toMatchObject({ status: 200, xCache: "MISS" });
  expect(hit).toEqual({ status: 200, xCache: "HIT", etag: miss.etag });

  await t.cache.bumpEpoch("test");
  clock.advance(6_000);

  expect((await getDetail()).status).toBe(404);
  expect(await valkey.client.keys("food:v2:detail:1:*")).toEqual([]);

  // Visible again without another bump: a cached 404 would hide it.
  await db.sql`UPDATE places SET is_hidden = false WHERE id = ${placeId}`;
  expect((await getDetail()).status).toBe(200);
});

// A view never bumps food:epoch, so the detail's view_count (like the pins') shows up when its cache entry expires.
test("a cached detail lives at most one hour", async () => {
  const fresh = await insertPlace(db.sql);

  const res = await t.app.request(`/api/v1/pins/food/${fresh}`);
  await res.arrayBuffer();

  const [key] = await valkey.client.keys(`food:v2:detail:*:${fresh}`);
  expect(key).toBeDefined();
  const ttl = await valkey.client.ttl(key!);
  expect(ttl).toBeGreaterThan(0);
  expect(ttl).toBeLessThanOrEqual(3600);
});

// v0.8 (spec §9.1): the menu route shares the detail's cache rules. Here, because this file owns a Valkey database.
test("a menu is cached under the epoch and refreshed by a bump", async () => {
  const place = await insertPlace(db.sql);
  await insertMenu(db.sql, place, brandMenuOf("cachedmenu", [["Rice", 100]], new Date(clock.now())));
  const get = async (headers: Record<string, string> = {}) => {
    const res = await t.app.request(`/api/v1/pins/food/${place}/menu`, { headers });
    const body = res.status === 200 ? await res.json() : null;
    return { status: res.status, xCache: res.headers.get("X-Cache"), etag: res.headers.get("ETag"), body };
  };

  const miss = await get();
  await db.sql`UPDATE menu_items SET price_bdt = 120 WHERE menu_source_id = 'cachedmenu'`;
  const hit = await get();
  const notModified = await get({ "If-None-Match": miss.etag! });
  await t.cache.bumpEpoch("menu_sync");
  const fresh = await get();

  expect([miss.status, miss.xCache, hit.xCache, hit.etag]).toEqual([200, "MISS", "HIT", miss.etag]);
  expect(hit.body.menus[0].sections[0].items[0].price_bdt).toBe(100);
  expect(notModified.status).toBe(304);
  expect([fresh.xCache, fresh.body.menus[0].sections[0].items[0].price_bdt]).toEqual(["MISS", 120]);
  // One entry per epoch; the old one simply expires.
  const keys = await valkey.client.keys(`food:v2:menu:*:${place}`);
  expect(keys).toHaveLength(2);
  for (const key of keys) expect(await valkey.client.ttl(key)).toBeLessThanOrEqual(3600);
});
