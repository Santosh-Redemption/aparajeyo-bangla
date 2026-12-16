// GET /api/v1/food/community/posts: the posts of one district (contract v0.7 §2.7).
import { afterAll, beforeAll, expect, test } from "vitest";
import { CommunityApiErrorResponseSchema, CommunityPostsResponseSchema } from "../../../contract/schemas";
import type { CommunityMode } from "../../../types";
import { reviewerHash } from "../../reviewer";
import { CLOSED_DATABASE_URL, createTestApp, type TestApp } from "../support/app";
import { insertCommunityPost } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
const apps: TestApp[] = [];
const appIn = (communityMode?: CommunityMode) => {
  const t = createTestApp({ databaseUrl: db.url, communityMode });
  apps.push(t);
  return t;
};

beforeAll(() => {
  db = connectFileDb();
});

afterAll(async () => {
  for (const t of apps) await t.close();
  await db.close();
});

const list = (t: TestApp, query: string) => t.app.request(`/api/v1/food/community/posts${query}`);

test("c3 off, the default, answers an empty community, even when the district has posts", async () => {
  await insertCommunityPost(db.sql);

  for (const t of [appIn(), appIn("off")]) {
    const res = await list(t, "?district_id=BD3026");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ mode: "off", district_post_count: 0, items: [], next_cursor: null });
  }
});

test("c3 off needs no database, so the API can be deployed before migration 0026", async () => {
  const t = createTestApp({ databaseUrl: CLOSED_DATABASE_URL });
  apps.push(t);

  expect((await list(t, "?district_id=BD3026")).status).toBe(200);
});

const listOk = async (t: TestApp, query: string) => {
  const res = await list(t, query);
  expect(res.status).toBe(200);
  return CommunityPostsResponseSchema.parse(await res.json());
};

test.each(["on", "read_only"] as const)("c4 %s: a published post is listed in its own district only", async (mode) => {
  const t = appIn(mode);
  const id = await insertCommunityPost(db.sql, { district_id: "BD6091" });

  const sylhet = await listOk(t, "?district_id=BD6091");
  expect(sylhet.mode).toBe(mode);
  expect(sylhet.items.map((post) => post.id)).toContain(id);
  expect(sylhet.district_post_count).toBe(sylhet.items.length);
  expect((await listOk(t, "?district_id=BD3026")).items.map((post) => post.id)).not.toContain(id);
});

test("c4 a listed post has the contract's fields and nothing that identifies its author", async () => {
  const created = { created_at: "2026-12-15T04:05:00Z", last_activity_at: "2026-12-16T03:40:00Z" };
  const id = await insertCommunityPost(db.sql, {
    ...created, district_id: "BD2015", type: "request", title: "জন্মদিনের কেক চাই", body: "2 pounds, chocolate.",
    author_name: "Imran", author_token_hash: "secret-hash", moderation_reason: "secret reason",
    edited_at: "2026-12-15T04:10:00Z", resolved_at: "2026-12-16T04:00:00Z", vote_count: 2, reply_count: 1,
  });

  const raw = await (await list(appIn("on"), "?district_id=BD2015")).json();

  expect(raw).toEqual({
    mode: "on",
    district_post_count: 1,
    next_cursor: null,
    items: [{
      id, district_id: "BD2015", type: "request", state: "published", title: "জন্মদিনের কেক চাই",
      body: "2 pounds, chocolate.", author_name: "Imran", author_tag: expect.stringMatching(/^[0-9A-F]{4}$/), place: null, is_resolved: true,
      vote_count: 2, reply_count: 1, has_voted: false, is_mine: false, editable_until: null,
      edited_at: "2026-12-15T10:10:00+06:00", created_at: "2026-12-15T10:05:00+06:00",
      last_activity_at: "2026-12-16T09:40:00+06:00",
      expires_at: "2027-02-14T09:40:00+06:00", // requests only: 60 days after the last activity
    }],
  });
});

test("c4 only a request expires", async () => {
  await insertCommunityPost(db.sql, { district_id: "BD2022", type: "question" });
  await insertCommunityPost(db.sql, { district_id: "BD2022", type: "discussion" });

  const { items } = await listOk(appIn("on"), "?district_id=BD2022");

  expect(items.map((post) => post.expires_at)).toEqual([null, null]);
});

test("c4 the post with the latest activity comes first", async () => {
  const at = (day: number) => ({ district_id: "BD1004", last_activity_at: `2026-12-0${day}T08:00:00Z` });
  const quiet = await insertCommunityPost(db.sql, at(1));
  const lively = await insertCommunityPost(db.sql, at(3));
  const middle = await insertCommunityPost(db.sql, at(2));

  const { items } = await listOk(appIn("on"), "?district_id=BD1004");

  expect(items.map((post) => post.id)).toEqual([lively, middle, quiet]);
});

test.each([
  ["a pending post", { moderation_status: "pending" }],
  ["a rejected post", { moderation_status: "rejected", title: null }],
  ["a deleted post", { deleted_at: "2026-12-16T05:00:00Z", title: null }],
  ["a purged post", { purged_at: "2026-12-16T05:00:00Z", title: null }],
])("c4 %s is neither listed nor counted", async (_what, overrides) => {
  await insertCommunityPost(db.sql, { district_id: "BD4047", ...overrides });

  expect(await listOk(appIn("on"), "?district_id=BD4047"))
    .toEqual({ mode: "on", district_post_count: 0, items: [], next_cursor: null });
});

// Off as well: a client's mistake must not stay hidden until the launch.
test.each([
  ["an unknown district", "?district_id=BD9999", "INVALID_DISTRICT"],
  ["no district", "", "INVALID_DISTRICT"],
  ["two districts", "?district_id=BD3026&district_id=BD6091", "INVALID_DISTRICT"],
  ["an unknown key", "?district_id=BD3026&page=2", "INVALID_QUERY"],
])("c5 %s is 400", async (_what, query, code) => {
  for (const mode of ["off", "on"] as const) {
    const res = await list(appIn(mode), query);

    expect(res.status).toBe(400);
    expect(CommunityApiErrorResponseSchema.parse(await res.json()).error.code).toBe(code);
  }
});

test("c5 the INVALID_QUERY message is about this route, not about the pins", async () => {
  const { error } = CommunityApiErrorResponseSchema.parse(
    await (await list(appIn("on"), "?district_id=BD3026&page=2")).json(),
  );

  expect(error.message).toMatch(/community/);
  expect(error.message).not.toMatch(/overlay|bbox/);
});

test("c3 an author's own posts are marked in the feed, and a pending one stays out of it", async () => {
  const token = "author-token-0123456789";
  const own = { district_id: "BD2012", author_token_hash: reviewerHash("03".repeat(32), { token, ip: null }) };
  const mine = await insertCommunityPost(db.sql, own);
  const other = await insertCommunityPost(db.sql, { district_id: "BD2012" });
  await insertCommunityPost(db.sql, { ...own, moderation_status: "pending" });

  const res = await appIn("on").app.request("/api/v1/food/community/posts?district_id=BD2012", {
    headers: { "X-Author-Token": token },
  });

  const { items } = CommunityPostsResponseSchema.parse(await res.json());
  expect(new Map(items.map((post) => [post.id, post.is_mine]))).toEqual(new Map([[mine, true], [other, false]]));
});
