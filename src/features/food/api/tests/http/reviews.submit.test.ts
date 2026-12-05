// POST /api/v1/pins/food/:id/reviews: a guest rates a place (contract v0.3).
import { customJudge, type JudgeResult } from "thamen-bhai/ai";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  ApiErrorResponseSchema, FoodPinDetailSchema, FoodReviewsResponseSchema, SubmitFoodReviewResponseSchema,
} from "../../../contract/schemas";
import { createReviewModerator } from "../../moderation";
import { createTestApp, type TestApp } from "../support/app";
import { insertPlace, insertReview } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";
import { createFileValkey, type FileValkey } from "../support/valkey";

let db: FileDb;
let valkey: FileValkey;
let t: TestApp;

beforeAll(async () => {
  db = connectFileDb();
  // A real cache: the new average must show on a detail that was cached before the review.
  valkey = await createFileValkey(4);
  t = createTestApp({ databaseUrl: db.url, valkeyUrl: valkey.url });
});

afterAll(async () => {
  await t.close();
  await valkey.drop();
  await db.close();
});

let ipCounter = 0;
/** Each call comes from a fresh client IP unless one is given, so rate limits stay out of the way. */
const post = (placeId: string, body: unknown, ip = `198.51.100.${++ipCounter}`) =>
  t.app.request(`/api/v1/pins/food/${placeId}/reviews`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
    body: JSON.stringify(body),
  });

const getDetail = async (placeId: string) =>
  FoodPinDetailSchema.parse(await (await t.app.request(`/api/v1/pins/food/${placeId}`)).json());

const reviewCount = async (placeId: string) =>
  (await db.sql`SELECT count(*)::int AS n FROM ugc.place_reviews WHERE place_id = ${placeId}`)[0]!.n;

test("c1 a new review is saved, answered with the new aggregates, and shown on the detail at once", async () => {
  const placeId = await insertPlace(db.sql);
  await insertReview(db.sql, placeId, { rating: 3 });
  expect(await getDetail(placeId)).toMatchObject({ rating: 3, review_count: 1 }); // now cached

  const res = await post(placeId, {
    rating: 5,
    author_name: "  Nusrat ",
    comment: " Darun kacchi ",
    reviewer_token: "device-token-0123456789",
  });

  expect(res.status).toBe(201);
  const body = SubmitFoodReviewResponseSchema.parse(await res.json());
  expect(body.review).toMatchObject({ place_id: placeId, author_name: "Nusrat", rating: 5, comment: "Darun kacchi" });
  expect(body.review.created_at).toMatch(/\+06:00$/);
  expect(body).toMatchObject({ rating: 4, review_count: 2 });
  expect(await getDetail(placeId)).toMatchObject({ rating: 4, review_count: 2 });
});

test("c2 a blank name and comment make an anonymous, rating-only review", async () => {
  const placeId = await insertPlace(db.sql);

  const res = await post(placeId, { rating: 2, author_name: "   ", comment: "" });

  expect(res.status).toBe(201);
  const { review } = SubmitFoodReviewResponseSchema.parse(await res.json());
  expect(review).toMatchObject({ author_name: "Anonymous", comment: null, rating: 2 });
});

test("c4 a returning guest (same token, any IP) updates their review instead of adding one", async () => {
  const placeId = await insertPlace(db.sql);
  const token = "returning-guest-token-01";
  const first = SubmitFoodReviewResponseSchema.parse(await (await post(placeId, { rating: 2, reviewer_token: token })).json());

  const res = await post(placeId, { rating: 5, comment: "Much better now", reviewer_token: token });

  expect(res.status).toBe(200);
  const second = SubmitFoodReviewResponseSchema.parse(await res.json());
  expect(second.review).toMatchObject({ id: first.review.id, rating: 5, comment: "Much better now" });
  expect(second).toMatchObject({ rating: 5, review_count: 1 });
  expect(await reviewCount(placeId)).toBe(1);
});

