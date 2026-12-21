// The tests run in order and share one place whose name changes behind the cache's back.
import crypto from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { z } from "zod";
import { FoodPinsFeatureCollectionSchema, FoodSearchResponseSchema } from "../../../contract/schemas";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { insertImportRun, insertPlace, insertPlaceStats } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";
import { createFileValkey, type FileValkey } from "../support/valkey";

const PINS = "/api/v1/pins?overlay=food&district_id=BD3026";
const clock = fixedClock();

let db: FileDb;
let valkey: FileValkey;
let t: TestApp;
let placeId: string;

beforeAll(async () => {
  db = connectFileDb();
  valkey = await createFileValkey(8);
  placeId = await insertPlace(db.sql, { name_en: "Old Name" });
  await insertImportRun(db.sql);
  t = createTestApp({ databaseUrl: db.url, valkeyUrl: valkey.url, clock });
});

afterAll(async () => {
  await t.close();
  await valkey.drop();
  await db.close();
});

async function getPins(app: TestApp = t) {
  const res = await app.app.request(PINS);
  expect(res.status).toBe(200);
  const { features } = FoodPinsFeatureCollectionSchema.parse(await res.json());
  return {
    xCache: res.headers.get("X-Cache"),
    etag: res.headers.get("ETag"),
    name: features[0]!.properties.name_en,
  };
}

test("c1 a repeat request is served from the cache", async () => {
  const first = await getPins();
  await db.sql`UPDATE places SET name_en = 'New Name' WHERE id = ${placeId}`;
  const second = await getPins();

  expect(first).toMatchObject({ xCache: "MISS", name: "Old Name" });
  expect(second).toMatchObject({ xCache: "HIT", name: "Old Name" });
  expect(second.etag).toBe(first.etag);
});

test("c2 another process's epoch bump invalidates once the 5 s epoch memo expires", async () => {
  await valkey.client.incr("food:epoch"); // a worker or another API instance

  clock.advance(4_000);
  expect(await getPins()).toMatchObject({ xCache: "HIT", name: "Old Name" });

  clock.advance(2_000);
  expect(await getPins()).toMatchObject({ xCache: "MISS", name: "New Name" });
});

test("c2b the process that bumps the epoch sees its own bump at once", async () => {
  await db.sql`UPDATE places SET name_en = 'Newer Name' WHERE id = ${placeId}`;
  expect(await getPins()).toMatchObject({ xCache: "HIT", name: "New Name" });

  await t.cache.bumpEpoch("test");

  expect(await getPins()).toMatchObject({ xCache: "MISS", name: "Newer Name" });
  // Back to the state the later tests expect, with a cached entry at the current epoch.
  await db.sql`UPDATE places SET name_en = 'New Name' WHERE id = ${placeId}`;
  await t.cache.bumpEpoch("test");
  expect(await getPins()).toMatchObject({ xCache: "MISS", name: "New Name" });
});

test("c3 a corrupt entry is a miss and is overwritten", async () => {
  const epoch = await valkey.client.get("food:epoch");
  const [key] = await valkey.client.keys(`food:v2:pins:*:${epoch}:*`);
  await valkey.client.set(key!, "{not json");

  expect(await getPins()).toMatchObject({ xCache: "MISS", name: "New Name" });
  expect(JSON.parse((await valkey.client.get(key!))!)).toMatchObject({ type: "FeatureCollection" });
  expect(await t.metrics.total("food_api_valkey_errors_total", { op: "parse" })).toBe(1);
});

test("c4 with Valkey down, the database serves and every error is logged and counted", async () => {
  const down = createTestApp({ databaseUrl: db.url });

  const pins = await getPins(down);
  await down.close();

  expect(pins).toMatchObject({ xCache: "MISS", name: "New Name" });
  const count = (op: string) => down.metrics.total("food_api_valkey_errors_total", { op });
  expect(await count("get")).toBeGreaterThanOrEqual(1);
  const warnings = down.logs.filter((entry) => entry.level === "warn");
  expect(warnings).toHaveLength((await count("connect")) + (await count("get")) + (await count("set")));
});

