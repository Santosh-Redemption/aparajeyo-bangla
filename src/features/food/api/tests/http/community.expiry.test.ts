// Expiry when reading (contract v0.7 §2.7, ADR-F12): it holds even if nobody ever runs the purge.
import { customJudge } from "thamen-bhai/ai";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  CommunityApiErrorResponseSchema, CommunityPostDetailSchema, CommunityPostsResponseSchema, CommunityRepliesResponseSchema,
} from "../../../contract/schemas";
import { createItemModerator } from "../../community_moderation";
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

const newToken = () => `token-${crypto.randomUUID()}`;
/** What the API stores for a token. The secret is the test app's. */
const hashOf = (token: string) => reviewerHash("03".repeat(32), { token, ip: null });
let hosts = 0;
const send = (method: string, path: string, { token = newToken(), body, app = t }: { token?: string; body?: unknown; app?: TestApp } = {}) =>
  app.app.request(`/api/v1/food/community/${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.7.0.${++hosts}`, "X-Author-Token": token },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const NOT_FOUND = [404, "COMMUNITY_ITEM_NOT_FOUND"];
const problem = async (res: Response) => [res.status, CommunityApiErrorResponseSchema.parse(await res.json()).error.code];

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
const idleFor = (days: number) => ({ created_at: daysAgo(days), last_activity_at: daysAgo(days) });

test("c1 a request idle for 61 days is gone by ID, with its replies, for its author too; at 59 days it is there", async () => {
  const token = newToken();
  const own = { type: "request", author_token_hash: hashOf(token), district_id: "BD2015" };
  // Its only reply is as old as the request, so the activity stays where it is.
  const threadFrom = async (days: number) => {
    const id = await insertCommunityPost(db.sql, { ...own, ...idleFor(days) });
    const reply = await insertCommunityReply(db.sql, id, { created_at: daysAgo(days), author_token_hash: own.author_token_hash });
    return { id, reply };
  };
  const expired = await threadFrom(61);
  const live = await threadFrom(59);

  for (const reader of [token, newToken()]) {
    for (const path of [`posts/${expired.id}`, `posts/${expired.id}/replies`]) {
      expect(await problem(await send("GET", path, { token: reader }))).toEqual(NOT_FOUND);
    }
    const detail = CommunityPostDetailSchema.parse(await (await send("GET", `posts/${live.id}`, { token: reader })).json());
    expect(detail.replies.items.map((item) => item.id)).toEqual([live.reply]);
  }
  for (const query of ["", "&mine=true"]) {
    const list = CommunityPostsResponseSchema.parse(await (await send("GET", `posts?district_id=BD2015${query}`, { token })).json());
    expect(list).toMatchObject({ district_post_count: 1, items: [{ id: live.id }] });
  }
});

test("c1 the shell of a deleted request expires like the request", async () => {
  const id = await insertCommunityPost(db.sql, { type: "request", deleted_at: daysAgo(70), title: null, ...idleFor(80) });
  await insertCommunityReply(db.sql, id, { created_at: daysAgo(61) });

  expect(await problem(await send("GET", `posts/${id}`))).toEqual(NOT_FOUND);
});

test("c3 a reply with contact details is gone from a thread after 60 days, and its neighbours stay", async () => {
  const token = newToken();
  const post = await insertCommunityPost(db.sql, idleFor(70));
  const write = (days: number, has_contact_details: boolean) =>
    insertCommunityReply(db.sql, post, { created_at: daysAgo(days), has_contact_details, author_token_hash: hashOf(token) });
  const before = await write(62, false);
  const expired = await write(61, true);
  const live = await write(59, true);

  for (const reader of [token, newToken()]) {
    const detail = CommunityPostDetailSchema.parse(await (await send("GET", `posts/${post}`, { token: reader })).json());
    expect(detail.replies.items.map((item) => item.id)).toEqual([before, live]);
    expect(detail.post.reply_count).toBe(3); // until the purge (contract §2.7)

    // A page is filled with replies that can be seen.
    const page = CommunityRepliesResponseSchema.parse(await (await send("GET", `posts/${post}/replies?limit=2`, { token: reader })).json());
    expect(page).toMatchObject({ items: [{ id: before }, { id: live }], next_cursor: null });
  }
  expect(await problem(await send("PUT", `replies/${expired}/vote`))).toEqual(NOT_FOUND);
});

const newReply = (body = "Go early.") => ({ client_id: crypto.randomUUID(), body });
const tableOf = (kind: "posts" | "replies") => db.sql(`ugc.community_${kind}`);

test("c2 an expired request takes no reply, edit, vote or report, nor do its replies; their authors can still delete them", async () => {
  const token = newToken();
  const own = { author_token_hash: hashOf(token) };
  const post = await insertCommunityPost(db.sql, { ...own, type: "request", ...idleFor(61) });
  const reply = await insertCommunityReply(db.sql, post, { ...own, created_at: daysAgo(61) });

  for (const sender of [token, newToken()]) {
    expect(await problem(await send("POST", `posts/${post}/replies`, { token: sender, body: newReply() }))).toEqual(NOT_FOUND);
    for (const path of [`posts/${post}`, `replies/${reply}`]) {
      expect(await problem(await send("PATCH", path, { token: sender, body: { author_name: "Rahim" } }))).toEqual(NOT_FOUND);
      for (const method of ["PUT", "DELETE"]) expect(await problem(await send(method, `${path}/vote`, { token: sender }))).toEqual(NOT_FOUND);
      expect(await problem(await send("POST", `${path}/report`, { token: sender, body: { reason: "spam" } }))).toEqual(NOT_FOUND);
    }
    expect(await problem(await send("PATCH", `posts/${post}`, { token: sender, body: { is_resolved: true } }))).toEqual(NOT_FOUND);
  }

  for (const [kind, id] of [["replies", reply], ["posts", post]] as const) {
    expect(await problem(await send("DELETE", `${kind}/${id}`))).toEqual(NOT_FOUND);
    expect((await send("DELETE", `${kind}/${id}`, { token })).status).toBe(204);
    expect((await db.sql`SELECT body, deleted_at IS NOT NULL AS gone FROM ${tableOf(kind)} WHERE id = ${id}`)[0]).toEqual({ body: null, gone: true });
  }
});

