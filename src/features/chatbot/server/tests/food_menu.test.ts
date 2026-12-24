// Food v0.8 dish and budget search (Docs: contracts/food_map/CHATBOT_HANDOFF.md §v0.8): the Planner's
// dish and max_price_bdt reach GET /api/v1/food/search, and matched_dishes reach the Composer
// verbatim so prices, servings and dates are quoted, never invented.
import { describe, expect, test } from "vitest";
import { createChatApp } from "../app";
import { inMemoryAlerts } from "../alerts/fake";
import type { Source } from "../../contract/schemas";
import { allAlerts, NOW } from "./fixtures/alerts/alerts";
import { foodHttp } from "../food/http";
import { inMemoryFoodSearch } from "../food/fake";
import type { FoodCommunityMatchedDish, FoodMatchedDish, FoodSearchItem, FoodSearchResponse } from "../food/port";
import { retrieveFood } from "../food/source";
import { fixtureLlm, type LlmFixture } from "../llm/fake";
import { parsePlan } from "../llm/planSchema";
import { plannerPrompt, composerPrompt } from "../llm/prompts";
import { inMemoryNewsSearch } from "../news/fake";
import type { Fetch } from "../upstream/http";
import foodSearchMock from "./fixtures/food/food_search.json";
import communityMock from "./fixtures/food/food_search_dish_community.json";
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
    expect(port.calls).toEqual([
      { limit: 5, district_id: "BD6091", dish: "kacchi", max_price_bdt: 400, include_community: true, sort: "relevance" },
    ]);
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
  const food = { query_en: "kacchi", query_bn: "কাচ্চি", cuisines: [], categories: [], dish: "kacchi", max_price_bdt: 400, wants_menu: false };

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

describe("v0.9 community opt-in", () => {
  function urlFor(params: Parameters<ReturnType<typeof foodHttp>["search"]>[0]) {
    const urls: URL[] = [];
    const fetch: Fetch = async (url) => {
      urls.push(new URL(url));
      return new Response(JSON.stringify(catalogue), { status: 200 });
    };
    return foodHttp({ baseUrl: "https://food.example", fetch })
      .search(params)
      .then(() => Object.fromEntries(urls[0].searchParams));
  }

  test("include_community is sent as include_community=true", async () => {
    await expect(urlFor({ dish: "tehari", max_price_bdt: 200, include_community: true, limit: 5 })).resolves.toEqual({
      dish: "tehari",
      max_price_bdt: "200",
      include_community: "true",
      limit: "5",
    });
  });

  test("a dish-only and a budget-only search both opt in", async () => {
    const dish = await ask(withDishes([]), { dish: "tehari" });
    expect(dish.port.calls[0]).toMatchObject({ dish: "tehari", include_community: true });
    const budget = await ask(withDishes([]), { max_price_bdt: 200 });
    expect(budget.port.calls[0]).toMatchObject({ max_price_bdt: 200, include_community: true });
  });

  test("a non-dish search, or one whose dish and budget are dropped, does not opt in", async () => {
    const plain = await ask(withDishes(undefined), { query_en: "kacchi" });
    expect(plain.port.calls[0]).not.toHaveProperty("include_community");
    const dropped = await ask(withDishes(undefined), { dish: "d".repeat(61), max_price_bdt: 5 });
    expect(dropped.port.calls[0]).not.toHaveProperty("include_community");
  });
});

const tehari: FoodCommunityMatchedDish = {
  tier: "community",
  name_en: "Tehari",
  name_bn: null,
  option: "Full",
  servings: 1,
  price_bdt: 180,
  observed_on: "2026-12-10",
  confirmations: 2,
};

const withCommunity = (
  community: FoodCommunityMatchedDish[] | undefined,
  official: FoodMatchedDish[] = [],
): FoodSearchResponse => ({
  ...catalogue,
  items: [{ ...catalogue.items[0], matched_dishes: official, community_dishes: community } as FoodSearchItem],
});

async function composed(food: FoodSearchResponse, question = "tehari under 200") {
  const { llm } = await ask(food, { dish: "tehari", max_price_bdt: 200 }, question);
  const blocks = llm.composeInputs[0].sourceBlocks;
  return { blocks, json: JSON.parse(blocks.match(/<source id=1 type=food>(.*)<\/source>/)![1]) };
}

