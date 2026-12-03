// The detail's rating and review_count come from approved guest reviews in ugc.place_reviews.
import { afterAll, beforeAll, expect, test } from "vitest";
import { FoodPinDetailSchema } from "../../../contract/schemas";
import { createTestApp, type TestApp } from "../support/app";
import { insertPlace, insertReview } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let t: TestApp;

beforeAll(async () => {
  db = connectFileDb();
  t = createTestApp({ databaseUrl: db.url });
});

afterAll(async () => {
  await t.close();
  await db.close();
});

const getDetail = async (id: string) => {
  const res = await t.app.request(`/api/v1/pins/food/${id}`);
  expect(res.status).toBe(200);
  return FoodPinDetailSchema.parse(await res.json());
};

test("c1 averages and counts only approved reviews", async () => {
  const placeId = await insertPlace(db.sql);
  await insertReview(db.sql, placeId, { rating: 4 });
  await insertReview(db.sql, placeId, { rating: 5 });
  await insertReview(db.sql, placeId, { rating: 1, status: "pending" });
  await insertReview(db.sql, placeId, { rating: 1, status: "rejected" });

  const detail = await getDetail(placeId);

  expect(detail).toMatchObject({ rating: 4.5, review_count: 2 });
});

test("c2 rounds the average to one decimal place", async () => {
  const placeId = await insertPlace(db.sql);
  for (const rating of [4, 4, 5]) await insertReview(db.sql, placeId, { rating });

  expect(await getDetail(placeId)).toMatchObject({ rating: 4.3, review_count: 3 });
});

test("c3 a place without approved reviews has a null rating and a null count", async () => {
  const placeId = await insertPlace(db.sql);
  await insertReview(db.sql, placeId, { rating: 5, status: "pending" });

  expect(await getDetail(placeId)).toMatchObject({ rating: null, review_count: null });
});
