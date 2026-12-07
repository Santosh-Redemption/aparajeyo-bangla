/// <reference types="bun" />
// ugc.place_reviews (migration 0018): guest reviews live outside the ODbL tables (R13), and the
// database itself refuses rows the API must never write.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import postgres from "postgres";
import { createTestDb, type TestDb } from "../support/db";
import { insertPlace, insertPlaceStats, insertReview, seedGeo } from "../support/fixtures";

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

// Migration 0021: ugc.place_stats keeps the approved-review aggregates in step with every write.
const stats = async (place: string) => {
  const [row] = await db.sql`SELECT review_count, review_sum FROM ugc.place_stats WHERE place_id = ${place}`;
  return row ? { review_count: row.review_count, review_sum: row.review_sum } : null;
};

test("approved reviews keep ugc.place_stats in step with every review write", async () => {
  const place = await insertPlace(db.sql);
  expect(await stats(place)).toBeNull();

  const four = await insertReview(db.sql, place, { rating: 4 });
  await insertReview(db.sql, place, { rating: 5 });
  const pending = await insertReview(db.sql, place, { rating: 1, status: "pending" });
  await insertReview(db.sql, place, { rating: 2, status: "rejected" });
  // Only approved reviews count.
  expect(await stats(place)).toEqual({ review_count: 2, review_sum: 9 });

  await db.sql`UPDATE ugc.place_reviews SET status = 'approved' WHERE id = ${pending}`;
  expect(await stats(place)).toEqual({ review_count: 3, review_sum: 10 });

  await db.sql`UPDATE ugc.place_reviews SET rating = 2 WHERE id = ${four}`;
  expect(await stats(place)).toEqual({ review_count: 3, review_sum: 8 });

  await db.sql`UPDATE ugc.place_reviews SET status = 'rejected' WHERE id = ${four}`;
  expect(await stats(place)).toEqual({ review_count: 2, review_sum: 6 });

  await db.sql`DELETE FROM ugc.place_reviews WHERE id = ${pending}`;
  expect(await stats(place)).toEqual({ review_count: 1, review_sum: 5 });

  await db.sql`DELETE FROM places WHERE id = ${place}`;
  expect(await stats(place)).toBeNull();
});

test("two reviews of one place written at the same time are both counted", async () => {
  const place = await insertPlace(db.sql);
  await insertReview(db.sql, place, { rating: 3 });
  const [a, b] = [1, 2].map(() => postgres(db.url, { max: 1, onnotice: () => {} }));
  try {
    const [{ pid }] = await b`SELECT pg_backend_pid() AS pid`;
    let wrote!: () => void;
    let commit!: () => void;
    const aWrote = new Promise<void>((resolve) => (wrote = resolve));
    const aMayCommit = new Promise<void>((resolve) => (commit = resolve));
    const review = (tx: postgres.TransactionSql, rating: number) => tx`
      INSERT INTO ugc.place_reviews (place_id, reviewer_hash, author_name, rating)
      VALUES (${place}, ${`test-${crypto.randomUUID()}`}, 'Test Guest', ${rating})`;
    const first = a.begin(async (tx) => {
      await review(tx, 5);
      wrote();
      await aMayCommit;
    });
    await aWrote;

    // The second writer counts while the first has not committed. It either finishes or waits on a lock.
    const second = b.begin((tx) => review(tx, 4));
    let done = false;
    void second.then(() => (done = true), () => (done = true));
    for (let waiting = false; !done && !waiting; await Bun.sleep(10)) {
      const [row] = await db.sql`SELECT wait_event_type FROM pg_stat_activity WHERE pid = ${pid}`;
      waiting = row?.wait_event_type === "Lock";
    }
    commit();
    await Promise.all([first, second]);

    expect(await stats(place)).toEqual({ review_count: 3, review_sum: 12 });
  } finally {
    await Promise.all([a.end(), b.end()]);
  }
});

// Contract §9: popularity_score = ln(1+a) + 0.5*ln(1+y) + 2*ln(1+n)*(B-1)/4, with B = (s+17.5)/(n+5).
test.each([
  // a (app views), y (YouTube views), n (reviews), s (rating sum), popularity, rating_score, rating
  [0, 0, 0, 0, "0.000000", null, null],
  [40, 0, 0, 0, "3.713572", null, null],
  [100, 0, 0, 0, "4.615121", null, null],
  [0, 1_000_000, 0, 0, "6.907756", null, null],
  [0, 0, 1, 5, "0.953077", "3.750000", "5.0"],
  [0, 0, 3, 15, "2.122763", "4.062500", "5.0"],
  [10, 0, 2, 10, "4.006578", "3.928571", "5.0"],
  [0, 0, 10, 45, "3.796668", "4.166667", "4.5"],
  [0, 0, 20, 96, "5.388805", "4.540000", "4.8"],
])("place_stats scores a=%d y=%d n=%d s=%d as popularity %s", async (a, y, n, s, popularity, ratingScore, rating) => {
  const place = await insertPlace(db.sql);
  await insertPlaceStats(db.sql, place, { app_view_count: a, youtube_view_count: y, review_count: n, review_sum: s });

  const [row] = await db.sql`SELECT popularity_score::text AS popularity, rating_score::text AS rating_score,
    rating::text AS rating FROM ugc.place_stats WHERE place_id = ${place}`;

  expect(row).toEqual({ popularity, rating_score: ratingScore, rating });
});

test("migration 0021 counts the approved reviews that were written before it", async () => {
  const before = await createTestDb();
  try {
    await before.migrate("0020");
    await seedGeo(before.sql);
    const reviewed = await insertPlace(before.sql);
    const unreviewed = await insertPlace(before.sql);
    await insertReview(before.sql, reviewed, { rating: 5 });
    await insertReview(before.sql, reviewed, { rating: 3 });
    await insertReview(before.sql, reviewed, { rating: 1, status: "pending" });

    await before.migrate();

    const rows = await before.sql`SELECT place_id, review_count, review_sum FROM ugc.place_stats`;
    expect([...rows]).toEqual([{ place_id: reviewed, review_count: 2, review_sum: 8 }]);
    expect(rows.some((r) => r.place_id === unreviewed)).toBe(false);
  } finally {
    await before.drop();
  }
});

test("deleting a place deletes its reviews", async () => {
  const doomed = await insertPlace(db.sql);
  await insertReview(db.sql, doomed);

  await db.sql`DELETE FROM places WHERE id = ${doomed}`;

  const [row] = await db.sql`SELECT count(*)::int AS n FROM ugc.place_reviews WHERE place_id = ${doomed}`;
  expect(row!.n).toBe(0);
});
