// Partial failures degrade, they don't fail the turn (ticket 0014 decision, 2026-12-10). A Port
// whose upstream fails (UpstreamError) is dropped with a structured warning, and the Answer ends
// with a templated notice naming what couldn't be checked (a final `delta`: no new event type, no
// contract change). Only when every domain the Intent needs fails is the turn `upstream_down`.
import { describe, expect, test } from "vitest";
import { ChatSseEventSchema, type Source } from "../../contract/schemas";
import { inMemoryAlerts } from "../alerts/fake";
import type { AlertsPort } from "../alerts/port";
import { createChatApp } from "../app";
import { inMemoryFoodSearch } from "../food/fake";
import type { FoodSearchPort, FoodSearchResponse } from "../food/port";
import { fixtureLlm, type LlmFixture } from "../llm/fake";
import { inMemoryNewsSearch } from "../news/fake";
import type { NewsSearchPort } from "../news/port";
import { UpstreamError } from "../upstream/http";
import { allAlerts, NOW } from "./fixtures/alerts/alerts";
import foodSearchMock from "./fixtures/food/food_search.json";
import foodKacchiSylhet from "./fixtures/llm/food_kacchi_sylhet.json";
import newsGazipurYesterday from "./fixtures/llm/news_gazipur_yesterday.json";
import alertsFloodSylhet from "./fixtures/llm/alerts_flood_sylhet.json";
import { newsItems } from "./fixtures/news/news";
import { recordingLogger } from "./support/logger";
import { chatBody, postChat } from "./support/request";
import { readSse } from "./support/sse";

const down = (domain: "food" | "news" | "alerts") => new UpstreamError(domain, "HTTP 503", 503);
const foodDown: FoodSearchPort = { search: () => Promise.reject(down("food")) };
const newsDown: NewsSearchPort = { search: () => Promise.reject(down("news")) };
const alertsDown: AlertsPort = { list: () => Promise.reject(down("alerts")) };

async function ask(
  fixture: LlmFixture,
  ports: { food?: FoodSearchPort; news?: NewsSearchPort; alerts?: AlertsPort },
  body: Record<string, unknown> = {},
) {
  const logger = recordingLogger();
  const llm = fixtureLlm(fixture);
  const app = createChatApp({
    llm,
    food: ports.food ?? inMemoryFoodSearch(foodSearchMock as unknown as FoodSearchResponse),
    news: ports.news ?? inMemoryNewsSearch(newsItems, () => NOW),
    alerts: ports.alerts ?? inMemoryAlerts(allAlerts),
    now: () => NOW,
    logger,
  });
  const events = await readSse(await postChat(app, chatBody({ question: "q", ...body })));
  for (const e of events) expect(ChatSseEventSchema.safeParse(e).success).toBe(true);
  const sources = (events.find((e) => e.event === "sources")?.data as { sources: Source[] } | undefined)?.sources ?? [];
  const text = events
    .filter((e) => e.event === "delta")
    .map((e) => (e.data as { text: string }).text)
    .join("");
  return { events, sources, text, logger, llm, last: events.at(-1)! };
}

/** food_find + news_search in Sylhet ("kacchi in Sylhet, and any news there?"). */
const foodAndNewsSylhet: LlmFixture = {
  ...foodKacchiSylhet,
  plan: {
    ...foodKacchiSylhet.plan,
    intents: ["food_find", "news_search"],
    news: { query_en: "Sylhet news", query_bn: "সিলেট খবর" },
  },
};

/** food_find + news_search in Gazipur yesterday. */
const foodAndNewsGazipur: LlmFixture = {
  ...newsGazipurYesterday,
  plan: { ...newsGazipurYesterday.plan, intents: ["food_find", "news_search"], food: { query_en: "kacchi", query_bn: "কাচ্চি" } },
};

