// POST /api/v1/food/community/posts/:id/replies: someone answers (contract v0.7 §2.7).
import { customJudge, type JudgeRequest } from "thamen-bhai/ai";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  CommunityApiErrorResponseSchema, CommunityPostDetailSchema, CommunityReplyResponseSchema,
} from "../../../contract/schemas";
import { createItemModerator } from "../../community_moderation";
import { reviewerHash } from "../../reviewer";
import { createTestApp, type TestApp, type TestAppOptions } from "../support/app";
import { fixedClock } from "../support/clock";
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

const POSTS = "/api/v1/food/community/posts";
const newToken = () => `token-${crypto.randomUUID()}`;
/** What the API stores for a token. The secret is the test app's. */
const hashOf = (token: string) => reviewerHash("03".repeat(32), { token, ip: null });

let hosts = 0;
/** Another network each time, so that no test uses up the rate limit of the next one. */
const newIp = () => `10.2.${Math.floor(++hosts / 250)}.${(hosts % 250) + 1}`;

const draft = (overrides: Record<string, unknown> = {}) => ({ client_id: crypto.randomUUID(), body: "Try Nanna's.", ...overrides });

interface Sender {
  token?: string | null;
  ip?: string;
  app?: TestApp;
}
const reply = (postId: string, body: unknown, { token = newToken(), ip = newIp(), app = t }: Sender = {}) =>
  app.app.request(`${POSTS}/${postId}/replies`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json", "X-Forwarded-For": ip, ...(token === null ? {} : { "X-Author-Token": token }),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const saved = async (res: Response, status = 201) => {
  expect(res.status).toBe(status);
  return CommunityReplyResponseSchema.parse(await res.json()).reply;
};
const problem = async (res: Response) => [res.status, CommunityApiErrorResponseSchema.parse(await res.json()).error.code];
const thread = async (postId: string, token = newToken()) => {
  const res = await t.app.request(`${POSTS}/${postId}`, { headers: { "X-Author-Token": token } });
  return CommunityPostDetailSchema.parse(await res.json());
};
const storedBy = async (token: string) =>
  [...await db.sql`SELECT * FROM ugc.community_replies WHERE author_token_hash = ${hashOf(token)}`];

const LONG_AGO = { created_at: "2026-01-01T00:00:00Z", last_activity_at: "2026-01-01T00:00:00Z" };
const judgedApp = (confidence: number, onRequest: (request: JudgeRequest) => unknown = () => {}) =>
  appWith({
    itemModerator: createItemModerator({
      judges: [customJudge("fake:judge", async (request) => {
        await onRequest(request);
        return { violation: confidence > 0, confidence, reason: "the judge's reason" };
      })],
    }),
  });

test("c1 a reply is 201, is in the thread, and raises reply_count and last_activity_at", async () => {
  const post = await insertCommunityPost(db.sql, LONG_AGO);
  const before = (await thread(post)).post;
  const token = newToken();

  const answer = await saved(await reply(post, draft({ body: "  Go early. ", author_name: " Rahim " }), { token }));

  expect(answer).toMatchObject({
    post_id: post, state: "published", body: "Go early.", author_name: "Rahim", is_op: false, is_mine: true, place: null,
    vote_count: 0, expires_at: null,
  });
  expect(answer.editable_until).not.toBeNull();
  const after = await thread(post, token);
  expect(after.replies.items).toEqual([answer]);
  expect(after.post.reply_count).toBe(1);
  expect(before.reply_count).toBe(0);
  expect(after.post.last_activity_at).toBe(answer.created_at);
});

test("c1 the post's author is marked as such, with one tag in the thread; a blank name is null", async () => {
  const token = newToken();
  const post = await insertCommunityPost(db.sql, { author_token_hash: hashOf(token) });

  const answer = await saved(await reply(post, draft({ author_name: "  " }), { token }));

  expect(answer).toMatchObject({ is_op: true, author_name: null, author_tag: (await thread(post)).post.author_tag });
});

test("c1 a pending reply raises neither, and only its author sees it", async () => {
  const post = await insertCommunityPost(db.sql, LONG_AGO);
  const before = (await thread(post)).post;
  const token = newToken();

  const answer = await saved(await reply(post, draft(), { token, app: judgedApp(0.6) }));

  expect(answer.state).toBe("pending");
  expect(await thread(post)).toMatchObject({ post: before, replies: { items: [] } });
  expect((await thread(post, token)).replies.items).toEqual([answer]);
  expect(await storedBy(token)).toMatchObject([{ moderation_source: "ai", moderation_reason: "the judge's reason" }]);
});

