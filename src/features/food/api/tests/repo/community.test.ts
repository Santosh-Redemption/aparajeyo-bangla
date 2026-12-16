/// <reference types="bun" />
// ugc.community_posts (migration 0026): the district community lives outside the ODbL tables (R13), and
// the database itself refuses rows the API must never write.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { COMMUNITY_POST_TYPES } from "../../../contract/enums";
import { createTestDb, type TestDb } from "../support/db";
import { insertCommunityPost, insertPlace, seedGeo } from "../support/fixtures";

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
