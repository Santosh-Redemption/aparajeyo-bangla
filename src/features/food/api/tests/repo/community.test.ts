/// <reference types="bun" />
// ugc.community_posts (migration 0026): the district community lives outside the ODbL tables (R13), and
// the database itself refuses rows the API must never write.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { COMMUNITY_POST_TYPES } from "../../../contract/enums";
import postgres from "postgres";
import { createTestDb, type TestDb } from "../support/db";
import { insertCommunityPost, insertCommunityReply, insertPlace, seedGeo } from "../support/fixtures";

setDefaultTimeout(180_000);
const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";
const NOT_NULL_VIOLATION = "23502";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
  await db.migrate();
  await seedGeo(db.sql);
});
afterAll(() => db?.drop());

test("a new post starts without votes, replies, an edit or an end, and its activity is its creation", async () => {
  const id = await insertCommunityPost(db.sql);

  const [row] = await db.sql`SELECT *, last_activity_at = created_at AS fresh FROM ugc.community_posts WHERE id = ${id}`;
  expect(row).toMatchObject({
    vote_count: 0, reply_count: 0, report_immune: false, fresh: true, body: null, author_name: null, user_id: null,
    place_id: null, resolved_at: null, edited_at: null, deleted_at: null, purged_at: null, reports_counted_from: null,
  });
});

test.each([
  ["a malformed district", { district_id: "Dhaka" }],
  ["an unknown type", { type: "review" }],
  ["a 4-character title", { title: "Kacc" }],
  ["a 101-character title", { title: "x".repeat(101) }],
  ["an empty body", { body: "" }],
  ["a 1001-character body", { body: "x".repeat(1001) }],
  ["a 1-character name", { author_name: "x" }],
  ["a 51-character name", { author_name: "x".repeat(51) }],
  ["an unknown moderation status", { moderation_status: "spam" }],
  ["an unknown moderation source", { moderation_source: "human" }],
  ["a moderation confidence above 1", { moderation_confidence: 1.5 }],
  ["a resolved discussion", { type: "discussion", resolved_at: "2026-12-16T05:00:00Z" }],
  ["a published post without a title", { title: null }],
  ["a pending post without a title", { title: null, moderation_status: "pending" }],
  ["a negative vote count", { vote_count: -1 }],
])("the database rejects %s", async (_what, overrides) => {
  await expect(insertCommunityPost(db.sql, overrides)).rejects.toMatchObject({ code: CHECK_VIOLATION });
});

test("a writer must choose the moderation status: no post is public by default", async () => {
  const insert = db.sql`INSERT INTO ugc.community_posts (client_id, district_id, type, title, author_token_hash)
    VALUES (gen_random_uuid(), 'BD3026', 'question', 'Where is the best kacchi?', 'someone')`;

  await expect(insert).rejects.toMatchObject({ code: NOT_NULL_VIOLATION });
});

test.each([
  ["rejected", { moderation_status: "rejected" }],
  ["deleted", { deleted_at: "2026-12-16T05:00:00Z" }],
  ["purged", { purged_at: "2026-12-16T05:00:00Z" }],
])("a %s post can lose its title", async (_what, overrides) => {
  expect(await insertCommunityPost(db.sql, { title: null, ...overrides })).toBeString();
});

test("the type CHECK allows exactly COMMUNITY_POST_TYPES", async () => {
  const [row] = await db.sql`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
    WHERE conname = 'community_posts_type_chk'`;
  const allowed = [...String(row!.def).matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);

  expect(allowed.sort()).toEqual([...COMMUNITY_POST_TYPES].sort());
});

test("one author stores a client_id once; another author may use the same one", async () => {
  const client_id = crypto.randomUUID();
  await insertCommunityPost(db.sql, { client_id, author_token_hash: "first" });

  await expect(insertCommunityPost(db.sql, { client_id, author_token_hash: "first" }))
    .rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  expect(await insertCommunityPost(db.sql, { client_id, author_token_hash: "second" })).toBeString();
});

test("a post outlives the place it names", async () => {
  const place = await insertPlace(db.sql);
  const id = await insertCommunityPost(db.sql, { place_id: place });

  await db.sql`DELETE FROM places WHERE id = ${place}`;

  const [row] = await db.sql`SELECT place_id, title FROM ugc.community_posts WHERE id = ${id}`;
  expect(row).toEqual({ place_id: null, title: "Where is the best kacchi?" });
});

