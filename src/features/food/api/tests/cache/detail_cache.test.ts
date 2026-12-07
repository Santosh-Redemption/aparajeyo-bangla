import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { insertPlace } from "../support/fixtures";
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
