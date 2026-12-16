// GET /api/v1/food/community/posts: the posts of one district (contract v0.7 §2.7).
import { afterAll, beforeAll, expect, test } from "vitest";
import { CommunityApiErrorResponseSchema, CommunityPostsResponseSchema, CommunityRepliesResponseSchema } from "../../../contract/schemas";
import type { CommunityMode, CommunityPostsResponse } from "../../../types";
import { reviewerHash } from "../../reviewer";
import { CLOSED_DATABASE_URL, createTestApp, type TestApp } from "../support/app";
import { insertCommunityPost, insertCommunityReply } from "../support/fixtures";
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

const idsOf = async (t: TestApp, query: string) => (await listOk(t, query)).items.map((post) => post.id);

test("C-08 c1 type and open=true each narrow the feed, and narrow it together", async () => {
  const resolved_at = "2026-12-16T04:00:00Z";
  const add = (type: string, overrides = {}) => insertCommunityPost(db.sql, { district_id: "BD1009", type, ...overrides });
  const question = await add("question");
  const request = await add("request");
  const discussion = await add("discussion");
  const answered = await add("question", { resolved_at });
  const fulfilled = await add("request", { resolved_at });
  const t = appIn("on");
  const filtered = async (filters: string) => new Set(await idsOf(t, `?district_id=BD1009${filters}`));

  expect(await filtered("")).toEqual(new Set([question, request, discussion, answered, fulfilled]));
  expect(await filtered("&type=question")).toEqual(new Set([question, answered]));
  expect(await filtered("&type=discussion")).toEqual(new Set([discussion]));
  expect(await filtered("&open=true")).toEqual(new Set([question, request]));
  expect(await filtered("&type=request&open=true")).toEqual(new Set([request]));
  expect(await filtered("&type=discussion&open=true")).toEqual(new Set());
});

// Off as well, like c5.
test.each([
  "type=review", "type=", "type=question&type=request", "open=false", "open=1", "mine=false", "sort=oldest", "sort=",
  "limit=0", "limit=51", "limit=1e1", "cursor=", "cursor=not-a-cursor",
])("C-08 c1 %s is INVALID_QUERY", async (query) => {
  for (const mode of ["off", "on"] as const) {
    const res = await list(appIn(mode), `?district_id=BD3026&${query}`);

    expect(res.status).toBe(400);
    expect(CommunityApiErrorResponseSchema.parse(await res.json()).error.code).toBe("INVALID_QUERY");
  }
});

