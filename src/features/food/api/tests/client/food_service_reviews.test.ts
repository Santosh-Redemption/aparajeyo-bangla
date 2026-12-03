// Seam S9: the review methods of the public client, wired to the real application.
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { FoodReviewsResponseSchema } from "../../../contract/schemas";
import { createFoodService, FoodApiError } from "../../../foodService";
import { createTestApp, type TestApp } from "../support/app";
import { insertPlace, insertReview } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

const BASE_URL = "http://food.example.test";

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

/** The real application, as one client IP behind the trusted proxy. */
const fromIp = (ip: string) => (request: Request) => {
  request.headers.set("X-Forwarded-For", ip);
  return t.app.fetch(request);
};

test("getFoodPinReviews returns the contract list the API serves, with paging", async () => {
  const placeId = await insertPlace(db.sql);
  for (const rating of [3, 4, 5]) await insertReview(db.sql, placeId, { rating });
  const service = createFoodService({ baseUrl: BASE_URL, fetch: t.app.fetch });

  const page = await service.getFoodPinReviews(placeId, { limit: 2, offset: 1 });

  const res = await t.app.request(`/api/v1/pins/food/${placeId}/reviews?limit=2&offset=1`);
  expect(page).toEqual(FoodReviewsResponseSchema.parse(await res.json()));
  expect(page).toMatchObject({ total_count: 3, rating: 4, review_count: 3 });
  expect(page.reviews).toHaveLength(2);
});

test("submitFoodPinReview creates, then updates, the guest's review, and says which", async () => {
  const placeId = await insertPlace(db.sql);
  const service = createFoodService({ baseUrl: BASE_URL, fetch: fromIp("203.0.113.60") });
  const reviewer_token = "client-test-token-000001";

  const created = await service.submitFoodPinReview(placeId, { rating: 4, comment: "Good", reviewer_token });
  const updated = await service.submitFoodPinReview(placeId, { rating: 2, reviewer_token });

  expect(created).toMatchObject({ created: true, rating: 4, review_count: 1, review: { comment: "Good" } });
  expect(updated).toMatchObject({ created: false, rating: 2, review_count: 1, review: { id: created.review.id } });
});

test("after a submission, the next list read shows it (the POST is not cached under the list URL)", async () => {
  const placeId = await insertPlace(db.sql);
  const service = createFoodService({ baseUrl: BASE_URL, fetch: fromIp("203.0.113.61") });
  expect((await service.getFoodPinReviews(placeId)).total_count).toBe(0);

  await service.submitFoodPinReview(placeId, { rating: 5 });
  await service.submitFoodPinReview(placeId, { rating: 3 }); // a 200 update, same IP

  expect(await service.getFoodPinReviews(placeId)).toMatchObject({ total_count: 1, rating: 3 });
});

test.each([
  ["INVALID_REVIEW", 400, { rating: 4, comment: "x".repeat(501) }],
  ["REVIEW_INAPPROPRIATE_CONTENT", 400, { rating: 1, comment: "khanki" }],
] as const)("a rejected review rejects with FoodApiError %s", async (code, status, input) => {
  const placeId = await insertPlace(db.sql);
  const service = createFoodService({ baseUrl: BASE_URL, fetch: fromIp("203.0.113.62") });

  await expect(service.submitFoodPinReview(placeId, input)).rejects.toMatchObject({ name: "FoodApiError", code, status });
});

test("RATE_LIMITED carries the Retry-After seconds", async () => {
  const placeIds = await Promise.all(Array.from({ length: 11 }, () => insertPlace(db.sql)));
  const service = createFoodService({ baseUrl: BASE_URL, fetch: fromIp("203.0.113.63") });
  for (const placeId of placeIds.slice(0, 10)) await service.submitFoodPinReview(placeId, { rating: 4 });

  const error = await service.submitFoodPinReview(placeIds[10]!, { rating: 4 }).catch((e: unknown) => e);

  expect(error).toBeInstanceOf(FoodApiError);
  expect(error).toMatchObject({ code: "RATE_LIMITED", status: 429 });
  expect((error as FoodApiError).retryAfterSeconds).toBeGreaterThan(0);
});

test("a submission that gets a 5xx is not sent again", async () => {
  const send = vi.fn(async () => Response.json({ error: { code: "INTERNAL_ERROR", message: "x" } }, { status: 500 }));
  const service = createFoodService({ baseUrl: BASE_URL, fetch: send });

  await expect(service.submitFoodPinReview(await insertPlace(db.sql), { rating: 4 }))
    .rejects.toMatchObject({ code: "INTERNAL_ERROR", status: 500 });
  expect(send).toHaveBeenCalledTimes(1);
});
