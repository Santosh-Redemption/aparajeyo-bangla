// Food v0.8 dish and budget search (Docs: contracts/food_map/CHATBOT_HANDOFF.md §v0.8): the Planner's
// dish and max_price_bdt reach GET /api/v1/food/search, and matched_dishes reach the Composer
// verbatim so prices, servings and dates are quoted, never invented.
import { describe, expect, test } from "vitest";
import { createChatApp } from "../app";
import { inMemoryAlerts } from "../alerts/fake";
import { foodHttp } from "../food/http";
import { inMemoryFoodSearch } from "../food/fake";
import type { FoodMatchedDish, FoodSearchItem, FoodSearchResponse } from "../food/port";
import { retrieveFood } from "../food/source";
import { fixtureLlm, type LlmFixture } from "../llm/fake";
import { parsePlan } from "../llm/planSchema";
import { plannerPrompt, composerPrompt } from "../llm/prompts";
import { inMemoryNewsSearch } from "../news/fake";
import type { Fetch } from "../upstream/http";
import foodSearchMock from "./fixtures/food/food_search.json";
import { chatBody, postChat } from "./support/request";
import { readSse } from "./support/sse";

const catalogue = foodSearchMock as unknown as FoodSearchResponse;

const kacchi: FoodMatchedDish = {
  name_en: null,
  name_bn: "বাসমতি কাচ্চি",
  option: "1 person",
  servings: 1,
  price_bdt: 330,
  observed_at: "2026-11-16T02:00:00+06:00",
  brand: "Example Kacchi House",
  prices_may_vary: true,
};
const burger: FoodMatchedDish = {
  name_en: "Smoky Beef Burger",
  name_bn: null,
  option: null,
  servings: null,
  price_bdt: 450,
  observed_at: "2026-11-30T23:30:00+06:00",
  brand: "Example Burger Co",
  prices_may_vary: false,
};

const withDishes = (dishes: FoodMatchedDish[] | undefined): FoodSearchResponse => ({
  ...catalogue,
  items: [{ ...catalogue.items[0], source: "chain_scraper", matched_dishes: dishes } as FoodSearchItem],
});

function dishFixture(food: Record<string, unknown>): LlmFixture {
  return {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    plan: { intents: ["food_find"], places: [{ text: "Sylhet" }], food },
    compose: { chunks: ["ok [1]"], usage: { input_tokens: 1, output_tokens: 1 } },
  };
}

async function ask(food: FoodSearchResponse, plannedFood: Record<string, unknown>, question = "kacchi under 400") {
  const llm = fixtureLlm(dishFixture(plannedFood));
  const port = inMemoryFoodSearch(food);
  const res = await postChat(
    createChatApp({ llm, food: port, alerts: inMemoryAlerts(), news: inMemoryNewsSearch() }),
    chatBody({ question }),
  );
  await readSse(res);
  return { llm, port };
}

describe("foodHttp query serialization (v0.8)", () => {
  function recorder() {
    const urls: URL[] = [];
    const fetch: Fetch = async (url) => {
      urls.push(new URL(url));
      return new Response(JSON.stringify(catalogue), { status: 200, headers: { "content-type": "application/json" } });
    };
    return { urls, port: foodHttp({ baseUrl: "https://food.example", fetch }) };
  }

  test("dish and max_price_bdt are sent as dish and max_price_bdt (whole taka as a string)", async () => {
    const { urls, port } = recorder();
    await port.search({ dish: "কাচ্চি", max_price_bdt: 400, district_id: "BD6091", limit: 5 });
    expect(Object.fromEntries(urls[0].searchParams)).toEqual({
      dish: "কাচ্চি",
      max_price_bdt: "400",
      district_id: "BD6091",
      limit: "5",
    });
  });

  test("budget alone is a complete request", async () => {
    const { urls, port } = recorder();
    await port.search({ max_price_bdt: 500, limit: 5 });
    expect(Object.fromEntries(urls[0].searchParams)).toEqual({ max_price_bdt: "500", limit: "5" });
  });

  test("without them the request is exactly the v0.5 one", async () => {
    const { urls, port } = recorder();
    await port.search({ q: "kacchi", district_id: "BD6091", sort: "relevance", limit: 5 });
    expect(Object.fromEntries(urls[0].searchParams)).toEqual({
      q: "kacchi",
      district_id: "BD6091",
      sort: "relevance",
      limit: "5",
    });
  });

  test("a v0.8 body with matched_dishes and a widened source passes the runtime check", async () => {
    const body = withDishes([kacchi]);
    const fetch: Fetch = async () => new Response(JSON.stringify(body), { status: 200 });
    const r = await foodHttp({ baseUrl: "https://food.example", fetch }).search({ dish: "kacchi", limit: 5 });
    expect(r.items[0].matched_dishes).toEqual([kacchi]);
  });
});

