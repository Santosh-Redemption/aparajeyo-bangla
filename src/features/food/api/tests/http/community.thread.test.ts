// GET /api/v1/food/community/posts/:id and …/replies: one thread (contract v0.7 §2.7).
import { afterAll, beforeAll, expect, test } from "vitest";
import { CommunityApiErrorResponseSchema, CommunityPostDetailSchema, CommunityRepliesResponseSchema } from "../../../contract/schemas";
import type { CommunityMode } from "../../../types";
import { reviewerHash } from "../../reviewer";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { insertCommunityPost, insertCommunityReply } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let t: TestApp;
const apps: TestApp[] = [];
const appIn = (communityMode: CommunityMode) => {
  const app = createTestApp({ databaseUrl: db.url, communityMode });
  apps.push(app);
  return app;
};

beforeAll(() => {
  db = connectFileDb();
  t = appIn("on");
});

afterAll(async () => {
  for (const app of apps) await app.close();
  await db.close();
});

const POSTS = "/api/v1/food/community/posts";
const get = (path: string, headers: Record<string, string> = {}, app = t) =>
  app.app.request(`${POSTS}/${path}`, { headers });

/** What the API stores for a token. The secret is the test app's. */
const hashOf = (token: string) => reviewerHash("03".repeat(32), { token, ip: null });
const AUTHOR = "author-token-0123456789";
const READER = "reader-token-0123456789";
const as = (token: string) => ({ "X-Author-Token": token });

const errorCode = async (res: Response) => CommunityApiErrorResponseSchema.parse(await res.json()).error.code;

const detail = async (id: string, headers?: Record<string, string>) => {
  const res = await get(id, headers);
  expect(res.status).toBe(200);
  return CommunityPostDetailSchema.parse(await res.json());
};

const repliesPage = async (id: string, query: string, headers?: Record<string, string>) => {
  const res = await get(`${id}/replies${query}`, headers);
  expect(res.status).toBe(200);
  return CommunityRepliesResponseSchema.parse(await res.json());
};

test("c1 the detail has the post and its first 20 replies, and the replies route continues without a gap or a repeat", async () => {
  const post = await insertCommunityPost(db.sql, { title: "Best bhuna khichuri?" });
  // Two replies share each microsecond, and all 45 share one millisecond: only an exact cursor tells them apart.
  const written: { id: string; at: string }[] = [];
  for (let i = 0; i < 45; i++) {
    const at = `2026-12-15T08:00:00.0001${String(Math.floor(i / 2)).padStart(2, "0")}Z`;
    const id = await insertCommunityReply(db.sql, post, { body: `Reply ${i}` });
    // ::text: the driver would round a timestamptz parameter to a millisecond.
    await db.sql`UPDATE ugc.community_replies SET created_at = ${at}::text::timestamptz WHERE id = ${id}`;
    written.push({ at, id });
  }
  const oldestFirst = written.sort((a, b) => (a.at + a.id < b.at + b.id ? -1 : 1)).map((reply) => reply.id);

  const first = await detail(post);
  expect(first).toMatchObject({ mode: "on", post: { id: post, title: "Best bhuna khichuri?", state: "published" } });
  expect(first.replies.items).toHaveLength(20);

  const second = await repliesPage(post, `?cursor=${first.replies.next_cursor}`);
  const third = await repliesPage(post, `?limit=5&cursor=${second.next_cursor}`);

  expect(third.next_cursor).toBeNull();
  expect([first.replies, second, third].flatMap((page) => page.items.map((reply) => reply.id))).toEqual(oldestFirst);
});

test.each([
  ["a limit of 0", "?limit=0"],
  ["a limit above 50", "?limit=51"],
  ["an unknown key", "?page=2"],
  ["a cursor that is not one", "?cursor=abc"],
  ["a cursor with an impossible date", `?cursor=${btoa(JSON.stringify(["replies", "2026-02-31T00:00:00.000000Z", crypto.randomUUID()]))}`],
  ["the cursor of another list", `?cursor=${btoa(JSON.stringify(["newest", "2026-12-15T08:00:00.000000Z", crypto.randomUUID()]))}`],
])("c1 %s is INVALID_QUERY", async (_what, query) => {
  const res = await get(`${await insertCommunityPost(db.sql)}/replies${query}`);

  expect(res.status).toBe(400);
  expect(await errorCode(res)).toBe("INVALID_QUERY");
});

test("c1 an unknown thread is 404 and a malformed ID is 400, on both routes", async () => {
  for (const suffix of ["", "/replies"]) {
    const unknown = await get(`${crypto.randomUUID()}${suffix}`);
    expect([unknown.status, await errorCode(unknown)]).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
    const malformed = await get(`not-a-uuid${suffix}`);
    expect([malformed.status, await errorCode(malformed)]).toEqual([400, "INVALID_ID"]);
  }
});

