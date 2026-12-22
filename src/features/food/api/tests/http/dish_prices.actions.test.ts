// "Still accurate", reports and self-delete of a community dish price (spec v0.9 §5.2, §6.3).
import { afterAll, beforeAll, expect, test } from "vitest";
import { ConfirmDishPriceResponseSchema } from "../../../contract/schemas";
import { fixedClock } from "../support/clock";
import {
  dhakaDay, dishPriceClient, type DishPriceClient, draft, hashOf, ipHashOf, listed, newIp, newToken, problem, rowOf, saved,
  type Sender,
} from "../support/dish_prices";
import { brandMenuOf, insertDishPrice, insertMenu, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";
import { createFileValkey, type FileValkey } from "../support/valkey";

let db: FileDb;
let valkey: FileValkey;
let api: DishPriceClient;
let placeId: string;
beforeAll(async () => {
  db = connectFileDb();
  valkey = await createFileValkey(18);
  api = dishPriceClient({ databaseUrl: db.url, valkeyUrl: valkey.url });
  placeId = await insertPlace(db.sql);
});
afterAll(async () => {
  await api.close();
  await valkey.drop();
  await db.close();
});

const epochs = async () => [await valkey.client.get("food:epoch"), Number(await valkey.client.get("food:cmenu:epoch"))] as const;
const counted = async (res: Response) => {
  expect(res.status).toBe(200);
  return ConfirmDishPriceResponseSchema.parse(await res.json()).counted;
};
const NOW = Date.now();
const NOT_FOUND = [404, "DISH_PRICE_NOT_FOUND"];
const ban = (token: string) =>
  db.sql`INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by) VALUES (${hashOf(token)}, 'spam', 'Rima')`;

/** Prices that others do not see, by the reason. */
async function unseenPrices(overrides: Record<string, string> = {}): Promise<[string, string][]> {
  const official = await insertPlace(db.sql);
  await insertMenu(db.sql, official, brandMenuOf(`brand_${crypto.randomUUID().slice(0, 8)}`, [["Kacchi", 350]], new Date()));
  const old = dhakaDay(NOW, -91);
  const at = (place: string, row: Record<string, string | null> = {}) => insertDishPrice(db.sql, place, { ...overrides, ...row });
  const erased = { dish_name_en: null, dish_key: null, dish_name_norm: null, option: null };
  return [
    ["pending", await at(placeId, { dish_key: "pp|", moderation_status: "pending" })],
    ["rejected", await at(placeId, { ...erased, moderation_status: "rejected" })],
    ["stale", await at(placeId, { dish_key: "ss|", observed_on: old, created_at: `${old}T12:00:00+06:00` })],
    ["superseded", await at(placeId, { dish_key: "uu|", superseded_at: new Date(NOW).toISOString() })],
    ["deleted", await at(placeId, { ...erased, deleted_at: new Date(NOW).toISOString() })],
    ["purged", await at(placeId, { ...erased, purged_at: new Date(NOW).toISOString() })],
    ["of a place with an official menu", await at(official)],
    ["of a hidden place", await at(await insertPlace(db.sql, { is_hidden: true }))],
  ];
}

test("c1 a confirmation counts once per token, and once in 7 days per network; it never moves an epoch", async () => {
  const id = await insertDishPrice(db.sql, placeId, { dish_key: "c1|" });
  const before = await epochs();
  const first = { token: newToken(), ip: newIp() };

  expect(await counted(await api.confirm(id, first))).toBe(true);
  expect(await counted(await api.confirm(id, first))).toBe(false);
  expect(await counted(await api.confirm(id, { token: first.token, ip: newIp() }))).toBe(false);
  expect(await counted(await api.confirm(id, { token: newToken(), ip: first.ip }))).toBe(false);
  expect(await rowOf(db.sql, id)).toMatchObject({ confirmation_count: 1, last_confirmed_at: expect.any(Date) });

  // The time of a confirmation is the database's, so the week passes in the stored row, not in the API's clock.
  await db.sql`UPDATE ugc.community_dish_confirmations SET created_at = now() - interval '7 days 1 minute' WHERE dish_price_id = ${id}`;
  expect(await counted(await api.confirm(id, { token: newToken(), ip: first.ip }))).toBe(true);
  expect(await rowOf(db.sql, id)).toMatchObject({ confirmation_count: 2 });
  expect(await epochs()).toEqual(before);
});

test("c1 simultaneous confirmations from one network count once", async () => {
  const id = await insertDishPrice(db.sql, placeId, { dish_key: "c1b|" });
  const ip = newIp();

  const answers = await Promise.all([1, 2, 3].map(async () => await counted(await api.confirm(id, { ip }))));

  expect(answers.filter(Boolean)).toHaveLength(1);
  expect(await rowOf(db.sql, id)).toMatchObject({ confirmation_count: 1 });
});

test("c1 the row keeps the hashes of the token and the network, never the values", async () => {
  const id = await insertDishPrice(db.sql, placeId, { dish_key: "c1c|" });
  const sender = { token: newToken(), ip: "203.0.113.80" };
  await api.confirm(id, sender);
  await api.report(id, sender);

  const [confirmation] = await db.sql`SELECT * FROM ugc.community_dish_confirmations WHERE dish_price_id = ${id}`;
  const [report] = await db.sql`SELECT * FROM ugc.community_dish_reports WHERE dish_price_id = ${id}`;
  expect(confirmation).toMatchObject({ confirmer_token_hash: hashOf(sender.token), confirmer_ip_hash: ipHashOf(sender.ip) });
  expect(report).toMatchObject({ reporter_token_hash: hashOf(sender.token), reporter_ip_hash: ipHashOf(sender.ip), reason: "wrong_price" });
  for (const secret of [sender.token, hashOf(sender.token), sender.ip]) expect(JSON.stringify(api.main.logs)).not.toContain(secret);
});

test("c1 a price that no longer looks fresh can be confirmed until its 90 days are over, by the API's clock", async () => {
  const id = await insertDishPrice(db.sql, placeId, { dish_key: "c1d|", observed_on: dhakaDay(NOW), created_at: new Date(NOW).toISOString() });
  const seen = Date.parse(`${dhakaDay(NOW)}T00:00:00+06:00`);
  const at = (now: number) => ({ app: api.appWith({ clock: fixedClock(now) }) });

  expect(await problem(await api.confirm(id, at(seen + 90 * 86_400_000 + 1000)))).toEqual(NOT_FOUND);
  expect(await counted(await api.confirm(id, at(seen + 90 * 86_400_000)))).toBe(true);
});

test("c1 and c2 nobody confirms or reports their own price", async () => {
  const token = newToken();
  const { id } = await saved(await api.create(placeId, draft(), { token }));

  expect(await problem(await api.confirm(id, { token }))).toEqual([403, "OWN_ITEM_NOT_ALLOWED"]);
  expect(await problem(await api.report(id, { token }))).toEqual([403, "OWN_ITEM_NOT_ALLOWED"]);
  expect(await rowOf(db.sql, id)).toMatchObject({ confirmation_count: 0 });
  expect([...await db.sql`SELECT 1 FROM ugc.community_dish_reports WHERE dish_price_id = ${id}`]).toEqual([]);
});

test("c1 and c2 a price that others do not see is not found, to its author too", async () => {
  const token = newToken();
  const unseen = [
    ...await unseenPrices(), ...await unseenPrices({ author_token_hash: hashOf(token) }), ["unknown", crypto.randomUUID()] as const,
  ];
  for (const [why, id] of unseen) {
    expect(await problem(await api.confirm(id, { token })), why).toEqual(NOT_FOUND);
    expect(await problem(await api.report(id)), why).toEqual(NOT_FOUND);
  }
});

test("c2 the third report, from a third phone on a third network, hides the price, and only then is there a new epoch", async () => {
  const id = await insertDishPrice(db.sql, placeId, { dish_key: "c2|" });
  const [foodEpoch, before] = await epochs();
  const status = async () => (await rowOf(db.sql, id)).moderation_status;
  const report = async (sender: Sender) => {
    const res = await api.report(id, sender, { reason: "spam" });
    expect([res.status, await res.json()]).toEqual([200, { reported: true }]);
  };
  const [first, second] = [{ token: newToken(), ip: newIp() }, { token: newToken(), ip: newIp() }];

  await report(first);
  await report(first); // a repeat
  await report(second);
  await report({ token: newToken(), ip: second.ip }); // a third phone on the second network
  expect([await status(), await epochs()]).toEqual(["approved", [foodEpoch, before]]);

  await report({ token: newToken(), ip: newIp() });

  expect([await status(), await epochs()]).toEqual(["pending", [foodEpoch, before + 1]]);
  expect(await problem(await api.report(id))).toEqual(NOT_FOUND);
  expect(await epochs()).toEqual([foodEpoch, before + 1]);
});

test("c2 a price that a moderator approved stays", async () => {
  const id = await insertDishPrice(db.sql, placeId, { dish_key: "c2b|", moderation_status: "pending" });
  await db.sql`SELECT ugc.moderate_dish_price(${id}, 'approve', 'Rima')`;
  const before = await epochs();
  for (let i = 0; i < 4; i++) expect((await api.report(id)).status).toBe(200);

  expect(await rowOf(db.sql, id)).toMatchObject({ moderation_status: "approved" });
  expect(await epochs()).toEqual(before);
});

test("c2 a report holds one known reason and nothing else", async () => {
  const id = await insertDishPrice(db.sql, placeId, { dish_key: "c2c|" });
  for (const body of ["{", "[]", {}, { reason: "bad" }, { reason: "spam", note: "x" }]) {
    expect(await problem(await api.report(id, {}, body))).toEqual([400, "INVALID_DISH_PRICE_INPUT"]);
  }
});

const erasedRow = { dish_name_en: null, dish_name_bn: null, dish_key: null, dish_name_norm: null, dish_name_roman: null, option: null, moderation_reason: null };

test("c3 self-delete erases the text, and can be repeated", async () => {
  const token = newToken();
  const { id } = await saved(await api.create(placeId, draft({ dish_name: "মোরগ পোলাও", option: "Half" }), { token }));
  await db.sql`UPDATE ugc.community_dish_prices SET dish_name_roman = 'morog polao', moderation_reason = 'quotes morog polao' WHERE id = ${id}`;
  const [foodEpoch, before] = await epochs();

  const res = await api.remove(id, { token });
  expect([res.status, await res.text()]).toEqual([204, ""]);

  const row = await rowOf(db.sql, id);
  expect(row).toMatchObject({ ...erasedRow, deleted_at: expect.any(Date), price_bdt: 320 });
  expect(await epochs()).toEqual([foodEpoch, before + 1]);
  expect((await api.remove(id, { token })).status).toBe(204);
  expect((await rowOf(db.sql, id)).deleted_at).toEqual(row.deleted_at);
  expect(await epochs()).toEqual([foodEpoch, before + 1]);
  // The dish is free again.
  await saved(await api.create(placeId, draft({ dish_name: "মোরগ পোলাও", option: "Half" }), { token }));
});

test("c3 self-delete works in every mode, when banned, and on a price that others do not see, which moves no epoch", async () => {
  for (const communityMenusMode of ["off", "read_only", "on"] as const) {
    const token = newToken();
    await ban(token);
    const app = api.appWith({ communityMenusMode });
    const unseen = (await unseenPrices({ author_token_hash: hashOf(token), moderation_reason: "quotes the dish" }))
      .filter(([why]) => ["pending", "rejected", "superseded", "deleted", "purged"].includes(why));
    const live = await insertDishPrice(db.sql, placeId, { author_token_hash: hashOf(token), dish_key: "live|" });
    const [foodEpoch, before] = await epochs();
    for (const [why, id] of unseen) {
      expect((await api.remove(id, { token, app })).status, why).toBe(204);
      expect(await rowOf(db.sql, id), why).toMatchObject({ ...erasedRow, deleted_at: expect.any(Date) });
    }
    expect(await epochs()).toEqual([foodEpoch, before]);

    expect((await api.remove(live, { token, app })).status).toBe(204);
    expect(await epochs()).toEqual([foodEpoch, before + 1]);
  }
});

test("c3 a stale price can be deleted", async () => {
  const token = newToken();
  const stale = (await unseenPrices({ author_token_hash: hashOf(token) })).find(([why]) => why === "stale")![1];

  expect((await api.remove(stale, { token })).status).toBe(204);
  expect(await rowOf(db.sql, stale)).toMatchObject(erasedRow);
});

test("c3 another token is NOT_ITEM_AUTHOR, and an unknown price is not found; nothing changes", async () => {
  const id = await insertDishPrice(db.sql, placeId, { dish_key: "c3|" });
  const before = await epochs();

  expect(await problem(await api.remove(id))).toEqual([403, "NOT_ITEM_AUTHOR"]);
  expect(await problem(await api.remove(crypto.randomUUID()))).toEqual(NOT_FOUND);
  expect(await rowOf(db.sql, id)).toMatchObject({ dish_name_en: "Tehari", deleted_at: null });
  expect(await epochs()).toEqual(before);
});

test("the other routes refuse what a create refuses: the mode, the ID, the token and a ban", async () => {
  const id = await insertDishPrice(db.sql, placeId, { dish_key: "xx|" });
  for (const act of [api.confirm, api.report]) {
    for (const communityMenusMode of ["off", "read_only"] as const) {
      expect(await problem(await act("x", { token: null, app: api.appWith({ communityMenusMode }) }))).toEqual([503, "COMMUNITY_MENUS_UNAVAILABLE"]);
    }
    const banned = newToken();
    await ban(banned);
    expect(await problem(await act(id, { token: banned }))).toEqual([403, "AUTHOR_BANNED"]);
  }
  for (const act of [api.confirm, api.report, api.remove]) {
    expect(await problem(await act("not-a-uuid", { token: null }))).toEqual([400, "INVALID_ID"]);
    for (const token of [null, "short"]) expect(await problem(await act(id, { token }))).toEqual([400, "AUTHOR_TOKEN_REQUIRED"]);
  }
});

test("the other routes have the limits of spec §6.2", async () => {
  const unknown = crypto.randomUUID();
  const windowsOf = async (action: string) => {
    const keys = await valkey.client.keys(`food:ratelimit:dish-price-${action}:*`);
    return [...new Set(keys.map((key) => key.split(":").slice(3, 5).join(":")))].sort();
  };
  // [the action, what it does, its first full window, all its windows]
  for (const [action, act, limit, windows] of [
    ["confirm", api.confirm, 30, ["10m:ip", "10m:token", "1d:ip", "1d:token"]],
    ["report", api.report, 10, ["1d:ip", "1d:token"]],
    ["delete", api.remove, 30, ["10m:ip", "10m:token"]],
  ] as const) {
    await valkey.client.flushdb();
    const sender = { token: newToken(), ip: newIp() };
    for (let i = 0; i < limit; i++) expect(await problem(await act(unknown, sender))).toEqual(NOT_FOUND);
    const refused = await act(unknown, sender);
    expect(Number(refused.headers.get("Retry-After")), action).toBeGreaterThan(0);
    expect(await problem(refused), action).toEqual([429, "RATE_LIMITED"]);
    expect(await problem(await act(unknown, { ...sender, token: newToken() })), action).toEqual(NOT_FOUND);
    expect(await windowsOf(action)).toEqual(windows);
  }
});

test("a deleted price is no longer in its author's list", async () => {
  const token = newToken();
  const place = await insertPlace(db.sql);
  const { id } = await saved(await api.create(place, draft(), { token }));
  expect((await listed(await api.mine(place, { token }))).items).toHaveLength(1);

  await api.remove(id, { token });

  expect((await listed(await api.mine(place, { token }))).items).toEqual([]);
});

// M3: a banned author's prices are not served, so nobody can confirm or report them either.
test("m3 a price of a banned author cannot be confirmed or reported", async () => {
  const author = newToken();
  const id = await insertDishPrice(db.sql, placeId, { dish_key: "bb|", author_token_hash: hashOf(author) });
  expect(await counted(await api.confirm(id))).toBe(true);

  await ban(author);

  expect(await problem(await api.confirm(id))).toEqual(NOT_FOUND);
  expect(await problem(await api.report(id))).toEqual(NOT_FOUND);
});
