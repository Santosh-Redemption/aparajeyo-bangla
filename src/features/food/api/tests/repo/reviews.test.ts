/// <reference types="bun" />
// ugc.place_reviews (migration 0018): guest reviews live outside the ODbL tables (R13), and the
// database itself refuses rows the API must never write.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createTestDb, type TestDb } from "../support/db";
import { insertPlace, insertReview, seedGeo } from "../support/fixtures";

setDefaultTimeout(180_000);
const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";
const NOT_NULL_VIOLATION = "23502";

let db: TestDb;
let placeId: string;
beforeAll(async () => {
  db = await createTestDb();
  await db.migrate();
  await seedGeo(db.sql);
  placeId = await insertPlace(db.sql);
});
afterAll(() => db?.drop());

test("a rating-only review gets its defaults: an ID, approved status and timestamps", async () => {
  const reviewId = await insertReview(db.sql, placeId, { comment: null });
  const [row] = await db.sql`SELECT status, user_id, created_at, updated_at FROM ugc.place_reviews WHERE id = ${reviewId}`;
  expect(row).toMatchObject({ status: "approved", user_id: null });
  // Rows written before migration 0020, and by hand, carry no moderation audit.
  const [audit] = await db.sql`SELECT moderation_source, moderation_confidence FROM ugc.place_reviews WHERE id = ${reviewId}`;
  expect(audit).toEqual({ moderation_source: null, moderation_confidence: null });
  expect(row!.created_at).toBeInstanceOf(Date);
});

test.each([
  ["a rating of 0", { rating: 0 }],
  ["a rating of 6", { rating: 6 }],
  ["an empty author name", { author_name: "" }],
  ["a 51-character author name", { author_name: "x".repeat(51) }],
  ["an empty comment", { comment: "" }],
  ["a 501-character comment", { comment: "x".repeat(501) }],
  ["an unknown status", { status: "spam" }],
  // Migration 0020: moderation audit
  ["an unknown moderation source", { moderation_source: "human" }],
  ["a moderation confidence above 1", { moderation_confidence: 1.5 }],
  ["a negative moderation confidence", { moderation_confidence: -0.1 }],
])("the database rejects %s", async (_what, overrides) => {
  await expect(insertReview(db.sql, placeId, overrides)).rejects.toMatchObject({ code: CHECK_VIOLATION });
});

test("a review always has an author name: the API supplies \"Anonymous\"", async () => {
  await expect(insertReview(db.sql, placeId, { author_name: null })).rejects.toMatchObject({ code: NOT_NULL_VIOLATION });
});

test("one reviewer has at most one review per place", async () => {
  await insertReview(db.sql, placeId, { reviewer_hash: "same-guest" });

  await expect(insertReview(db.sql, placeId, { reviewer_hash: "same-guest" }))
    .rejects.toMatchObject({ code: UNIQUE_VIOLATION });
});

test("deleting a place deletes its reviews", async () => {
  const doomed = await insertPlace(db.sql);
  await insertReview(db.sql, doomed);

  await db.sql`DELETE FROM places WHERE id = ${doomed}`;

  const [row] = await db.sql`SELECT count(*)::int AS n FROM ugc.place_reviews WHERE place_id = ${doomed}`;
  expect(row!.n).toBe(0);
});
