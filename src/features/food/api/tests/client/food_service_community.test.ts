// Seam S9: the community methods of the public client (contract v0.7 §2.7), wired to the real application.
import { afterAll, beforeAll, expect, test } from "vitest";
import { CommunityPostDetailSchema, CommunityPostsResponseSchema, CommunityRepliesResponseSchema } from "../../../contract/schemas";
import { createFoodService, FoodApiError, FoodCommunityApiError } from "../../../foodService";
import type { CommunityMode } from "../../../types";
import { createTestApp, type TestApp } from "../support/app";
import { DHAKA, insertCommunityPost, insertCommunityReply } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

const BASE_URL = "http://food.example.test";
const POSTS = "/api/v1/food/community/posts";

let db: FileDb;
let on: TestApp;
let off: TestApp;

beforeAll(() => {
  db = connectFileDb();
  const appIn = (communityMode: CommunityMode) => createTestApp({ databaseUrl: db.url, communityMode });
  on = appIn("on");
  off = appIn("off");
});

afterAll(async () => {
  await on.close();
  await off.close();
  await db.close();
});

const newToken = () => `token-${crypto.randomUUID()}`;
let hosts = 0;

/** A client on a network of its own, whose requests the test can read, redirect or fail. */
function connect() {
  const ip = `10.13.0.${++hosts}`;
  const sent: Request[] = [];
  const network = { answer: (request: Request): Response | Promise<Response> => on.app.fetch(request) };
  const service = createFoodService({
    baseUrl: BASE_URL,
    fetch: (request) => {
      sent.push(request.clone());
      request.headers.set("X-Forwarded-For", ip);
      return network.answer(request);
    },
  });
  return { service, sent, network };
}

test("c1 the feed, a thread and its replies are what the API serves, page by page", async () => {
  const first = await insertCommunityPost(db.sql, { title: "Best tehari?" });
  await insertCommunityPost(db.sql, { title: "Best bakery?", type: "request" });
  for (const body of ["One", "Two", "Three"]) await insertCommunityReply(db.sql, first, { body });
  const community = connect().service.community();
  const api = async (path: string) => (await on.app.request(path)).json();

  const feed = await community.listPosts({ district_id: DHAKA, sort: "newest", limit: 1 });
  const next = await community.listPosts({ district_id: DHAKA, sort: "newest", limit: 1, cursor: feed.next_cursor ?? "" });
  const open = await community.listPosts({ district_id: DHAKA, type: "request", open: "true" });
  const thread = await community.getPost(first);
  const replies = await community.listReplies(first, { limit: 2 });
  const rest = await community.listReplies(first, { limit: 2, cursor: replies.next_cursor ?? "" });

  expect(feed).toEqual(CommunityPostsResponseSchema.parse(await api(`${POSTS}?district_id=${DHAKA}&sort=newest&limit=1`)));
  expect([...feed.items, ...next.items].map(({ title }) => title)).toEqual(["Best bakery?", "Best tehari?"]);
  expect(open.items.map(({ title }) => title)).toEqual(["Best bakery?"]);
  expect(thread).toEqual(CommunityPostDetailSchema.parse(await api(`${POSTS}/${first}`)));
  expect(replies).toEqual(CommunityRepliesResponseSchema.parse(await api(`${POSTS}/${first}/replies?limit=2`)));
  expect([...replies.items, ...rest.items].map(({ body }) => body)).toEqual(["One", "Two", "Three"]);
});

const postDraft = () =>
  ({ client_id: crypto.randomUUID(), district_id: DHAKA, type: "question", title: "Is it open late?" }) as const;

