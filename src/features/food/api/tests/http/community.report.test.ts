// POST /api/v1/food/community/{posts|replies}/:id/report: reports and auto-hide (contract v0.7 §2.7, ADR-F13).
import { afterAll, beforeAll, expect, test } from "vitest";
import { CommunityApiErrorResponseSchema, CommunityPostDetailSchema, CommunityPostsResponseSchema } from "../../../contract/schemas";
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
const COMMUNITY = "/api/v1/food/community";
const newToken = () => `token-${crypto.randomUUID()}`;
/** What the API stores for a token. The secret is the test app's. */
const hashOf = (token: string) => reviewerHash("03".repeat(32), { token, ip: null });

let hosts = 0;
/** Another network each time, so that no test uses up the rate limit of the next one. */
const newIp = () => `10.5.${Math.floor(++hosts / 250)}.${(hosts % 250) + 1}`;

interface Sender {
  token?: string | null;
  /** Null: no address is known. */
  ip?: string | null;
  app?: TestApp;
  body?: unknown;
}
const report = (kind: Kind, id: string, { token = newToken(), ip = newIp(), app = t, body = { reason: "spam" } }: Sender = {}) =>
  app.app.request(`${COMMUNITY}/${kind}/${id}/report`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(ip === null ? {} : { "X-Forwarded-For": ip }),
      ...(token === null ? {} : { "X-Author-Token": token }),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const reported = async (res: Response) => {
  expect(res.status).toBe(204);
  expect(await res.text()).toBe("");
};
const problem = async (res: Response) => [res.status, CommunityApiErrorResponseSchema.parse(await res.json()).error.code];

const insert = async (kind: Kind, overrides: Overrides = {}) =>
  kind === "posts"
    ? insertCommunityPost(db.sql, overrides)
    : insertCommunityReply(db.sql, await insertCommunityPost(db.sql), overrides);
const statusOf = async (kind: Kind, id: string) =>
  (await db.sql`SELECT moderation_status FROM ${db.sql(`ugc.community_${kind}`)} WHERE id = ${id}`)[0]!.moderation_status;
const reportsOf = (id: string) => db.sql`
  SELECT reporter_token_hash, reporter_ip_hash, reason, created_at FROM ugc.community_reports
  WHERE post_id = ${id} OR reply_id = ${id} ORDER BY created_at`;

test.each(KINDS)("c1 %s: the third report from a third token and a third network hides the item", async (kind) => {
  const author = newToken();
  const id = await insert(kind, { author_token_hash: hashOf(author) });

  await reported(await report(kind, id));
  await reported(await report(kind, id));
  expect(await statusOf(kind, id)).toBe("approved");
  await reported(await report(kind, id));

  expect(await statusOf(kind, id)).toBe("pending");
  expect(await problem(await report(kind, id))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
  expect(await reportsOf(id)).toHaveLength(3);
});

test("c1 a hidden post leaves the feed and the count, and its author sees it as pending", async () => {
  const author = newToken();
  const id = await insertCommunityPost(db.sql, { district_id: "BD2015", author_token_hash: hashOf(author) });
  for (let i = 0; i < 3; i++) await reported(await report("posts", id));
  const read = (path: string, token: string) => t.app.request(`${COMMUNITY}/posts${path}`, { headers: { "X-Author-Token": token } });

  const feed = CommunityPostsResponseSchema.parse(await (await read("?district_id=BD2015", newToken())).json());
  expect(feed).toMatchObject({ district_post_count: 0, items: [] });
  expect((await read(`/${id}`, newToken())).status).toBe(404);
  const mine = CommunityPostsResponseSchema.parse(await (await read("?district_id=BD2015&mine=true", author)).json());
  expect(mine.items).toMatchObject([{ id, state: "pending" }]);
});

test.each(KINDS)("c2 %s: three tokens on one network do not hide it, nor does one token on three networks", async (kind) => {
  const ip = newIp();
  const sameNetwork = await insert(kind);
  for (let i = 0; i < 4; i++) await reported(await report(kind, sameNetwork, { ip }));
  expect(await statusOf(kind, sameNetwork)).toBe("approved");
  expect(await reportsOf(sameNetwork)).toHaveLength(4);

  const token = newToken();
  const sameToken = await insert(kind);
  for (let i = 0; i < 4; i++) await reported(await report(kind, sameToken, { token }));
  expect(await statusOf(kind, sameToken)).toBe("approved");
  expect(await reportsOf(sameToken)).toHaveLength(1);
});

test("c2 reports without a known address never add up to a network", async () => {
  const id = await insert("posts");
  for (let i = 0; i < 2; i++) await reported(await report("posts", id));

  for (let i = 0; i < 2; i++) await reported(await report("posts", id, { ip: null }));

  expect(await statusOf("posts", id)).toBe("approved");
  expect((await reportsOf(id)).map((row) => row.reporter_ip_hash === null)).toEqual([false, false, true, true]);
});

test.each(KINDS)("c2 %s: a repeat replaces the reason, the network and the time of the first report", async (kind) => {
  const token = newToken();
  const id = await insert(kind);
  await reported(await report(kind, id, { token, body: { reason: "spam" } }));
  const [first] = await reportsOf(id);

  await reported(await report(kind, id, { token, body: { reason: "scam" } }));

  const [repeat, ...others] = await reportsOf(id);
  expect(others).toEqual([]);
  expect(repeat).toMatchObject({ reason: "scam", reporter_token_hash: hashOf(token) });
  expect(repeat!.reporter_ip_hash).not.toBe(first!.reporter_ip_hash);
  expect(repeat!.created_at.getTime()).toBeGreaterThan(first!.created_at.getTime());
});

test("c2 only hashes are stored: neither the token nor the address", async () => {
  const [token, ip] = [newToken(), newIp()];
  const id = await insert("posts");
  await reported(await report("posts", id, { token, ip }));

  const stored = JSON.stringify(await db.sql`SELECT * FROM ugc.community_reports WHERE post_id = ${id}`);
  expect(stored).not.toContain(token);
  expect(stored).not.toContain(ip);
});

test.each(KINDS)("c3 %s: an immune item stays published, and its reports are still recorded", async (kind) => {
  const id = await insert(kind, { report_immune: true });

  for (let i = 0; i < 5; i++) await reported(await report(kind, id));

  expect(await statusOf(kind, id)).toBe("approved");
  expect(await reportsOf(id)).toHaveLength(5);
});

test.each(KINDS)("c3 %s: reports from before reports_counted_from no longer count, and a repeat counts again", async (kind) => {
  const id = await insert(kind);
  const early = [newToken(), newToken()];
  for (const token of early) await reported(await report(kind, id, { token }));
  await db.sql`UPDATE ${db.sql(`ugc.community_${kind}`)} SET reports_counted_from = now() WHERE id = ${id}`;

  for (let i = 0; i < 2; i++) await reported(await report(kind, id));
  expect(await statusOf(kind, id)).toBe("approved");

  await reported(await report(kind, id, { token: early[0] }));
  expect(await statusOf(kind, id)).toBe("pending");
});

test.each(KINDS)("c4 %s: an own item is OWN_ITEM_NOT_ALLOWED", async (kind) => {
  const token = newToken();
  const id = await insert(kind, { author_token_hash: hashOf(token) });

  expect(await problem(await report(kind, id, { token }))).toEqual([403, "OWN_ITEM_NOT_ALLOWED"]);
  expect(await reportsOf(id)).toHaveLength(0);
});

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
const NOW = "2026-12-16T05:00:00Z";

test.each(KINDS)("c4 %s: a report of a pending, rejected, deleted, purged, expired or unknown item is 404", async (kind) => {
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
    expect(await problem(await report(kind, id))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
    expect(await reportsOf(id)).toHaveLength(0);
  }
});

test("c4 a reply in a hidden or expired thread cannot be reported", async () => {
  const hidden = await insertCommunityReply(db.sql, await insertCommunityPost(db.sql, { moderation_status: "pending" }));
  const request = await insertCommunityPost(db.sql, { type: "request" });
  const expired = await insertCommunityReply(db.sql, request);
  await db.sql`UPDATE ugc.community_posts SET last_activity_at = ${daysAgo(61)} WHERE id = ${request}`;

  for (const id of [hidden, expired]) expect(await problem(await report("replies", id))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
});

test("c5 hiding a reply lowers reply_count and moves the activity back", async () => {
  const at = (hour: number) => ({ created_at: `2026-12-15T0${hour}:00:00Z` });
  const post = await insertCommunityPost(db.sql, { ...at(1), last_activity_at: at(1).created_at });
  await insertCommunityReply(db.sql, post, at(2));
  const reply = await insertCommunityReply(db.sql, post, at(3));
  const detail = async () =>
    CommunityPostDetailSchema.parse(await (await t.app.request(`${COMMUNITY}/posts/${post}`)).json());
  expect((await detail()).post).toMatchObject({ reply_count: 2, last_activity_at: "2026-12-15T09:00:00+06:00" });

  for (let i = 0; i < 3; i++) await reported(await report("replies", reply));

  const after = await detail();
  expect(after.post).toMatchObject({ reply_count: 1, last_activity_at: "2026-12-15T08:00:00+06:00" });
  expect(after.replies.items.map((item) => item.id)).not.toContain(reply);
});

test("a report needs an open community, a token, a UUID and a known reason, in that order of checks", async () => {
  for (const kind of KINDS) {
    const id = await insert(kind);
    for (const communityMode of ["off", "read_only"] as const) {
      expect(await problem(await report(kind, id, { app: appWith({ communityMode }), token: null }))).toEqual([503, "COMMUNITY_UNAVAILABLE"]);
    }
    for (const token of [null, "short"]) expect(await problem(await report(kind, id, { token }))).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
    expect(await problem(await report(kind, "not-a-uuid"))).toEqual([400, "INVALID_ID"]);
    for (const body of ["not json", "", {}, { reason: "boring" }, { reason: null }, { reason: "spam", note: "x" }, []]) {
      expect(await problem(await report(kind, id, { body }))).toEqual([400, "INVALID_COMMUNITY_INPUT"]);
    }
    for (const reason of ["spam", "scam", "abuse", "private_info", "other"]) {
      await reported(await report(kind, await insert(kind), { body: { reason } }));
    }
    expect(await reportsOf(id)).toHaveLength(0);
  }
});

test("a banned author cannot report", async () => {
  const token = newToken();
  await db.sql`INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by) VALUES (${hashOf(token)}, 'scam', 'test moderator')`;

  expect(await problem(await report("posts", await insert("posts"), { token }))).toEqual([403, "AUTHOR_BANNED"]);
});

test("a token has 10 reports a day and an IP 50, posts and replies together", async () => {
  const token = newToken();
  for (let i = 0; i < 10; i++) {
    const kind = KINDS[i % 2]!;
    await reported(await report(kind, await insert(kind), { token }));
  }
  const res = await report("posts", await insert("posts"), { token });
  expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(600); // a day's window, not 10 minutes
  expect(await problem(res)).toEqual([429, "RATE_LIMITED"]);

  const ip = newIp();
  const immune = await insert("posts", { report_immune: true });
  for (let i = 0; i < 50; i++) await reported(await report("posts", immune, { ip }));
  expect(await problem(await report("posts", immune, { ip }))).toEqual([429, "RATE_LIMITED"]);
});

test.each(KINDS)("%s: simultaneous reports hide at the third, and one token's simultaneous repeats count once", async (kind) => {
  for (let round = 0; round < 10; round++) {
    const id = await insert(kind);
    const answers = await Promise.all(Array.from({ length: 3 }, () => report(kind, id)));
    expect(answers.map((res) => res.status)).toEqual([204, 204, 204]);
    expect(await statusOf(kind, id)).toBe("pending");
  }

  const id = await insert(kind);
  const token = newToken();
  const repeats = await Promise.all(Array.from({ length: 8 }, () => report(kind, id, { token })));
  expect(repeats.map((res) => res.status)).toEqual(Array(8).fill(204));
  expect(await reportsOf(id)).toHaveLength(1);
  await reported(await report(kind, id));
  expect(await statusOf(kind, id)).toBe("approved");
});