// Guard (contract v0.4, hard rule 3): green on arrival. Counting a view must not invalidate anything.
test("c5 a recorded view leaves food:epoch alone and the cached pins a HIT, and no Valkey key holds the raw IP", async () => {
  const ip = "198.51.100.77";
  const epoch = await valkey.client.get("food:epoch");
  expect(await getPins()).toMatchObject({ xCache: "HIT" });

  const res = await t.app.request(`/api/v1/pins/food/${placeId}/view`, {
    method: "POST",
    headers: { "X-Forwarded-For": ip },
  });

  expect(res.status).toBe(204);
  expect(await valkey.client.get("food:epoch")).toBe(epoch);
  expect(await getPins()).toMatchObject({ xCache: "HIT" });
  // Counted in the database; the cached pins show it when they expire.
  const [stats] = await db.sql`SELECT app_view_count::int AS n FROM ugc.place_stats WHERE place_id = ${placeId}`;
  expect(stats!.n).toBe(1);
  const keys = await valkey.client.keys("*");
  // Dedupe keys have their own namespace; the per-IP budget stays a rate limit.
  expect(keys.some((key) => key.startsWith("food:view:"))).toBe(true);
  expect(keys.some((key) => key.startsWith("food:ratelimit:view:"))).toBe(false);
  expect(keys.some((key) => key.startsWith("food:ratelimit:view-ip:"))).toBe(true);
  expect(keys.filter((key) => key.includes(ip))).toEqual([]);
});

test("c6 a different sort or limit is a different cache entry; the default's key does not change", async () => {
  const zed = await insertPlace(db.sql, { name_en: "Zed Zone" });
  await insertPlaceStats(db.sql, zed, { app_view_count: 50 });
  await t.cache.bumpEpoch("test"); // fresh entries, whatever the earlier tests cached
  const fetchNames = async (query: string) => {
    const res = await t.app.request(`${PINS}${query}`);
    expect(res.status).toBe(200);
    const { features } = FoodPinsFeatureCollectionSchema.parse(await res.json());
    return { xCache: res.headers.get("X-Cache"), names: features.map((f) => f.properties.name_en) };
  };

  expect(await fetchNames("")).toEqual({ xCache: "MISS", names: ["New Name", "Zed Zone"] });
  expect(await fetchNames("&sort=default")).toEqual({ xCache: "HIT", names: ["New Name", "Zed Zone"] });
  expect(await fetchNames("&sort=most_viewed")).toEqual({ xCache: "MISS", names: ["Zed Zone", "New Name"] });
  expect(await fetchNames("&sort=most_viewed")).toMatchObject({ xCache: "HIT" });
  expect(await fetchNames("&sort=most_viewed&limit=1")).toEqual({ xCache: "MISS", names: ["Zed Zone"] });
  expect(await fetchNames("&limit=1")).toEqual({ xCache: "MISS", names: ["New Name"] });
});