test("c1 an author writes, edits, resolves, reopens and deletes; the token travels only in the header", async () => {
  const { service, sent } = connect();
  const token = newToken();
  const community = service.community(token);

  const { post } = await community.createPost(postDraft());
  expect(post).toMatchObject({ state: "published", is_mine: true });
  expect(await community.updatePost(post.id, { body: "Near Lalbagh." })).toMatchObject({ post: { body: "Near Lalbagh." } });
  expect(await community.updatePost(post.id, { is_resolved: true })).toMatchObject({ post: { is_resolved: true } });
  expect(await community.updatePost(post.id, { is_resolved: false })).toMatchObject({ post: { is_resolved: false } });
  const { reply } = await community.createReply(post.id, { client_id: crypto.randomUUID(), body: "Until ten." });
  expect(reply).toMatchObject({ post_id: post.id, is_op: true });
  expect(await community.updateReply(reply.id, { body: "Until eleven." })).toMatchObject({ reply: { body: "Until eleven." } });
  expect((await community.listPosts({ district_id: DHAKA, mine: "true" })).items.map(({ id }) => id)).toEqual([post.id]);
  expect(await community.deleteReply(reply.id)).toBeUndefined();
  expect(await community.deletePost(post.id)).toBeUndefined();
  expect((await community.listPosts({ district_id: DHAKA, mine: "true" })).items).toEqual([]);

  expect(sent).toHaveLength(10);
  for (const request of sent) {
    expect(request.headers.get("X-Author-Token")).toBe(token);
    expect(request.url + (await request.text())).not.toContain(token);
  }
});

test("c1 a reader votes, takes the vote back, and reports, on posts and replies", async () => {
  const post = await insertCommunityPost(db.sql);
  const reply = await insertCommunityReply(db.sql, post);
  const community = connect().service.community(newToken());

  for (const [kind, id] of [["post", post], ["reply", reply]] as const) {
    expect(await community.setVote(kind, id, true)).toEqual({ vote_count: 1, has_voted: true });
    expect(await community.setVote(kind, id, false)).toEqual({ vote_count: 0, has_voted: false });
    expect(await community.report(kind, id, { reason: "spam" })).toBeUndefined();
  }
  const reports = await db.sql`SELECT post_id, reply_id FROM ugc.community_reports WHERE post_id = ${post} OR reply_id = ${reply}`;
  expect([...reports]).toEqual(expect.arrayContaining([{ post_id: post, reply_id: null }, { post_id: null, reply_id: reply }]));
});

const failure = (call: Promise<unknown>) => call.then(() => "no failure", (error: unknown) => error);
const networkError = (): never => {
  throw new TypeError("fetch failed");
};

test("c1 a refusal is a FoodCommunityApiError with the API's code and status", async () => {
  const { service, network } = connect();
  const author = service.community(newToken());
  const missing = crypto.randomUUID();

  for (const [call, status, code] of [
    [() => author.createPost({ ...postDraft(), title: "Call 01700000000" }), 400, "COMMUNITY_PHONE_NOT_ALLOWED"],
    [() => author.getPost(missing), 404, "COMMUNITY_ITEM_NOT_FOUND"],
    [() => author.deleteReply("not-an-id"), 400, "INVALID_ID"],
    [() => author.listPosts({ district_id: "BD9999" }), 400, "INVALID_DISTRICT"],
    [() => service.community().setVote("post", missing, true), 400, "AUTHOR_TOKEN_REQUIRED"],
  ] as const) {
    const error = await failure(call());
    expect(error).toBeInstanceOf(FoodCommunityApiError);
    expect(error).toMatchObject({ name: "FoodCommunityApiError", status, code });
  }

  network.answer = () => new Response("<html>Bad gateway</html>", { status: 502 });
  expect(await failure(author.deletePost(missing))).toMatchObject({ name: "FoodCommunityApiError", status: 502, code: "INTERNAL_ERROR" });
});

test("c1 RATE_LIMITED says how long to wait", async () => {
  const community = connect().service.community(newToken());
  for (let n = 0; n < 3; n++) await community.createPost(postDraft());

  const error = await failure(community.createPost(postDraft()));

  expect(error).toMatchObject({ status: 429, code: "RATE_LIMITED", retryAfterSeconds: expect.any(Number) });
});

test("c1 a request that gets no response is UPSTREAM_UNAVAILABLE, and a FoodCommunityApiError too", async () => {
  const { service, network } = connect();
  network.answer = networkError;

  for (const call of [
    () => service.community().listPosts({ district_id: DHAKA }),
    () => service.community(newToken()).createPost(postDraft()),
  ]) {
    const error = await failure(call());
    expect(error).toBeInstanceOf(FoodCommunityApiError);
    expect(error).not.toBeInstanceOf(FoodApiError);
    expect(error).toMatchObject({ status: 0, code: "UPSTREAM_UNAVAILABLE" });
  }
});