test("c2 off: both routes are 503, whatever the ID", async () => {
  const off = appIn("off");
  const id = await insertCommunityPost(db.sql);

  for (const path of [id, `${id}/replies`, "not-a-uuid"]) {
    const res = await get(path, {}, off);
    expect([res.status, await errorCode(res)]).toEqual([503, "COMMUNITY_UNAVAILABLE"]);
  }
});

test("c2 read_only: the thread can be read", async () => {
  const res = await get(await insertCommunityPost(db.sql), {}, appIn("read_only"));

  expect(res.status).toBe(200);
  expect(CommunityPostDetailSchema.parse(await res.json()).mode).toBe("read_only");
});

test.each([
  ["pending", { moderation_status: "pending" }, { state: "pending", title: "Where is the best kacchi?", author_name: "Rahim" }],
  // As if erased by hand, and only in part: the API must not rely on the moderator's function.
  ["rejected", { moderation_status: "rejected" }, { state: "removed", title: null, body: null, author_name: null }],
])("c3 a %s post is 404 for others and is returned to its author", async (_what, overrides, seen) => {
  const id = await insertCommunityPost(db.sql, {
    author_token_hash: hashOf(AUTHOR), author_name: "Rahim", body: "Near Lalbagh.", ...overrides,
  });

  for (const suffix of ["", "/replies"]) {
    for (const headers of [{}, as(READER)]) {
      const res = await get(`${id}${suffix}`, headers);
      expect([res.status, await errorCode(res)]).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
    }
    expect((await get(`${id}${suffix}`, as(AUTHOR))).status).toBe(200);
  }
  expect((await detail(id, as(AUTHOR))).post).toMatchObject({ ...seen, is_mine: true });
});

test("c3 a pending or rejected reply is sent to its author only, a rejected one without text", async () => {
  const post = await insertCommunityPost(db.sql);
  const own = { author_token_hash: hashOf(AUTHOR), author_name: "Rahim" };
  const pending = await insertCommunityReply(db.sql, post, {
    ...own, moderation_status: "pending", created_at: "2026-12-15T08:00:00Z",
  });
  const removed = await insertCommunityReply(db.sql, post, {
    ...own, moderation_status: "rejected", created_at: "2026-12-15T09:00:00Z",
  });

  expect((await detail(post)).replies.items).toEqual([]);
  expect((await detail(post, as(READER))).replies.items).toEqual([]);
  const { items } = (await detail(post, as(AUTHOR))).replies;
  expect(items).toMatchObject([
    { id: pending, state: "pending", body: "Go early.", author_name: "Rahim", is_mine: true },
    { id: removed, state: "removed", body: null, author_name: null, is_mine: true },
  ]);
});

test("c3 a deleted post is sent without text while it has replies, and is 404 without them", async () => {
  const deleted = { deleted_at: "2026-12-16T05:00:00Z", author_token_hash: hashOf(AUTHOR), author_name: "Rahim" };
  const answered = await insertCommunityPost(db.sql, { ...deleted, reply_count: 1 });
  const lonely = await insertCommunityPost(db.sql, deleted);
  // Others never saw this one, so its deletion must not bring it back.
  const rejected = await insertCommunityPost(db.sql, { ...deleted, reply_count: 1, moderation_status: "rejected" });

  for (const headers of [{}, as(AUTHOR)]) {
    expect((await detail(answered, headers)).post)
      .toMatchObject({ state: "deleted", title: null, body: null, author_name: null, author_tag: null });
    expect((await get(lonely, headers)).status).toBe(404);
    expect((await get(rejected, headers)).status).toBe(404);
  }
});

test("c3 a deleted reply and purged items are sent to no one, their author included", async () => {
  const own = { author_token_hash: hashOf(AUTHOR) };
  const post = await insertCommunityPost(db.sql, own);
  await insertCommunityReply(db.sql, post, { ...own, deleted_at: "2026-12-16T05:00:00Z", body: null });
  await insertCommunityReply(db.sql, post, { ...own, purged_at: "2026-12-16T05:00:00Z", body: null });
  const purged = await insertCommunityPost(db.sql, {
    ...own, moderation_status: "rejected", purged_at: "2026-12-16T05:00:00Z", title: null,
  });

  expect((await detail(post, as(AUTHOR))).replies.items).toEqual([]);
  expect((await get(purged, as(AUTHOR))).status).toBe(404);
});

test("c3 editable_until is sent to the author only, for 15 minutes", async () => {
  const own = { author_token_hash: hashOf(AUTHOR), created_at: "2026-12-16T04:00:00Z" };
  const post = await insertCommunityPost(db.sql, own);
  await insertCommunityReply(db.sql, post, own);
  const clock = fixedClock(Date.parse("2026-12-16T04:14:59Z"));
  const timed = createTestApp({ databaseUrl: db.url, communityMode: "on", clock });
  apps.push(timed);
  const limits = async (token: string) => {
    const body = CommunityPostDetailSchema.parse(await (await get(post, as(token), timed)).json());
    return [body.post.editable_until, body.replies.items[0]!.editable_until];
  };

  expect(await limits(AUTHOR)).toEqual(["2026-12-16T10:15:00+06:00", "2026-12-16T10:15:00+06:00"]);
  expect(await limits(READER)).toEqual([null, null]);
  clock.advance(1000);
  expect(await limits(AUTHOR)).toEqual([null, null]);
});

