import { afterAll, beforeAll, expect, test } from "vitest";
import { FoodPinsFeatureCollectionSchema } from "../../../contract/schemas";
import { createTestApp, type TestApp } from "../support/app";
import { DHAKA, insertDistrict, insertImportRun, insertPlace, insertReview } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

const CHATTOGRAM = "BD2015";

let db: FileDb;
let t: TestApp;
let expectedIds: string[];

beforeAll(async () => {
  db = connectFileDb();
  await insertDistrict(db.sql, CHATTOGRAM, "Chattogram");
  const zinda = await insertPlace(db.sql, { district_id: DHAKA, name_en: "Zinda Kebab" });
  const anna = await insertPlace(db.sql, { district_id: DHAKA, name_en: "Anna Sweets" });
  await insertPlace(db.sql, { district_id: CHATTOGRAM, name_en: "Port Cafe" });
  await insertPlace(db.sql, { district_id: DHAKA, name_en: "Hidden Hotel", is_hidden: true });
  await insertImportRun(db.sql);
  expectedIds = [anna, zinda];
  t = createTestApp({ databaseUrl: db.url });
});

afterAll(async () => {
  await t.close();
  await db.close();
});

test("returns a contract-valid FeatureCollection for BD3026", async () => {
  const res = await t.app.request("/api/v1/pins?overlay=food&district_id=BD3026");
  const body = await res.json();

  expect(res.status).toBe(200);
  const collection = FoodPinsFeatureCollectionSchema.parse(body);
  expect(collection.features.map((f) => f.id)).toEqual(expectedIds);
  expect(collection.metadata.district_id).toBe("BD3026");
  expect(collection.metadata.total_count).toBe(2);
  expect(collection.metadata.truncated).toBe(false);
});

test("every pin carries view_count and rating, with 0 and null when a place has no activity", async () => {
  const busy = await insertPlace(db.sql, { district_id: CHATTOGRAM, name_en: "Busy Bistro" });
  await insertReview(db.sql, busy, { rating: 4 });
  await insertReview(db.sql, busy, { rating: 5 });
  await insertReview(db.sql, busy, { rating: 1, status: "pending" });
  await db.sql`UPDATE ugc.place_stats SET app_view_count = 7 WHERE place_id = ${busy}`;

  const res = await t.app.request("/api/v1/pins?overlay=food&district_id=BD2015");
  const body = await res.json();

  expect(res.status).toBe(200);
  const collection = FoodPinsFeatureCollectionSchema.parse(body);
  const byName = Object.fromEntries(collection.features.map((f) => [f.properties.name_en, f.properties]));
  expect(byName["Busy Bistro"]).toMatchObject({ view_count: 7, rating: 4.5 });
  expect(byName["Port Cafe"]).toMatchObject({ view_count: 0, rating: null });
});
