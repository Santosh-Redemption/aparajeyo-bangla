// What a moderator's decision (ADR-F13) changes for the people who use the API (contract v0.7 §2.7).
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  CommunityApiErrorResponseSchema, CommunityPostDetailSchema, CommunityPostResponseSchema, CommunityPostsResponseSchema,
} from "../../../contract/schemas";
import { reviewerHash } from "../../reviewer";
import { createTestApp, type TestApp } from "../support/app";
import { insertCommunityPost, insertCommunityReply } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let t: TestApp;
beforeAll(() => {
  db = connectFileDb();
  t = createTestApp({ databaseUrl: db.url, communityMode: "on" });
});
afterAll(async () => {
  await t.close();
  await db.close();
});

const newToken = () => `token-${crypto.randomUUID()}`;
/** What the API stores for a token. The secret is the test app's. */
const hashOf = (token: string) => reviewerHash("03".repeat(32), { token, ip: null });
let hosts = 0;
const send = (method: string, path: string, { token = newToken(), body }: { token?: string; body?: unknown } = {}) =>
  t.app.request(`/api/v1/food/community/${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.6.0.${++hosts}`, "X-Author-Token": token },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const problem = async (res: Response) => [res.status, CommunityApiErrorResponseSchema.parse(await res.json()).error.code];
const detail = async (id: string, token?: string) => CommunityPostDetailSchema.parse(await (await send("GET", `posts/${id}`, { token })).json());
const moderate = (kind: "post" | "reply", id: string, decision: "approve" | "reject") =>
  db.sql`SELECT ugc.moderate_community(${kind}, ${id}, ${decision}, 'Abdullah')`;

test("c2 an approved post is public again; after an edit, only new reports count", async () => {
  const token = newToken();
  const id = await insertCommunityPost(db.sql, { author_token_hash: hashOf(token) });
  const report = async () => expect((await send("POST", `posts/${id}/report`, { body: { reason: "spam" } })).status).toBe(204);
  for (let i = 0; i < 3; i++) await report();
  expect(await problem(await send("GET", `posts/${id}`))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);

  await moderate("post", id, "approve");

  expect((await detail(id)).post.state).toBe("published");
  const edit = await send("PATCH", `posts/${id}`, { token, body: { title: "Where is the best tehari?" } });
  expect(CommunityPostResponseSchema.parse(await edit.json()).post.state).toBe("published");
  for (let i = 0; i < 2; i++) await report();
  expect((await detail(id)).post.state).toBe("published");
  await report();
  expect(await problem(await send("GET", `posts/${id}`))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
});

test("c3 a rejected item is an empty 'removed' one for its author, and is not there for others", async () => {
  const token = newToken();
  const own = { author_token_hash: hashOf(token), body: "Pay first.", author_name: "Rahim" };
  const post = await insertCommunityPost(db.sql, { ...own, district_id: "BD2015" });
  const thread = await insertCommunityPost(db.sql);
  const reply = await insertCommunityReply(db.sql, thread, own);

  await moderate("post", post, "reject");
  await moderate("reply", reply, "reject");

  const mine = CommunityPostsResponseSchema.parse(await (await send("GET", "posts?district_id=BD2015&mine=true", { token })).json());
  expect(mine.items).toMatchObject([{ id: post, state: "removed", title: null, body: null, author_name: null, is_mine: true }]);
  expect(await problem(await send("GET", `posts/${post}`))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);

  expect((await detail(thread, token)).replies.items).toMatchObject([{ id: reply, state: "removed", body: null, author_name: null }]);
  expect(await detail(thread)).toMatchObject({ post: { reply_count: 0 }, replies: { items: [] } });
});

test("c5 a ban by the ID of a rejected item refuses its author's next write, with the reason kept back", async () => {
  const token = newToken();
  const id = await insertCommunityPost(db.sql, { author_token_hash: hashOf(token) });
  await moderate("post", id, "reject");

  await db.sql`SELECT ugc.ban_community_author('post', ${id}, 'repeated scam offers', 30, 'Abdullah')`;

  const write = await send("POST", "posts", {
    token, body: { client_id: crypto.randomUUID(), district_id: "BD3026", type: "question", title: "Who sells cheap boxes?" },
  });
  const text = await write.clone().text();
  expect(await problem(write)).toEqual([403, "AUTHOR_BANNED"]);
  expect(text).not.toContain("scam");
});