test.each(["", "short", "has a space in the token", "x".repeat(129)])("c3 the malformed token %j is 400 on every read", async (token) => {
  const id = await insertCommunityPost(db.sql);

  for (const path of [`/${id}`, `/${id}/replies`, "?district_id=BD3026"]) {
    const res = await t.app.request(`${POSTS}${path}`, { headers: as(token) });
    expect([res.status, await errorCode(res)]).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
  }
});

test("c4 the responses are private: another token gets another ETag, and the same token a 304", async () => {
  const id = await insertCommunityPost(db.sql, { district_id: "BD6036" });
  const origin = { Origin: "https://map.example.test" };
  const expectPrivate = (res: Response) => {
    expect(res.headers.get("Cache-Control")).toBe("private, no-cache");
    // A set: the CORS middleware adds "Origin" once more, which means the same.
    expect(new Set(res.headers.get("Vary")!.split(", "))).toEqual(new Set(["Origin", "X-Author-Token"]));
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://map.example.test");
  };

  for (const path of [`/${id}`, `/${id}/replies`, "?district_id=BD6036"]) {
    const read = (headers: Record<string, string>) =>
      t.app.request(`${POSTS}${path}`, { headers: { ...origin, ...headers } });
    // Neither token wrote anything here, so both bodies are the same.
    const [a, b, none] = [await read(as(AUTHOR)), await read(as(READER)), await read({})];
    const etags = [a, b, none].map((res) => res.headers.get("ETag"));
    expect(await a.text()).toBe(await b.text());
    expect(new Set(etags).size).toBe(3);
    for (const etag of etags) expect(etag).toMatch(/^W\/"[^"]+"$/);
    expectPrivate(a);

    const same = await read({ ...as(AUTHOR), "If-None-Match": etags[0]! });
    expect(same.status).toBe(304);
    expect(await same.text()).toBe("");
    expect(same.headers.get("ETag")).toBe(etags[0]);
    expectPrivate(same);
    expect((await read({ ...as(READER), "If-None-Match": etags[0]! })).status).toBe(200);
  }
});

test("c4 the ETag follows the content", async () => {
  const id = await insertCommunityPost(db.sql);
  const before = await get(id);
  await insertCommunityReply(db.sql, id);

  const after = await get(id, { "If-None-Match": before.headers.get("ETag")! });

  expect(after.status).toBe(200);
  expect(after.headers.get("ETag")).not.toBe(before.headers.get("ETag"));
});

test("c4 a 404 is private too: the post's author would get a 200", async () => {
  const res = await get(crypto.randomUUID());

  expect(res.headers.get("Cache-Control")).toBe("private, no-cache");
  expect(res.headers.get("Vary")).toContain("X-Author-Token");
});

test("c5 an author has one tag in a thread and another in the next, and is_op marks the post's author only", async () => {
  const [asker, helper] = [hashOf(AUTHOR), hashOf(READER)];
  const thread = async () => {
    const post = await insertCommunityPost(db.sql, { author_token_hash: asker });
    for (const [hour, hash] of [[8, helper], [9, asker], [10, helper]] as const) {
      await insertCommunityReply(db.sql, post, { author_token_hash: hash, created_at: `2026-12-15T${hour + 10}:00:00Z` });
    }
    const { post: { author_tag: op }, replies: { items } } = await detail(post);
    return { op, replies: items.map((reply) => [reply.author_tag, reply.is_op]) };
  };

  const first = await thread();
  const second = await thread();

  const helperTag = first.replies[0]![0];
  expect(first.op).toMatch(/^[0-9A-F]{4}$/);
  expect(helperTag).toMatch(/^[0-9A-F]{4}$/);
  expect(first.replies).toEqual([[helperTag, false], [first.op, true], [helperTag, false]]);
  expect(helperTag).not.toBe(first.op);
  expect([second.op, second.replies[0]![0]]).not.toEqual([first.op, helperTag]);
});

test("c5 the replies route sends the same tags as the detail, and no response holds an author's hash", async () => {
  const post = await insertCommunityPost(db.sql, { author_token_hash: hashOf(AUTHOR) });
  await insertCommunityReply(db.sql, post, { author_token_hash: hashOf(AUTHOR) });

  const page = await repliesPage(post, "");

  expect(page.items[0]).toMatchObject({ author_tag: (await detail(post)).post.author_tag, is_op: true });
  for (const path of [post, `${post}/replies`]) {
    const text = await (await get(path, as(AUTHOR))).text();
    expect(text).not.toContain(hashOf(AUTHOR));
    expect(text).not.toContain(AUTHOR);
  }
});