test("the API's role can read posts", async () => {
  const id = await insertCommunityPost(db.sql);

  const rows = await db.sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE food_api");
    return tx`SELECT id FROM ugc.community_posts WHERE id = ${id}`;
  });
  expect(rows).toHaveLength(1);
});

const CREATED = "2026-12-15T08:00:00.000Z";
const FIRST_REPLY = "2026-12-15T09:00:00.000Z";
const SECOND_REPLY = "2026-12-15T10:00:00.000Z";

const activityOf = async (post: string) => {
  const [row] = await db.sql`SELECT reply_count, last_activity_at FROM ugc.community_posts WHERE id = ${post}`;
  return [row!.reply_count, row!.last_activity_at.toISOString()];
};

test("only published replies count and move the post's activity", async () => {
  const post = await insertCommunityPost(db.sql, { created_at: CREATED, last_activity_at: CREATED });

  await insertCommunityReply(db.sql, post, { created_at: FIRST_REPLY });
  expect(await activityOf(post)).toEqual([1, FIRST_REPLY]);

  await insertCommunityReply(db.sql, post, { created_at: SECOND_REPLY, moderation_status: "pending" });
  await insertCommunityReply(db.sql, post, { created_at: SECOND_REPLY, moderation_status: "rejected", body: null });
  await insertCommunityReply(db.sql, post, { created_at: SECOND_REPLY, deleted_at: SECOND_REPLY, body: null });
  await insertCommunityReply(db.sql, post, { created_at: SECOND_REPLY, purged_at: SECOND_REPLY, body: null });
  expect(await activityOf(post)).toEqual([1, FIRST_REPLY]);
});

test.each([
  ["hidden", "moderation_status = 'pending'", "moderation_status = 'approved'"],
  ["deleted", "deleted_at = now()", "deleted_at = NULL"],
  ["purged", "purged_at = now()", "purged_at = NULL"],
])("a reply that is %s stops counting, and counts again when that is undone", async (_what, change, undo) => {
  const post = await insertCommunityPost(db.sql, { created_at: CREATED, last_activity_at: CREATED });
  await insertCommunityReply(db.sql, post, { created_at: FIRST_REPLY });
  const reply = await insertCommunityReply(db.sql, post, { created_at: SECOND_REPLY });

  await db.sql`UPDATE ugc.community_replies SET ${db.sql.unsafe(change)} WHERE id = ${reply}`;
  expect(await activityOf(post)).toEqual([1, FIRST_REPLY]);

  await db.sql`UPDATE ugc.community_replies SET ${db.sql.unsafe(undo)} WHERE id = ${reply}`;
  expect(await activityOf(post)).toEqual([2, SECOND_REPLY]);
});

test("without replies, the post's activity is its creation again; deleting the post takes its replies", async () => {
  const post = await insertCommunityPost(db.sql, { created_at: CREATED, last_activity_at: CREATED });
  const reply = await insertCommunityReply(db.sql, post, { created_at: FIRST_REPLY });

  await db.sql`DELETE FROM ugc.community_replies WHERE id = ${reply}`;
  expect(await activityOf(post)).toEqual([0, CREATED]);

  await insertCommunityReply(db.sql, post);
  await db.sql`DELETE FROM ugc.community_posts WHERE id = ${post}`;
  expect(await db.sql`SELECT 1 FROM ugc.community_replies WHERE post_id = ${post}`).toHaveLength(0);
});

test("replies written at the same time are all counted, and do not deadlock", async () => {
  const post = await insertCommunityPost(db.sql);
  const pool = postgres(db.url, { max: 8, onnotice: () => {} });
  try {
    // Every transaction holds its foreign-key lock on the post before any of them commits.
    await Promise.all(Array.from({ length: 24 }, () => pool.begin((tx) =>
      insertCommunityReply(tx as unknown as postgres.Sql, post))));
  } finally {
    await pool.end();
  }

  expect((await activityOf(post))[0]).toBe(24);
});

test("nobody but the owner can run the community's functions", async () => {
  const rows = await db.sql`
    SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'ugc' AND p.proname LIKE '%community%' AND has_function_privilege('food_api', p.oid, 'EXECUTE')`;

  expect([...rows]).toEqual([]);
});

test("the API's role can read replies", async () => {
  const rows = await db.sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE food_api");
    return tx`SELECT id FROM ugc.community_replies LIMIT 1`;
  });
  expect(rows).toHaveLength(1);
});