/** Every post of a listing, page by page, and how many pages it took. */
async function readPages(t: TestApp, query: string) {
  const ids: string[] = [];
  let pages = 0;
  for (let cursor: string | null = null; pages === 0 || cursor !== null; pages++) {
    const page: CommunityPostsResponse = await listOk(t, `${query}${cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`}`);
    ids.push(...page.items.map((post) => post.id));
    cursor = page.next_cursor;
  }
  return { ids, pages };
}

/** Posts with every kind of tie. Times differ by microseconds, which the responses do not show. */
async function insertTiedPosts(district: string) {
  const rows = Array.from({ length: 12 }, (_, n) => ({
    id: crypto.randomUUID(),
    votes: n % 2,
    created: `2026-12-10T08:00:00.00000${n % 3}Z`,
    activity: `2026-12-11T08:00:00.00000${Math.floor(n / 6)}Z`,
  }));
  for (const { id, votes, created, activity } of rows) {
    await insertCommunityPost(db.sql, { id, district_id: district, vote_count: votes });
    // As text: the driver would round a timestamp parameter to a millisecond.
    await db.sql`UPDATE ugc.community_posts
      SET created_at = ${created}::text::timestamptz, last_activity_at = ${activity}::text::timestamptz WHERE id = ${id}`;
  }
  return rows;
}
type TiedPost = Awaited<ReturnType<typeof insertTiedPosts>>[number];

test.each([
  { sort: "activity", district: "BD1042", keysOf: (p: TiedPost) => [p.activity, p.created] },
  { sort: "newest", district: "BD1006", keysOf: (p: TiedPost) => [p.created] },
  { sort: "top", district: "BD1078", keysOf: (p: TiedPost) => [p.votes, p.created] },
])("C-08 c2 sort=$sort is complete and in order over three pages, whatever ties", async ({ sort, district, keysOf }) => {
  const rows = await insertTiedPosts(district);
  const expected = rows.toSorted((a, b) => {
    const [x, y] = [keysOf(a), keysOf(b)];
    const i = x.findIndex((key, n) => key !== y[n]);
    return i >= 0 ? (x[i]! > y[i]! ? -1 : 1) : a.id < b.id ? -1 : 1;
  }).map((p) => p.id);
  const t = appIn("on");

  expect(await readPages(t, `?district_id=${district}&sort=${sort}&limit=5`)).toEqual({ ids: expected, pages: 3 });
  // A last page that is exactly full is still the last.
  expect((await readPages(t, `?district_id=${district}&sort=${sort}&limit=4`)).pages).toBe(3);
  if (sort === "activity") expect(await idsOf(t, `?district_id=${district}`)).toEqual(expected);
});

test("C-08 c2 a page has 20 posts unless limit says otherwise, and the filters hold on every page", async () => {
  for (let i = 0; i < 21; i++) {
    await insertCommunityPost(db.sql, { district_id: "BD1079", type: "request" });
    await insertCommunityPost(db.sql, { district_id: "BD1079", type: "question" });
  }
  const t = appIn("on");

  const first = await listOk(t, "?district_id=BD1079&type=request");
  expect(first.items).toHaveLength(20);
  const second = await listOk(t, `?district_id=BD1079&type=request&cursor=${first.next_cursor}`);
  expect(second.items.map((post) => post.type)).toEqual(["request"]);
  expect(second.next_cursor).toBeNull();
  expect(first.items.map((post) => post.id)).not.toContain(second.items[0]!.id);
});

test("C-08 c3 a cursor is refused by every other sort and by the replies, and the other way round", async () => {
  for (let i = 0; i < 2; i++) await insertCommunityPost(db.sql, { district_id: "BD2003" });
  const post = await insertCommunityPost(db.sql, { district_id: "BD2003" });
  for (let i = 0; i < 2; i++) await insertCommunityReply(db.sql, post);
  const t = appIn("on");
  const replies = (query: string) => t.app.request(`/api/v1/food/community/posts/${post}/replies${query}`);
  const refused = async (res: Response) => {
    expect(res.status).toBe(400);
    expect(CommunityApiErrorResponseSchema.parse(await res.json()).error.code).toBe("INVALID_QUERY");
  };

  for (const sort of ["activity", "newest", "top"]) {
    const { next_cursor: cursor } = await listOk(t, `?district_id=BD2003&limit=1&sort=${sort}`);
    for (const other of ["activity", "newest", "top"]) {
      const query = `?district_id=BD2003&sort=${other}&cursor=${cursor}`;
      if (other === sort) await listOk(t, query);
      else await refused(await list(t, query));
    }
    // No sort is sort=activity.
    if (sort !== "activity") await refused(await list(t, `?district_id=BD2003&cursor=${cursor}`));
    await refused(await replies(`?cursor=${cursor}`));
  }
  const { next_cursor: ofReplies } = CommunityRepliesResponseSchema.parse(await (await replies("?limit=1")).json());
  await refused(await list(t, `?district_id=BD2003&cursor=${ofReplies}`));
});

const newToken = () => `token-${crypto.randomUUID()}`;
/** What the API stores for a token. The secret is the test app's. */
const hashOf = (token: string) => reviewerHash("03".repeat(32), { token, ip: null });
const listAs = (t: TestApp, token: string, query: string, headers = {}) =>
  t.app.request(`/api/v1/food/community/posts${query}`, { headers: { "X-Author-Token": token, ...headers } });
const listOkAs = async (t: TestApp, token: string, query: string) => {
  const res = await listAs(t, token, query);
  expect(res.status).toBe(200);
  return CommunityPostsResponseSchema.parse(await res.json());
};
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
const NOW = "2026-12-16T05:00:00Z";

test("C-08 c4 mine=true lists the author's published, pending and removed posts of the district, and no others", async () => {
  const token = newToken();
  const own = { district_id: "BD2013", author_token_hash: hashOf(token) };
  const at = (hour: number) => ({ last_activity_at: `2026-12-15T0${hour}:00:00Z`, created_at: `2026-12-15T0${hour}:00:00Z` });
  const published = await insertCommunityPost(db.sql, { ...own, ...at(1) });
  const pending = await insertCommunityPost(db.sql, { ...own, ...at(2), type: "discussion", moderation_status: "pending" });
  // Text that someone left in a rejected row is not sent either.
  const removed = await insertCommunityPost(db.sql, { ...own, ...at(3), moderation_status: "rejected", author_name: "Rahim" });
  await insertCommunityPost(db.sql, { ...own, deleted_at: NOW, title: null, reply_count: 1 });
  await insertCommunityPost(db.sql, { ...own, purged_at: NOW, title: null, moderation_status: "rejected" });
  await insertCommunityPost(db.sql, { ...own, district_id: "BD6091" });
  await insertCommunityPost(db.sql, { district_id: "BD2013" });
  const t = appIn("on");

  const mine = await listOkAs(t, token, "?district_id=BD2013&mine=true");

  expect(mine.items.map((post) => [post.id, post.state, post.is_mine]))
    .toEqual([[removed, "removed", true], [pending, "pending", true], [published, "published", true]]);
  expect(mine.items[0]).toMatchObject({ title: null, body: null, author_name: null, author_tag: null });
  expect(mine.district_post_count).toBe(2);
  const idsAs = async (who: string, query: string) =>
    (await listOkAs(t, who, `?district_id=BD2013&mine=true${query}`)).items.map((post) => post.id);
  expect(await idsAs(token, "&type=discussion")).toEqual([pending]);
  expect(await idsAs(token, "&open=true")).toEqual([published]); // open=true means published ones
  expect(await idsAs(newToken(), "")).toEqual([]);

  const first = await listOkAs(t, token, "?district_id=BD2013&mine=true&sort=newest&limit=2");
  const rest = await idsAs(token, `&sort=newest&limit=2&cursor=${first.next_cursor}`);
  expect([...first.items.map((post) => post.id), ...rest]).toEqual([removed, pending, published]);
});

// Off as well, like c5: the answer is about the request, not about the community.
test.each(["on", "read_only", "off"] as const)("C-08 c4 %s: mine=true without a valid token is AUTHOR_TOKEN_REQUIRED", async (mode) => {
  const t = appIn(mode);
  for (const res of [await list(t, "?district_id=BD3026&mine=true"), await listAs(t, "short", "?district_id=BD3026&mine=true")]) {
    expect(res.status).toBe(400);
    expect(CommunityApiErrorResponseSchema.parse(await res.json()).error.code).toBe("AUTHOR_TOKEN_REQUIRED");
    expect(res.headers.get("Cache-Control")).toBe("private, no-cache");
    expect(new Set(res.headers.get("Vary")!.split(", "))).toEqual(new Set(["Origin", "X-Author-Token"]));
  }
});

test("C-08 c5 a deleted post stays in the feed without its text while it has a reply, but not with open or mine", async () => {
  const token = newToken();
  const post = await insertCommunityPost(db.sql, { district_id: "BD2019", body: "Any ideas?", author_name: "Rahim", author_token_hash: hashOf(token) });
  const replyToken = newToken();
  const reply = await insertCommunityReply(db.sql, post, { author_token_hash: hashOf(replyToken) });
  await insertCommunityPost(db.sql, { district_id: "BD2019", deleted_at: NOW, title: null }); // no replies
  await insertCommunityPost(db.sql, { district_id: "BD2019", deleted_at: NOW, title: null, reply_count: 1, moderation_status: "rejected" });
  await insertCommunityPost(db.sql, { district_id: "BD2019", deleted_at: NOW, purged_at: NOW, title: null, reply_count: 1 });
  const t = appIn("on");
  const remove = async (path: string, who: string) =>
    expect((await t.app.request(`/api/v1/food/community${path}`, { method: "DELETE", headers: { "X-Author-Token": who } })).status).toBe(204);

  await remove(`/posts/${post}`, token);

  const feed = await listOk(t, "?district_id=BD2019");
  expect(feed.district_post_count).toBe(0);
  expect(feed.items).toHaveLength(1);
  expect(feed.items[0]).toMatchObject({ id: post, state: "deleted", title: null, body: null, author_name: null, author_tag: null, reply_count: 1 });
  for (const sort of ["newest", "top"]) expect(await idsOf(t, `?district_id=BD2019&sort=${sort}`)).toEqual([post]);
  expect(await idsOf(t, "?district_id=BD2019&type=question")).toEqual([post]);
  expect(await idsOf(t, "?district_id=BD2019&open=true")).toEqual([]);
  expect((await listOkAs(t, token, "?district_id=BD2019&mine=true")).items).toEqual([]);

  await remove(`/replies/${reply}`, replyToken);
  expect(await idsOf(t, "?district_id=BD2019")).toEqual([]);
});

test("C-08 c6 district_post_count counts the public posts, whatever the filters, the page or the reader", async () => {
  const token = newToken();
  const own = { district_id: "BD2075", author_token_hash: hashOf(token) };
  for (const type of ["question", "request", "discussion"]) await insertCommunityPost(db.sql, { ...own, type });
  await insertCommunityPost(db.sql, { ...own, resolved_at: NOW });
  await insertCommunityPost(db.sql, { ...own, type: "request", created_at: daysAgo(90), last_activity_at: daysAgo(59) });
  const notCounted: Parameters<typeof insertCommunityPost>[1][] = [
    { moderation_status: "pending" }, { moderation_status: "rejected", title: null }, { deleted_at: NOW, title: null },
    { deleted_at: NOW, title: null, reply_count: 2 }, { purged_at: NOW, title: null },
    { type: "request", created_at: daysAgo(90), last_activity_at: daysAgo(61) },
  ];
  for (const overrides of notCounted) await insertCommunityPost(db.sql, { ...own, ...overrides });
  const t = appIn("on");

  const { next_cursor: cursor } = await listOk(t, "?district_id=BD2075&limit=1");
  for (const filters of ["", "&type=discussion", "&open=true", "&mine=true", "&mine=true&open=true&type=request", "&sort=top&limit=1", `&cursor=${cursor}`]) {
    expect([filters, (await listOkAs(t, token, `?district_id=BD2075${filters}`)).district_post_count]).toEqual([filters, 5]);
  }
});

test("C-08 c6 an expired request is in no listing, so that none shows more posts than are counted", async () => {
  const token = newToken();
  const old = { created_at: daysAgo(61), last_activity_at: daysAgo(61) };
  const own = { district_id: "BD2084", author_token_hash: hashOf(token), ...old };
  await insertCommunityPost(db.sql, { ...own, type: "request" });
  const question = await insertCommunityPost(db.sql, { ...own, type: "question" });
  const t = appIn("on");

  for (const filters of ["", "&open=true", "&mine=true"]) {
    expect((await listOkAs(t, token, `?district_id=BD2084${filters}`)).items.map((post) => post.id)).toEqual([question]);
  }
});

test("C-08 every filtered, sorted and later page has an ETag of its reader's own, and revalidates with it", async () => {
  const token = newToken();
  for (const type of ["question", "request", "discussion"]) {
    await insertCommunityPost(db.sql, { district_id: "BD2030", type, author_token_hash: hashOf(token) });
  }
  const t = appIn("on");
  const { next_cursor: cursor } = await listOk(t, "?district_id=BD2030&limit=1");

  for (const filters of ["&type=request", "&open=true", "&mine=true", "&sort=top", `&limit=1&cursor=${cursor}`]) {
    const query = `?district_id=BD2030${filters}`;
    const res = await listAs(t, token, query);
    const etag = res.headers.get("ETag")!;
    expect(etag).toMatch(/^W\/"/);
    const again = await listAs(t, token, query, { "If-None-Match": etag });
    expect(again.status).toBe(304);
    for (const answer of [res, again]) {
      expect(answer.headers.get("Cache-Control")).toBe("private, no-cache");
      expect(new Set(answer.headers.get("Vary")!.split(", "))).toEqual(new Set(["Origin", "X-Author-Token"]));
    }
    expect((await listAs(t, newToken(), query, { "If-None-Match": etag })).status).toBe(200);
  }
  // Two empty answers have the same body, and still belong to their readers.
  const empty = "?district_id=BD2030&mine=true";
  expect((await listAs(t, newToken(), empty)).headers.get("ETag")).not.toBe((await listAs(t, newToken(), empty)).headers.get("ETag"));
});