test("c2 a repeated read revalidates, and a 304 is answered with the body kept for it", async () => {
  const post = await insertCommunityPost(db.sql);
  const { service, sent, network } = connect();
  const statuses: number[] = [];
  network.answer = async (request) => {
    const res = await on.app.fetch(request);
    statuses.push(res.status);
    return res;
  };
  const token = newToken();

  const fresh = await service.community(token).getPost(post);
  const again = await service.community(token).getPost(post);

  expect(again).toEqual(fresh);
  expect(statuses).toEqual([200, 304]);
  expect(sent[1]!.headers.get("If-None-Match")).not.toBeNull();
});

const serverError = () => Response.json({ error: { code: "INTERNAL_ERROR", message: "x" } }, { status: 500 });

test.each([
  ["the community is switched off", (request: Request) => off.app.fetch(request), { status: 503, code: "COMMUNITY_UNAVAILABLE" }],
  ["the API answers 500", serverError, { status: 500, code: "INTERNAL_ERROR" }],
  ["the network fails", networkError, { status: 0, code: "UPSTREAM_UNAVAILABLE" }],
])("c2 when %s, a thread that was read before is an error, never the old body", async (_what, answer, expected) => {
  const post = await insertCommunityPost(db.sql);
  const { service, network } = connect();
  const community = service.community(newToken());
  await community.getPost(post);
  await community.listReplies(post);

  network.answer = answer;

  expect(await failure(community.getPost(post))).toMatchObject(expected);
  expect(await failure(community.listReplies(post))).toMatchObject(expected);
});

test("c2 the feed of a community that was switched off is empty, and one that fails is an error", async () => {
  await insertCommunityPost(db.sql);
  const { service, network } = connect();
  const community = service.community();
  expect((await community.listPosts({ district_id: DHAKA })).items).not.toEqual([]);

  network.answer = (request) => off.app.fetch(request);
  expect(await community.listPosts({ district_id: DHAKA })).toEqual({ mode: "off", district_post_count: 0, items: [], next_cursor: null });
  network.answer = networkError;
  expect(await failure(community.listPosts({ district_id: DHAKA }))).toMatchObject({ code: "UPSTREAM_UNAVAILABLE" });
});

test("c4 another token never gets the first one's body, even from an API that answers 304 to everything", async () => {
  const token = newToken();
  const post = await insertCommunityPost(db.sql);
  const { service, sent, network } = connect();
  const reply = await service.community(token).createReply(post, { client_id: crypto.randomUUID(), body: "Until ten." });
  const isMine = async (reader: ReturnType<typeof service.community>) => (await reader.getPost(post)).replies.items[0]?.is_mine;

  expect(reply.reply.is_mine).toBe(true);
  expect(await isMine(service.community(token))).toBe(true);
  expect(await isMine(service.community(newToken()))).toBe(false);
  expect(sent.at(-1)!.headers.get("If-None-Match")).toBeNull();
  expect(await isMine(service.community())).toBe(false);
  expect(sent.at(-1)!.headers.get("If-None-Match")).toBeNull();
  expect(await isMine(service.community(token))).toBe(true);

  network.answer = (request) => (request.headers.has("If-None-Match") ? new Response(null, { status: 304 }) : on.app.fetch(request));
  expect(await isMine(service.community(newToken()))).toBe(false);
});

test("c3 a write is sent once, and trying again with its client_id makes no second post", async () => {
  const token = newToken();
  const { service, sent, network } = connect();
  const community = service.community(token);
  const draft = postDraft();
  // The API stores the post, but its answer is lost.
  network.answer = async (request) => {
    await on.app.fetch(request);
    return networkError();
  };
  expect(await failure(community.createPost(draft))).toMatchObject({ code: "UPSTREAM_UNAVAILABLE" });
  expect(sent).toHaveLength(1);

  network.answer = (request) => on.app.fetch(request);
  const { post } = await community.createPost(draft);

  expect((await community.listPosts({ district_id: DHAKA, mine: "true" })).items).toEqual([post]);
});

test("c3 a write that never gets an answer fails after the service's time limit", async () => {
  const service = createFoodService({ baseUrl: BASE_URL, fetch: () => new Promise<Response>(() => {}), timeoutMs: 100 });

  expect(await failure(service.community(newToken()).createPost(postDraft())))
    .toMatchObject({ name: "FoodCommunityApiError", status: 0, code: "UPSTREAM_UNAVAILABLE" });
}, 3_000);

test("the public barrel carries the community client", async () => {
  const barrel = await import("../../../index");

  expect(barrel.FoodCommunityApiError).toBe(FoodCommunityApiError);
});
