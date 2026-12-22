// How much one guest may report, who may not, and one guest's second report of a dish (spec v0.9 §5.1 steps 6, 7 and
// 11, §6.2, §6.3). Valkey is unreachable here, so the limits use the injected clock.
import { afterAll, beforeAll, expect, test } from "vitest";
import { fixedClock } from "../support/clock";
import { dhakaDay, dishPriceClient, type DishPriceClient, draft, hashOf, newIp, newToken, overlapping, problem, rowsOf, saved } from "../support/dish_prices";
import { insertDishPrice, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let api: DishPriceClient;
let placeId: string;
beforeAll(async () => {
  db = connectFileDb();
  api = dishPriceClient({ databaseUrl: db.url, communityMode: "on" });
  placeId = await insertPlace(db.sql);
});
afterAll(async () => {
  await api.close();
  await db.close();
});

const TEN_MINUTES = 600_000;

test("c1 the sixth price in 10 minutes is 429; another phone on the network, and the next 10 minutes, are not", async () => {
  const clock = fixedClock(Date.now());
  const app = api.appWith({ clock });
  const sender = { token: newToken(), ip: newIp(), app };
  for (let i = 0; i < 5; i++) await saved(await api.create(placeId, draft(), sender));

  const refused = await api.create(placeId, draft(), sender);

  expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect(await problem(refused)).toEqual([429, "RATE_LIMITED"]);
  await saved(await api.create(placeId, draft(), { ...sender, token: newToken() }));
  clock.advance(TEN_MINUTES);
  await saved(await api.create(placeId, draft(), sender));
});

test("c1 a network stops at 25 in 10 minutes, whoever sends", async () => {
  const sender = { ip: newIp() };
  for (let i = 0; i < 25; i++) await saved(await api.create(placeId, draft(), sender));

  expect(await problem(await api.create(placeId, draft(), sender))).toEqual([429, "RATE_LIMITED"]);
});

test("c1 one guest reports 15 prices a day at one place, also through its merged ID, and 20 in all", async () => {
  const clock = fixedClock(Date.now());
  const sender = { token: newToken(), ip: newIp(), app: api.appWith({ clock }) };
  const [place, other] = [await insertPlace(db.sql), await insertPlace(db.sql)];
  const merged = await insertPlace(db.sql, { merged_into: place });
  let sent = 0;
  const next = (id: string) => {
    if (sent++ % 5 === 0) clock.advance(TEN_MINUTES);
    return api.create(id, draft(), sender);
  };
  for (let i = 0; i < 15; i++) await saved(await next(i % 2 === 0 ? place : merged));

  expect(await problem(await next(place))).toEqual([429, "RATE_LIMITED"]);
  expect(await problem(await next(merged))).toEqual([429, "RATE_LIMITED"]);
  for (let i = 0; i < 3; i++) await saved(await next(other)); // the 18th to the 20th
  expect(await problem(await next(other))).toEqual([429, "RATE_LIMITED"]);
});

test("c2 a banned author is AUTHOR_BANNED; an expired ban, and another author's, block nothing", async () => {
  const [banned, free] = [newToken(), newToken()];
  await db.sql`INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by, expires_at) VALUES
    (${hashOf(banned)}, 'spam', 'Rima', NULL), (${hashOf(free)}, 'spam', 'Rima', now() - interval '1 minute')`;

  expect(await problem(await api.create(placeId, draft(), { token: banned }))).toEqual([403, "AUTHOR_BANNED"]);
  expect(await rowsOf(db.sql, banned)).toEqual([]);
  await saved(await api.create(placeId, draft(), { token: free }));
});

test("Task 9 c4 ban_dish_price_author blocks the author's next dish price and next community post", async () => {
  const token = newToken();
  const { id } = await saved(await api.create(placeId, draft(), { token }));

  await db.sql`SELECT ugc.ban_dish_price_author(${id}, 'advertising', 30, 'Rima')`;

  const write = await api.create(placeId, draft(), { token });
  expect(await write.clone().text()).not.toContain("advertising");
  expect(await problem(write)).toEqual([403, "AUTHOR_BANNED"]);
  const post = { client_id: crypto.randomUUID(), district_id: "BD3026", type: "question", title: "Where is the best kacchi?" };
  expect(await problem(await api.send("POST", "food/community/posts", post, { token }))).toEqual([403, "AUTHOR_BANNED"]);
  expect(await rowsOf(db.sql, token)).toHaveLength(1);
});

test("c3 an author's second report of a dish supersedes the first, and nothing else", async () => {
  const token = newToken();
  const stranger = await insertDishPrice(db.sql, placeId, { dish_name_en: "Kacchi Biryani", dish_key: "kacchi biryani|full" });
  const otherOption = await saved(await api.create(placeId, draft({ option: "Half" }), { token }));
  const first = await saved(await api.create(placeId, draft({ option: "Full", price_bdt: 300 }), { token }));

  const second = await saved(await api.create(placeId, draft({ dish_name: "KACCHI  biryani", option: "full", price_bdt: 340 }), { token }));

  const rows = new Map((await db.sql`SELECT * FROM ugc.community_dish_prices WHERE place_id = ${placeId}`).map((row) => [row.id, row]));
  expect(rows.get(first.id)).toMatchObject({ superseded_by: second.id, superseded_at: expect.any(Date), dish_name_en: "Kacchi Biryani" });
  for (const id of [second.id, otherOption.id, stranger]) expect(rows.get(id)).toMatchObject({ superseded_at: null, superseded_by: null });
});

test("c4 two simultaneous reports of one dish by one author are both stored, and one supersedes the other", async () => {
  const token = newToken();

  const answers = await overlapping(db.sql, [
    () => api.create(placeId, draft({ price_bdt: 300 }), { token }), () => api.create(placeId, draft({ price_bdt: 310 }), { token }),
  ]);

  const prices = await Promise.all(answers.map(async (res) => await saved(res)));
  const rows = await rowsOf(db.sql, token);
  expect(rows.map((row) => row.id).sort()).toEqual(prices.map((price) => price.id).sort());
  const live = rows.filter((row) => row.superseded_at === null);
  expect(live).toHaveLength(1);
  expect(rows.find((row) => row.superseded_at !== null)).toMatchObject({ superseded_by: live[0]!.id });
});

test("c5 the API's clock decides what today is; the database allows the clocks a day of difference", async () => {
  const clock = fixedClock(Date.now() + 86_400_000);
  const app = api.appWith({ clock });
  const token = newToken();

  // Refused by the API, before the database would.
  for (const observed_on of [dhakaDay(clock.now(), 1), dhakaDay(clock.now(), -31)]) {
    expect(await problem(await api.create(placeId, draft({ observed_on }), { app, token }))).toEqual([400, "INVALID_DISH_PRICE_INPUT"]);
  }
  expect(await rowsOf(db.sql, token)).toEqual([]);
  // Tomorrow for the database, today for the API.
  const today = dhakaDay(clock.now());
  expect((await saved(await api.create(placeId, draft({ observed_on: today }), { app, token }))).observed_on).toBe(today);
});