test("c3 an expired contact reply takes no edit, vote or report, but its author can still delete it", async () => {
  const token = newToken();
  const post = await insertCommunityPost(db.sql, idleFor(70));
  const reply = await insertCommunityReply(db.sql, post, {
    body: "Call 01700000000", author_token_hash: hashOf(token), has_contact_details: true, created_at: daysAgo(61),
  });

  for (const sender of [token, newToken()]) {
    expect(await problem(await send("PATCH", `replies/${reply}`, { token: sender, body: { body: "No calls." } }))).toEqual(NOT_FOUND);
    for (const method of ["PUT", "DELETE"]) expect(await problem(await send(method, `replies/${reply}/vote`, { token: sender }))).toEqual(NOT_FOUND);
    expect(await problem(await send("POST", `replies/${reply}/report`, { token: sender, body: { reason: "scam" } }))).toEqual(NOT_FOUND);
  }
  expect((await send("POST", `posts/${post}/replies`, { body: newReply() })).status).toBe(201); // the thread is open

  expect((await send("DELETE", `replies/${reply}`, { token })).status).toBe(204);
  expect((await db.sql`SELECT body FROM ugc.community_replies WHERE id = ${reply}`)[0]).toEqual({ body: null });
});

/** An app whose Judge is slow enough for `meanwhile` to happen. */
const judgedApp = (meanwhile: () => Promise<unknown>) =>
  appWith({
    itemModerator: createItemModerator({
      judges: [customJudge("fake:judge", async () => {
        await meanwhile();
        return { violation: false, confidence: 0, reason: "" };
      })],
    }),
  });

test("c2 a request that expires while the Judge reads takes neither the reply nor the edit of one", async () => {
  const token = newToken();
  const post = await insertCommunityPost(db.sql, { type: "request" });
  const reply = await insertCommunityReply(db.sql, post, { author_token_hash: hashOf(token) });
  const expireWhileJudged = (change: ReturnType<typeof idleFor>) =>
    judgedApp(() => db.sql`UPDATE ugc.community_posts SET ${db.sql(change)} WHERE id = ${post}`);

  expect(await problem(await send("PATCH", `replies/${reply}`, { token, body: { body: "Go late." }, app: expireWhileJudged(idleFor(61)) })))
    .toEqual(NOT_FOUND);
  await db.sql`UPDATE ugc.community_posts SET ${db.sql(idleFor(0))} WHERE id = ${post}`;
  expect(await problem(await send("POST", `posts/${post}/replies`, { body: newReply(), app: expireWhileJudged(idleFor(61)) }))).toEqual(NOT_FOUND);

  expect([...(await db.sql`SELECT body FROM ugc.community_replies WHERE post_id = ${post}`)]).toEqual([{ body: "Go early." }]);
});

test("c3 a contact reply that expires while the Judge reads its edit is not changed", async () => {
  const token = newToken();
  const reply = await insertCommunityReply(db.sql, await insertCommunityPost(db.sql), { author_token_hash: hashOf(token), has_contact_details: true });
  const app = judgedApp(() => db.sql`UPDATE ugc.community_replies SET created_at = ${daysAgo(61)} WHERE id = ${reply}`);

  expect(await problem(await send("PATCH", `replies/${reply}`, { token, body: { body: "No calls." }, app }))).toEqual(NOT_FOUND);

  expect((await db.sql`SELECT body, edited_at FROM ugc.community_replies WHERE id = ${reply}`)[0]).toEqual({ body: "Go early.", edited_at: null });
});

test("a repeated client_id does not bring back an expired post or reply, nor create another", async () => {
  const token = newToken();
  const own = { author_token_hash: hashOf(token) };
  const [clientId, inExpired, withContact] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const request = await insertCommunityPost(db.sql, { ...own, client_id: clientId, type: "request", ...idleFor(61) });
  await insertCommunityReply(db.sql, request, { ...own, client_id: inExpired, created_at: daysAgo(61) });
  const question = await insertCommunityPost(db.sql, idleFor(70));
  await insertCommunityReply(db.sql, question, { ...own, client_id: withContact, has_contact_details: true, created_at: daysAgo(61) });

  expect(await problem(await send("POST", "posts", {
    token, body: { client_id: clientId, district_id: "BD3026", type: "request", title: "Looking for a baker" },
  }))).toEqual(NOT_FOUND);
  for (const [post, client_id] of [[request, inExpired], [question, withContact]] as const) {
    expect(await problem(await send("POST", `posts/${post}/replies`, { token, body: { client_id, body: "Go early." } }))).toEqual(NOT_FOUND);
  }

  const [count] = await db.sql`
    SELECT (SELECT count(*)::int FROM ugc.community_posts WHERE author_token_hash = ${hashOf(token)}) AS posts,
           (SELECT count(*)::int FROM ugc.community_replies WHERE author_token_hash = ${hashOf(token)}) AS replies`;
  expect(count).toEqual({ posts: 1, replies: 2 });
});
