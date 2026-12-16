// PUT and DELETE /api/v1/food/community/{posts|replies}/:id/vote: upvotes (contract v0.7 §2.7).
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  CommunityApiErrorResponseSchema, CommunityPostDetailSchema, CommunityPostsResponseSchema, CommunityRepliesResponseSchema,
  CommunityVoteResponseSchema,
} from "../../../contract/schemas";
import { reviewerHash } from "../../reviewer";
import { createTestApp, type TestApp, type TestAppOptions } from "../support/app";
import { insertCommunityPost, insertCommunityReply } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let t: TestApp;
const apps: TestApp[] = [];
const appWith = (options: Partial<TestAppOptions>) => {
  const app = createTestApp({ databaseUrl: db.url, communityMode: "on", ...options });
  apps.push(app);
  return app;
};

beforeAll(() => {
  db = connectFileDb();
  t = appWith({});
});

afterAll(async () => {
  for (const app of apps) await app.close();
  await db.close();
});

type Kind = "posts" | "replies";
type Overrides = Record<string, string | number | boolean | null>;
const KINDS = ["posts", "replies"] as const;
const METHODS = ["PUT", "DELETE"] as const;
const COMMUNITY = "/api/v1/food/community";
const newToken = () => `token-${crypto.randomUUID()}`;
/** What the API stores for a token. The secret is the test app's. */
const hashOf = (token: string) => reviewerHash("03".repeat(32), { token, ip: null });

let hosts = 0;
/** Another network each time, so that no test uses up the rate limit of the next one. */
const newIp = () => `10.4.${Math.floor(++hosts / 250)}.${(hosts % 250) + 1}`;

interface Sender {
  token?: string | null;
  ip?: string;
  app?: TestApp;
}
const send = (method: "PUT" | "DELETE", kind: Kind, id: string, { token = newToken(), ip = newIp(), app = t }: Sender = {}) =>
  app.app.request(`${COMMUNITY}/${kind}/${id}/vote`, {
    method, headers: { "X-Forwarded-For": ip, ...(token === null ? {} : { "X-Author-Token": token }) },
  });

const counted = async (res: Response) => {
  expect(res.status).toBe(200);
  const body = CommunityVoteResponseSchema.parse(await res.json());
  return [body.vote_count, body.has_voted];
};
const problem = async (res: Response) => [res.status, CommunityApiErrorResponseSchema.parse(await res.json()).error.code];
const read = async (path: string, token: string | null) => {
  const res = await t.app.request(`${COMMUNITY}/posts${path}`, { headers: token === null ? {} : { "X-Author-Token": token } });
  expect(res.status).toBe(200);
  return res;
};

const insert = async (kind: Kind, overrides: Overrides = {}) =>
  kind === "posts"
    ? insertCommunityPost(db.sql, overrides)
    : insertCommunityReply(db.sql, await insertCommunityPost(db.sql), overrides);
const votesFor = async (id: string) =>
  (await db.sql`SELECT 1 FROM ugc.community_votes WHERE post_id = ${id} OR reply_id = ${id}`).length;

test.each(KINDS)("c1 %s: PUT twice counts once, DELETE twice removes once, and has_voted follows", async (kind) => {
  const token = newToken();
  const id = await insert(kind);
  expect(await counted(await send("PUT", kind, id))).toEqual([1, true]);

  expect(await counted(await send("PUT", kind, id, { token }))).toEqual([2, true]);
  expect(await counted(await send("PUT", kind, id, { token }))).toEqual([2, true]);
  expect(await counted(await send("DELETE", kind, id, { token }))).toEqual([1, false]);
  expect(await counted(await send("DELETE", kind, id, { token }))).toEqual([1, false]);
  expect(await votesFor(id)).toBe(1);
});

test("c1 the feed, the detail and the replies show has_voted to the voter only, with another ETag", async () => {
  const token = newToken();
  const post = await insertCommunityPost(db.sql, { district_id: "BD6036" });
  const reply = await insertCommunityReply(db.sql, post);
  await insertCommunityReply(db.sql, post, { created_at: "2099-01-01T00:00:00Z" });
  const seenBy = async (reader: string | null) => {
    const detail = CommunityPostDetailSchema.parse(await (await read(`/${post}`, reader)).json());
    const replies = CommunityRepliesResponseSchema.parse(await (await read(`/${post}/replies`, reader)).json());
    const feed = CommunityPostsResponseSchema.parse(await (await read("?district_id=BD6036", reader)).json());
    return [feed.items[0]!, detail.post, ...detail.replies.items, ...replies.items].map((item) => [item.vote_count, item.has_voted]);
  };
  const before = await read(`/${post}`, token);

  await counted(await send("PUT", "posts", post, { token }));
  await counted(await send("PUT", "replies", reply, { token }));

  expect(await seenBy(token)).toEqual([[1, true], [1, true], [1, true], [0, false], [1, true], [0, false]]);
  for (const other of [newToken(), null]) {
    expect(await seenBy(other)).toEqual([[1, false], [1, false], [1, false], [0, false], [1, false], [0, false]]);
  }
  for (const path of [`/${post}`, `/${post}/replies`, "?district_id=BD6036"]) {
    const mine = await read(path, token);
    expect(mine.headers.get("ETag")).not.toBe((await read(path, newToken())).headers.get("ETag"));
    expect(new Set(mine.headers.get("Vary")!.split(", "))).toEqual(new Set(["Origin", "X-Author-Token"]));
  }
  expect((await read(`/${post}`, token)).headers.get("ETag")).not.toBe(before.headers.get("ETag"));
});