test("c1 a reply that the Judge or the rules refuse is COMMUNITY_CONTENT_REJECTED, and nothing is stored", async () => {
  const post = await insertCommunityPost(db.sql);
  const token = newToken();

  expect(await problem(await reply(post, draft(), { token, app: judgedApp(0.95) }))).toEqual([400, "COMMUNITY_CONTENT_REJECTED"]);
  expect(await problem(await reply(post, draft({ body: "fucking awful" }), { token }))).toEqual([400, "COMMUNITY_CONTENT_REJECTED"]);
  expect(await storedBy(token)).toEqual([]);
});

test.each([
  ["no body", { body: undefined }],
  ["a blank body", { body: "   " }],
  ["a 501-character body", { body: "x".repeat(501) }],
  ["a 1-character name", { author_name: "R" }],
  ["a malformed client_id", { client_id: "draft-1" }],
  ["a title", { title: "Best kacchi" }],
])("c1 %s is INVALID_COMMUNITY_INPUT", async (_what, overrides) => {
  expect(await problem(await reply(await insertCommunityPost(db.sql), draft(overrides)))).toEqual([400, "INVALID_COMMUNITY_INPUT"]);
});

test("c1 a body that is not JSON is INVALID_COMMUNITY_INPUT, and 500 characters are stored", async () => {
  const post = await insertCommunityPost(db.sql);

  expect(await problem(await reply(post, "{"))).toEqual([400, "INVALID_COMMUNITY_INPUT"]);
  expect((await saved(await reply(post, draft({ body: "x".repeat(500) })))).body).toHaveLength(500);
});

test("c1 a missing or malformed token, a malformed ID, and a tag on an unknown place are refused", async () => {
  const post = await insertCommunityPost(db.sql);

  expect(await problem(await reply(post, draft(), { token: null }))).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
  expect(await problem(await reply(post, draft(), { token: "short" }))).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
  expect(await problem(await reply("not-a-uuid", draft()))).toEqual([400, "INVALID_ID"]);
  expect(await problem(await reply(post, draft({ place_id: "f00d7000-0000-4000-8000-000000000001" }))))
    .toEqual([400, "COMMUNITY_PLACE_INVALID"]);
});

test.each(["off", "read_only"] as const)("c1 %s: replying is 503", async (communityMode) => {
  expect(await problem(await reply(await insertCommunityPost(db.sql), draft(), { app: appWith({ communityMode }) })))
    .toEqual([503, "COMMUNITY_UNAVAILABLE"]);
});

test("c1 a banned author gets AUTHOR_BANNED, also for a repeat", async () => {
  const post = await insertCommunityPost(db.sql);
  const token = newToken();
  const body = draft();
  await saved(await reply(post, body, { token }));
  await db.sql`INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by) VALUES (${hashOf(token)}, 'scam', 'test moderator')`;

  expect(await problem(await reply(post, body, { token }))).toEqual([403, "AUTHOR_BANNED"]);
  expect(await problem(await reply(post, draft(), { token }))).toEqual([403, "AUTHOR_BANNED"]);
  expect(await storedBy(token)).toHaveLength(1);
});

test("c2 the same client_id again is 200 with the first reply, also after the request was resolved", async () => {
  const post = await insertCommunityPost(db.sql, { type: "request" });
  const token = newToken();
  const body = draft();
  const first = await saved(await reply(post, body, { token }));
  await db.sql`UPDATE ugc.community_posts SET resolved_at = now() WHERE id = ${post}`;

  // PostgreSQL reads both IDs in any letter case.
  const again = await reply(post.toUpperCase(), draft({ client_id: body.client_id.toUpperCase(), body: "Other text" }), { token });

  expect(await saved(again, 200)).toEqual(first);
  expect(await storedBy(token)).toHaveLength(1);
});

