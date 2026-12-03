// GET /api/v1/pins/food/:id/reviews: the approved reviews of a place, newest first (contract v0.3).
import { afterAll, beforeAll, expect, test } from "vitest";
import { ApiErrorResponseSchema, FoodReviewsResponseSchema } from "../../../contract/schemas";
import { createTestApp, type TestApp } from "../support/app";
import { insertPlace, insertReview } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";
import { createFileValkey, type FileValkey } from "../support/valkey";

let db: FileDb;
let valkey: FileValkey;
let t: TestApp;
let placeId: string;
const ids: string[] = [];

beforeAll(async () => {
  db = connectFileDb();
  valkey = await createFileValkey(2);
  t = createTestApp({ databaseUrl: db.url, valkeyUrl: valkey.url });
  placeId = await insertPlace(db.sql);
  // Oldest first; 08:00Z is 14:00 in Dhaka.
  for (const [day, rating] of [[1, 3], [2, 5], [3, 4]] as const) {
    ids.push(await insertReview(db.sql, placeId, { rating, created_at: `2026-11-0${day}T08:00:00Z` }));
  }
  await insertReview(db.sql, placeId, { rating: 1, status: "pending", created_at: "2026-11-05T08:00:00Z" });
  await insertReview(db.sql, placeId, { rating: 1, status: "rejected", created_at: "2026-11-06T08:00:00Z" });
});

afterAll(async () => {
  await t.close();
  await valkey.drop();
  await db.close();
});

const list = (id: string, query = "") => t.app.request(`/api/v1/pins/food/${id}/reviews${query}`);

async function listOk(id: string, query = "") {
  const res = await list(id, query);
  expect(res.status).toBe(200);
  return FoodReviewsResponseSchema.parse(await res.json());
}

test("c1 lists only approved reviews, newest first, with the place's aggregates", async () => {
  const res = await list(placeId);
  const raw = await res.clone().json();
  const body = await listOk(placeId);

  expect(body).toMatchObject({ place_id: placeId, rating: 4, review_count: 3, total_count: 3 });
  expect(body.reviews.map((r) => r.id)).toEqual([...ids].reverse());
  expect(body.reviews[0]!.created_at).toBe("2026-11-03T14:00:00+06:00");
  // Reviewer identity and moderation state stay server-side.
  expect(Object.keys(raw.reviews[0]).sort()).toEqual(
    ["author_name", "comment", "created_at", "id", "place_id", "rating", "updated_at"],
  );
  expect(res.headers.get("Cache-Control")).toBe("public, max-age=30");
});

test("c2 limit and offset page through the list; total_count counts every page", async () => {
  const page = await listOk(placeId, "?limit=2&offset=1");

  expect(page.reviews.map((r) => r.id)).toEqual([ids[1], ids[0]]);
  expect(page.total_count).toBe(3);
});

test("c3 a place without approved reviews has an empty list and null aggregates", async () => {
  const quiet = await insertPlace(db.sql);

  expect(await listOk(quiet)).toEqual({ place_id: quiet, rating: null, review_count: null, total_count: 0, reviews: [] });
});

test("c4 a submitted review is listed at once", async () => {
  const fresh = await insertPlace(db.sql);
  expect((await listOk(fresh)).total_count).toBe(0); // now cached

  const posted = await t.app.request(`/api/v1/pins/food/${fresh}/reviews`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.40" },
    body: JSON.stringify({ rating: 5, comment: "Fresh" }),
  });
  expect(posted.status).toBe(201);

  expect(await listOk(fresh)).toMatchObject({ total_count: 1, rating: 5, review_count: 1 });
});

test.each([
  ["?limit=0"],
  ["?limit=51"],
  ["?limit=abc"],
  ["?offset=-1"],
  ["?offset=10001"],
])("c5 %s is 400 INVALID_QUERY", async (query) => {
  const res = await list(placeId, query);

  expect(res.status).toBe(400);
  expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe("INVALID_QUERY");
});

test("c6 a non-UUID place is 400 INVALID_ID", async () => {
  const res = await list("not-a-uuid");

  expect(res.status).toBe(400);
  expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe("INVALID_ID");
});

test.each([
  ["an unknown place", async () => "f00d7000-0000-4000-8000-00000000ffff"],
  ["a hidden place", () => insertPlace(db.sql, { is_hidden: true })],
  ["an inactive place", () => insertPlace(db.sql, { is_active: false })],
])("c7 %s is 404 FOOD_PLACE_NOT_FOUND", async (_what, makePlace) => {
  const res = await list(await makePlace());

  expect(res.status).toBe(404);
  expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe("FOOD_PLACE_NOT_FOUND");
});
