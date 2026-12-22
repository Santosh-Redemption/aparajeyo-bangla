// What happens to the text of a dish price before it is stored (spec v0.9 §5.1 steps 5 and 10, §6.1).
import { customJudge, JudgeError, type JudgeResult } from "thamen-bhai/ai";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createDishPriceModerator } from "../../dish_price_moderation";
import {
  dishPriceClient, type DishPriceClient, draft, hashOf, ipHashOf, newIp, newToken, problem, rowOf, rowsOf, saved,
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
  valkey = await createFileValkey(17);
  api = dishPriceClient({ databaseUrl: db.url, valkeyUrl: valkey.url });
  placeId = await insertPlace(db.sql);
});
afterAll(async () => {
  await api.close();
  await valkey.drop();
  await db.close();
});

const judged = (answer: JudgeResult | Error) => api.appWith({
  dishModerator: createDishPriceModerator({
    judges: [customJudge("fake:judge", () => {
      if (answer instanceof Error) throw answer;
      return answer;
    })],
  }),
});
const epoch = async () => Number(await valkey.client.get("food:cmenu:epoch"));

test("c1 a link or a phone number in the name or the option is DISH_TEXT_NOT_ALLOWED, and costs no attempt", async () => {
  const sender = { token: newToken(), ip: newIp() };
  for (const text of ["wa.me/8801700000000", "https://fb.me/x", "www.kacchi.example", "Call 01700-000000", "০১৭০০০০০০০০"]) {
    for (const field of ["dish_name", "option"]) {
      expect(await problem(await api.create(placeId, draft({ [field]: text }), sender)), text).toEqual([400, "DISH_TEXT_NOT_ALLOWED"]);
    }
  }
  expect(await rowsOf(db.sql, sender.token)).toEqual([]);
  // Five a 10 minutes: none of the ten above counted.
  for (let i = 0; i < 5; i++) await saved(await api.create(placeId, draft(), sender));
});

test("c1 a phone number split between the name and the option is DISH_TEXT_NOT_ALLOWED", async () => {
  const sender = { token: newToken(), ip: newIp() };

  const res = await api.create(placeId, draft({ dish_name: "Kacchi 01712", option: "345678" }), sender);

  expect(await problem(res)).toEqual([400, "DISH_TEXT_NOT_ALLOWED"]);
  expect(await rowsOf(db.sql, sender.token)).toEqual([]);
});

test("c2 names and options with numbers are accepted", async () => {
  for (const [dish_name, option] of [
    ["Chicken 65", "Burger 2pc"], ["7 Up", "Coke 250ml"], ["1.5L", "Pepsi 500 ml"], ["Set Menu 2", "১/২ প্লেট"],
  ]) await saved(await api.create(placeId, draft({ dish_name, option })));
});

test("c3 'review' stores a pending price that its author alone sees, without a new epoch", async () => {
  const app = judged({ violation: true, confidence: 0.6, reason: "maybe an ad" });
  const before = await epoch();

  const price = await saved(await api.create(placeId, draft(), { app }));

  expect(price).toMatchObject({ state: "pending", name_en: "Kacchi Biryani" });
  expect(await rowOf(db.sql, price.id)).toMatchObject({
    moderation_status: "pending", moderation_source: "ai", moderation_judge: "fake:judge", moderation_confidence: 0.6,
    moderation_reason: "maybe an ad",
  });
  expect(await epoch()).toBe(before);
});

test("c3 a pending price that supersedes a published one is a visible change", async () => {
  const token = newToken();
  await saved(await api.create(placeId, draft(), { token }));
  const before = await epoch();

  const app = judged({ violation: true, confidence: 0.6, reason: "maybe an ad" });
  await saved(await api.create(placeId, draft(), { token, app }));

  expect(await epoch()).toBe(before + 1);
});

test("c3 'block', from the Judge or from the rules, is DISH_PRICE_REJECTED without the reason, and stores and logs nothing", async () => {
  const byJudge = judged({ violation: true, confidence: 0.95, reason: "an advertisement" });
  const before = await epoch();
  for (const [app, dish_name] of [[byJudge, "Best phone shop"], [api.main, "khankir pola"]] as const) {
    const token = newToken();
    const res = await api.create(placeId, draft({ dish_name }), { token, app });
    expect(await res.clone().text()).not.toContain("advertisement");
    expect(await problem(res)).toEqual([400, "DISH_PRICE_REJECTED"]);
    expect(await rowsOf(db.sql, token)).toEqual([]);
    expect(JSON.stringify(app.logs)).not.toContain(dish_name);
  }
  expect(await epoch()).toBe(before);
});

test("c3 when no Judge answers, the price is published and the row says so", async () => {
  const price = await saved(await api.create(placeId, draft(), { app: judged(new JudgeError("timeout", "down")) }));

  expect(price.state).toBe("published");
  expect(await rowOf(db.sql, price.id)).toMatchObject({ moderation_status: "approved", moderation_degraded: expect.any(String) });
});

test("c4 Valkey holds only the counters and the epoch of community menus: no text, token or address", async () => {
  const sender = { token: newToken(), ip: "203.0.113.78" };
  const app = judged({ violation: false, confidence: 0.9, reason: "a dish" });
  await valkey.client.flushdb();

  await saved(await api.create(placeId, draft({ dish_name: "Hidden Rezala" }), { ...sender, app }));

  const [token, ip] = [hashOf(sender.token), ipHashOf(sender.ip)];
  const keys = (await valkey.client.keys("*")).sort();
  expect(keys).toEqual([
    "food:cmenu:epoch",
    `food:ratelimit:dish-price-create-place:1d:token:${token}:${placeId}`,
    `food:ratelimit:dish-price-create:10m:ip:${ip}`,
    `food:ratelimit:dish-price-create:10m:token:${token}`,
    `food:ratelimit:dish-price-create:1d:ip:${ip}`,
    `food:ratelimit:dish-price-create:1d:token:${token}`,
  ].sort());
  for (const key of keys) {
    expect(await valkey.client.get(key)).toBe("1");
    if (key !== "food:cmenu:epoch") expect(await valkey.client.ttl(key)).toBeGreaterThan(0);
  }
});
