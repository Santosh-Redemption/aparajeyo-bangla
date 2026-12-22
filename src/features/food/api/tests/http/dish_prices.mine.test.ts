// GET /api/v1/food/dish-prices/mine: what became of an author's own prices (spec v0.9 §5.2).
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { dhakaDay, dishPriceClient, type DishPriceClient, draft, hashOf, listed, newToken, problem, saved } from "../support/dish_prices";
import { fixedClock } from "../support/clock";
import { brandMenuOf, insertDishPrice, insertMenu, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let api: DishPriceClient;
beforeAll(() => {
  db = connectFileDb();
  api = dishPriceClient({ databaseUrl: db.url });
});
afterAll(async () => {
  await api.close();
  await db.close();
});

const NOW = Date.now();
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

test("c4 every state, newest first, without the text of a removed price and without deleted and purged ones", async () => {
  const place = await insertPlace(db.sql);
  const token = newToken();
  const mine = (minutes: number, row: Record<string, string | null>) =>
    insertDishPrice(db.sql, place, { author_token_hash: hashOf(token), created_at: minutesAgo(minutes), ...row });
  const old = dhakaDay(NOW, -91);
  const erased = { dish_name_en: null, dish_key: null, dish_name_norm: null, option: null };
  const published = await mine(1, { dish_key: "aa|" });
  const pending = await mine(2, { dish_key: "bb|", moderation_status: "pending" });
  // A row that was rejected by hand still holds its text.
  const removed = await mine(3, { dish_key: "cc|", moderation_status: "rejected" });
  const superseded = await mine(4, { dish_key: "aa|", superseded_at: minutesAgo(1), superseded_by: published });
  const confirmed = await mine(5, { dish_key: "ee|", last_confirmed_at: minutesAgo(1) });
  const stale = await mine(0, { dish_key: "dd|", observed_on: old, created_at: `${old}T12:00:00+06:00` });
  await mine(6, { ...erased, deleted_at: minutesAgo(1) });
  await mine(7, { ...erased, purged_at: minutesAgo(1) });
  await insertDishPrice(db.sql, place); // another author's
  await insertDishPrice(db.sql, await insertPlace(db.sql), { author_token_hash: hashOf(token) }); // at another place

  const body = await listed(await api.mine(place, { token }));

  expect(body.mode).toBe("on");
  expect(body.items.map(({ id, state }) => [id, state])).toEqual([
    [published, "published"], [pending, "pending"], [removed, "removed"], [superseded, "superseded"], [confirmed, "published"],
    [stale, "stale"],
  ]);
  expect(body.items.find(({ id }) => id === removed)).toMatchObject({ name_en: null, name_bn: null, option: null, price_bdt: 160 });
  expect(body.items[0]).toEqual({
    id: published, place_id: place, category: "biryani_polao", name_en: "Tehari", name_bn: null, option: "Half", servings: null,
    price_bdt: 160, observed_on: dhakaDay(NOW), state: "published", created_at: expect.stringMatching(/\+06:00$/),
  });
});

// 18:00-23:59 UTC is already the next day in Dhaka. The clock is pinned there, so that this cannot pass at noon only.
test("c4 a price stored without a day gets the Dhaka day, also when the UTC day is the one before", async () => {
  const instant = "2026-12-22T21:40:00Z"; // 03:40 on 23 December in Dhaka
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(instant) });
  try {
    const place = await insertPlace(db.sql);
    const token = newToken();
    await insertDishPrice(db.sql, place, { author_token_hash: hashOf(token), created_at: instant });
    const app = api.appWith({ clock: fixedClock(Date.parse(instant)) });

    const body = await listed(await api.mine(place, { token, app }));

    expect(body.items).toMatchObject([{ observed_on: "2026-12-23", created_at: "2026-12-23T03:40:00+06:00" }]);
  } finally {
    vi.useRealTimers();
  }
});

test("c4 an official menu hides a published price, also a stale one, and no other state", async () => {
  const place = await insertPlace(db.sql);
  const token = newToken();
  const mine = (row: Record<string, string>) => insertDishPrice(db.sql, place, { author_token_hash: hashOf(token), ...row });
  const published = await mine({ dish_key: "aa|" });
  const pending = await mine({ dish_key: "bb|", moderation_status: "pending" });
  await insertMenu(db.sql, place, brandMenuOf("mine_official", [["Kacchi", 350]], new Date()));

  const states = Object.fromEntries((await listed(await api.mine(place, { token }))).items.map(({ id, state }) => [id, state]));

  expect(states).toEqual({ [published]: "hidden_by_official", [pending]: "pending" });
});

test("c4 a merged ID lists the prices of its survivor, and at most 50 are listed", async () => {
  const place = await insertPlace(db.sql);
  const merged = await insertPlace(db.sql, { merged_into: place });
  const token = newToken();
  for (let i = 0; i < 51; i++) await insertDishPrice(db.sql, place, { author_token_hash: hashOf(token), dish_key: `dish ${i}|` });

  expect((await listed(await api.mine(merged, { token }))).items).toHaveLength(50);
});

test("c4 the list is private to its author, in the headers and in the ETag", async () => {
  const place = await insertPlace(db.sql);
  const [one, other] = [newToken(), newToken()];

  const [first, second, again] = [
    await api.mine(place, { token: one }), await api.mine(place, { token: other }), await api.mine(place, { token: one }),
  ];

  expect(first.headers.get("Cache-Control")).toBe("private, no-cache");
  expect(new Set(first.headers.get("Vary")!.split(", "))).toEqual(new Set(["Origin", "X-Author-Token"]));
  const etag = first.headers.get("ETag");
  expect(etag).toMatch(/^W\/"/);
  expect(again.headers.get("ETag")).toBe(etag);
  expect(second.headers.get("ETag")).not.toBe(etag); // both lists are empty
});

test("c4 the token is needed, and the query is strict", async () => {
  const place = await insertPlace(db.sql);
  for (const token of [null, "short"]) {
    const res = await api.mine(place, { token });
    expect(res.headers.get("Cache-Control")).toBe("private, no-cache");
    expect(await problem(res)).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
  }
  for (const query of ["", "?place_id=x", `?place_id=${place}&limit=5`]) {
    expect(await problem(await api.send("GET", `food/dish-prices/mine${query}`)), query).toEqual([400, "INVALID_QUERY"]);
  }
});

test("c4 off lists nothing and asks for no token; read_only lists, also for a banned author", async () => {
  const place = await insertPlace(db.sql);
  const token = newToken();
  await saved(await api.create(place, draft(), { token }));
  await db.sql`INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by) VALUES (${hashOf(token)}, 'spam', 'Rima')`;

  const off = api.appWith({ communityMenusMode: "off" });
  for (const who of [token, null]) expect(await listed(await api.mine(place, { token: who, app: off }))).toEqual({ mode: "off", items: [] });
  const readOnly = await listed(await api.mine(place, { token, app: api.appWith({ communityMenusMode: "read_only" }) }));
  expect(readOnly).toMatchObject({ mode: "read_only", items: [{ state: "published" }] });
});
