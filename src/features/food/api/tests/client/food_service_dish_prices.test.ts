// Seam S9: the community dish price methods of the public client (contract v0.9 §2.9), wired to the real application.
import { afterAll, beforeAll, expect, test } from "vitest";
import { createFoodService, FoodApiError, FoodDishPriceApiError } from "../../../foodService";
import type { CreateDishPriceInput } from "../../../types";
import { createTestApp, type TestApp } from "../support/app";
import { storePrice } from "../support/community_prices";
import { asFoodApi, dhakaDay, newToken } from "../support/dish_prices";
import { insertImportRun, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

const BASE_URL = "http://food.example.test";

let db: FileDb;
let on: TestApp;

beforeAll(async () => {
  db = connectFileDb();
  await insertImportRun(db.sql);
  on = createTestApp({ databaseUrl: asFoodApi(db.url), communityMenusMode: "on" });
});

afterAll(async () => {
  await on.close();
  await db.close();
});

let hosts = 0;

/** A client on a network of its own, whose requests the test can read, redirect or fail. */
function connect() {
  const ip = `10.14.0.${++hosts}`;
  const sent: Request[] = [];
  const network = { answer: (request: Request): Response | Promise<Response> => on.app.fetch(request) };
  const service = createFoodService({
    baseUrl: BASE_URL,
    fetch: (request) => {
      sent.push(request.clone());
      request.headers.set("X-Forwarded-For", ip);
      return network.answer(request);
    },
  });
  return { service, sent, network };
}

async function placeWithPrice() {
  const placeId = await insertPlace(db.sql, { name_en: "Corner Hotel" });
  await storePrice(db.sql, placeId, { name: "Tehari", price: 160, on: dhakaDay(Date.now()) });
  return placeId;
}

const failure = (call: Promise<unknown>) => call.then(() => "no failure", (error: unknown) => error);
const serverError = () => Response.json({ error: { code: "INTERNAL_ERROR", message: "x" } }, { status: 500 });

test("c1 includeCommunity asks for and parses the community part; without it the request is v0.8's", async () => {
  const placeId = await placeWithPrice();
  const { service, sent } = connect();

  const plain = await service.getFoodPlaceMenu(placeId);
  const withCommunity = await service.getFoodPlaceMenu(placeId, { includeCommunity: true });

  expect(plain.community).toBeUndefined();
  expect(withCommunity.community?.sections.flatMap((s) => s.items.map((d) => d.price_bdt))).toEqual([160]);
  expect(sent.map((r) => new URL(r.url).search)).toEqual(["", "?include=community"]);
});

test("c2 after a 5xx a community read is an error, never the old body; the plain menu keeps its fallback", async () => {
  const placeId = await placeWithPrice();
  const { service, network } = connect();
  const plain = await service.getFoodPlaceMenu(placeId);
  await service.getFoodPlaceMenu(placeId, { includeCommunity: true });
  await service.searchFoodPlaces({ dish: "tehari", include_community: "true" });

  network.answer = serverError;

  for (const call of [
    () => service.getFoodPlaceMenu(placeId, { includeCommunity: true }),
    () => service.searchFoodPlaces({ dish: "tehari", include_community: "true" }),
  ]) {
    const error = await failure(call());
    expect(error).toBeInstanceOf(FoodApiError);
    expect(error).toMatchObject({ status: 500, code: "INTERNAL_ERROR" });
  }
  expect(await service.getFoodPlaceMenu(placeId)).toEqual(plain);
});

test("c4 a search with include_community parses community_dishes", async () => {
  const placeId = await placeWithPrice();
  const { service } = connect();

  const found = await service.searchFoodPlaces({ dish: "tehari", include_community: "true" });

  const item = found.items.find((i) => i.id === placeId);
  expect(item?.community_dishes?.map((d) => d.price_bdt)).toEqual([160]);
  expect(item?.matched_dishes).toEqual([]);
  expect(found.query.include_community).toBe(true);
});

const draft = (overrides: Partial<CreateDishPriceInput> = {}): CreateDishPriceInput => ({
  client_id: crypto.randomUUID(), category: "biryani_polao", dish_name: "Kacchi Biryani", price_bdt: 320, ...overrides,
});
const emptyPlace = () => insertPlace(db.sql, { name_en: "Corner Hotel" });

test("c3 create, mine, confirm, report and remove work, and the token travels only in the header", async () => {
  const placeId = await emptyPlace();
  const author = connect();
  const reader = connect();
  const token = newToken();
  const other = newToken();
  const mine = author.service.dishPrices(token);

  const { dish_price } = await mine.create(placeId, draft());
  expect(dish_price).toMatchObject({ place_id: placeId, state: "published", price_bdt: 320 });
  expect(await mine.mine(placeId)).toMatchObject({ mode: "on", items: [{ id: dish_price.id }] });
  expect(await reader.service.dishPrices(other).confirm(dish_price.id)).toEqual({ confirmed: true, counted: true });
  expect(await reader.service.dishPrices(other).report(dish_price.id, { reason: "wrong_price" })).toBeUndefined();
  expect(await mine.remove(dish_price.id)).toBeUndefined();
  expect((await mine.mine(placeId)).items).toEqual([]);

  for (const [sent, secret] of [[author.sent, token], [reader.sent, other]] as const) {
    for (const request of sent) {
      expect(request.headers.get("X-Author-Token")).toBe(secret);
      expect(request.url + (await request.text())).not.toContain(secret);
    }
  }
});

test("c3 a retry with the same client_id creates one row", async () => {
  const placeId = await emptyPlace();
  const prices = connect().service.dishPrices(newToken());
  const input = draft();

  const first = await prices.create(placeId, input);
  const again = await prices.create(placeId, input);

  expect(again).toEqual(first);
  expect((await prices.mine(placeId)).items).toHaveLength(1);
});

test("c3 a failure is a FoodDishPriceApiError with the API's code, status and wait; a write is sent once", async () => {
  const placeId = await emptyPlace();
  const { service, sent, network } = connect();
  const author = service.dishPrices(newToken());

  for (const [call, status, code] of [
    [() => author.create(placeId, draft({ dish_name: "Call 01700000000" })), 400, "DISH_TEXT_NOT_ALLOWED"],
    [() => author.confirm(crypto.randomUUID()), 404, "DISH_PRICE_NOT_FOUND"],
    [() => author.remove("not-an-id"), 400, "INVALID_ID"],
    [() => service.dishPrices().create(placeId, draft()), 400, "AUTHOR_TOKEN_REQUIRED"],
  ] as const) {
    const error = await failure(call());
    expect(error).toBeInstanceOf(FoodDishPriceApiError);
    expect(error).toMatchObject({ name: "FoodDishPriceApiError", status, code });
  }

  for (let n = 0; n < 5; n++) await author.create(placeId, draft({ dish_name: `Dish ${n}` }));
  expect(await failure(author.create(placeId, draft()))).toMatchObject({
    status: 429, code: "RATE_LIMITED", retryAfterSeconds: expect.any(Number),
  });

  const before = sent.length;
  network.answer = () => {
    throw new TypeError("fetch failed");
  };
  const lost = await failure(author.create(placeId, draft()));
  expect(lost).toBeInstanceOf(FoodDishPriceApiError);
  expect(lost).toMatchObject({ status: 0, code: "UPSTREAM_UNAVAILABLE" });
  expect(sent.length).toBe(before + 1);
});

test("c3 mine is never answered from an old body after a 5xx", async () => {
  const placeId = await emptyPlace();
  const { service, network } = connect();
  const prices = service.dishPrices(newToken());
  await prices.mine(placeId);

  network.answer = serverError;

  expect(await failure(prices.mine(placeId))).toMatchObject({ status: 500, code: "INTERNAL_ERROR" });
});
