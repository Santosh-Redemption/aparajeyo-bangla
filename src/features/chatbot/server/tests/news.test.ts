import { describe, expect, test } from "vitest";
import { ChatSseEventSchema, type Source } from "../../contract/schemas";
import { inMemoryAlerts } from "../alerts/fake";
import type { AlertDetail } from "../alerts/port";
import { createChatApp } from "../app";
import { inMemoryFoodSearch } from "../food/fake";
import type { FoodSearchResponse } from "../food/port";
import { fixtureLlm, type LlmFixture } from "../llm/fake";
import { plannerPrompt } from "../llm/prompts";
import { inMemoryNewsSearch } from "../news/fake";
import type { NewsSearchItem } from "../news/port";
import { allAlerts, NOW } from "./fixtures/alerts/alerts";
import { newsItems } from "./fixtures/news/news";
import foodSearchMock from "./fixtures/food/food_search.json";
import foodKacchiSylhet from "./fixtures/llm/food_kacchi_sylhet.json";
import newsGazipurYesterday from "./fixtures/llm/news_gazipur_yesterday.json";
import { chatBody, postChat } from "./support/request";
import { readSse, type ParsedEvent } from "./support/sse";

async function ask(
  fixture: LlmFixture,
  options: { body?: Record<string, unknown>; alerts?: AlertDetail[]; news?: NewsSearchItem[] } = {},
) {
  const llm = fixtureLlm(fixture);
  const news = inMemoryNewsSearch(options.news ?? newsItems, () => NOW);
  const app = createChatApp({ llm, food: inMemoryFoodSearch(), alerts: inMemoryAlerts(options.alerts ?? []), news, now: () => NOW });
  const events = await readSse(await postChat(app, chatBody({ question: "What happened in Gazipur yesterday?", ...options.body })));
  for (const e of events) expect(ChatSseEventSchema.safeParse(e).success).toBe(true);
  return { events, llm, news };
}

