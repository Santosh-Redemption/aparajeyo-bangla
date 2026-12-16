/// <reference types="bun" />
// ugc.community_posts (migration 0026): the district community lives outside the ODbL tables (R13), and
// the database itself refuses rows the API must never write.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { COMMUNITY_POST_TYPES, COMMUNITY_REPORT_REASONS } from "../../../contract/enums";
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

const vote = (sql: postgres.Sql, target: { post_id: string } | { reply_id: string }, voter = `voter-${crypto.randomUUID()}`) =>
  sql`INSERT INTO ugc.community_votes ${sql({ ...target, voter_token_hash: voter })}`;
const voteCount = async (kind: "posts" | "replies", id: string) => {
  const [row] = await db.sql`SELECT vote_count FROM ${db.sql(`ugc.community_${kind}`)} WHERE id = ${id}`;
  return row!.vote_count;
};

test("a vote counts for its post or its reply only, and stops counting when it is removed", async () => {
  const post = await insertCommunityPost(db.sql, { created_at: CREATED, last_activity_at: CREATED });
  const reply = await insertCommunityReply(db.sql, post, { created_at: FIRST_REPLY });

  await vote(db.sql, { post_id: post }, "one");
  await vote(db.sql, { post_id: post }, "two");
  await vote(db.sql, { reply_id: reply }, "one");
  expect([await voteCount("posts", post), await voteCount("replies", reply)]).toEqual([2, 1]);

  await db.sql`DELETE FROM ugc.community_votes WHERE voter_token_hash = 'one' AND (post_id = ${post} OR reply_id = ${reply})`;
  expect([await voteCount("posts", post), await voteCount("replies", reply)]).toEqual([1, 0]);
  expect(await activityOf(post)).toEqual([1, FIRST_REPLY]);
});

test("a vote has exactly one target, and a voter one vote for each", async () => {
  const post = await insertCommunityPost(db.sql);
  const reply = await insertCommunityReply(db.sql, post);
  await vote(db.sql, { post_id: post }, "once");
  await vote(db.sql, { reply_id: reply }, "once");

  await expect(vote(db.sql, { post_id: post }, "once")).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  await expect(vote(db.sql, { reply_id: reply }, "once")).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  await expect(vote(db.sql, { post_id: post, reply_id: reply }, "both")).rejects.toMatchObject({ code: CHECK_VIOLATION });
  await expect(db.sql`INSERT INTO ugc.community_votes (voter_token_hash) VALUES ('none')`).rejects.toMatchObject({ code: CHECK_VIOLATION });
});

test("deleting a post takes the votes for it and for its replies", async () => {
  const post = await insertCommunityPost(db.sql);
  const reply = await insertCommunityReply(db.sql, post);
  await vote(db.sql, { post_id: post });
  await vote(db.sql, { reply_id: reply });

  await db.sql`DELETE FROM ugc.community_posts WHERE id = ${post}`;

  expect(await db.sql`SELECT 1 FROM ugc.community_votes WHERE post_id = ${post} OR reply_id = ${reply}`).toHaveLength(0);
});

test("votes written at the same time are all counted, and do not deadlock", async () => {
  const post = await insertCommunityPost(db.sql);
  const reply = await insertCommunityReply(db.sql, post);
  const pool = postgres(db.url, { max: 8, onnotice: () => {} });
  try {
    for (const target of [{ post_id: post }, { reply_id: reply }]) {
      const voters = Array.from({ length: 48 }, () => `voter-${crypto.randomUUID()}`);
      await Promise.all(voters.map((voter) => pool.begin((tx) => vote(tx as unknown as postgres.Sql, target, voter))));
      await Promise.all([
        ...voters.slice(0, 24).map((voter) => pool`DELETE FROM ugc.community_votes WHERE voter_token_hash = ${voter}`),
        ...Array.from({ length: 24 }, () => vote(pool, target)),
      ]);
    }
  } finally {
    await pool.end();
  }

  expect([await voteCount("posts", post), await voteCount("replies", reply)]).toEqual([48, 48]);
});

const report = (sql: postgres.Sql, target: { post_id: string } | { reply_id: string }, overrides: Record<string, string | null> = {}) =>
  sql`INSERT INTO ugc.community_reports ${sql({
    ...target, reporter_token_hash: `reporter-${crypto.randomUUID()}`, reporter_ip_hash: `ip-${crypto.randomUUID()}`, reason: "spam", ...overrides,
  })}`;
const statusOf = async (kind: "posts" | "replies", id: string) => {
  const [row] = await db.sql`SELECT moderation_status FROM ${db.sql(`ugc.community_${kind}`)} WHERE id = ${id}`;
  return row!.moderation_status;
};

test("a report has exactly one target, a known reason, and a reporter one report for each item", async () => {
  const post = await insertCommunityPost(db.sql);
  const reply = await insertCommunityReply(db.sql, post);
  const once = { reporter_token_hash: "once" };
  await report(db.sql, { post_id: post }, once);
  await report(db.sql, { reply_id: reply }, once);

  await expect(report(db.sql, { post_id: post }, once)).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  await expect(report(db.sql, { reply_id: reply }, once)).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  await expect(report(db.sql, { post_id: post }, { reply_id: reply })).rejects.toMatchObject({ code: CHECK_VIOLATION });
  await expect(db.sql`INSERT INTO ugc.community_reports (reporter_token_hash, reason) VALUES ('none', 'spam')`)
    .rejects.toMatchObject({ code: CHECK_VIOLATION });
  await expect(report(db.sql, { post_id: post }, { reason: "boring" })).rejects.toMatchObject({ code: CHECK_VIOLATION });

  const [row] = await db.sql`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'community_reports_reason_chk'`;
  const allowed = [...String(row!.def).matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);
  expect(allowed.sort()).toEqual([...COMMUNITY_REPORT_REASONS].sort());

  await db.sql`DELETE FROM ugc.community_posts WHERE id = ${post}`;
  expect(await db.sql`SELECT 1 FROM ugc.community_reports WHERE post_id = ${post} OR reply_id = ${reply}`).toHaveLength(0);
});

test("two reports that overlap are both counted: the one that commits last hides the item", async () => {
  const post = await insertCommunityPost(db.sql);
  const reply = await insertCommunityReply(db.sql, post);
  const pool = postgres(db.url, { max: 2, onnotice: () => {} });
  try {
    for (const [kind, id, target] of [["posts", post, { post_id: post }], ["replies", reply, { reply_id: reply }]] as const) {
      await report(db.sql, target);
      const inserted = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const second = pool.begin(async (tx) => {
        await report(tx as unknown as postgres.Sql, target);
        inserted.resolve();
        await release.promise;
      });
      await inserted.promise;
      const third = report(pool, target).execute(); // it cannot see the second report yet
      await Bun.sleep(300);
      release.resolve();
      await Promise.all([second, third]);

      expect([kind, await statusOf(kind, id)]).toEqual([kind, "pending"]);
    }
  } finally {
    await pool.end();
  }
});

test("reports never hide the shell of a deleted post, whose thread others still read", async () => {
  const post = await insertCommunityPost(db.sql, { deleted_at: CREATED, title: null });

  for (let i = 0; i < 3; i++) await report(db.sql, { post_id: post });

  expect(await statusOf("posts", post)).toBe("approved");
});