test("c1 a vote does not move the activity of a post", async () => {
  const post = await insertCommunityPost(db.sql, { created_at: "2026-12-01T00:00:00Z", last_activity_at: "2026-12-01T00:00:00Z" });

  await counted(await send("PUT", "posts", post));

  const detail = CommunityPostDetailSchema.parse(await (await read(`/${post}`, null)).json());
  expect(detail.post).toMatchObject({ vote_count: 1, last_activity_at: "2026-12-01T06:00:00+06:00" });
});

test.each(KINDS)("c2 %s: an own item is OWN_ITEM_NOT_ALLOWED", async (kind) => {
  const token = newToken();
  const id = await insert(kind, { author_token_hash: hashOf(token) });

  for (const method of METHODS) expect(await problem(await send(method, kind, id, { token }))).toEqual([403, "OWN_ITEM_NOT_ALLOWED"]);
  expect(await votesFor(id)).toBe(0);
});

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
const NOW = "2026-12-16T05:00:00Z";

test.each(KINDS)("c3 %s: a vote on a pending, rejected, deleted, purged, expired or unknown item is 404", async (kind) => {
  const erased = { body: null, ...(kind === "posts" ? { title: null, reply_count: 1 } : {}) };
  const expired: Overrides = kind === "posts"
    ? { type: "request", created_at: daysAgo(61), last_activity_at: daysAgo(61) }
    : { has_contact_details: true, created_at: daysAgo(61) };
  const states: Overrides[] = [
    { moderation_status: "pending" }, { moderation_status: "rejected", ...erased }, { deleted_at: NOW, ...erased },
    { purged_at: NOW, ...erased }, expired,
  ];
  const ids: string[] = [crypto.randomUUID()];
  for (const overrides of states) ids.push(await insert(kind, overrides));

  for (const id of ids) {
    for (const method of METHODS) expect(await problem(await send(method, kind, id))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
    expect(await votesFor(id)).toBe(0);
  }
});

test("c3 a reply takes votes while its thread can be seen: not in a hidden or expired one, but in a deleted one", async () => {
  const replyIn = async (overrides: Overrides) => insertCommunityReply(db.sql, await insertCommunityPost(db.sql, overrides));
  const hidden = await replyIn({ moderation_status: "pending" });
  const expired = await replyIn({ type: "request" });
  await db.sql`UPDATE ugc.community_posts SET last_activity_at = ${daysAgo(61)}
    WHERE id = (SELECT post_id FROM ugc.community_replies WHERE id = ${expired})`;
  const inDeleted = await replyIn({ deleted_at: NOW, title: null });

  for (const id of [hidden, expired]) expect(await problem(await send("PUT", "replies", id))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
  expect(await counted(await send("PUT", "replies", inDeleted))).toEqual([1, true]);
});

test.each(METHODS)("%s needs a token, a UUID, an open community and a voter who is not banned", async (method) => {
  const token = newToken();
  for (const kind of KINDS) {
    const id = await insert(kind);
    expect(await problem(await send(method, kind, id, { token: null }))).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
    expect(await problem(await send(method, kind, "not-a-uuid"))).toEqual([400, "INVALID_ID"]);
    for (const communityMode of ["off", "read_only"] as const) {
      expect(await problem(await send(method, kind, id, { app: appWith({ communityMode }) }))).toEqual([503, "COMMUNITY_UNAVAILABLE"]);
    }
  }
  await db.sql`INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by) VALUES (${hashOf(token)}, 'scam', 'test moderator')`;
  expect(await problem(await send(method, "posts", await insert("posts"), { token }))).toEqual([403, "AUTHOR_BANNED"]);
});

test("a token has 60 votes in 10 minutes, and an IP 300", async () => {
  const id = await insert("posts");
  const token = newToken();
  for (let i = 0; i < 60; i++) expect((await send(i % 2 === 0 ? "PUT" : "DELETE", "posts", id, { token })).status).toBe(200);
  const res = await send("PUT", "posts", id, { token });
  expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect(await problem(res)).toEqual([429, "RATE_LIMITED"]);

  const ip = newIp();
  for (let i = 0; i < 300; i++) expect((await send("PUT", "posts", id, { ip })).status).toBe(200);
  expect(await problem(await send("PUT", "posts", id, { ip }))).toEqual([429, "RATE_LIMITED"]);
});

test("simultaneous votes are all counted, and one token's simultaneous toggles leave one vote or none", async () => {
  for (const kind of KINDS) {
    const id = await insert(kind);
    const voters = await Promise.all(Array.from({ length: 20 }, () => send("PUT", kind, id)));
    expect(voters.map((res) => res.status)).toEqual(Array(20).fill(200));
    expect(await votesFor(id)).toBe(20);

    const token = newToken();
    const toggles = await Promise.all(Array.from({ length: 20 }, (_, i) => send(i % 2 === 0 ? "PUT" : "DELETE", kind, id, { token })));
    expect(toggles.map((res) => res.status)).toEqual(Array(20).fill(200));
    expect(await counted(await send("PUT", kind, id, { token }))).toEqual([21, true]);
  }
});