test("c2 two simultaneous requests with one client_id store one reply: one is 201, the other 200", async () => {
  const post = await insertCommunityPost(db.sql);
  const token = newToken();
  const body = draft();
  // Another connection holds the first insert open, so both requests pass the check for a repeat before either is stored.
  const { pending } = await db.sql.begin(async (tx) => {
    await tx`LOCK TABLE ugc.community_replies IN SHARE MODE`;
    const sent = [reply(post, body, { token }), reply(post, body, { token })];
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { pending: sent };
  });
  const responses = await Promise.all(pending);

  expect(responses.map((res) => res.status).sort()).toEqual([200, 201]);
  expect(await storedBy(token)).toHaveLength(1);
  expect((await thread(post)).post.reply_count).toBe(1);
});

test("c2 the same client_id on another post is INVALID_COMMUNITY_INPUT", async () => {
  const token = newToken();
  const body = draft();
  await saved(await reply(await insertCommunityPost(db.sql), body, { token }));

  expect(await problem(await reply(await insertCommunityPost(db.sql), body, { token }))).toEqual([400, "INVALID_COMMUNITY_INPUT"]);
  expect(await storedBy(token)).toHaveLength(1);
});

test.each([
  ["deleted", { deleted_at: "2026-12-16T05:00:00Z", body: null }],
  ["purged", { purged_at: "2026-12-16T05:00:00Z", body: null }],
])("c2 a repeat of a %s reply is 404, and does not store it again", async (_what, overrides) => {
  const post = await insertCommunityPost(db.sql);
  const token = newToken();
  const body = draft();
  await insertCommunityReply(db.sql, post, { client_id: body.client_id, author_token_hash: hashOf(token), ...overrides });

  expect(await problem(await reply(post, body, { token }))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
  expect(await storedBy(token)).toHaveLength(1);
});

const DELETED = { deleted_at: "2026-12-16T05:00:00Z", title: null };

test.each([
  ["a resolved request", { type: "request", resolved_at: "2026-12-16T05:00:00Z" }],
  ["a deleted post with replies", { ...DELETED, reply_count: 1 }],
])("c3 %s is THREAD_CLOSED, for its author too", async (_what, overrides) => {
  const token = newToken();
  const post = await insertCommunityPost(db.sql, { author_token_hash: hashOf(token), ...overrides });

  for (const sender of [token, newToken()]) {
    expect(await problem(await reply(post, draft(), { token: sender }))).toEqual([409, "THREAD_CLOSED"]);
    expect(await storedBy(sender)).toEqual([]);
  }
});

test("c3 a resolved question still takes replies", async () => {
  const post = await insertCommunityPost(db.sql, { resolved_at: "2026-12-16T05:00:00Z" });

  expect((await saved(await reply(post, draft()))).state).toBe("published");
});

test.each([
  ["pending", { moderation_status: "pending" }],
  ["rejected", { moderation_status: "rejected", title: null }],
])("c3 a %s post takes no replies: 404 for others, THREAD_CLOSED for its author, who can see it", async (_what, overrides) => {
  const token = newToken();
  const post = await insertCommunityPost(db.sql, { author_token_hash: hashOf(token), ...overrides });

  expect(await problem(await reply(post, draft()))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
  expect(await problem(await reply(post, draft(), { token }))).toEqual([409, "THREAD_CLOSED"]);
  expect(await storedBy(token)).toEqual([]);
});

test("c3 an unknown post, and posts that no one can see, are 404", async () => {
  const unseen = [
    crypto.randomUUID(),
    await insertCommunityPost(db.sql, DELETED),
    await insertCommunityPost(db.sql, { purged_at: "2026-12-16T05:00:00Z", title: null }),
  ];

  for (const id of unseen) expect(await problem(await reply(id, draft()))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
});

test.each([
  ["resolved", "THREAD_CLOSED", 409, { resolved_at: "2026-12-16T05:00:00Z" }],
  ["hidden by a moderator", "COMMUNITY_ITEM_NOT_FOUND", 404, { moderation_status: "pending" }],
])("c3 a request that is %s while the Judge reads the reply takes no reply", async (_what, code, status, change) => {
  const post = await insertCommunityPost(db.sql, { type: "request" });
  const token = newToken();
  const app = judgedApp(0, () => db.sql`UPDATE ugc.community_posts SET ${db.sql(change)} WHERE id = ${post}`);

  expect(await problem(await reply(post, draft(), { token, app }))).toEqual([status, code]);
  expect(await storedBy(token)).toEqual([]);
});

test.each(["question", "request", "discussion"])("c4 a reply on a %s may hold a phone number, and then ends 60 days after it was written", async (type) => {
  const post = await insertCommunityPost(db.sql, { type });
  const token = newToken();

  const answer = await saved(await reply(post, draft({ body: "Call ০১৭০০-০০০০০০", contact_ack: true }), { token }));

  expect(answer.body).toBe("Call ০১৭০০-০০০০০০");
  expect(Date.parse(answer.expires_at!) - Date.parse(answer.created_at)).toBe(60 * 24 * 3600 * 1000);
  expect(await storedBy(token)).toMatchObject([{ has_contact_details: true }]);
});

test("c4 an allowed link counts as contact details, and plain text does not", async () => {
  const post = await insertCommunityPost(db.sql);
  const token = newToken();
  await saved(await reply(post, draft({ body: "https://m.me/cakesbyrima", contact_ack: true }), { token }));
  await saved(await reply(post, draft({ body: "About 1,200 taka", contact_ack: true }), { token }));

  expect((await storedBy(token)).map((row) => [row.body, row.has_contact_details]).sort())
    .toEqual([["About 1,200 taka", false], ["https://m.me/cakesbyrima", true]]);
});

test("c4 the contact rules hold for replies, and breaking them costs no attempt", async () => {
  const post = await insertCommunityPost(db.sql);
  const token = newToken();
  for (let i = 0; i < 4; i++) {
    expect(await problem(await reply(post, draft({ body: "Call 01700000000" }), { token }))).toEqual([400, "CONTACT_ACK_REQUIRED"]);
    expect(await problem(await reply(post, draft({ body: "https://bit.ly/cakes", contact_ack: true }), { token })))
      .toEqual([400, "COMMUNITY_LINK_NOT_ALLOWED"]);
    expect(await problem(await reply(post, draft({ author_name: "Rima 01700000000", contact_ack: true }), { token })))
      .toEqual([400, "COMMUNITY_PHONE_NOT_ALLOWED"]);
  }

  await saved(await reply(post, draft(), { token }));
});

test("c4 the Judge gets [phone] instead of the number in a reply", async () => {
  const requests: JudgeRequest[] = [];
  const app = judgedApp(0, (request) => requests.push(request));

  await saved(await reply(await insertCommunityPost(db.sql), draft({ body: "Call 01700-000000", contact_ack: true }), { app }));

  expect(requests[0]!.text).toContain("Call [phone]");
  expect(JSON.stringify(requests)).not.toContain("01700");
});

const ELEVEN_MINUTES = 11 * 60_000;

test("c5 a token can reply 10 times in 10 minutes and 50 times a day; its posts have their own limit", async () => {
  const clock = fixedClock();
  const app = appWith({ clock }); // without Valkey, so that the windows follow the test's clock
  const post = await insertCommunityPost(db.sql);
  const token = newToken();
  for (let round = 0; round < 5; round++) {
    for (let i = 0; i < 10; i++) await saved(await reply(post, draft(), { token, app }));
    const res = await reply(post, draft(), { token, app });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await problem(res)).toEqual([429, "RATE_LIMITED"]);
    clock.advance(ELEVEN_MINUTES);
  }

  const res = await reply(post, draft(), { token, app });

  expect(res.status).toBe(429);
  expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(600);
  const asked = await app.app.request(POSTS, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": newIp(), "X-Author-Token": token },
    body: JSON.stringify({ client_id: crypto.randomUUID(), district_id: "BD3026", type: "question", title: "Best kacchi?" }),
  });
  expect(asked.status).toBe(201);
});

test("c5 rotating tokens from one IP stops at 50 replies in 10 minutes and 250 a day", async () => {
  const clock = fixedClock();
  const app = appWith({ clock });
  const post = await insertCommunityPost(db.sql);
  const ip = newIp();
  for (let round = 0; round < 5; round++) {
    for (let i = 0; i < 50; i++) await saved(await reply(post, draft(), { ip, app }));
    if (round < 4) expect((await reply(post, draft(), { ip, app })).status).toBe(429);
    clock.advance(ELEVEN_MINUTES);
  }

  const res = await reply(post, draft(), { ip, app });

  expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(600);
  expect(await problem(res)).toEqual([429, "RATE_LIMITED"]);
  expect((await thread(post)).post.reply_count).toBe(250);
  await saved(await reply(post, draft(), { app }));
});