describe("news_search questions", () => {
  test("'What happened in Gazipur yesterday?' sends from = to = yesterday (BST) with the bilingual query and the compact defaults", async () => {
    const { news } = await ask(newsGazipurYesterday);

    expect(news.calls).toEqual([
      {
        q: "Gazipur incident",
        q_alt: "গাজীপুর ঘটনা",
        lang: "en",
        district_id: "BD3033",
        include_mentioned_districts: true,
        from: "2026-12-09",
        to: "2026-12-09",
        include_claims: false,
        limit: 5,
      },
    ]);
  });

  test("the Planner's optional filters and an upazila scope reach the port", async () => {
    const roadBlocks: LlmFixture = {
      ...newsGazipurYesterday,
      plan: {
        ...newsGazipurYesterday.plan,
        places: [{ text: "Gazipur Sadar" }],
        news: { query_en: "road blockade", query_bn: "সড়ক অবরোধ", categories: ["transport", "civic"], travel_alerts_only: true, sort: "recent" },
      },
    };
    const { news } = await ask(roadBlocks, { body: { question: "Latest road blockades in Gazipur Sadar?" } });

    expect(news.calls[0]).toEqual({
      q: "road blockade",
      q_alt: "সড়ক অবরোধ",
      lang: "en",
      district_id: "BD3033",
      upazila_id: "BD30330030",
      include_mentioned_districts: true,
      category: ["transport", "civic"],
      from: "2026-12-09",
      to: "2026-12-09",
      travel_alerts_only: true,
      include_claims: false,
      sort: "recent",
      limit: 5,
    });
  });

  test("each news Source deep-links to its story and names its original (non-wire) outlets, with the Corroboration Index; a cluster with no original outlet isn't cited", async () => {
    const { events } = await ask(newsGazipurYesterday);

    // Cluster 4 (yesterday, Gazipur) has only a wire duplicate: it is left out.
    expect(sourcesOf(events)).toEqual([
      {
        n: 1,
        type: "news",
        id: "c1a7e8f0-4b2d-4c9a-9f1e-000000000001",
        title_en: "Fire at a garment factory in Tongi, no casualties",
        title_bn: "টঙ্গীর পোশাক কারখানায় আগুন, হতাহত নেই",
        timestamp: "2026-12-09T21:15:00+06:00",
        district_id: "BD3033",
        deep_link: "/?lens=news&story=c1a7e8f0-4b2d-4c9a-9f1e-000000000001&date=2026-12-09&time=21:15&d=BD3033",
        attribution: "Prothom Alo, The Daily Star",
        corroboration_index: 55.3,
        location_precision: "Exact",
        outlet_names_en: ["Prothom Alo", "The Daily Star"],
        outlet_names_bn: ["প্রথম আলো", "দ্য ডেইলি স্টার"],
      },
    ]);
    const states = events.filter((e) => e.event === "status").map((e) => (e.data as { state: string }).state);
    expect(states).toEqual(["planning", "searching:news", "searching:alerts", "composing"]);
    expect(events.at(-1)).toMatchObject({ event: "done", data: { outcome: "answered", refusal_reason: null } });
  });

  test("the Composer reads the headline and summary in the Answer Language only, with the Corroboration Index and outlet names, and never a URL", async () => {
    const { llm } = await ask(newsGazipurYesterday);

    const { sourceBlocks } = llm.composeInputs[0];
    const block = /^<source id=1 type=news>(.*)<\/source>$/.exec(sourceBlocks);
    expect(JSON.parse(block![1])).toEqual({
      headline: "Fire at a garment factory in Tongi, no casualties",
      summary: "A fire broke out at a garment factory in Tongi around 9 PM and was put out within two hours [Prothom Alo].",
      outlets: ["Prothom Alo", "The Daily Star"],
      corroboration_index: 55.3,
      event_time: "2026-12-09T21:15:00+06:00",
      area: "Tongi, Gazipur Sadar, Gazipur",
      category: "crime",
      travel_alert: false,
    });
    expect(sourceBlocks).not.toMatch(/https?:|\/\?|portal_url|example\.com|টঙ্গীর/);
  });

  test.each([
    ["no time named", null, "2026-12-04", "2026-12-10"],
    ["today", { relative: "today" }, "2026-12-10", "2026-12-10"],
    ["this week", { relative: "this_week" }, "2026-12-04", "2026-12-10"],
  ])("%s: the BST window sent is resolved in code (last 7 days by default)", async (_, time_range, from, to) => {
    const { news } = await ask({ ...newsGazipurYesterday, plan: { ...newsGazipurYesterday.plan, time_range } });
    expect(news.calls[0]).toMatchObject({ from, to });
  });

  test.each([
    ["en", "What happened in Gazipur since September?", "\n\n(News is searched 30 days at a time, so I looked at 2026-11-11 to 2026-12-10 only.)"],
    ["bn", "সেপ্টেম্বর থেকে গাজীপুরে কী হয়েছে?", "\n\n(খবর একবারে ৩০ দিনের খোঁজা যায়, তাই শুধু ২০২৬-১১-১১ থেকে ২০২৬-১২-১০ পর্যন্ত দেখেছি।)"],
  ])("a range over 30 days is clamped to the 30 days ending at its end, and the %s Answer says so", async (_, question, notice) => {
    const longRange = { ...newsGazipurYesterday.plan, time_range: { from: "2026-09-01", to: "2026-12-10" } };
    const { news, events } = await ask({ ...newsGazipurYesterday, plan: longRange }, { body: { question } });

    expect(news.calls[0]).toMatchObject({ from: "2026-11-11", to: "2026-12-10" });
    expect(answerText(events)).toMatch(/\[1\]/);
    expect(answerText(events).endsWith(notice)).toBe(true);
    expect(events.at(-1)).toMatchObject({ event: "done", data: { outcome: "answered" } });
  });

  test("a range starting after today (BST) gets the stale_data template without a search, still citing the district's Pinned Alerts", async () => {
    const nextWeek: LlmFixture = {
      ...newsGazipurYesterday,
      plan: { ...newsGazipurYesterday.plan, places: [{ text: "Sylhet" }], time_range: { from: "2026-12-14", to: "2026-12-20" } },
    };
    const { news, llm, events } = await ask(nextWeek, { body: { question: "What will happen in Sylhet next week?" }, alerts: allAlerts });

    expect(news.calls).toHaveLength(0);
    expect(llm.composeInputs).toHaveLength(0);
    expect(sourcesOf(events).map((s) => [s.n, s.type, s.id.slice(-1)])).toEqual([
      [1, "alert", "5"],
      [2, "alert", "7"],
    ]);
    expect(answerText(events)).toBe(
      "The Map's news goes up to today, 2026-12-10, so I can't tell you about later dates. Ask about the past 30 days." +
        "\n\nOfficial alerts for this area: Strong earthquake felt across Dhaka and Sylhet [1]; Flash flood warning for low-lying areas of Sylhet [2].",
    );
    expect(events.at(-1)).toMatchObject({ event: "done", data: { outcome: "refused", refusal_reason: "stale_data" } });
  });

  test.each([
    [{ from: "2026-12-08", to: "2026-12-16" }, { from: "2026-12-08", to: "2026-12-10" }],
    [{ from: "2026-10-01", to: "2026-12-31" }, { from: "2026-11-11", to: "2026-12-10" }],
  ])("a range %j running past today is searched up to today (BST) only: %j", async (time_range, sent) => {
    const { news } = await ask({ ...newsGazipurYesterday, plan: { ...newsGazipurYesterday.plan, time_range } });
    expect(news.calls[0]).toMatchObject(sent);
  });

  test("a Bangla question searches q in Bangla with the English q_alt, and gets Bangla attribution and Composer content", async () => {
    const { news, events, llm } = await ask(newsGazipurYesterday, { body: { question: "গতকাল গাজীপুরে কী হয়েছে?" } });

    expect(news.calls[0]).toMatchObject({ q: "গাজীপুর ঘটনা", q_alt: "Gazipur incident", lang: "bn" });
    expect(sourcesOf(events)[0].attribution).toBe("প্রথম আলো, দ্য ডেইলি স্টার");
    const { sourceBlocks } = llm.composeInputs[0];
    expect(sourceBlocks).toContain('"headline":"টঙ্গীর পোশাক কারখানায় আগুন, হতাহত নেই"');
    expect(sourceBlocks).toContain('"area":"টঙ্গী, গাজীপুর সদর, গাজীপুর"');
    expect(sourceBlocks).not.toContain("Fire at a garment factory");
  });

  test("no matching cluster gets the no_results template, without a Composer call", async () => {
    const { events, llm } = await ask(newsGazipurYesterday, { news: [] });
    expect(llm.composeInputs).toHaveLength(0);
    expect(sourcesOf(events)).toEqual([]);
    expect(events.at(-1)).toMatchObject({ event: "done", data: { outcome: "refused", refusal_reason: "no_results" } });
  });

  test("a food + news question searches Food and News concurrently, and cites both", async () => {
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const food = inMemoryFoodSearch(foodSearchMock as unknown as FoodSearchResponse);
    const news = inMemoryNewsSearch(newsItems, () => NOW);
    // Each port waits until both have been called: sequential retrieval would never finish.
    const both = () => started.length === 2 && release();
    const app = createChatApp({
      llm: fixtureLlm({
        ...newsGazipurYesterday,
        plan: { ...newsGazipurYesterday.plan, intents: ["food_find", "news_search"], places: [{ text: "Sylhet" }], food: foodKacchiSylhet.plan.food, time_range: null },
        compose: { ...newsGazipurYesterday.compose, chunks: ["Try Zindabazar Kacchi Ghar [1]; roads flooded this morning [3]."] },
      }),
      food: { search: async (p) => (started.push("food"), both(), await gate, food.search(p)) },
      news: { search: async (p) => (started.push("news"), both(), await gate, news.search(p)) },
      alerts: inMemoryAlerts(),
      now: () => NOW,
    });

    const events = await readSse(await postChat(app, chatBody({ question: "Kacchi in Sylhet, and any news there?" })));
    expect(started.sort()).toEqual(["food", "news"]);
    const states = events.filter((e) => e.event === "status").map((e) => (e.data as { state: string }).state);
    expect(states).toEqual(["planning", "searching:food", "searching:news", "searching:alerts", "composing"]);
    expect(sourcesOf(events).map((s) => [s.n, s.type])).toEqual([
      [1, "food"],
      [2, "food"],
      [3, "news"],
    ]);
    expect(events.at(-1)).toMatchObject({ event: "done", data: { outcome: "answered" } });
  });

  test("a range within 30 days gets no notice", async () => {
    const { events } = await ask(newsGazipurYesterday);
    expect(answerText(events)).toBe("A fire broke out at a garment factory in Tongi last night [1].");
  });
});

