// PATCH and DELETE /api/v1/food/community/posts/:id and …/replies/:id: authors control their own items (contract
// v0.7 §2.7).
import { customJudge, type JudgeRequest } from "thamen-bhai/ai";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  CommunityApiErrorResponseSchema, CommunityPostResponseSchema, CommunityReplyResponseSchema,
} from "../../../contract/schemas";
import { createItemModerator } from "../../community_moderation";
import { reviewerHash } from "../../reviewer";
import { createTestApp, type TestApp, type TestAppOptions } from "../support/app";
import { fixedClock } from "../support/clock";
import { insertCommunityPost, insertCommunityReply, insertPlace } from "../support/fixtures";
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
const KINDS = ["posts", "replies"] as const;
const newToken = () => `token-${crypto.randomUUID()}`;
/** What the API stores for a token. The secret is the test app's. */
const hashOf = (token: string) => reviewerHash("03".repeat(32), { token, ip: null });

let hosts = 0;
/** Another network each time, so that no test uses up the rate limit of the next one. */
const newIp = () => `10.3.${Math.floor(++hosts / 250)}.${(hosts % 250) + 1}`;

interface Sender {
  token?: string | null;
  ip?: string;
  app?: TestApp;
}
const send = (method: "PATCH" | "DELETE", path: string, body: unknown, { token = newToken(), ip = newIp(), app = t }: Sender) =>
  app.app.request(`/api/v1/food/community/${path}`, {
    method,
    headers: {
      "Content-Type": "application/json", "X-Forwarded-For": ip, ...(token === null ? {} : { "X-Author-Token": token }),
    },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
const edit = (kind: Kind, id: string, body: unknown, sender: Sender = {}) => send("PATCH", `${kind}/${id}`, body, sender);

const savedPost = async (res: Response) => {
  expect(res.status).toBe(200);
  return CommunityPostResponseSchema.parse(await res.json()).post;
};
const savedReply = async (res: Response) => {
  expect(res.status).toBe(200);
  return CommunityReplyResponseSchema.parse(await res.json()).reply;
};
const problem = async (res: Response) => [res.status, CommunityApiErrorResponseSchema.parse(await res.json()).error.code];

type Overrides = Record<string, string | number | boolean | null>;
const insert = async (kind: Kind, token: string, overrides: Overrides = {}) => {
  const own = { author_token_hash: hashOf(token), ...overrides };
  return kind === "posts"
    ? insertCommunityPost(db.sql, own)
    : insertCommunityReply(db.sql, await insertCommunityPost(db.sql), own);
};
const stored = async (kind: Kind, id: string) => {
  const [row] = await db.sql`SELECT * FROM ${db.sql(`ugc.community_${kind}`)} WHERE id = ${id}`;
  return row!;
};

test("c1 an edit at 14:59 works and sets edited_at; at 15:00 it is EDIT_WINDOW_CLOSED", async () => {
  const token = newToken();
  const own = { author_name: "Rahim", created_at: "2026-12-16T04:00:00Z" };
  const post = await insert("posts", token, { ...own, last_activity_at: own.created_at, body: "Near Lalbagh." });
  const reply = await insert("replies", token, own);
  const clock = fixedClock(Date.parse("2026-12-16T04:14:59Z"));
  const app = appWith({ clock });

  const edited = await savedPost(await edit("posts", post, { title: " Where is the best tehari? " }, { token, app }));
  const answer = await savedReply(await edit("replies", reply, { body: " Go late. " }, { token, app }));

  expect(edited).toMatchObject({
    id: post, title: "Where is the best tehari?", body: "Near Lalbagh.", author_name: "Rahim", state: "published",
    is_mine: true, editable_until: "2026-12-16T10:15:00+06:00",
  });
  expect(edited.edited_at).not.toBeNull();
  expect(answer).toMatchObject({ id: reply, body: "Go late.", author_name: "Rahim", state: "published", is_mine: true });
  expect(answer.edited_at).not.toBeNull();

  clock.advance(1000);
  expect(await problem(await edit("posts", post, { title: "Too late for this" }, { token, app }))).toEqual([409, "EDIT_WINDOW_CLOSED"]);
  expect(await problem(await edit("replies", reply, { body: "Too late." }, { token, app }))).toEqual([409, "EDIT_WINDOW_CLOSED"]);
  expect(await stored("posts", post)).toMatchObject({ title: "Where is the best tehari?" });
  expect(await stored("replies", reply)).toMatchObject({ body: "Go late." });
});

const ban = (token: string) =>
  db.sql`INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by) VALUES (${hashOf(token)}, 'scam', 'test moderator')`;
/** A valid edit of either kind. */
const RENAME = { author_name: "Karim" };

test.each(KINDS)("c1 %s: another token gets NOT_ITEM_AUTHOR, or 404 when it cannot see the item", async (kind) => {
  const token = newToken();
  const published = await insert(kind, token);
  const pending = await insert(kind, token, { moderation_status: "pending" });

  expect(await problem(await edit(kind, published, RENAME))).toEqual([403, "NOT_ITEM_AUTHOR"]);
  expect(await problem(await edit(kind, pending, RENAME))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
  expect(await problem(await edit(kind, crypto.randomUUID(), RENAME))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
  expect(await stored(kind, published)).toMatchObject({ author_name: null, edited_at: null });
});

test.each(KINDS)("c1 %s: an edit needs a token, a UUID, an open community and an author who is not banned", async (kind) => {
  const token = newToken();
  const id = await insert(kind, token);

  expect(await problem(await edit(kind, id, RENAME, { token: null }))).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
  expect(await problem(await edit(kind, id, RENAME, { token: "short" }))).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
  expect(await problem(await edit(kind, "not-a-uuid", RENAME, { token }))).toEqual([400, "INVALID_ID"]);
  for (const communityMode of ["off", "read_only"] as const) {
    expect(await problem(await edit(kind, id, RENAME, { token, app: appWith({ communityMode }) }))).toEqual([503, "COMMUNITY_UNAVAILABLE"]);
  }
  await ban(token);
  expect(await problem(await edit(kind, id, RENAME, { token }))).toEqual([403, "AUTHOR_BANNED"]);
  expect(await stored(kind, id)).toMatchObject({ author_name: null });
});

test("c1 creating and editing share one allowance: 3 posts and 10 replies in 10 minutes", async () => {
  for (const [kind, limit] of [["posts", 3], ["replies", 10]] as const) {
    const token = newToken();
    const id = await insert(kind, token);
    for (let i = 0; i < limit; i++) expect((await edit(kind, id, RENAME, { token })).status).toBe(200);

    const res = await edit(kind, id, RENAME, { token });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await problem(res)).toEqual([429, "RATE_LIMITED"]);
    const create = await t.app.request(`/api/v1/food/community/posts${kind === "posts" ? "" : `/${await insertCommunityPost(db.sql)}/replies`}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": newIp(), "X-Author-Token": token },
      body: JSON.stringify({
        client_id: crypto.randomUUID(),
        ...(kind === "posts" ? { district_id: "BD3026", type: "question", title: "Best kacchi?" } : { body: "Go early." }),
      }),
    });
    expect(create.status).toBe(429);
  }
});

test.each([
  ["posts", "type", { type: "request" }],
  ["posts", "district_id", { title: "Best kacchi?", district_id: "BD6091" }],
  ["posts", "no key", {}],
  ["posts", "contact_ack alone", { contact_ack: true }],
  ["posts", "a null title", { title: null }],
  ["posts", "a 4-character title", { title: "Kacc" }],
  ["posts", "a 1001-character body", { body: "x".repeat(1001) }],
  ["posts", "a body that is not JSON", "{"],
  ["replies", "post_id", { body: "Go late.", post_id: crypto.randomUUID() }],
  ["replies", "is_resolved", { is_resolved: true }],
  ["replies", "contact_ack alone", { contact_ack: true }],
  ["replies", "a blank body", { body: "  " }],
  ["replies", "a null body", { body: null }],
  ["replies", "a 501-character body", { body: "x".repeat(501) }],
] as const)("c2 a PATCH of %s with %s is INVALID_COMMUNITY_INPUT", async (kind, _what, body) => {
  const token = newToken();

  expect(await problem(await edit(kind, await insert(kind, token), body, { token }))).toEqual([400, "INVALID_COMMUNITY_INPUT"]);
});

test("c2 null or blank removes the body and the name, and an absent key keeps them", async () => {
  const token = newToken();
  const id = await insert("posts", token, { body: "Near Lalbagh.", author_name: "Rahim" });

  expect(await savedPost(await edit("posts", id, { body: null }, { token }))).toMatchObject({ body: null, author_name: "Rahim" });
  expect(await savedPost(await edit("posts", id, { body: "Anywhere.", author_name: " " }, { token })))
    .toMatchObject({ body: "Anywhere.", author_name: null, title: "Where is the best kacchi?" });
});

test("c2 a tag can be removed; until C-12 can check the place, another one is refused", async () => {
  const token = newToken();
  const place = await insertPlace(db.sql);
  for (const kind of KINDS) {
    const id = await insert(kind, token, { place_id: place });

    expect(await problem(await edit(kind, id, { place_id: place }, { token }))).toEqual([400, "COMMUNITY_PLACE_INVALID"]);
    expect((await edit(kind, id, RENAME, { token })).status).toBe(200);
    expect(await stored(kind, id)).toMatchObject({ place_id: place });
    expect((await edit(kind, id, { place_id: null }, { token })).status).toBe(200);
    expect(await stored(kind, id)).toMatchObject({ place_id: null });
  }
});

test("c2 a phone number added to a question is refused, and a request may have one", async () => {
  const token = newToken();
  const withPhone = { body: "Call 01700-000000", contact_ack: true };
  const question = await insert("posts", token);
  const request = await insert("posts", token, { type: "request" });

  expect(await problem(await edit("posts", question, withPhone, { token }))).toEqual([400, "COMMUNITY_PHONE_NOT_ALLOWED"]);
  expect(await stored("posts", question)).toMatchObject({ body: null, edited_at: null });
  expect(await savedPost(await edit("posts", request, withPhone, { token }))).toMatchObject({ body: "Call 01700-000000" });
});

test("c3 an edit that adds or keeps contact details needs contact_ack, and has_contact_details follows the text", async () => {
  const token = newToken();
  const id = await insert("replies", token);
  const withPhone = { body: "Call 01700000000" };

  expect(await problem(await edit("replies", id, withPhone, { token }))).toEqual([400, "CONTACT_ACK_REQUIRED"]);
  const answer = await savedReply(await edit("replies", id, { ...withPhone, contact_ack: true }, { token }));
  expect(Date.parse(answer.expires_at!) - Date.parse(answer.created_at)).toBe(60 * 24 * 3600 * 1000);
  expect(await stored("replies", id)).toMatchObject({ has_contact_details: true });

  // The number stays, so the new name needs the confirmation too.
  expect(await problem(await edit("replies", id, RENAME, { token }))).toEqual([400, "CONTACT_ACK_REQUIRED"]);
  expect(await savedReply(await edit("replies", id, { body: "No calls, please." }, { token }))).toMatchObject({ expires_at: null });
  expect(await stored("replies", id)).toMatchObject({ has_contact_details: false });
  expect(await problem(await edit("replies", id, { body: "https://bit.ly/x", contact_ack: true }, { token })))
    .toEqual([400, "COMMUNITY_LINK_NOT_ALLOWED"]);
});

const judgedApp = (confidence: number, onRequest: (request: JudgeRequest) => unknown = () => {}) =>
  appWith({
    itemModerator: createItemModerator({
      judges: [customJudge("fake:judge", async (request) => {
        await onRequest(request);
        return { violation: confidence > 0, confidence, reason: "the judge's reason" };
      })],
    }),
  });

test.each(KINDS)("c4 %s: an edit of a pending item leaves it pending, whatever the moderation says", async (kind) => {
  const token = newToken();
  const id = await insert(kind, token, { moderation_status: "pending" });

  const res = await edit(kind, id, { body: "Entirely harmless." }, { token, app: judgedApp(0) });

  expect(res.status).toBe(200);
  expect(await stored(kind, id)).toMatchObject({ moderation_status: "pending", body: "Entirely harmless." });
});

test.each(KINDS)("c4 %s: an edit can make a published item pending, and a refused edit changes nothing", async (kind) => {
  const token = newToken();
  const id = await insert(kind, token, { report_immune: true });

  for (const [app, body] of [[judgedApp(0.95), "Pay me first."], [t, "fucking awful"]] as const) {
    expect(await problem(await edit(kind, id, { body }, { token, app }))).toEqual([400, "COMMUNITY_CONTENT_REJECTED"]);
  }
  expect(await stored(kind, id)).toMatchObject({ moderation_status: "approved", report_immune: true, edited_at: null });

  expect((await edit(kind, id, { body: "Doubtful." }, { token, app: judgedApp(0.6) })).status).toBe(200);
  expect(await stored(kind, id)).toMatchObject({
    moderation_status: "pending", body: "Doubtful.", moderation_source: "ai", moderation_reason: "the judge's reason",
  });
});

test.each(KINDS)("c4 %s: an edit removes the immunity to reports", async (kind) => {
  const token = newToken();
  const id = await insert(kind, token, { report_immune: true });

  expect((await edit(kind, id, RENAME, { token })).status).toBe(200);

  expect(await stored(kind, id)).toMatchObject({ report_immune: false, moderation_status: "approved" });
});

test("c4 the Judge reads the whole item with [phone] instead of the number, also when only the name changes", async () => {
  const requests: JudgeRequest[] = [];
  const token = newToken();
  const id = await insert("posts", token, { type: "request", body: "Call 01700-000000" });

  await savedPost(await edit("posts", id, { ...RENAME, contact_ack: true }, {
    token, app: judgedApp(0, (request) => requests.push(request)),
  }));

  for (const part of ["Where is the best kacchi?", "Call [phone]", "Karim"]) expect(requests[0]!.text).toContain(part);
  expect(JSON.stringify(requests)).not.toContain("01700");
});

test.each(KINDS)("c4 %s: an item that reports hide while the Judge reads the edit stays hidden", async (kind) => {
  const token = newToken();
  const id = await insert(kind, token);
  const app = judgedApp(0, () => db.sql`UPDATE ${db.sql(`ugc.community_${kind}`)} SET moderation_status = 'pending' WHERE id = ${id}`);

  expect((await edit(kind, id, { body: "Harmless." }, { token, app })).status).toBe(200);

  expect(await stored(kind, id)).toMatchObject({ moderation_status: "pending", body: "Harmless." });
});

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
const idleFor = (days: number) => ({ created_at: daysAgo(days), last_activity_at: daysAgo(days) });
const NOW = "2026-12-16T05:00:00Z";

test.each(KINDS)("c5 %s: rejected, deleted and purged items cannot be edited", async (kind) => {
  const token = newToken();
  const erased = { body: null, ...(kind === "posts" ? { title: null, reply_count: 1 } : {}) };

  const gone: Overrides[] = [{ moderation_status: "rejected" }, { deleted_at: NOW }, { purged_at: NOW }];
  for (const overrides of gone) {
    const id = await insert(kind, token, { ...erased, ...overrides });
    expect(await problem(await edit(kind, id, { ...RENAME, body: "Back again." }, { token }))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
    expect(await stored(kind, id)).toMatchObject({ body: null, author_name: null });
  }
});

test("c5 an expired item cannot be edited, and is not there for others", async () => {
  const token = newToken();
  const request = await insert("posts", token, { type: "request", ...idleFor(61) });
  const contactReply = await insert("replies", token, { has_contact_details: true, created_at: daysAgo(61) });
  const inExpired = await insertCommunityReply(
    db.sql, await insertCommunityPost(db.sql, { type: "request", ...idleFor(70) }), { author_token_hash: hashOf(token), created_at: daysAgo(65) },
  );

  for (const [kind, id] of [["posts", request], ["replies", contactReply], ["replies", inExpired]] as const) {
    for (const sender of [token, newToken()]) {
      expect(await problem(await edit(kind, id, RENAME, { token: sender }))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
    }
  }
  // These are only old.
  for (const [kind, id] of [
    ["posts", await insert("posts", token, { type: "request", ...idleFor(59) })],
    ["posts", await insert("posts", token, idleFor(61))],
    ["replies", await insert("replies", token, { created_at: daysAgo(61) })],
  ] as const) {
    expect(await problem(await edit(kind, id, RENAME, { token }))).toEqual([409, "EDIT_WINDOW_CLOSED"]);
  }
});

test.each(KINDS.flatMap((kind) => [
  [kind, "rejected", { moderation_status: "rejected", body: null }] as const,
  [kind, "deleted", { deleted_at: NOW, body: null }] as const,
]))("c5 %s: an item that is %s while the Judge reads the edit stays erased", async (kind, _what, change) => {
  const token = newToken();
  const id = await insert(kind, token);
  const app = judgedApp(0, () => db.sql`UPDATE ${db.sql(`ugc.community_${kind}`)} SET ${db.sql(change)} WHERE id = ${id}`);

  expect(await problem(await edit(kind, id, { body: "Back again." }, { token, app }))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
  expect(await stored(kind, id)).toMatchObject({ body: null, edited_at: null });
});

test.each(["question", "request"])("c6 a %s is resolved and reopened after the window, and that is no edit", async (type) => {
  const token = newToken();
  const id = await insert("posts", token, { type, ...idleFor(30), body: "https://m.me/rima", report_immune: true });

  expect(await savedPost(await edit("posts", id, { is_resolved: true }, { token }))).toMatchObject({ is_resolved: true, edited_at: null });
  const { resolved_at: first } = await stored("posts", id);
  expect((await savedPost(await edit("posts", id, { is_resolved: true }, { token }))).is_resolved).toBe(true);
  expect(await stored("posts", id)).toMatchObject({ resolved_at: first, report_immune: true });

  expect((await savedPost(await edit("posts", id, { is_resolved: false }, { token }))).is_resolved).toBe(false);
  expect(await stored("posts", id)).toMatchObject({ resolved_at: null });
});

test("c6 a discussion refuses both, also together with an edit", async () => {
  const token = newToken();
  const id = await insert("posts", token, { type: "discussion" });

  for (const body of [{ is_resolved: true }, { is_resolved: false }, { is_resolved: true, title: "Best of Bogura" }]) {
    expect(await problem(await edit("posts", id, body, { token }))).toEqual([400, "INVALID_COMMUNITY_INPUT"]);
  }
  expect(await stored("posts", id)).toMatchObject({ resolved_at: null, edited_at: null });
});

test("c6 an edit can resolve at the same time, but not after the window", async () => {
  const token = newToken();
  const both = { title: "Found the best kacchi", is_resolved: true };
  const fresh = await insert("posts", token);
  const old = await insert("posts", token, idleFor(1));

  expect(await savedPost(await edit("posts", fresh, both, { token }))).toMatchObject({ title: both.title, is_resolved: true });
  expect(await problem(await edit("posts", old, both, { token }))).toEqual([409, "EDIT_WINDOW_CLOSED"]);
  expect(await stored("posts", old)).toMatchObject({ resolved_at: null });
});

test("c6 only the author resolves, and only a post that still stands; a pending one stays pending", async () => {
  const token = newToken();
  const resolve = async (overrides: Overrides, sender = token) =>
    edit("posts", await insert("posts", token, overrides), { is_resolved: true }, { token: sender });

  expect(await problem(await resolve({}, newToken()))).toEqual([403, "NOT_ITEM_AUTHOR"]);
  const gone: Overrides[] = [
    { moderation_status: "rejected", title: null },
    { deleted_at: NOW, title: null, reply_count: 1 },
    { type: "request", ...idleFor(61) },
  ];
  for (const overrides of gone) {
    expect(await problem(await resolve(overrides))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
  }
  expect(await savedPost(await resolve({ moderation_status: "pending" }))).toMatchObject({ state: "pending", is_resolved: true });
  await ban(token);
  expect(await problem(await resolve({}))).toEqual([403, "AUTHOR_BANNED"]);
});

const remove = (kind: Kind, id: string, sender: Sender = {}) => send("DELETE", `${kind}/${id}`, undefined, sender);
const ERASED = { body: null, author_name: null, place_id: null, moderation_reason: null };

test.each(KINDS)("c7 %s: after a delete the row holds no text, name or tag, and deleting twice is 204", async (kind) => {
  const token = newToken();
  const id = await insert(kind, token, {
    body: "Call 01700000000", author_name: "Rahim", place_id: await insertPlace(db.sql), moderation_reason: "mentions a phone",
    ...(kind === "posts" ? { type: "request" } : { has_contact_details: true }),
  });

  const res = await remove(kind, id, { token });

  expect([res.status, await res.text()]).toEqual([204, ""]);
  const row = await stored(kind, id);
  expect(row).toMatchObject({ ...ERASED, ...(kind === "posts" ? { title: null } : { has_contact_details: false }) });
  expect(row.deleted_at).not.toBeNull();
  expect((await remove(kind, id, { token })).status).toBe(204);
  expect((await stored(kind, id)).deleted_at).toEqual(row.deleted_at);
});

test.each(KINDS)("c7 %s: a delete works in every mode, when banned, and on pending, rejected, expired and purged items", async (kind) => {
  const token = newToken();
  const erased = { body: null, ...(kind === "posts" ? { title: null } : {}) };
  const expired: Overrides = kind === "posts" ? { type: "request", ...idleFor(61) } : { has_contact_details: true, created_at: daysAgo(61) };
  const states: Overrides[] = [
    {}, { moderation_status: "pending" }, { moderation_status: "rejected", ...erased }, expired, { purged_at: NOW, ...erased },
  ];
  await ban(token);

  for (const communityMode of ["off", "read_only", "on"] as const) {
    const app = appWith({ communityMode });
    for (const overrides of states) {
      const id = await insert(kind, token, overrides);
      expect((await remove(kind, id, { token, app })).status).toBe(204);
      expect((await stored(kind, id)).deleted_at).not.toBeNull();
    }
  }
});

test("c7 a reply can be deleted when its thread can no longer be seen, and leaves the reply_count", async () => {
  const token = newToken();
  const hidden = await insertCommunityPost(db.sql, { moderation_status: "rejected", title: null });
  const inHidden = await insertCommunityReply(db.sql, hidden, { author_token_hash: hashOf(token) });
  const open = await insertCommunityPost(db.sql);
  const inOpen = await insertCommunityReply(db.sql, open, { author_token_hash: hashOf(token) });
  await insertCommunityReply(db.sql, open);
  expect(await stored("posts", open)).toMatchObject({ reply_count: 2 });

  for (const id of [inHidden, inOpen]) expect((await remove("replies", id, { token })).status).toBe(204);

  expect(await stored("posts", open)).toMatchObject({ reply_count: 1 });
});

test.each(KINDS)("c7 %s: only the author deletes; a token and a UUID are needed", async (kind) => {
  const token = newToken();
  const id = await insert(kind, token);
  const pending = await insert(kind, token, { moderation_status: "pending" });

  expect(await problem(await remove(kind, id))).toEqual([403, "NOT_ITEM_AUTHOR"]);
  expect(await problem(await remove(kind, pending))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
  expect(await problem(await remove(kind, crypto.randomUUID()))).toEqual([404, "COMMUNITY_ITEM_NOT_FOUND"]);
  expect(await problem(await remove(kind, id, { token: null }))).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
  expect(await problem(await remove(kind, "not-a-uuid", { token }))).toEqual([400, "INVALID_ID"]);
  expect(await stored(kind, id)).toMatchObject({ deleted_at: null });
});

test("c7 resolving and deleting share 60 attempts in 10 minutes, apart from those for writing", async () => {
  const token = newToken();
  const id = await insert("posts", token);
  for (let i = 0; i < 30; i++) {
    expect((await edit("posts", id, { is_resolved: i % 2 === 0 }, { token })).status).toBe(200);
    expect((await remove("replies", crypto.randomUUID(), { token })).status).toBe(404);
  }

  const res = await remove("posts", id, { token });
  expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect(await problem(res)).toEqual([429, "RATE_LIMITED"]);
  expect((await edit("posts", id, RENAME, { token })).status).toBe(200);
});
