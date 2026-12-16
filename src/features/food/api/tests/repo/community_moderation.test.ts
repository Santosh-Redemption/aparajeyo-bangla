/// <reference types="bun" />
// The moderator's tools of migration 0026 (ADR-F13): the queue and the functions that run in Supabase Studio.
import { afterAll, beforeAll, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { createCommunityRepository } from "../../community_repository";
import { createTestDb, type TestDb } from "../support/db";
import { insertCommunityPost, insertCommunityReply, insertPlace, seedGeo } from "../support/fixtures";

setDefaultTimeout(180_000);

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
  await db.migrate();
  await seedGeo(db.sql);
});
beforeEach(async () => {
  await db.sql`TRUNCATE ugc.community_posts, ugc.community_bans CASCADE`;
});
afterAll(() => db?.drop());

type Kind = "post" | "reply";
type Overrides = Record<string, string | number | boolean | null>;
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
const idleFor = (days: number) => ({ created_at: daysAgo(days), last_activity_at: daysAgo(days) });

let people = 0;
/** One report by someone new, on a network of their own. */
const report = (kind: Kind, id: string, overrides: Overrides = {}) => {
  const row = {
    [`${kind}_id`]: id, reporter_token_hash: `reporter-${++people}`, reporter_ip_hash: `network-${people}`, reason: "spam", ...overrides,
  };
  return db.sql`INSERT INTO ugc.community_reports ${db.sql(row)}`;
};
const queue = () => db.sql`SELECT * FROM ugc.community_queue`;

test("c1 the queue lists pending posts and replies, the most reported first and then the oldest", async () => {
  const judged = {
    title: "Cheap meal box", body: "Pay first.", author_name: "Rahim", moderation_status: "pending", moderation_category: "spam",
    moderation_reason: "asks for money", created_at: daysAgo(1),
  };
  const newer = await insertCommunityPost(db.sql, judged);
  const older = await insertCommunityPost(db.sql, { moderation_status: "pending", created_at: daysAgo(2) });
  const thread = await insertCommunityPost(db.sql, { type: "request", title: "Looking for a baker", district_id: "BD6091" });
  const reported = await insertCommunityReply(db.sql, thread, { body: "Call me." });
  await report("reply", reported, { reason: "spam" });
  await report("reply", reported, { reason: "scam" });
  await report("reply", reported, { reason: "scam" });

  const rows = await queue();

  expect(rows.map((row) => row.id)).toEqual([reported, older, newer]);
  expect(rows[0]).toEqual({
    kind: "reply", id: reported, post_id: thread, district_id: "BD6091", type: "request", title: "Looking for a baker", body: "Call me.",
    author_name: null, moderation_category: null, moderation_reason: null, reporters: 3, report_reasons: ["scam", "spam"],
    created_at: expect.any(Date),
  });
  expect(rows[2]).toMatchObject({
    kind: "post", post_id: newer, district_id: "BD3026", type: "question", title: "Cheap meal box", body: "Pay first.",
    author_name: "Rahim", moderation_category: "spam", moderation_reason: "asks for money", reporters: 0, report_reasons: [],
  });
});

