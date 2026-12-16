// A post or reply can tag one place (contract v0.7 §2.7, ADR-F10).
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  CommunityApiErrorResponseSchema, CommunityPostDetailSchema, CommunityPostResponseSchema, CommunityPostsResponseSchema,
  CommunityRepliesResponseSchema, CommunityReplyResponseSchema,
} from "../../../contract/schemas";
import { reviewerHash } from "../../reviewer";
import { createTestApp, type TestApp } from "../support/app";
import { BOGURA, DHAKA, insertCommunityPost, insertCommunityReply, insertPhoto, insertPlace, insertPlaceStats } from "../support/fixtures";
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

const POSTS = "/api/v1/food/community/posts";
const newToken = () => `token-${crypto.randomUUID()}`;

let hosts = 0;
/** Another network each time, so that no test uses up the rate limit of the next one. */
const newIp = () => `10.12.${Math.floor(++hosts / 250)}.${(hosts % 250) + 1}`;

const send = (method: string, path: string, body: unknown, token = newToken()) =>
  t.app.request(path, {
    method,
    headers: { "Content-Type": "application/json", "X-Forwarded-For": newIp(), "X-Author-Token": token },
    body: JSON.stringify(body),
  });
const postDraft = (overrides: Record<string, unknown> = {}) =>
  ({ client_id: crypto.randomUUID(), district_id: DHAKA, type: "question", title: "Is it open late?", ...overrides });

const savedPost = async (res: Response, status = 201) => {
  expect(res.status).toBe(status);
  return CommunityPostResponseSchema.parse(await res.json()).post;
};
const replyDraft = (overrides: Record<string, unknown> = {}) => ({ client_id: crypto.randomUUID(), body: "Go early.", ...overrides });
const savedReply = async (res: Response, status = 201) => {
  expect(res.status).toBe(status);
  return CommunityReplyResponseSchema.parse(await res.json()).reply;
};
const problem = async (res: Response) => [res.status, CommunityApiErrorResponseSchema.parse(await res.json()).error.code];
const feed = async () => CommunityPostsResponseSchema.parse(await (await t.app.request(`${POSTS}?district_id=${DHAKA}&limit=50`)).json());
const thread = async (id: string) => CommunityPostDetailSchema.parse(await (await t.app.request(`${POSTS}/${id}`)).json());

test("c1 a post's tagged place is a card with a signed thumbnail and its credit, in the answer, the feed and the thread", async () => {
  const place = await insertPlace(db.sql, {
    name_en: "Nanna Biryani", name_bn: "নান্না বিরিয়ানি", source: "overture", source_license: "CDLA-Permissive-2.0",
  });
  await insertPhoto(db.sql, place);
  await insertPlaceStats(db.sql, place, { review_count: 2, review_sum: 9 });

  const post = await savedPost(await send("POST", POSTS, postDraft({ place_id: place })));

  expect(post.place).toEqual({
    id: place, district_id: DHAKA, name_en: "Nanna Biryani", name_bn: "নান্না বিরিয়ানি", category: "restaurant",
    thumbnail_url: `https://img.example.test/320/photos/food/${place}/${"a".repeat(64)}.jpg`,
    rating: 4.5, coordinates: [90.4, 23.8], attribution_text: "© Overture Maps Foundation",
  });
  expect((await feed()).items.find(({ id }) => id === post.id)?.place).toEqual(post.place);
  expect((await thread(post.id)).post.place).toEqual(post.place);
});

test("c1 a reply's tagged place is a card too, in the answer, the thread and the replies", async () => {
  const place = await insertPlace(db.sql);
  const post = await insertCommunityPost(db.sql);

  const reply = await savedReply(await send("POST", `${POSTS}/${post}/replies`, replyDraft({ place_id: place })));

  expect(reply.place).toMatchObject({ id: place, thumbnail_url: null, rating: null, attribution_text: "© OpenStreetMap contributors" });
  const { post: untagged, replies } = await thread(post);
  expect([untagged.place, replies.items.map((item) => item.place)]).toEqual([null, [reply.place]]);
  const page = await t.app.request(`${POSTS}/${post}/replies`);
  expect(CommunityRepliesResponseSchema.parse(await page.json()).items).toEqual(replies.items);
});

const UNTAGGABLE: [string, () => Promise<string>][] = [
  ["an unknown place", async () => crypto.randomUUID()],
  ["a place in another district", () => insertPlace(db.sql, { district_id: BOGURA })],
  ["a hidden place", () => insertPlace(db.sql, { is_hidden: true })],
  ["an inactive place", () => insertPlace(db.sql, { is_active: false })],
  ["a place of another overlay", () => insertPlace(db.sql, { overlay_type: "travel" })],
  ["a place merged into a hidden one", async () =>
    insertPlace(db.sql, { merged_into: await insertPlace(db.sql, { is_hidden: true }) })],
  ["a place merged into one in another district", async () =>
    insertPlace(db.sql, { merged_into: await insertPlace(db.sql, { district_id: BOGURA }) })],
];