describe("v0.9 community_dishes", () => {
  test("the contract mock passes the runtime check with the two tiers in separate fields", async () => {
    const fetch: Fetch = async () => new Response(JSON.stringify(communityMock), { status: 200 });
    const r = await foodHttp({ baseUrl: "https://food.example", fetch }).search({
      dish: "kacchi",
      include_community: true,
      limit: 10,
    });
    expect(r.items[0].community_dishes).toEqual([]);
    expect(r.items[1].matched_dishes).toEqual([]);
    expect(r.items[1].community_dishes?.[0]).toMatchObject({ price_bdt: 300, observed_on: "2026-12-10" });
  });

  test("an English answer gets the dated price with a community credit, never a menu credit", async () => {
    const { json, blocks } = await composed(withCommunity([tehari]));
    expect(json.community_dishes).toEqual([
      {
        dish: "Tehari",
        option: "Full",
        servings: 1,
        price_bdt: 180,
        seen_on: "10 Dec 2026",
        confirmations: 2,
        community_credit: "Community-reported price",
      },
    ]);
    expect(json).not.toHaveProperty("matched_dishes");
    expect(json).not.toHaveProperty("menu_price");
    expect(blocks).not.toMatch(/menu_credit|Menu:|website|brand|observed_on|2026-12-10/);
  });

  test("a Bangla answer gets the Bangla credit and dish name", async () => {
    const both = { ...tehari, name_en: null, name_bn: "তেহারি" };
    const { json } = await composed(withCommunity([both]), "২০০ টাকার মধ্যে তেহারি");
    expect(json.community_dishes[0]).toMatchObject({
      dish: "তেহারি",
      community_credit: "ব্যবহারকারীদের জানানো দাম",
    });
  });

  test("an earlier price is passed with its date when it differs, and dropped when it does not", async () => {
    const changed = { ...tehari, earlier_price_bdt: 160, earlier_observed_on: "2026-11-02" };
    expect((await composed(withCommunity([changed]))).json.community_dishes[0]).toMatchObject({
      earlier_price_bdt: 160,
      earlier_seen_on: "2 Nov 2026",
    });
    for (const earlier_price_bdt of [180, null]) {
      const { json } = await composed(withCommunity([{ ...changed, earlier_price_bdt }]));
      expect(json.community_dishes[0]).not.toHaveProperty("earlier_price_bdt");
      expect(json.community_dishes[0]).not.toHaveProperty("earlier_seen_on");
    }
  });

  test("a missing or unreadable observed_on drops the price rather than quoting it undated", async () => {
    for (const observed_on of [undefined, "", "garbage", "2026-02-30", "2026-12"]) {
      const bad = { ...tehari, observed_on } as unknown as FoodCommunityMatchedDish;
      const { json, blocks } = await composed(withCommunity([bad]));
      expect(json).not.toHaveProperty("community_dishes");
      expect(json.menu_price).toBe("not available");
      expect(blocks).not.toMatch(/price_bdt/);
    }
  });

  test("official matched_dishes win: a community price for the same place is not passed on", async () => {
    for (const official of [kacchi, { ...kacchi, observed_at: "garbage" }]) {
      const { json, blocks } = await composed(withCommunity([tehari], [official]));
      expect(json).not.toHaveProperty("community_dishes");
      expect(blocks).not.toContain("Community-reported");
    }
  });

  test("a plain search adds no community fields", async () => {
    const { llm } = await ask(withCommunity([tehari]), { query_en: "tehari" });
    expect(llm.composeInputs[0].sourceBlocks).not.toMatch(/community|price_bdt/);
  });
});

describe("v0.9 Composer prompt: community prices", () => {
  const { system } = composerPrompt({ question: "q", sourceBlocks: "", answerLang: "bn" });

  test("quotes community_dishes as guest-reported, with the date and any earlier price", () => {
    expect(system).toMatch(/community_dishes/);
    expect(system).toMatch(/community_credit/);
    expect(system).toMatch(/a guest reported/);
    expect(system).toMatch(/earlier_price_bdt/);
    expect(system).toMatch(/earlier_seen_on/);
  });

  test("never credits them to a restaurant, its website, a menu or a delivery app, and prefers official prices", () => {
    expect(system).toMatch(/never say or imply that a community price is from a menu, a website, the restaurant or a delivery app/i);
    expect(system).toMatch(/prefer matched_dishes/i);
  });
});

describe("dish search order", () => {
  test("a dish search asks for relevance, so an exact dish outranks a fuzzy look-alike", async () => {
    const { port } = await ask(withDishes([kacchi]), { dish: "kacchi" });
    expect(port.calls[0]).toMatchObject({ dish: "kacchi", sort: "relevance" });
  });

  test("a budget alone keeps the default order (the Food API rejects relevance without a dish)", async () => {
    const { port } = await ask(withDishes([]), { max_price_bdt: 200 });
    expect(port.calls[0]).not.toHaveProperty("sort");
  });
});

