// The tests run in order and share one place whose name changes behind the cache's back.
import { afterAll, beforeAll, expect, test } from "vitest";
import { FoodPinsFeatureCollectionSchema } from "../../../contract/schemas";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { insertImportRun, insertPlace } from "../support/fixtures";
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