describe("retrieveFood with dish and budget", () => {
  test("forwards dish and max_price_bdt, and does not AND them with a free-text q, cuisine or category", async () => {
    const { port } = await ask(withDishes([kacchi]), {
      query_en: "kacchi",
      query_bn: "কাচ্চি",
      cuisines: ["biryani_kacchi"],
      categories: ["restaurant"],
      dish: "kacchi",
      max_price_bdt: 400,
    });
    expect(port.calls).toEqual([{ limit: 5, district_id: "BD6091", dish: "kacchi", max_price_bdt: 400 }]);
  });

  test("out-of-range budgets and over-long dishes are dropped, not sent", async () => {
    const { port } = await ask(withDishes([]), { query_en: "x", dish: "d".repeat(61), max_price_bdt: 5 });
    expect(port.calls[0]).not.toHaveProperty("dish");
    expect(port.calls[0]).not.toHaveProperty("max_price_bdt");
    const high = await ask(withDishes([]), { dish: "burger", max_price_bdt: 50001 });
    expect(high.port.calls[0]).toMatchObject({ dish: "burger" });
    expect(high.port.calls[0]).not.toHaveProperty("max_price_bdt");
  });

  test("a fractional budget is rounded to whole taka", async () => {
    const { port } = await ask(withDishes([]), { dish: "burger", max_price_bdt: 499.6 });
    expect(port.calls[0].max_price_bdt).toBe(500);
  });

  test("a plan without dish or budget keeps the v0.5 search (q from the Planner)", async () => {
    const { port } = await ask(withDishes(undefined), { query_en: "kacchi", query_bn: "কাচ্চি", cuisines: ["biryani_kacchi"] });
    expect(port.calls).toEqual([{ limit: 5, district_id: "BD6091", cuisine: ["biryani_kacchi"] }]);
  });

  test("matched_dishes reach the Composer with exact price, servings, option, brand, BST date and the vary flag", async () => {
    const { llm } = await ask(withDishes([kacchi, burger]), { dish: "kacchi", max_price_bdt: 400 });
    const blocks = llm.composeInputs[0].sourceBlocks;
    const json = JSON.parse(blocks.match(/<source id=1 type=food>(.*)<\/source>/)![1]);
    expect(json.matched_dishes).toEqual([
      {
        dish: "বাসমতি কাচ্চি",
        option: "1 person",
        servings: 1,
        price_bdt: 330,
        seen_on: "16 Nov 2026",
        menu_credit: "Menu: Example Kacchi House website",
        prices_may_vary: true,
      },
      {
        dish: "Smoky Beef Burger",
        option: null,
        servings: null,
        price_bdt: 450,
        seen_on: "30 Nov 2026",
        menu_credit: "Menu: Example Burger Co website",
        prices_may_vary: false,
      },
    ]);
    expect(blocks).not.toMatch(/observed_at|2026-11-16T/);
  });

  test("an English Question prefers name_en and a Bangla one prefers name_bn", async () => {
    const both: FoodMatchedDish = { ...kacchi, name_en: "Basmati Kacchi", name_bn: "বাসমতি কাচ্চি" };
    const en = await ask(withDishes([both]), { dish: "kacchi" }, "kacchi in Sylhet");
    expect(en.llm.composeInputs[0].sourceBlocks).toContain('"dish":"Basmati Kacchi"');
    const bn = await ask(withDishes([both]), { dish: "kacchi" }, "সিলেটে কাচ্চি");
    expect(bn.llm.composeInputs[0].sourceBlocks).toContain('"dish":"বাসমতি কাচ্চি"');
  });

  test("a dish search whose place has no matched_dishes tells the Composer there is no menu price, with no price field", async () => {
    for (const none of [undefined, []]) {
      const { llm } = await ask(withDishes(none), { dish: "kacchi", max_price_bdt: 400 });
      const json = JSON.parse(llm.composeInputs[0].sourceBlocks.match(/<source id=1 type=food>(.*)<\/source>/)![1]);
      expect(json.matched_dishes).toBeUndefined();
      expect(json.menu_price).toBe("not available");
      expect(JSON.stringify(json)).not.toMatch(/price_bdt/);
    }
  });

  test("a plain search (no dish, no budget) adds no menu fields", async () => {
    const { llm } = await ask(withDishes([kacchi]), { query_en: "kacchi" });
    const json = JSON.parse(llm.composeInputs[0].sourceBlocks.match(/<source id=1 type=food>(.*)<\/source>/)![1]);
    expect(json).not.toHaveProperty("menu_price");
    expect(json).not.toHaveProperty("matched_dishes");
  });

  test("no results at all is an empty list, not a crash", async () => {
    const port = inMemoryFoodSearch({ ...catalogue, items: [] });
    await expect(retrieveFood(port, { dish: "kacchi", max_price_bdt: 400 }, null, 1, "en")).resolves.toEqual([]);
  });

  test("an unparseable observed_at is omitted rather than shown wrong", async () => {
    const { llm } = await ask(withDishes([{ ...kacchi, observed_at: "garbage" }]), { dish: "kacchi" });
    const json = JSON.parse(llm.composeInputs[0].sourceBlocks.match(/<source id=1 type=food>(.*)<\/source>/)![1]);
    expect(json.matched_dishes).toBeUndefined();
    expect(json.menu_price).toBe("not available");
  });
});