describe("a secondary fetch fails: the turn still answers", () => {
  test("Pinned Alerts down during a Food turn → answered from Food, a warning logged, and a notice that alerts weren't checked", async () => {
    const { last, sources, text, logger } = await ask(foodKacchiSylhet, { alerts: alertsDown });

    expect(last.event).toBe("done");
    expect(last.data).toMatchObject({ outcome: "answered" });
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.every((s) => s.type === "food")).toBe(true);
    expect(text).toMatch(/Official alerts couldn't be checked/);
    expect(logger.warnings).toContainEqual({
      message: "retrieval: upstream unavailable, answering without it",
      fields: expect.objectContaining({ domain: "alerts", error: expect.stringContaining("HTTP 503") }),
    });
  });

  test("the notice is in the Answer Language", async () => {
    const { text } = await ask(foodKacchiSylhet, { alerts: alertsDown }, { question: "সিলেটে কাচ্চি কোথায়?" });
    expect(text).toMatch(/সরকারি সতর্কতা এখন দেখা যায়নি/);
  });
});

describe("one domain of a multi-domain Question fails: the others answer", () => {
  test("News down in a food + news Question → food Sources only, with the news notice", async () => {
    const { last, sources, text, logger } = await ask(foodAndNewsSylhet, { news: newsDown });

    expect(last.data).toMatchObject({ outcome: "answered" });
    expect(sources.some((s) => s.type === "food")).toBe(true);
    expect(sources.some((s) => s.type === "news")).toBe(false);
    expect(text).toMatch(/News couldn't be searched right now/);
    expect(logger.warnings.map((w) => w.fields?.domain)).toEqual(["news"]);
  });

  test("Food down in a food + news Question → news Sources only, with the food notice", async () => {
    const { last, sources, text } = await ask(foodAndNewsGazipur, { food: foodDown });

    expect(last.data).toMatchObject({ outcome: "answered" });
    expect(sources.some((s) => s.type === "news")).toBe(true);
    expect(sources.some((s) => s.type === "food")).toBe(false);
    expect(text).toMatch(/Food places couldn't be searched right now/);
  });

  test("a surviving domain with no results is a no_results Refusal that still says what couldn't be checked", async () => {
    const { last, text } = await ask(foodAndNewsSylhet, { news: newsDown, food: inMemoryFoodSearch() });

    expect(last.data).toMatchObject({ outcome: "refused", refusal_reason: "no_results" });
    expect(text).toMatch(/News couldn't be searched right now/);
  });
});

describe("every domain the Intent needs fails: upstream_down", () => {
  const upstreamDown = { event: "error", data: { code: "upstream_down", message: expect.any(String) } };

  test("food_find with Food down (even though the Pinned Alerts arrived)", async () => {
    const { events, last, llm } = await ask(foodKacchiSylhet, { food: foodDown });
    expect(last).toEqual(upstreamDown);
    expect(events.some((e) => e.event === "done" || e.event === "sources")).toBe(false);
    expect(llm.composeInputs).toHaveLength(0);
  });

  test("alerts_check with Alerts down", async () => {
    const { last } = await ask(alertsFloodSylhet, { alerts: alertsDown });
    expect(last).toEqual(upstreamDown);
  });

  test("food + news with both down", async () => {
    const { last } = await ask(foodAndNewsSylhet, { food: foodDown, news: newsDown });
    expect(last).toEqual(upstreamDown);
  });

  test("the message never carries the upstream's text", async () => {
    const leaky: FoodSearchPort = { search: () => Promise.reject(new UpstreamError("food", "HTTP 500", 500)) };
    const { last } = await ask(foodKacchiSylhet, { food: leaky });
    expect(JSON.stringify(last.data)).not.toMatch(/HTTP|500|food upstream/);
  });
});

test("a Port failing with a bug (not an UpstreamError) is still `internal`, never silently dropped", async () => {
  const buggy: FoodSearchPort = { search: () => Promise.reject(new TypeError("x is undefined")) };
  const { last } = await ask(foodKacchiSylhet, { food: buggy });
  expect(last).toEqual({ event: "error", data: { code: "internal", message: expect.any(String) } });
});
