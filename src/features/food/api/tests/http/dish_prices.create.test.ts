// POST /api/v1/pins/food/:id/dish-prices: a guest reports what a dish costs (spec v0.9 §5.1).
import { afterAll, beforeAll, expect, test } from "vitest";
import type { CommunityMenusMode } from "../../../types";
import { fixedClock } from "../support/clock";
import {
  dhakaDay, dishPriceClient, type DishPriceClient, draft, hashOf, newToken, overlapping, problem, rowOf, rowsOf, saved,
} from "../support/dish_prices";
import { insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";
import { createFileValkey, type FileValkey } from "../support/valkey";

let db: FileDb;
let valkey: FileValkey;
let api: DishPriceClient;
let placeId: string;

beforeAll(async () => {
  db = connectFileDb();
  valkey = await createFileValkey(16);
  api = dishPriceClient({ databaseUrl: db.url, valkeyUrl: valkey.url });
  placeId = await insertPlace(db.sql);
});
afterAll(async () => {
  await api.close();
  await valkey.drop();
  await db.close();
});

test("c2 a valid price is 201 and published; only the epoch of community menus goes up", async () => {
  await api.main.cache.bumpEpoch("before");
  const epoch = await valkey.client.get("food:epoch");
  const before = Number(await valkey.client.get("food:cmenu:epoch"));
  const token = newToken();

  const price = await saved(await api.create(placeId, draft({
    dish_name: "  Kacchi   Biryani ", option: " Half ", servings: 1, price_bdt: 320,
  }), { token }));

  expect(price).toMatchObject({
    place_id: placeId, category: "biryani_polao", name_en: "Kacchi Biryani", name_bn: null, option: "Half", servings: 1,
    price_bdt: 320, observed_on: dhakaDay(Date.now()), state: "published",
  });
  expect(await valkey.client.get("food:epoch")).toBe(epoch);
  expect(Number(await valkey.client.get("food:cmenu:epoch"))).toBe(before + 1);
  expect(await rowOf(db.sql, price.id)).toMatchObject({
    author_token_hash: hashOf(token), dish_key: "kacchi biryani|half", dish_name_norm: "kacchi biryani", dish_name_roman: null,
    moderation_status: "approved", moderation_source: "rules", moderation_degraded: null, user_id: null,
  });
});

test.each([
  ["কাচ্চি বিরিয়ানি", "bn"],
  ["১/২ কাচ্চি (half)", "bn"],
  ["7 Up", "en"],
  ["Tehari তেহারি", "en"],
  ["777", "en"], // no letter at all
])("c2 the first letter of %s decides its column: %s", async (name, script) => {
  const price = await saved(await api.create(placeId, draft({ dish_name: name })));

  const stored = name.normalize("NFC");
  expect([price.name_en, price.name_bn]).toEqual(script === "en" ? [stored, null] : [null, stored]);
});

test("c2 nothing that identifies the guest, and no dish text, is logged", async () => {
  const token = newToken();
  await saved(await api.create(placeId, draft({ dish_name: "Secret Rezala" }), { token, ip: "203.0.113.77" }));

  const [row] = await rowsOf(db.sql, token);
  for (const secret of [token, "203.0.113.77"]) expect(JSON.stringify(row)).not.toContain(secret);
  for (const text of [token, hashOf(token), "203.0.113.77", "Rezala"]) expect(JSON.stringify(api.main.logs)).not.toContain(text);
});

test("c3 off, the default, and read_only take no price, whatever the request holds", async () => {
  for (const communityMenusMode of ["off", "read_only", undefined] satisfies (CommunityMenusMode | undefined)[]) {
    const app = api.appWith({ communityMenusMode });
    expect(await problem(await api.create(placeId, draft(), { app }))).toEqual([503, "COMMUNITY_MENUS_UNAVAILABLE"]);
    expect(await problem(await api.create("not-a-uuid", "{", { app, token: null }))).toEqual([503, "COMMUNITY_MENUS_UNAVAILABLE"]);
  }
});

test("c4 the ID is checked before the token, and the token before the body", async () => {
  expect(await problem(await api.create("not-a-uuid", "{", { token: null }))).toEqual([400, "INVALID_ID"]);
  for (const token of [null, "short", "x".repeat(129), "has space in the token"]) {
    expect(await problem(await api.create(placeId, "{", { token }))).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
  }
});

test.each<[string, string | Record<string, unknown>]>([
  ["text that is not JSON", "{"],
  ["a list", "[]"],
  ["an unknown key", { currency: "BDT" }],
  ["no client_id", { client_id: undefined }],
  ["a client_id that is not a UUID v4", { client_id: "7" }],
  ["an unknown category", { category: "biryani" }],
  ["no name", { dish_name: undefined }],
  ["a name of spaces", { dish_name: "     " }],
  ["a name of invisible characters", { dish_name: "\u200B\u200B\u200B" }],
  ["a 1-character name", { dish_name: " A " }],
  ["one emoji, whose JavaScript length is 2", { dish_name: "🍕" }],
  ["a 61-character name", { dish_name: "x".repeat(61) }],
  ["a name that is longer than 60 once stored", { dish_name: "\u09DF".repeat(60) }],
  ["a name whose key would be over 100 characters", { dish_name: "\u0130".repeat(60) }],
  ["a name with a NUL", { dish_name: "Kacchi\u0000" }],
  ["an empty option", { option: "" }],
  ["an option of spaces", { option: "   " }],
  ["an option of invisible characters", { option: "\u200B" }],
  ["an option with a NUL", { option: "Ha\u0000lf" }],
  ["a 31-character option", { option: "x".repeat(31) }],
  ["no servings", { servings: 0 }],
  ["21 servings", { servings: 21 }],
  ["half a serving", { servings: 1.5 }],
  ["a price as text", { price_bdt: "300" }],
  ["a price with poisha", { price_bdt: 300.5 }],
  ["9 taka", { price_bdt: 9 }],
  ["25001 taka", { price_bdt: 25_001 }],
  ["no price", { price_bdt: undefined }],
  ["a day with a time", { observed_on: "2026-11-20T00:00:00Z" }],
])("c5 %s is INVALID_DISH_PRICE_INPUT", async (_what, change) => {
  const token = newToken();
  const body = typeof change === "string" ? change : draft(change);

  expect(await problem(await api.create(placeId, body, { token }))).toEqual([400, "INVALID_DISH_PRICE_INPUT"]);
  expect(await rowsOf(db.sql, token)).toEqual([]);
});

test("c5 the limits themselves are accepted", async () => {
  for (const change of [
    { price_bdt: 10 }, { price_bdt: 25_000 }, { servings: 20 }, { dish_name: "x".repeat(60), option: "y".repeat(30) },
    { dish_name: "চা", option: null, servings: null }, { dish_name: "🍕🍕" },
  ]) await saved(await api.create(placeId, draft(change)));
});

test("c5 the price was seen today or in the 30 days before, by the API's clock in Dhaka", async () => {
  // 00:30 in Dhaka: the day before in UTC. Within a day of the real one, so that the database agrees.
  const midnight = Date.parse(`${dhakaDay(Date.now())}T00:30:00+06:00`);
  const app = api.appWith({ clock: fixedClock(midnight) });
  const on = (observed_on: string | undefined) => api.create(placeId, draft({ observed_on }), { app });

  for (const day of [dhakaDay(midnight, 1), dhakaDay(midnight, -31), "2026-02-31", "2026-13-01", "0000-00-00"]) {
    expect(await problem(await on(day)), day).toEqual([400, "INVALID_DISH_PRICE_INPUT"]);
  }
  for (const day of [dhakaDay(midnight), dhakaDay(midnight, -30)]) {
    expect((await saved(await on(day))).observed_on).toBe(day);
  }
  expect((await saved(await on(undefined))).observed_on).toBe(dhakaDay(midnight));
});

test("c6 a repeated client_id is 200 with the first row, whatever else the repeat says", async () => {
  const token = newToken();
  const body = draft();
  const first = await saved(await api.create(placeId, body, { token }));

  expect(await saved(await api.create(placeId, body, { token }), 200)).toEqual(first);
  expect(await saved(await api.create(placeId, { ...body, price_bdt: 999 }, { token }), 200)).toEqual(first);
  expect(await rowsOf(db.sql, token)).toHaveLength(1);
  // Another author may use the same one.
  expect((await saved(await api.create(placeId, body))).id).not.toBe(first.id);
});

test("c6 two simultaneous requests with one client_id store one live row, also when they name different dishes", async () => {
  for (const change of [{}, { dish_name: "Tehari" }]) {
    const token = newToken();
    const body = draft();

    const answers = await overlapping(db.sql, [
      () => api.create(placeId, body, { token }), () => api.create(placeId, { ...body, ...change }, { token }),
    ]);

    expect(answers.map((res) => res.status).sort()).toEqual([200, 201]);
    const [row, ...others] = await rowsOf(db.sql, token);
    expect(others).toEqual([]);
    expect(row).toMatchObject({ superseded_at: null });
    for (const res of answers) expect(await res.json()).toMatchObject({ dish_price: { id: row!.id, state: "published" } });
  }
});

test("c6 a client_id used on another place is a mistake, and one of a deleted or purged price is not found", async () => {
  const token = newToken();
  const body = draft();
  const { id } = await saved(await api.create(placeId, body, { token }));

  const other = await insertPlace(db.sql);
  expect(await problem(await api.create(other, body, { token }))).toEqual([400, "INVALID_DISH_PRICE_INPUT"]);
  for (const column of ["deleted_at", "purged_at"]) {
    await db.sql`UPDATE ugc.community_dish_prices SET deleted_at = NULL, purged_at = NULL WHERE id = ${id}`;
    await db.sql`UPDATE ugc.community_dish_prices SET ${db.sql(column)} = now() WHERE id = ${id}`;
    expect(await problem(await api.create(placeId, body, { token }))).toEqual([404, "DISH_PRICE_NOT_FOUND"]);
  }
});

test("c7 a price of a merged place is stored on its survivor", async () => {
  const survivor = await insertPlace(db.sql);
  const merged = await insertPlace(db.sql, { merged_into: survivor });
  const token = newToken();
  const body = draft();

  const price = await saved(await api.create(merged.toUpperCase(), body, { token }));

  expect(price.place_id).toBe(survivor);
  expect((await saved(await api.create(merged, body, { token }), 200)).id).toBe(price.id);
});

test("c7 a hidden, inactive or unknown place, and a merged one with a hidden survivor, are not found", async () => {
  const hidden = await insertPlace(db.sql, { is_hidden: true });
  const gone = [
    hidden,
    await insertPlace(db.sql, { is_active: false }),
    await insertPlace(db.sql, { merged_into: hidden }),
    crypto.randomUUID(),
  ];
  for (const id of gone) {
    const token = newToken();
    expect(await problem(await api.create(id, draft(), { token }))).toEqual([404, "FOOD_PLACE_NOT_FOUND"]);
    expect(await rowsOf(db.sql, token)).toEqual([]);
  }
});
