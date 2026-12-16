// POST /api/v1/food/community/posts: contact details and the Judge (contract v0.7 §2.7, ADR-F12). The complete
// table of fields and links is in tests/unit/community_moderation.test.ts and contact.test.ts.
import { customJudge, JudgeError, type JudgeRequest, type JudgeResult } from "thamen-bhai/ai";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  CommunityApiErrorResponseSchema, CommunityPostResponseSchema, CommunityPostsResponseSchema,
} from "../../../contract/schemas";
import { createItemModerator } from "../../community_moderation";
import { reviewerHash } from "../../reviewer";
import { createTestApp, type TestApp } from "../support/app";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let t: TestApp;
const apps: TestApp[] = [];

beforeAll(() => {
  db = connectFileDb();
  t = createTestApp({ databaseUrl: db.url, communityMode: "on" });
  apps.push(t);
});

afterAll(async () => {
  for (const app of apps) await app.close();
  await db.close();
});

/** An app whose Judge gives one answer, or fails with it, and records what it was asked. */
function judgedApp(answer: JudgeResult | Error) {
  const requests: JudgeRequest[] = [];
  const judge = customJudge("fake:judge", (request) => {
    requests.push(request);
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const app = createTestApp({
    databaseUrl: db.url, communityMode: "on", itemModerator: createItemModerator({ judges: [judge] }),
  });
  apps.push(app);
  return { app, requests };
}

const POSTS = "/api/v1/food/community/posts";
const newToken = () => `token-${crypto.randomUUID()}`;
/** What the API stores for a token. The secret is the test app's. */
const hashOf = (token: string) => reviewerHash("03".repeat(32), { token, ip: null });

let hosts = 0;
/** Another network each time, so that no test uses up the rate limit of the next one. */
const newIp = () => `10.1.${Math.floor(++hosts / 250)}.${(hosts % 250) + 1}`;

const post = (overrides: Record<string, unknown>, { token = newToken(), app = t } = {}) =>
  app.app.request(POSTS, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": newIp(), "X-Author-Token": token },
    body: JSON.stringify({
      client_id: crypto.randomUUID(), district_id: "BD3026", type: "request", title: "Looking for a home baker", ...overrides,
    }),
  });

const problem = async (res: Response) => [res.status, CommunityApiErrorResponseSchema.parse(await res.json()).error.code];
const storedBy = async (token: string) =>
  [...await db.sql`SELECT * FROM ugc.community_posts WHERE author_token_hash = ${hashOf(token)}`];

test.each([
  ["request", "Call ০১৭০০-০০০০০০, or https://wa.me/8801700000000"],
  ["question", "Is https://www.facebook.com/cakesbyrima any good?"],
  ["discussion", "I like https://www.instagram.com/rima_bakes_"],
])("c3 a %s with confirmed contact details is stored as it was written", async (type, body) => {
  const res = await post({ type, body, contact_ack: true });

  expect(res.status).toBe(201);
  expect(CommunityPostResponseSchema.parse(await res.json()).post).toMatchObject({ type, body, state: "published" });
});

test.each([
  ["a phone number in a question", { type: "question", body: "Call 01700000000", contact_ack: true }, "COMMUNITY_PHONE_NOT_ALLOWED"],
  ["a redirect link", { body: "https://l.facebook.com/l.php?u=https%3A%2F%2Fevil.com", contact_ack: true }, "COMMUNITY_LINK_NOT_ALLOWED"],
  ["a link in the title", { title: "Cakes: https://m.me/cakesbyrima", contact_ack: true }, "COMMUNITY_LINK_NOT_ALLOWED"],
  ["a phone number in the name", { author_name: "Rima 01700000000", contact_ack: true }, "COMMUNITY_PHONE_NOT_ALLOWED"],
])("c3 %s is refused, confirmed or not, and not stored", async (_what, overrides, code) => {
  const token = newToken();

  expect(await problem(await post(overrides, { token }))).toEqual([400, code]);
  expect(await storedBy(token)).toEqual([]);
});

test.each([
  ["a phone number in a request", { body: "Call 01700000000" }],
  ["a link in a request", { body: "https://m.me/cakesbyrima" }],
  ["a link in a question", { type: "question", body: "https://m.me/cakesbyrima" }],
  ["a link in a discussion, with contact_ack: false", { type: "discussion", body: "https://m.me/cakesbyrima", contact_ack: false }],
])("c4 %s needs the confirmation, and forgetting it costs no attempt", async (_what, overrides) => {
  const token = newToken();
  for (let i = 0; i < 4; i++) expect(await problem(await post(overrides, { token }))).toEqual([400, "CONTACT_ACK_REQUIRED"]);
  expect(await storedBy(token)).toEqual([]);

  expect((await post({ ...overrides, contact_ack: true }, { token })).status).toBe(201);
});

test("c5 the Judge gets placeholders, and the post keeps the contact details", async () => {
  const { app, requests } = judgedApp({ violation: false, confidence: 0.9, reason: "an order" });

  const res = await post({ body: "Call ০১৭০০০০০০০০ or https://m.me/cakesbyrima", contact_ack: true }, { app });

  expect(CommunityPostResponseSchema.parse(await res.json()).post.body).toBe("Call ০১৭০০০০০০০০ or https://m.me/cakesbyrima");
  expect(requests).toHaveLength(1);
  expect(requests[0]!.text).toContain("Call [phone] or [link]");
  expect(JSON.stringify(requests)).not.toMatch(/০১৭|017|cakesbyrima/);
});

test("c6 a doubtful post is stored as pending, with the Judge's audit, and is not in the feed", async () => {
  const { app } = judgedApp({ violation: true, confidence: 0.6, reason: "asks for an advance" });
  const token = newToken();

  const res = await post({ district_id: "BD6036" }, { app, token });

  expect(res.status).toBe(201);
  const body = await res.text();
  expect(CommunityPostResponseSchema.parse(JSON.parse(body)).post.state).toBe("pending");
  expect(body).not.toContain("asks for an advance");
  expect(await storedBy(token)).toMatchObject([{
    moderation_status: "pending", moderation_source: "ai", moderation_category: null, moderation_confidence: 0.6,
    moderation_reason: "asks for an advance", moderation_judge: "fake:judge", moderation_degraded: null,
  }]);
  const feed = CommunityPostsResponseSchema.parse(await (await app.app.request(`${POSTS}?district_id=BD6036`)).json());
  expect(feed).toMatchObject({ district_post_count: 0, items: [] });
});

test("c6 a post that the Judge blocks is COMMUNITY_CONTENT_REJECTED and nothing is stored", async () => {
  const { app } = judgedApp({ violation: true, confidence: 0.95, reason: "a scam" });
  const token = newToken();

  const res = await post({}, { app, token });

  const body = await res.text();
  expect([res.status, CommunityApiErrorResponseSchema.parse(JSON.parse(body)).error.code]).toEqual([400, "COMMUNITY_CONTENT_REJECTED"]);
  expect(body).not.toContain("scam");
  expect(await storedBy(token)).toEqual([]);
});

test("c6 without an answer from the Judge the post is published, and its row says why", async () => {
  const { app } = judgedApp(new JudgeError("timeout", "too slow"));
  const token = newToken();

  expect((await post({}, { app, token })).status).toBe(201);
  expect(await storedBy(token)).toMatchObject([{ moderation_status: "approved", moderation_source: "rules", moderation_degraded: "timeout" }]);
});
