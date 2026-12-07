// GET /api/v1/pins?sort=...&limit=... (contract v0.4). Orders are deterministic: ties end in name, then id.
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { FoodPinsFeatureCollectionSchema } from "../../../contract/schemas";
import { createTestApp, type TestApp } from "../support/app";
import { DHAKA, insertImportRun, insertPlace, insertPlaceStats } from "../support/fixtures";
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

interface Stats {
  app?: number;
  youtube?: number;
  reviews?: number;
  /** The sum of the ratings of the approved reviews. */
  sum?: number;
}

/** Each test starts from an empty Dhaka: the file's own database, so deleting places hurts no one. */
beforeEach(async () => {
  await db.sql`DELETE FROM places`;
});

async function place(name: string, stats?: Stats) {
  const id = await insertPlace(db.sql, { district_id: DHAKA, name_en: name });
  if (stats) {
    await insertPlaceStats(db.sql, id, {
      app_view_count: stats.app, youtube_view_count: stats.youtube, review_count: stats.reviews, review_sum: stats.sum,
    });
  }
  return id;
}

/** Five places by view count: Bravo and Charlie 100, Alpha and Echo 10 (Echo the more popular), Delta 0. */
async function placesByViews() {
  await place("Alpha", { app: 10 });
  await place("Bravo", { app: 100 });
  await place("Charlie", { app: 100 });
  await place("Delta");
  await place("Echo", { app: 5, youtube: 5 }); // 10 views like Alpha, but more popular
}

async function names(query: string) {
  const res = await t.app.request(`/api/v1/pins?overlay=food&${query}`);
  expect(res.status).toBe(200);
  const collection = FoodPinsFeatureCollectionSchema.parse(await res.json());
  return { names: collection.features.map((f) => f.properties.name_en), metadata: collection.metadata };
}

test("c3 most_viewed orders a district by view_count; ties go to popularity, then name", async () => {
  await placesByViews();

  const { names: order } = await names(`district_id=${DHAKA}&sort=most_viewed`);

  expect(order).toEqual(["Bravo", "Charlie", "Echo", "Alpha", "Delta"]);
});

test("c4 top_rated ranks 4.8 from 20 reviews above 5.0 from 1; unrated places come last", async () => {
  await place("Few", { reviews: 1, sum: 5 }); // 5.0, but the Bayesian score is 3.75
  await place("Many", { reviews: 20, sum: 96 }); // 4.8, score 4.54
  await place("TwinA", { reviews: 10, sum: 45 });
  await place("TwinB", { reviews: 10, sum: 45, app: 50 }); // same score and count: more views first
  await place("Unrated Quiet");
  await place("Unrated Busy", { app: 500 });

  const { names: order } = await names(`district_id=${DHAKA}&sort=top_rated`);

  expect(order).toEqual(["Many", "TwinB", "TwinA", "Few", "Unrated Busy", "Unrated Quiet"]);
});

test("c5 most_popular orders by popularity_score, then views, then reviews, then name", async () => {
  await place("Nothing");
  await place("Forty B", { app: 40 }); // 3.713572
  await place("Forty A", { app: 40 });
  await place("Reviewed", { reviews: 10, sum: 45 }); // 3.796668
  await place("Viewed", { app: 100 }); // 4.615121
  await place("Tour", { youtube: 1_000_000 }); // 6.907756

  const { names: order } = await names(`district_id=${DHAKA}&sort=most_popular`);

  expect(order).toEqual(["Tour", "Viewed", "Reviewed", "Forty A", "Forty B", "Nothing"]);
});

test("c6 limit keeps the first pins in sort order; truncated says that more matched", async () => {
  await placesByViews();

  const two = await names(`district_id=${DHAKA}&sort=most_viewed&limit=2`);
  const exact = await names(`district_id=${DHAKA}&sort=most_viewed&limit=5`);
  const padded = await names(`district_id=${DHAKA}&sort=most_viewed&limit=007`);
  const without = await names(`district_id=${DHAKA}&sort=most_viewed`);

  expect(two.names).toEqual(["Bravo", "Charlie"]);
  expect(two.metadata).toMatchObject({ total_count: 2, truncated: true });
  // A limit equal to the number of matches, or above it, leaves nothing out.
  expect(exact.metadata).toMatchObject({ total_count: 5, truncated: false });
  expect(padded.metadata).toMatchObject({ total_count: 5, truncated: false });
  expect(without.metadata).toMatchObject({ total_count: 5, truncated: false });
});