describe("topic-less news questions", () => {
  const topicless = (news: Record<string, unknown>, places: { text: string }[] = []): LlmFixture => ({
    ...newsGazipurYesterday,
    plan: {
      ...newsGazipurYesterday.plan,
      places,
      time_range: { relative: "today" },
      news: { query_en: null, query_bn: null, categories: [], travel_alerts_only: false, sort: "relevance", ...news },
    },
  });
  const inTangail = { question: "What's the big news in this district today?", context: { lang: "en", selected_district_pcode: "BD3093", lens: "news" } };

  test.each([
    ["null queries", null, null],
    ["only generic news words", "big news", "বড় খবর"],
    ["generic words and the place name", "new's of Tangail", "টাঙ্গাইলের খবর"],
  ])("%s search the district name, newest first", async (_, query_en, query_bn) => {
    const { news } = await ask(topicless({ query_en, query_bn }), { body: inTangail });

    expect(news.calls[0]).toMatchObject({ q: "Tangail", q_alt: "টাঙ্গাইল", lang: "en", district_id: "BD3093", sort: "recent" });
  });

  test("with no district they search Bangladesh", async () => {
    const { news } = await ask(topicless({}), { body: { question: "আজকের বড় খবর কী?" } });

    expect(news.calls[0]).toMatchObject({ q: "বাংলাদেশ", q_alt: "Bangladesh", lang: "bn", sort: "recent" });
    expect(news.calls[0]).not.toHaveProperty("district_id");
  });

  test("a real topic is searched as the Planner wrote it", async () => {
    const { news } = await ask(topicless({ query_en: "Tangail drowning", query_bn: null }), { body: inTangail });

    expect(news.calls[0]).toMatchObject({ q: "Tangail drowning", sort: "relevance" });
  });

  test("the Planner is told to leave the queries null when no topic is named", () => {
    expect(plannerPrompt({ question: "q", history: [], today: "2026-12-10" }).system).toMatch(/names no topic[^]*both null[^]*"recent"/);
  });
});

function answerText(events: ParsedEvent[]) {
  return events.filter((e) => e.event === "delta").map((e) => (e.data as { text: string }).text).join("");
}

function sourcesOf(events: ParsedEvent[]) {
  return (events.find((e) => e.event === "sources")!.data as { sources: Source[] }).sources;
}
