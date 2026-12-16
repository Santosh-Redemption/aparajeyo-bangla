// POST /api/v1/food/community/posts: someone asks their district (contract v0.7 §2.7).
import { customJudge } from "thamen-bhai/ai";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  CommunityApiErrorResponseSchema, CommunityPostResponseSchema, CommunityPostsResponseSchema,
} from "../../../contract/schemas";
import { createItemModerator } from "../../community_moderation";
import { reviewerHash } from "../../reviewer";
import { createTestApp, type TestApp, type TestAppOptions } from "../support/app";
import { fixedClock } from "../support/clock";
import { insertCommunityPost } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";
import { createFileValkey, type FileValkey } from "../support/valkey";

let db: FileDb;
let valkey: FileValkey;
let t: TestApp;
const apps: TestApp[] = [];
const appWith = (options: Partial<TestAppOptions>) => {
  const app = createTestApp({ databaseUrl: db.url, communityMode: "on", ...options });
  apps.push(app);
  return app;
};

beforeAll(async () => {
  db = connectFileDb();
  valkey = await createFileValkey(1);
  t = appWith({ valkeyUrl: valkey.url });
});

afterAll(async () => {
  for (const app of apps) await app.close();
  await valkey.drop();
  await db.close();
});

const POSTS = "/api/v1/food/community/posts";
const newToken = () => `token-${crypto.randomUUID()}`;
/** What the API stores for a token. The secret is the test app's. */
const hashOf = (token: string) => reviewerHash("03".repeat(32), { token, ip: null });

let hosts = 0;
/** Another phone on another network, so that no test uses up the rate limit of the next one. */
const newIp = () => `10.0.${Math.floor(++hosts / 250)}.${(hosts % 250) + 1}`;

const draft = (overrides: Record<string, unknown> = {}) => ({
  client_id: crypto.randomUUID(), district_id: "BD3026", type: "question", title: "Where is the best kacchi?", ...overrides,
});