test("c1 the queue leaves out what is published, removed, deleted, purged or expired, and the replies of a post that went the same way", async () => {
  const pending = { moderation_status: "pending" };
  const post = (overrides: Overrides) => insertCommunityPost(db.sql, overrides);
  /** A pending reply in a post that is changed afterwards. */
  const replyIn = async (change: Overrides, overrides: Overrides = {}) => {
    const thread = await post({ type: "request" });
    const id = await insertCommunityReply(db.sql, thread, { ...pending, ...overrides });
    await db.sql`UPDATE ugc.community_posts SET ${db.sql({ title: "Looking for a baker", ...change })} WHERE id = ${thread}`;
    return id;
  };
  await post({});
  await post({ moderation_status: "rejected" });
  await post({ ...pending, deleted_at: daysAgo(1) });
  await post({ ...pending, purged_at: daysAgo(1) });
  await post({ ...pending, type: "request", ...idleFor(61) });
  await replyIn({}, { deleted_at: daysAgo(1) });
  await replyIn({}, { purged_at: daysAgo(1) });
  await replyIn({}, { has_contact_details: true, created_at: daysAgo(61) });
  await replyIn({ moderation_status: "rejected" });
  await replyIn({ purged_at: daysAgo(1) });
  await replyIn(idleFor(61));

  const waiting = [
    await post({ ...pending, type: "request", ...idleFor(59) }),
    await post({ ...pending, ...idleFor(61) }),
    await replyIn({}, { created_at: daysAgo(61) }),
    await replyIn({}, { has_contact_details: true, created_at: daysAgo(59) }),
    // Others still read the thread of a deleted post, and an approval can bring back that of a pending one.
    await replyIn({ deleted_at: daysAgo(1) }),
    await replyIn(pending, { created_at: daysAgo(2) }),
  ];

  const listed = (await queue()).map((row) => row.id);
  expect(listed).toHaveLength(waiting.length + 1); // and the pending post of the last one
  expect(listed).toEqual(expect.arrayContaining(waiting));
});

test("c1 the queue counts only the reports since the last approval", async () => {
  const id = await insertCommunityPost(db.sql, { moderation_status: "pending", reports_counted_from: daysAgo(2) });
  await report("post", id, { created_at: daysAgo(3), reason: "spam" });
  await report("post", id, { created_at: daysAgo(1), reason: "abuse" });

  expect(await queue()).toMatchObject([{ id, reporters: 1, report_reasons: ["abuse"] }]);
});

/** Exactly as the runbook calls it. */
const moderate = async (kind: string | null, id: string, decision: string | null, moderator: string | null = "Abdullah") => {
  const [row] = await db.sql`SELECT ugc.moderate_community(${kind}, ${id}, ${decision}, ${moderator}) AS result`;
  return row!.result as string;
};
const KINDS = ["post", "reply"] as const;
const tableOf = (kind: Kind) => db.sql(kind === "post" ? "ugc.community_posts" : "ugc.community_replies");
const stored = async (kind: Kind, id: string) => (await db.sql`SELECT * FROM ${tableOf(kind)} WHERE id = ${id}`)[0]!;
const insert = async (kind: Kind, overrides: Overrides = {}) =>
  kind === "post" ? insertCommunityPost(db.sql, overrides) : insertCommunityReply(db.sql, await insertCommunityPost(db.sql), overrides);

test.each(KINDS)("c2 approving a %s publishes it, records who decided, and no report hides it again", async (kind) => {
  const id = await insert(kind);
  for (let i = 0; i < 3; i++) await report(kind, id);
  expect(await queue()).toMatchObject([{ id, reporters: 3 }]);

  const result = await moderate(kind, id, "approve");

  expect(result).toBe(`${kind} ${id}: approved by Abdullah`);
  const row = await stored(kind, id);
  expect(row).toMatchObject({ moderation_status: "approved", report_immune: true, moderated_by: "Abdullah" });
  expect(Date.now() - row.moderated_at.getTime()).toBeLessThan(60_000);
  expect(row.reports_counted_from).toEqual(row.moderated_at);
  for (let i = 0; i < 4; i++) await report(kind, id);
  expect((await stored(kind, id)).moderation_status).toBe("approved");
  expect(await queue()).toHaveLength(0);
});

test.each(KINDS)("c3 rejecting a %s erases at once what its author wrote and what the judge said about it, and keeps the row", async (kind) => {
  const id = await insert(kind, {
    moderation_status: "pending", body: "Call 01700000000", author_name: "Rahim", place_id: await insertPlace(db.sql),
    moderation_category: "spam", moderation_reason: "mentions 01700000000", author_token_hash: "the author",
    ...(kind === "reply" ? { has_contact_details: true } : { type: "request" }),
  });

  expect(await moderate(kind, id, "reject")).toBe(`${kind} ${id}: rejected by Abdullah`);

  const row = await stored(kind, id);
  expect(row).toMatchObject({
    moderation_status: "rejected", body: null, author_name: null, place_id: null, moderation_reason: null, moderation_category: "spam",
    moderated_by: "Abdullah", author_token_hash: "the author", deleted_at: null, purged_at: null,
    ...(kind === "reply" ? { has_contact_details: false } : { title: null }),
  });
  expect(Date.now() - row.moderated_at.getTime()).toBeLessThan(60_000);
  expect(JSON.stringify(row)).not.toContain("0170000");
  expect(await queue()).toHaveLength(0);
});

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
/** What Studio shows when a call is refused. */
const refusal = (call: Promise<unknown>): Promise<string> =>
  call.then((result) => { throw new Error(`not refused: ${result}`); }, (error: Error) => error.message);