// Place search (contract v0.5) shares this file's Valkey database: every file-level index is taken.
test("c7 search is cached under its own key per normalized request; food:epoch invalidates it; ETag gives 304", async () => {
  await t.cache.bumpEpoch("test");
  const searchFor = async (query: string, headers: Record<string, string> = {}) => {
    const res = await t.app.request(`/api/v1/food/search?${query}`, { headers });
    if (res.status === 304) return { status: 304, xCache: null, etag: null, names: [] };
    expect(res.status).toBe(200);
    const { items } = FoodSearchResponseSchema.parse(await res.json());
    return {
      status: res.status, xCache: res.headers.get("X-Cache"), etag: res.headers.get("ETag"),
      names: items.map((item) => item.name_en),
    };
  };

  const first = await searchFor("district_id=BD3026");
  expect(first).toMatchObject({ xCache: "MISS", names: ["New Name", "Zed Zone"] });
  expect(await searchFor("district_id=BD3026&sort=default&limit=10")).toMatchObject({ xCache: "HIT", etag: first.etag });
  expect(await searchFor("district_id=BD3026&q=Test%20%20Kitchen")).toMatchObject({ xCache: "MISS" });
  expect(await searchFor("district_id=BD3026&q=test%20kitchen")).toMatchObject({ xCache: "HIT" });
  expect(await searchFor("district_id=BD3026", { "If-None-Match": first.etag! })).toMatchObject({ status: 304 });

  const keys = await valkey.client.keys("food:v2:search:*");
  expect(keys).toHaveLength(2);
  expect(keys.filter((key) => key.includes("kitchen"))).toEqual([]); // the raw q never names a key

  await db.sql`UPDATE places SET name_en = 'Renamed' WHERE id = ${placeId}`;
  expect(await searchFor("district_id=BD3026")).toMatchObject({ xCache: "HIT", names: ["New Name", "Zed Zone"] });
  await t.cache.bumpEpoch("test");
  expect(await searchFor("district_id=BD3026")).toMatchObject({ xCache: "MISS", names: ["Renamed", "Zed Zone"] });
});

// CI e2e (MODE=warm): a 2.5 MB Dhaka hit was parsed, serialized and hashed again for each request
// (about 27 ms of the one event loop), so 50 a second saturated it, Valkey reads timed out into misses,
// and Bun dropped the queued requests with EOF. An entry laid out differently from JSON.stringify shows
// whether a hit is sent as stored.
test("c8 a hit is sent byte for byte as stored, with the ETag of those bytes", async () => {
  await t.cache.bumpEpoch("test");
  await t.app.request(PINS);
  const epoch = await valkey.client.get("food:epoch");
  const [key] = await valkey.client.keys(`food:v2:pins:*:${epoch}:*`);
  const pretty = JSON.stringify(JSON.parse((await valkey.client.get(key!))!), null, 2);
  await valkey.client.set(key!, pretty, "KEEPTTL");

  const res = await t.app.request(PINS);

  expect(res.headers.get("X-Cache")).toBe("HIT");
  expect(await res.text()).toBe(pretty);
  expect(res.headers.get("Content-Type")).toBe("application/json");
  expect(res.headers.get("ETag")).toBe(`W/"${crypto.createHash("sha1").update(pretty).digest("hex")}"`);
});

// The same run: once Valkey reads timed out, every queued request for the Dhaka pins ran its own
// database query, schema check and 2.5 MB write.
test("c9 concurrent requests for one entry share one read and one producer", async () => {
  let calls = 0;
  const produce = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { type: "FeatureCollection" };
  };
  const schema = z.object({ type: z.string() });

  const results = await Promise.all(
    Array.from({ length: 20 }, () => t.cache.cached("food:v2:test:single-flight", 60, schema, produce)),
  );

  expect(calls).toBe(1);
  expect(new Set(results.map(({ entry }) => entry.body.toString()))).toEqual(new Set(['{"type":"FeatureCollection"}']));
  expect(await t.cache.cached("food:v2:test:single-flight", 60, schema, produce)).toMatchObject({ hit: true });
});

// v0.8 (spec §9.3): the raw dish text never names a key, and v0.5 keys keep their shape.
test("c10 a dish search key is a hash: the hostile text never appears in a Valkey key", async () => {
  await t.cache.bumpEpoch("test");
  const hostile = `'%:"${"ক".repeat(56)}`;

  const res = await t.app.request(`/api/v1/food/search?dish=${encodeURIComponent(hostile)}&max_price_bdt=400`);
  await res.arrayBuffer();

  expect(res.status).toBe(200);
  const keys = await valkey.client.keys("food:v2:search:*");
  expect(keys.length).toBeGreaterThan(0);
  for (const key of keys) {
    expect(key).toMatch(/^food:v2:search:[^:]+:\d+:[0-9a-f]{16}$/);
    expect(key).not.toContain("ক");
  }
});