test.each(UNTAGGABLE)("c2 a new post or reply cannot tag %s, and nothing is stored", async (_what, insertTag) => {
  const place_id = await insertTag();
  const post = await insertCommunityPost(db.sql);
  const post_client = crypto.randomUUID();

  expect(await problem(await send("POST", POSTS, postDraft({ place_id, client_id: post_client })))).toEqual([400, "COMMUNITY_PLACE_INVALID"]);
  expect(await problem(await send("POST", `${POSTS}/${post}/replies`, replyDraft({ place_id })))).toEqual([400, "COMMUNITY_PLACE_INVALID"]);

  expect(await db.sql`SELECT 1 FROM ugc.community_posts WHERE client_id = ${post_client}`).toHaveLength(0);
  expect(await db.sql`SELECT 1 FROM ugc.community_replies WHERE post_id = ${post}`).toHaveLength(0);
});

const storedTag = async (kind: "post" | "reply", id: string) => {
  const [row] = kind === "post"
    ? await db.sql`SELECT place_id FROM ugc.community_posts WHERE id = ${id}`
    : await db.sql`SELECT place_id FROM ugc.community_replies WHERE id = ${id}`;
  return row!.place_id;
};

/** A post and a reply to it, both by one author, and how that author edits each. */
async function ownItems(overrides: { place_id?: string } = {}) {
  const token = newToken();
  const author_token_hash = reviewerHash("03".repeat(32), { token, ip: null }); // the test app's secret
  const post = await insertCommunityPost(db.sql, { author_token_hash, ...overrides });
  const reply = await insertCommunityReply(db.sql, post, { author_token_hash, ...overrides });
  return [
    { kind: "post", id: post, edit: (body: object) => send("PATCH", `${POSTS}/${post}`, body, token) },
    { kind: "reply", id: reply, edit: (body: object) => send("PATCH", `/api/v1/food/community/replies/${reply}`, body, token) },
  ] as const;
}

test("c2 an edit can add, keep and remove a tag, and a merged ID stores its survivor", async () => {
  const survivor = await insertPlace(db.sql);
  const merged = await insertPlace(db.sql, { merged_into: survivor });

  for (const { kind, id, edit } of await ownItems()) {
    const cardAfter = async (body: object) => {
      const res = await edit(body);
      return (kind === "post" ? await savedPost(res, 200) : await savedReply(res, 200)).place;
    };
    expect(await cardAfter({ place_id: merged })).toMatchObject({ id: survivor });
    expect(await storedTag(kind, id)).toBe(survivor);
    expect(await cardAfter({ body: "Go late." })).toMatchObject({ id: survivor });
    expect(await cardAfter({ place_id: null })).toBeNull();
    expect(await storedTag(kind, id)).toBeNull();
  }
});

test.each(UNTAGGABLE)("c2 an edit cannot tag %s, and the old tag stays", async (_what, insertTag) => {
  const place = await insertPlace(db.sql);
  const place_id = await insertTag();

  for (const { kind, id, edit } of await ownItems({ place_id: place })) {
    expect(await problem(await edit({ place_id }))).toEqual([400, "COMMUNITY_PLACE_INVALID"]);
    expect(await storedTag(kind, id)).toBe(place);
  }
});

/** The cards of a tagged post in the feed and by ID, and of its tagged reply in the thread and the replies. */
async function cardsOf(post: string) {
  const { post: byId, replies } = await thread(post);
  const page = CommunityRepliesResponseSchema.parse(await (await t.app.request(`${POSTS}/${post}/replies`)).json());
  const listed = (await feed()).items.find(({ id }) => id === post);
  return [listed, byId, ...replies.items, ...page.items].map((item) => item?.place?.id ?? null);
}

test.each([
  ["hidden", { is_hidden: true }, { is_hidden: false }],
  ["inactive", { missed_imports: 2 }, { missed_imports: 0 }],
])("c5 while the place is %s the card is null and the items stay; then the card returns", async (_what, gone, back) => {
  const place = await insertPlace(db.sql);
  const post = await insertCommunityPost(db.sql, { place_id: place });
  await insertCommunityReply(db.sql, post, { place_id: place });
  const shown = [place, place, place, place];

  expect(await cardsOf(post)).toEqual(shown);
  await db.sql`UPDATE places SET ${db.sql(gone)} WHERE id = ${place}`;
  expect(await cardsOf(post)).toEqual([null, null, null, null]);
  await db.sql`UPDATE places SET ${db.sql(back)} WHERE id = ${place}`;
  expect(await cardsOf(post)).toEqual(shown);
});

test("c5 a tag that a merge left behind shows the survivor, unless that is hidden", async () => {
  const survivor = await insertPlace(db.sql);
  const merged = await insertPlace(db.sql, { merged_into: survivor });
  const post = await insertCommunityPost(db.sql, { place_id: merged });
  await insertCommunityReply(db.sql, post, { place_id: merged });

  expect(await cardsOf(post)).toEqual([survivor, survivor, survivor, survivor]);
  await db.sql`UPDATE places SET is_hidden = true WHERE id = ${survivor}`;
  expect(await cardsOf(post)).toEqual([null, null, null, null]);
});

test("c4 a tag that a merge moved across a border is shown, with the district of its place", async () => {
  const place = await insertPlace(db.sql, { district_id: BOGURA });
  const post = await insertCommunityPost(db.sql, { place_id: place });

  expect((await thread(post)).post).toMatchObject({ district_id: DHAKA, place: { id: place, district_id: BOGURA } });
});