test.each(KINDS)("c4 a wrong argument about a %s is an error that says what is wrong, and changes nothing", async (kind) => {
  const id = await insert(kind, { moderation_status: "pending" });
  const before = await stored(kind, id);
  const other = kind === "post" ? "reply" : "post";

  expect(await refusal(moderate("posts", id, "reject"))).toBe(`the kind must be 'post' or 'reply', not 'posts'`);
  expect(await refusal(moderate(kind, id, "delete"))).toBe(`the decision must be 'approve' or 'reject', not 'delete'`);
  expect(await refusal(moderate(null, id, "reject"))).toBe(`the kind must be 'post' or 'reply', not NULL`);
  expect(await refusal(moderate(kind, id, null))).toBe(`the decision must be 'approve' or 'reject', not NULL`);
  for (const moderator of [null, "", "  "]) expect(await refusal(moderate(kind, id, "reject", moderator))).toBe("the moderator's name is missing");
  expect(await refusal(moderate(kind, UNKNOWN_ID, "reject"))).toBe(`there is no ${kind} ${UNKNOWN_ID}`);
  expect(await refusal(moderate(other, id, "reject"))).toBe(`there is no ${other} ${id}`);

  expect(await stored(kind, id)).toEqual(before);
});

test.each(KINDS)("c4 a deleted or purged %s takes no decision, and a rejected one no approval", async (kind) => {
  for (const decision of ["approve", "reject"]) {
    const deleted = await insert(kind, { moderation_status: "pending", deleted_at: daysAgo(1) });
    expect(await refusal(moderate(kind, deleted, decision))).toBe(`${kind} ${deleted} was deleted by its author`);
    const purged = await insert(kind, { purged_at: daysAgo(1) });
    expect(await refusal(moderate(kind, purged, decision))).toBe(`${kind} ${purged} was purged`);
  }

  const rejected = await insert(kind);
  await moderate(kind, rejected, "reject");
  expect(await refusal(moderate(kind, rejected, "approve"))).toBe(`${kind} ${rejected} was rejected, and its text is erased`);
  expect(await stored(kind, rejected)).toMatchObject({ moderation_status: "rejected", report_immune: false });
  // Again is harmless.
  expect(await moderate(kind, rejected, "reject")).toBe(`${kind} ${rejected}: rejected by Abdullah`);
});

const ban = async (kind: string, id: string, reason: string | null, days: number | null, moderator: string | null = "Abdullah") => {
  const [row] = await db.sql`SELECT ugc.ban_community_author(${kind}, ${id}, ${reason}, ${days}, ${moderator}) AS result`;
  return row!.result as string;
};
const bans = () => db.sql`
  SELECT author_token_hash, reason, banned_by, expires_at - created_at = interval '30 days' AS for_30_days FROM ugc.community_bans ORDER BY created_at`;