const post = (body: unknown, { token = newToken(), ip = newIp(), app = t }: { token?: string | null; ip?: string; app?: TestApp } = {}) =>
  app.app.request(POSTS, {
    method: "POST",
    headers: {
      "Content-Type": "application/json", "X-Forwarded-For": ip, ...(token === null ? {} : { "X-Author-Token": token }),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const created = async (res: Response) => {
  expect(res.status).toBe(201);
  return CommunityPostResponseSchema.parse(await res.json()).post;
};
const problem = async (res: Response) => [res.status, CommunityApiErrorResponseSchema.parse(await res.json()).error.code];
const storedBy = async (token: string) =>
  [...await db.sql`SELECT * FROM ugc.community_posts WHERE author_token_hash = ${hashOf(token)}`];

test("c1 a valid post is 201, and is in the feed on the next request, without a new food:epoch", async () => {
  await t.cache.bumpEpoch("before");
  const epoch = await valkey.client.get("food:epoch");
  expect(epoch).not.toBeNull();
  const token = newToken();
  const body = draft({ district_id: "BD6091", type: "request", title: "  জন্মদিনের কেক চাই ", body: " 2 pounds. ", author_name: " Imran " });

  const saved = await created(await post(body, { token }));

  expect(saved).toMatchObject({
    district_id: "BD6091", type: "request", state: "published", title: "জন্মদিনের কেক চাই", body: "2 pounds.",
    author_name: "Imran", is_mine: true, is_resolved: false, vote_count: 0, reply_count: 0, place: null,
  });
  expect(saved.editable_until).not.toBeNull();
  const feed = await t.app.request(`${POSTS}?district_id=BD6091`, { headers: { "X-Author-Token": token } });
  expect(CommunityPostsResponseSchema.parse(await feed.json())).toMatchObject({ district_post_count: 1, items: [saved] });
  expect(await valkey.client.get("food:epoch")).toBe(epoch);
});

test("c1 the row holds the token's hash and the moderation audit, and nothing is logged", async () => {
  const token = newToken();
  await created(await post(draft({ author_name: "Rahim" }), { token, ip: "203.0.113.77" }));

  const [row] = await storedBy(token);
  expect(row).toMatchObject({ moderation_status: "approved", moderation_source: "rules", moderation_degraded: null });
  for (const secret of [token, "203.0.113.77"]) expect(JSON.stringify(row)).not.toContain(secret);
  for (const text of [token, hashOf(token), "203.0.113.77", "Rahim", "kacchi"]) expect(JSON.stringify(t.logs)).not.toContain(text);
});

test.each([
  ["no token", null],
  ["a malformed token", "short"],
])("c2 %s is AUTHOR_TOKEN_REQUIRED, with no fallback to the IP address", async (_what, token) => {
  expect(await problem(await post(draft(), { token }))).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
});

test.each([
  ["a 4-character title", { title: "Cake" }],
  ["a title of 4 characters and spaces", { title: "   Cake   " }],
  ["a title of three emoji, whose JavaScript length is 6", { title: "🍕🍕🍕" }],
  ["a whitespace-only title", { title: "          " }],
  ["a 101-character title", { title: "x".repeat(101) }],
  ["no title", { title: undefined }],
  ["a 1001-character body", { body: "x".repeat(1001) }],
  ["a body with U+0000", { body: "two\0 pounds" }],
  ["a 1-character name", { author_name: "R" }],
  ["a 51-character name", { author_name: "x".repeat(51) }],
  ["an unknown type", { type: "review" }],
  ["a malformed district", { district_id: "Dhaka" }],
  ["an unknown district", { district_id: "BD9999" }],
  ["a malformed client_id", { client_id: "draft-1" }],
  ["an unknown key", { rating: 5 }],
  ["a token in the body", { reviewer_token: "author-token-0123456789" }],
])("c3 %s is INVALID_COMMUNITY_INPUT", async (_what, overrides) => {
  expect(await problem(await post(draft(overrides)))).toEqual([400, "INVALID_COMMUNITY_INPUT"]);
});

test.each(["", "{", "null", "[]"])("c3 the body %j is INVALID_COMMUNITY_INPUT", async (body) => {
  expect(await problem(await post(body))).toEqual([400, "INVALID_COMMUNITY_INPUT"]);
});

test("c3 text at its limits is stored; a blank name and an empty body are null", async () => {
  const longest = { title: "x".repeat(100), body: "x".repeat(1000), author_name: "x".repeat(50) };
  expect(await created(await post(draft(longest)))).toMatchObject(longest);

  const shortest = await created(await post(draft({ title: "Cake?", body: "  ", author_name: "  " })));
  expect(shortest).toMatchObject({ title: "Cake?", body: null, author_name: null });
});

test.each(["off", "read_only"] as const)("c6 %s: posting is 503, before anything else is checked", async (communityMode) => {
  const app = appWith({ communityMode });
  const token = newToken();

  expect(await problem(await post(draft(), { app, token }))).toEqual([503, "COMMUNITY_UNAVAILABLE"]);
  expect(await problem(await post("{", { app, token: null }))).toEqual([503, "COMMUNITY_UNAVAILABLE"]);
  expect(await storedBy(token)).toEqual([]);
});

test("c4 the same client_id again is 200 with the first post, whatever the new text says", async () => {
  const token = newToken();
  const first = await created(await post(draft({ client_id: "0b54b3a2-3a53-4f0e-9c5e-0a7a5f6f1c11" }), { token }));

  const again = await post(draft({ client_id: "0B54B3A2-3A53-4F0E-9C5E-0A7A5F6F1C11", title: "Another title" }), { token });

  expect(again.status).toBe(200);
  expect(CommunityPostResponseSchema.parse(await again.json()).post).toEqual(first);
  expect(await storedBy(token)).toHaveLength(1);
});

test("c4 two simultaneous requests with one client_id store one post: one is 201, the other 200", async () => {
  const token = newToken();
  const body = draft();
  // Another connection holds the first insert open, so both requests pass the check for a repeat before either is stored.
  const responses = await db.sql.begin(async (tx) => {
    await tx`LOCK TABLE ugc.community_posts IN SHARE MODE`;
    const pending = [post(body, { token }), post(body, { token })];
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { pending };
  }).then(({ pending }) => Promise.all(pending));

  expect(responses.map((res) => res.status).sort()).toEqual([200, 201]);
  const ids = await Promise.all(responses.map(async (res) => CommunityPostResponseSchema.parse(await res.json()).post.id));
  expect(new Set(ids).size).toBe(1);
  expect(await storedBy(token)).toHaveLength(1);
});

test("c4 another author may use the same client_id", async () => {
  const body = draft();

  const [a, b] = [await created(await post(body)), await created(await post(body))];

  expect(a.id).not.toBe(b.id);
});

test.each([
  ["deleted", { deleted_at: "2026-12-16T05:00:00Z", title: null }],
  ["purged", { purged_at: "2026-12-16T05:00:00Z", title: null }],
])("c4 a repeat of a %s post is 404, and does not store it again", async (_what, overrides) => {
  const token = newToken();
  const body = draft();
  await insertCommunityPost(db.sql, { client_id: body.client_id, author_token_hash: hashOf(token), ...overrides });

  expect(await problem(await post(body, { token }))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
  expect(await storedBy(token)).toHaveLength(1);
});

// Links and phone numbers: community.contact.test.ts.
test.each([
  ["profanity in the title", { title: "What the fuck is this kacchi" }, "COMMUNITY_CONTENT_REJECTED"],
  ["a tagged place, until C-12 can check it", { place_id: "f00d7000-0000-4000-8000-000000000001" }, "COMMUNITY_PLACE_INVALID"],
])("%s is refused and not stored", async (_what, overrides, code) => {
  const token = newToken();

  expect(await problem(await post(draft(overrides), { token }))).toEqual([400, code]);
  expect(await storedBy(token)).toEqual([]);
});

const MINUTE = 60_000;

test("c5 the fourth post in 10 minutes is 429 with Retry-After, on any network; another token there can post", async () => {
  const token = newToken();
  for (let i = 0; i < 3; i++) await created(await post(draft(), { token }));
  const ip = newIp();

  const res = await post(draft(), { token, ip });

  const retryAfter = Number(res.headers.get("Retry-After"));
  expect(await problem(res)).toEqual([429, "RATE_LIMITED"]);
  expect(retryAfter).toBeGreaterThan(0);
  expect(retryAfter).toBeLessThanOrEqual(600);
  expect(await storedBy(token)).toHaveLength(3);
  await created(await post(draft(), { ip }));
});

test("c5 new tokens do not get around the limit of a network: 15 posts in 10 minutes", async () => {
  const ip = newIp();
  for (let i = 0; i < 15; i++) await created(await post(draft(), { ip }));

  expect(await problem(await post(draft(), { ip }))).toEqual([429, "RATE_LIMITED"]);
  await created(await post(draft()));
});

test("c5 a token can post 10 times a day, and attempts that were refused do not count towards the day", async () => {
  const clock = fixedClock();
  const app = appWith({ clock }); // without Valkey, so that the windows follow the test's clock
  const token = newToken();
  const attempt = () => post(draft(), { token, app });
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 3; i++) await created(await attempt());
    for (let i = 0; i < 5; i++) expect((await attempt()).status).toBe(429);
    clock.advance(11 * MINUTE);
  }
  await created(await attempt()); // the tenth

  const res = await attempt();

  expect(res.status).toBe(429);
  expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(600);
  clock.advance(24 * 60 * MINUTE);
  await created(await attempt());
});

test("c5 text that the rules refuse costs no attempt", async () => {
  const token = newToken();
  for (let i = 0; i < 4; i++) expect((await post(draft({ body: "Call 01700000000" }), { token })).status).toBe(400);

  await created(await post(draft(), { token }));
});

test("c5 the rate-limit keys name the action and the window, expire, and hold no raw token or IP", async () => {
  const [token, ip] = [newToken(), "203.0.113.78"];
  await created(await post(draft(), { token, ip }));

  const keys = await valkey.client.keys("food:ratelimit:*");

  expect(keys.filter((key) => key.endsWith(hashOf(token))).sort()).toEqual([
    `food:ratelimit:community-post:10m:token:${hashOf(token)}`, `food:ratelimit:community-post:1d:token:${hashOf(token)}`,
  ]);
  for (const key of keys) {
    expect(key).toMatch(/^food:ratelimit:community-post:(10m|1d):(token|ip):[0-9a-f]{64}$/);
    expect(await valkey.client.ttl(key)).toBeGreaterThan(0);
  }
});

test("C-04 c7 a judged post writes nothing to Valkey except its rate limits: the verdict stays in memory", async () => {
  let calls = 0;
  const judge = customJudge("fake:judge", () => {
    calls++;
    return { violation: false, confidence: 0.9, reason: "a question" };
  });
  const app = appWith({ valkeyUrl: valkey.url, itemModerator: createItemModerator({ judges: [judge] }) });
  const others = async () => (await valkey.client.keys("*")).filter((key) => !key.startsWith("food:ratelimit:")).sort();
  const before = await others();

  await created(await post(draft(), { app }));
  await created(await post(draft(), { app }));

  expect(calls).toBe(1);
  expect(await others()).toEqual(before);
});

const ban = (token: string, expiresAt: string | null) => db.sql`
  INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by, expires_at)
  VALUES (${hashOf(token)}, 'scam', 'test moderator', ${expiresAt})`;

test.each([
  ["without an end", null],
  ["that has not ended", "2999-01-01T00:00:00Z"],
])("c7 a ban %s answers AUTHOR_BANNED and nothing is stored", async (_what, expiresAt) => {
  const token = newToken();
  await ban(token, expiresAt);

  const res = await post(draft(), { token });

  expect(res.status).toBe(403);
  const { error } = CommunityApiErrorResponseSchema.parse(await res.json());
  expect(error.code).toBe("AUTHOR_BANNED");
  expect(error.message).not.toContain("scam");
  expect(await storedBy(token)).toEqual([]);
});

test("c7 an expired ban does not block, unless another one still holds", async () => {
  const token = newToken();
  await ban(token, "2026-01-01T00:00:00Z");
  await created(await post(draft(), { token }));

  await ban(token, null);

  expect(await problem(await post(draft(), { token }))).toEqual([403, "AUTHOR_BANNED"]);
});

test("c7 a banned author cannot repeat an earlier post either", async () => {
  const token = newToken();
  const body = draft();
  await created(await post(body, { token }));
  await ban(token, null);

  expect(await problem(await post(body, { token }))).toEqual([403, "AUTHOR_BANNED"]);
});