describe("wants_menu: which places have a menu", () => {
  const menus = { query_en: "restaurant", query_bn: "রেস্তোরাঁ", cuisines: [], categories: ["restaurant"], wants_menu: true };

  test("searches every priced dish, guest-reported ones included, in the default order", async () => {
    const { port } = await ask(withDishes([kacchi]), menus, "what restaurants have menu available?");
    expect(port.calls).toEqual([{ limit: 5, district_id: "BD6091", max_price_bdt: 50_000, include_community: true }]);
  });

  test("with a dish it is a normal dish search, without the price ceiling", async () => {
    const { port } = await ask(withDishes([kacchi]), { dish: "kacchi", wants_menu: true });
    expect(port.calls[0]).not.toHaveProperty("max_price_bdt");
  });

  async function askEmpty(question: string, food: Record<string, unknown>, places = [{ text: "Sylhet" }]) {
    const fixture = dishFixture(food);
    const llm = fixtureLlm({ ...fixture, plan: { ...fixture.plan, places } });
    const app = createChatApp({
      llm,
      food: inMemoryFoodSearch({ ...catalogue, items: [] }),
      alerts: inMemoryAlerts(allAlerts),
      news: inMemoryNewsSearch(),
      now: () => NOW,
    });
    const events = await readSse(await postChat(app, chatBody({ question })));
    const data = <T,>(event: string) => events.filter((e) => e.event === event).map((e) => e.data as T);
    return {
      llm,
      sources: data<{ sources: Source[] }>("sources")[0].sources,
      text: data<{ text: string }>("delta").map((d) => d.text).join(""),
      done: data<Record<string, unknown>>("done")[0],
    };
  }

  test.each([
    ["which restaurants have a menu?", "No menus or reported prices for Sylhet yet.", "Official alerts for this area"],
    ["কোন রেস্তোরাঁয় মেনু আছে?", "সিলেট এলাকার কোনো মেনু বা জানানো দাম এখনো ম্যাপে নেই।", "এই এলাকার সরকারি সতর্কতা"],
  ])("%s with nothing priced says so, without a Composer call, still citing Pinned Alerts", async (question, reply, pinned) => {
    const { llm, sources, text, done } = await askEmpty(question, menus);
    expect(llm.composeInputs).toHaveLength(0);
    expect(text.startsWith(reply)).toBe(true);
    expect(text).toContain(pinned);
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.every((s) => s.type === "alert" && s.pinned)).toBe(true);
    expect(done).toMatchObject({ outcome: "refused", refusal_reason: "no_results" });
  });

  test("with no district the empty reply names no place", async () => {
    const { text } = await askEmpty("which restaurants have a menu?", menus, []);
    expect(text).toBe("No menus or reported prices on the map yet.");
  });

  test("an empty search with a budget keeps the general no-results reply", async () => {
    const { text } = await askEmpty("menus under 100?", { ...menus, max_price_bdt: 100 });
    expect(text).not.toContain("No menus");
  });

  test("the Planner sets wants_menu, and the wire schema requires it", () => {
    const { system } = plannerPrompt({ question: "q", history: [], today: "2026-12-22" });
    expect(system).toMatch(/wants_menu: true/);
    const base = { intents: ["food_find"], places: [], help_topic: null, news: null, alerts: null, time_range: null, unsupported_domain: null, is_banglish: false, clarify: null };
    const food = { query_en: null, query_bn: null, cuisines: [], categories: [], dish: null, max_price_bdt: null };
    expect(parsePlan(JSON.stringify({ ...base, food: { ...food, wants_menu: true } }))?.food).toMatchObject({ wants_menu: true });
    expect(parsePlan(JSON.stringify({ ...base, food }))).toBeNull();
  });
});

describe("Composer prompt: plain wording and districts", () => {
  test.each(["en", "bn"] as const)("%s: never talks about sources or provided data, and names each food place's district", (answerLang) => {
    const { system } = composerPrompt({ question: "q", sourceBlocks: "", answerLang });
    expect(system).toMatch(/never (write|say)[^.]*"sources"[^.]*"provided data"/i);
    expect(system).toContain("the map doesn't have");
    expect(system).toContain("ম্যাপে এখনো");
    expect(system).toMatch(/food place[^.]*district/i);
  });
});