describe("Planner wire schema and prompts", () => {
  const base = {
    intents: ["food_find"],
    places: [],
    help_topic: null,
    news: null,
    alerts: null,
    time_range: null,
    unsupported_domain: null,
    is_banglish: true,
    clarify: null,
  };
  const food = { query_en: "kacchi", query_bn: "কাচ্চি", cuisines: [], categories: [], dish: "kacchi", max_price_bdt: 400 };

  test("parsePlan carries dish and max_price_bdt through", () => {
    const plan = parsePlan(JSON.stringify({ ...base, food }));
    expect(plan?.food).toMatchObject({ dish: "kacchi", max_price_bdt: 400 });
  });

  test("the fields are required-but-nullable in the JSON Schema (strict mode)", () => {
    expect(parsePlan(JSON.stringify({ ...base, food: { ...food, dish: null, max_price_bdt: null } }))?.food).toMatchObject({
      dish: null,
      max_price_bdt: null,
    });
    expect(parsePlan(JSON.stringify({ ...base, food: { query_en: null, query_bn: null, cuisines: [], categories: [] } }))).toBeNull();
  });

  test("the Planner prompt tells it to fill dish and max_price_bdt from Bangla, Banglish and English budgets", () => {
    const { system } = plannerPrompt({ question: "q", history: [], today: "2026-12-22" });
    expect(system).toMatch(/dish/);
    expect(system).toMatch(/max_price_bdt/);
    expect(system).toMatch(/400 takar moddhe kacchi/);
    expect(system).toMatch(/cheapest burger under 500/);
  });

  test("the Composer prompt demands dated, credited prices and forbids inventing them", () => {
    const { system } = composerPrompt({ question: "q", sourceBlocks: "", answerLang: "en" });
    expect(system).toMatch(/seen_on/);
    expect(system).toMatch(/menu_credit/);
    expect(system).toMatch(/prices_may_vary/);
    expect(system).toMatch(/menu_price/);
    expect(system).toMatch(/never (invent|guess|estimate)/i);
  });
});