test.each(KINDS)("c5 a ban by %s blocks its author, also after a rejection or a delete, and changes no item", async (kind) => {
  const rejected = await insert(kind, { author_token_hash: "scammer" });
  await moderate(kind, rejected, "reject");
  const deleted = await insert(kind, { author_token_hash: "deleter", deleted_at: daysAgo(1) });
  const before = [await stored(kind, rejected), await stored(kind, deleted)];

  expect(await ban(kind, rejected, "repeated scam offers", 30)).toMatch(
    new RegExp(`^the author of ${kind} ${rejected} is banned until 20\\d\\d-\\d\\d-\\d\\d \\d\\d:\\d\\d Dhaka time, by Abdullah$`),
  );
  expect(await ban(kind, deleted, "abuse", null)).toBe(`the author of ${kind} ${deleted} is banned without an end date, by Abdullah`);

  expect([...(await bans())]).toEqual([
    { author_token_hash: "scammer", reason: "repeated scam offers", banned_by: "Abdullah", for_30_days: true },
    { author_token_hash: "deleter", reason: "abuse", banned_by: "Abdullah", for_30_days: null },
  ]);
  const community = createCommunityRepository(db.sql);
  expect(await Promise.all(["scammer", "deleter", "someone else"].map((author) => community.isBanned(author)))).toEqual([true, true, false]);
  expect([await stored(kind, rejected), await stored(kind, deleted)]).toEqual(before);
});

test("c5 a ban with a wrong argument is an error, and bans nobody", async () => {
  const id = await insert("post");

  expect(await refusal(ban("posts", id, "abuse", 30))).toBe(`the kind must be 'post' or 'reply', not 'posts'`);
  expect(await refusal(ban("reply", id, "abuse", 30))).toBe(`there is no reply ${id}`);
  for (const reason of [null, " "]) expect(await refusal(ban("post", id, reason, 30))).toBe("the reason is missing");
  for (const moderator of [null, " "]) expect(await refusal(ban("post", id, "abuse", 30, moderator))).toBe("the moderator's name is missing");
  for (const days of [0, -1]) {
    expect(await refusal(ban("post", id, "abuse", days))).toBe(`the number of days must be 1 or more, or NULL for no end, not ${days}`);
  }

  expect(await bans()).toHaveLength(0);
});

/** Exactly as the runbook calls it. */
const purge = async () => (await db.sql`SELECT * FROM ugc.purge_community()`)[0]!;
const NOTHING = { ended_threads: 0, expired_contact_replies: 0, old_rejections: 0, report_hashes: 0 };
const WRITTEN = { body: "Call 01700000000", author_name: "Rahim" };
const ERASED = { body: null, author_name: null, place_id: null, moderation_reason: null };

test("C-11 c4 step 1 erases a request idle for 60 days and all its replies, and nothing that is younger or never expires", async () => {
  const written = { ...WRITTEN, moderation_reason: "mentions a phone", place_id: await insertPlace(db.sql) };
  const request = await insertCommunityPost(db.sql, { ...written, type: "request", ...idleFor(61) });
  const replies = [
    await insertCommunityReply(db.sql, request, { ...written, created_at: daysAgo(61) }),
    await insertCommunityReply(db.sql, request, { ...written, created_at: daysAgo(61), moderation_status: "pending" }),
  ];
  const kept = [
    await insertCommunityPost(db.sql, { ...written, type: "request", ...idleFor(59) }),
    await insertCommunityPost(db.sql, { ...written, type: "question", body: "https://m.me/rima", ...idleFor(400) }),
    await insertCommunityPost(db.sql, { ...written, type: "discussion", body: "https://m.me/rima", ...idleFor(400) }),
  ];
  const before = await Promise.all(kept.map((id) => stored("post", id)));

  expect(await purge()).toEqual({ ...NOTHING, ended_threads: 3 });

  const post = await stored("post", request);
  expect(post).toMatchObject({ ...ERASED, title: null, reply_count: 0 });
  expect(post.purged_at).toBeInstanceOf(Date);
  for (const id of replies) {
    const reply = await stored("reply", id);
    expect(reply).toMatchObject(ERASED);
    expect(reply.purged_at).toBeInstanceOf(Date);
  }
  expect(await Promise.all(kept.map((id) => stored("post", id)))).toEqual(before);
  expect(await purge()).toEqual(NOTHING);
  expect(await stored("post", request)).toEqual(post);
});