test("c5 without a token, the same IP counts as the same guest", async () => {
  const placeId = await insertPlace(db.sql);
  await post(placeId, { rating: 1 }, "203.0.113.50");

  const res = await post(placeId, { rating: 3 }, "203.0.113.50");

  expect(res.status).toBe(200);
  expect(await reviewCount(placeId)).toBe(1);
});

const unknownPlace = "f00d7000-0000-4000-8000-00000000ffff";

test.each([
  ["rating 0", { rating: 0 }],
  ["rating 6", { rating: 6 }],
  ["a fractional rating", { rating: 4.5 }],
  ["a string rating", { rating: "5" }],
  ["no rating", { comment: "Nice" }],
  ["an unknown key", { rating: 4, status: "approved" }],
  ["a 51-character name", { rating: 4, author_name: "x".repeat(51) }],
  ["a 501-character comment", { rating: 4, comment: "x".repeat(501) }],
  ["a short token", { rating: 4, reviewer_token: "short" }],
  ["a token with spaces", { rating: 4, reviewer_token: "has spaces in the token" }],
  ["an array body", [4]],
])("c6 %s is 400 INVALID_REVIEW and writes nothing", async (_what, body) => {
  const placeId = await insertPlace(db.sql);

  const res = await post(placeId, body);

  expect(res.status).toBe(400);
  expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe("INVALID_REVIEW");
  expect(await reviewCount(placeId)).toBe(0);
});

test("c7 a body that is not JSON is 400 INVALID_REVIEW", async () => {
  const placeId = await insertPlace(db.sql);

  const res = await t.app.request(`/api/v1/pins/food/${placeId}/reviews`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "198.51.100.200" },
    body: "{rating: 5",
  });

  expect(res.status).toBe(400);
  expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe("INVALID_REVIEW");
});

test.each([
  ["the comment", { rating: 1, comment: "the owner is a khankir pola" }],
  ["the name", { rating: 5, author_name: "f.u.c.k" }],
  ["a link", { rating: 5, comment: "cheaper at www.other-place.com" }],
])("c8 abuse in %s is 400 REVIEW_INAPPROPRIATE_CONTENT and writes nothing", async (_where, body) => {
  const placeId = await insertPlace(db.sql);

  const res = await post(placeId, body);

  expect(res.status).toBe(400);
  expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe("REVIEW_INAPPROPRIATE_CONTENT");
  expect(await reviewCount(placeId)).toBe(0);
});

test("c9 a non-UUID place is 400 INVALID_ID", async () => {
  const res = await post("not-a-uuid", { rating: 4 });

  expect(res.status).toBe(400);
  expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe("INVALID_ID");
});

test.each([
  ["an unknown place", async () => unknownPlace],
  ["a hidden place", () => insertPlace(db.sql, { is_hidden: true })],
  ["an inactive place", () => insertPlace(db.sql, { is_active: false })],
])("c10 %s is 404 FOOD_PLACE_NOT_FOUND and writes nothing", async (_what, makePlace) => {
  const placeId = await makePlace();

  const res = await post(placeId, { rating: 4 });

  expect(res.status).toBe(404);
  expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe("FOOD_PLACE_NOT_FOUND");
  expect(await reviewCount(placeId)).toBe(0);
});