test("C-11 c4 step 1 also erases the replies of a post that was rejected or purged, at once", async () => {
  const rejected = await insertCommunityPost(db.sql);
  const purged = await insertCommunityPost(db.sql);
  const replies = [await insertCommunityReply(db.sql, rejected, WRITTEN), await insertCommunityReply(db.sql, purged, WRITTEN)];
  await moderate("post", rejected, "reject");
  await db.sql`UPDATE ugc.community_posts SET purged_at = now() WHERE id = ${purged}`;

  expect(await purge()).toEqual({ ...NOTHING, ended_threads: 2 });

  for (const id of replies) expect(await stored("reply", id)).toMatchObject({ ...ERASED, purged_at: expect.any(Date) });
  expect((await stored("post", rejected)).purged_at).toBeNull(); // its author still sees that it was removed
  expect(await purge()).toEqual(NOTHING);
});

test("C-11 c4 step 2 erases expired contact replies, corrects reply_count and leaves their neighbours", async () => {
  const post = await insertCommunityPost(db.sql, { ...WRITTEN, ...idleFor(70) });
  const expired = await insertCommunityReply(db.sql, post, { ...WRITTEN, has_contact_details: true, created_at: daysAgo(61) });
  const neighbours = [
    await insertCommunityReply(db.sql, post, { created_at: daysAgo(62) }),
    await insertCommunityReply(db.sql, post, { ...WRITTEN, has_contact_details: true, created_at: daysAgo(59) }),
  ];
  expect((await stored("post", post)).reply_count).toBe(3);
  const before = await Promise.all(neighbours.map((id) => stored("reply", id)));

  expect(await purge()).toEqual({ ...NOTHING, expired_contact_replies: 1 });

  expect(await stored("reply", expired)).toMatchObject({ ...ERASED, has_contact_details: false, purged_at: expect.any(Date) });
  expect(await Promise.all(neighbours.map((id) => stored("reply", id)))).toEqual(before);
  expect(await stored("post", post)).toMatchObject({ ...WRITTEN, reply_count: 2, purged_at: null });
  expect(await purge()).toEqual(NOTHING);
});

test("C-11 c4 step 3 purges what was rejected over 30 days ago, and the text of a rejection made by hand", async () => {
  const rejectedFor = (days: number) => ({ moderation_status: "rejected", moderated_at: daysAgo(days), created_at: daysAgo(days + 1), ...WRITTEN });
  const byHand = { moderation_status: "rejected", ...WRITTEN, created_at: daysAgo(31) };
  const gone = [
    ["post", await insert("post", rejectedFor(31))], ["post", await insert("post", byHand)],
    ["reply", await insert("reply", rejectedFor(31))], ["reply", await insert("reply", byHand)],
  ] as const;
  const recent = [["post", await insert("post", rejectedFor(29))], ["reply", await insert("reply", rejectedFor(29))]] as const;

  expect(await purge()).toEqual({ ...NOTHING, old_rejections: 4 });

  for (const [kind, id] of gone) expect(await stored(kind, id)).toMatchObject({ ...ERASED, purged_at: expect.any(Date) });
  for (const [kind, id] of recent) expect((await stored(kind, id)).purged_at).toBeNull();
  expect(await purge()).toEqual(NOTHING);
});

test("C-11 c4 step 4 forgets the networks of reports older than 90 days, and keeps the reports", async () => {
  const id = await insertCommunityPost(db.sql);
  await report("post", id, { created_at: daysAgo(91), reporter_token_hash: "old" });
  await report("post", id, { created_at: daysAgo(89), reporter_token_hash: "recent", reporter_ip_hash: "a network" });
  await report("post", id, { created_at: daysAgo(91), reporter_token_hash: "unknown", reporter_ip_hash: null });

  expect(await purge()).toEqual({ ...NOTHING, report_hashes: 1 });

  const reports = await db.sql`SELECT reporter_token_hash, reporter_ip_hash FROM ugc.community_reports ORDER BY reporter_token_hash`;
  expect([...reports]).toEqual([
    { reporter_token_hash: "old", reporter_ip_hash: null }, { reporter_token_hash: "recent", reporter_ip_hash: "a network" },
    { reporter_token_hash: "unknown", reporter_ip_hash: null },
  ]);
  expect(await purge()).toEqual(NOTHING);
});