test("c3 the stored row keeps no raw IP or token", async () => {
  const placeId = await insertPlace(db.sql);

  await post(placeId, { rating: 4, reviewer_token: "device-token-abcdefghij" }, "203.0.113.77");

  const [row] = await db.sql`SELECT reviewer_hash, user_id FROM ugc.place_reviews WHERE place_id = ${placeId}`;
  expect(row!.reviewer_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(row!.user_id).toBeNull();
  expect(await reviewCount(placeId)).toBe(1);
});

test("c11 a review that passes moderation is approved, and its audit is stored", async () => {
  const placeId = await insertPlace(db.sql);

  const res = await post(placeId, { rating: 4, comment: "Darun kacchi" });

  expect(res.status).toBe(201);
  expect(SubmitFoodReviewResponseSchema.parse(await res.json()).status).toBe("approved");
  const [row] = await db.sql`
    SELECT status, moderation_source, moderation_judge, moderation_degraded
    FROM ugc.place_reviews WHERE place_id = ${placeId}`;
  expect(row).toEqual({ status: "approved", moderation_source: "rules", moderation_judge: null, moderation_degraded: null });
});

// Layer 2: the same route with a Judge (customJudge: no network). `answer` is what it says next.
describe("with a Judge", () => {
  let answer: JudgeResult;
  let judged: TestApp;

  beforeAll(() => {
    const judge = customJudge("fake:judge", () => answer);
    judged = createTestApp({
      databaseUrl: db.url,
      valkeyUrl: valkey.url,
      moderator: createReviewModerator({ judges: [judge], cache: false }),
    });
  });

  afterAll(() => judged?.close());

  const ALLOW: JudgeResult = { violation: false, confidence: 0.9, reason: "a complaint about the food" };
  const REVIEW: JudgeResult = { violation: true, confidence: 0.6, category: "insult", reason: "possibly crude" };
  const BLOCK: JudgeResult = { violation: true, confidence: 0.95, category: "insult", reason: "a crude insult" };

  const judgedPost = (placeId: string, body: unknown) =>
    judged.app.request(`/api/v1/pins/food/${placeId}/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": `198.51.100.${++ipCounter}` },
      body: JSON.stringify(body),
    });

  const listed = async (placeId: string) =>
    FoodReviewsResponseSchema.parse(await (await judged.app.request(`/api/v1/pins/food/${placeId}/reviews`)).json());

  test("c12 a review the Judge holds is saved as pending, with its audit, and stays out of the list", async () => {
    const placeId = await insertPlace(db.sql);
    answer = REVIEW;

    const res = await judgedPost(placeId, { rating: 1, comment: "khabar ta gu er moto" });

    expect(res.status).toBe(201);
    const body = SubmitFoodReviewResponseSchema.parse(await res.json());
    expect(body).toMatchObject({ status: "pending", rating: null, review_count: null });
    expect(JSON.stringify(body)).not.toContain("possibly crude"); // the Judge's reason stays server-side
    const [row] = await db.sql`
      SELECT status, moderation_source, moderation_category, moderation_confidence, moderation_reason,
             moderation_judge, moderation_degraded
      FROM ugc.place_reviews WHERE place_id = ${placeId}`;
    expect(row).toEqual({
      status: "pending", moderation_source: "ai", moderation_category: "insult", moderation_confidence: 0.6,
      moderation_reason: "possibly crude", moderation_judge: "fake:judge", moderation_degraded: null,
    });
    expect(await listed(placeId)).toMatchObject({ total_count: 0, reviews: [] });
  });

  test("c13 an edit is moderated again: an approved review edited into doubtful text leaves the list", async () => {
    const placeId = await insertPlace(db.sql);
    const token = "editing-guest-token-0001";
    answer = ALLOW;
    const first = await judgedPost(placeId, { rating: 5, comment: "Darun kacchi", reviewer_token: token });
    expect(SubmitFoodReviewResponseSchema.parse(await first.json()).status).toBe("approved");
    expect(await listed(placeId)).toMatchObject({ total_count: 1 }); // now cached

    answer = REVIEW;
    const res = await judgedPost(placeId, { rating: 1, comment: "khabar ta gu er moto", reviewer_token: token });

    expect(res.status).toBe(200);
    expect(SubmitFoodReviewResponseSchema.parse(await res.json())).toMatchObject({ status: "pending", review_count: null });
    expect(await listed(placeId)).toMatchObject({ total_count: 0, reviews: [] });
    expect(await reviewCount(placeId)).toBe(1);
  });

  test("c14 a review the Judge blocks is 400 REVIEW_INAPPROPRIATE_CONTENT and writes nothing", async () => {
    const placeId = await insertPlace(db.sql);
    answer = BLOCK;

    const res = await judgedPost(placeId, { rating: 1, comment: "khabar ta gu er moto" });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(ApiErrorResponseSchema.parse(body).error.code).toBe("REVIEW_INAPPROPRIATE_CONTENT");
    expect(JSON.stringify(body)).not.toContain("a crude insult");
    expect(await reviewCount(placeId)).toBe(0);
  });
});
