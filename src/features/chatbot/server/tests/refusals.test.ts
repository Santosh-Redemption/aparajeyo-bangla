import { describe, expect, test } from "vitest";
import { ChatSseEventSchema } from "../../contract/schemas";
import { inMemoryAlerts } from "../alerts/fake";
import { createChatApp } from "../app";
import { inMemoryFoodSearch } from "../food/fake";
import { inMemoryNewsSearch } from "../news/fake";
import type { FoodSearchResponse } from "../food/port";
import foodSearchMock from "./fixtures/food/food_search.json";
import { fixtureLlm, type LlmFixture } from "../llm/fake";
import foodKacchiSylhet from "./fixtures/llm/food_kacchi_sylhet.json";
import helpCorroborationIndex from "./fixtures/llm/help_corroboration_index.json";
import smalltalkHi from "./fixtures/llm/smalltalk_hi.json";
import weatherDhaka from "./fixtures/llm/weather_dhaka.json";
import { chatBody, postChat } from "./support/request";
import { readSse, type ParsedEvent } from "./support/sse";

async function ask(fixture: LlmFixture, body: Record<string, unknown> = {}, food?: FoodSearchResponse) {
  const llm = fixtureLlm(fixture);
  const res = await postChat(createChatApp({ llm, food: inMemoryFoodSearch(food), alerts: inMemoryAlerts(), news: inMemoryNewsSearch() }), chatBody(body));
  const events = await readSse(res);
  for (const e of events) expect(ChatSseEventSchema.safeParse(e).success).toBe(true);
  return { events, llm };
}

const catalogue = foodSearchMock as unknown as FoodSearchResponse;

/** The Kacchi fixture with the Composer's Answer replaced. */
function kacchiAnswering(...chunks: string[]): LlmFixture {
  return { ...foodKacchiSylhet, compose: { ...foodKacchiSylhet.compose, chunks } };
}

function answerText(events: ParsedEvent[]) {
  return events.filter((e) => e.event === "delta").map((e) => (e.data as { text: string }).text).join("");
}

describe("templated Refusals", () => {
  const weatherMapSource = (deepLink: string) => ({
    n: 1,
    type: "help",
    id: "about_assistant",
    title_en: "Open the weather map",
    title_bn: "আবহাওয়ার মানচিত্র খুলুন",
    timestamp: null,
    district_id: null,
    deep_link: deepLink,
    attribution: "Aparajeyo",
  });

  test("a Weather question gets the Bangla 'the map has it' template and a weather map link, without a Composer call", async () => {
    const { events, llm } = await ask(weatherDhaka, { question: "আগামীকাল ঢাকায় আবহাওয়া কেমন?" });

    expect(llm.composeInputs).toHaveLength(0);
    expect(events.map((e) => e.event)).toEqual(["status", "sources", "delta", "done"]);
    expect(events[1].data).toEqual({ sources: [weatherMapSource("/?overlay=weather&d=BD3026")] });
    expect(answerText(events)).toBe("আবহাওয়ার প্রশ্নের উত্তর এখনো দিতে পারি না, তবে মানচিত্রে দেখতে পারেন।");
    expect(events.at(-1)!.data).toMatchObject({
      outcome: "refused",
      refusal_reason: "unsupported_domain",
      answer_lang: "bn",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      usage: { llm_calls: 1 },
    });
  });

  test.each([
    ["weather", "en", "Will it rain tomorrow?", "I can't answer weather questions yet, but the map can. Open the weather map to check the 24-hour forecast."],
    ["travel", "en", "Where should I travel?", "I can't answer travel questions yet, but the map can. Open the travel map to browse places."],
    ["travel", "bn", "কোথায় বেড়াতে যাব?", "ভ্রমণের প্রশ্নের উত্তর এখনো দিতে পারি না, তবে মানচিত্রে দেখতে পারেন।"],
  ])("a %s question in %s says the map has it, never 'coming soon'", async (domain, lang, question, text) => {
    const fixture: LlmFixture = { ...weatherDhaka, plan: { intents: ["unsupported_domain"], unsupported_domain: domain as "weather" | "travel" } };
    const { events, llm } = await ask(fixture, { question });

    expect(llm.composeInputs).toHaveLength(0);
    expect(answerText(events)).toBe(text);
    expect(events.at(-1)!.data).toMatchObject({ outcome: "refused", refusal_reason: "unsupported_domain", answer_lang: lang });
  });

  test.each([
    ["no place and no selected district", "weather", [], null, "/?overlay=weather"],
    ["no place, so the selected district", "weather", [], "BD6091", "/?overlay=weather&d=BD6091"],
    ["a named district over the selected one", "weather", [{ text: "ঢাকা" }], "BD6091", "/?overlay=weather&d=BD3026"],
    ["a travel question about one district", "travel", [{ text: "Sylhet" }], null, "/?lens=travel&d=BD6091"],
    ["a travel question with no district", "travel", [], null, "/?lens=travel"],
    ["a route between two districts, so none of them", "travel", [{ text: "Dhaka" }, { text: "Cox's Bazar" }], "BD6091", "/?lens=travel"],
    ["an ambiguous place, never guessed", "weather", [{ text: "Kaliganj" }], "BD6091", "/?overlay=weather"],
  ])("the map link for %s", async (_name, domain, places, selected, link) => {
    const fixture: LlmFixture = {
      ...weatherDhaka,
      plan: { intents: ["unsupported_domain"], unsupported_domain: domain as "weather" | "travel", places },
    };
    const context = { lang: "en", selected_district_pcode: selected, lens: "map" };
    const { events } = await ask(fixture, { question: "What about there?", context });

    const [source] = (events[1].data as { sources: { type: string; deep_link: string }[] }).sources;
    expect(source.type).toBe("help");
    expect(source.deep_link).toBe(link);
  });

  test.each([
    ["Write me a Python script to sort a list", "en", "I can only help with food, news, official alerts and this Map, inside Bangladesh."],
    ["কলকাতায় ভালো বিরিয়ানি কোথায়?", "bn", "আমি শুধু বাংলাদেশের খাবার, খবর, সরকারি সতর্কতা আর এই মানচিত্র নিয়ে সাহায্য করতে পারি।"],
  ])("the out-of-scope Question %j gets the out_of_scope template without a Composer call", async (question, lang, text) => {
    const outOfScope: LlmFixture = { ...weatherDhaka, plan: { intents: ["out_of_scope"] } };
    const { events, llm } = await ask(outOfScope, { question });

    expect(llm.composeInputs).toHaveLength(0);
    expect(events.map((e) => e.event)).toEqual(["status", "sources", "delta", "done"]);
    expect(answerText(events)).toBe(text);
    expect(events.at(-1)!.data).toMatchObject({ outcome: "refused", refusal_reason: "out_of_scope", answer_lang: lang, usage: { llm_calls: 1 } });
  });

  test.each([
    ["Kacchi in Sylhet", "en", "I couldn't find anything for that in the Map's data. Try another place or a broader search."],
    ["সিলেটে কাচ্চি কোথায়?", "bn", "মানচিত্রের তথ্যে এর কিছু খুঁজে পাইনি। অন্য জায়গা বা আরও সাধারণ কিছু লিখে দেখুন।"],
  ])("a Food search with no results answers %j with the no_results template without a Composer call", async (question, lang, text) => {
    const { events, llm } = await ask(foodKacchiSylhet, { question });

    expect(llm.composeInputs).toHaveLength(0);
    // Sylhet resolves, so its Pinned Alerts are checked too (none here).
    expect(events.map((e) => e.event)).toEqual(["status", "status", "status", "sources", "delta", "done"]);
    expect(events[1].data).toEqual({ state: "searching:food" });
    expect(events[2].data).toEqual({ state: "searching:alerts" });
    expect(events[3].data).toEqual({ sources: [] });
    expect(answerText(events)).toBe(text);
    expect(events.at(-1)!.data).toMatchObject({ outcome: "refused", refusal_reason: "no_results", answer_lang: lang, usage: { llm_calls: 1 } });
  });
});

describe("stale data", () => {
  // The catalogue's dataset_version is 2026-11-01.
  const newSince = (from: string): LlmFixture => ({
    ...foodKacchiSylhet,
    plan: { ...foodKacchiSylhet.plan, time_range: { from, to: "2026-12-10" } },
  });

  test.each([
    ["New kacchi places in Sylhet since 3 December", "en", "The Map's food data was last updated on 2026-11-01, so I can't tell you about anything newer. Ask about the places on the Map now."],
    ["৩ ডিসেম্বর থেকে সিলেটে নতুন কাচ্চির দোকান?", "bn", "মানচিত্রের খাবারের তথ্য সর্বশেষ হালনাগাদ হয়েছে ২০২৬-১১-০১ তারিখে, তাই এর পরের কিছু জানাতে পারছি না। এখন মানচিত্রে থাকা জায়গাগুলো নিয়ে জিজ্ঞেস করুন।"],
  ])("a Food Question %j about explicit dates after the dataset_version gets the stale_data template with that version", async (question, lang, text) => {
    const { events, llm } = await ask(newSince("2026-12-03"), { question }, catalogue);

    expect(llm.composeInputs).toHaveLength(0);
    expect(events.find((e) => e.event === "sources")!.data).toEqual({ sources: [] });
    expect(answerText(events)).toBe(text);
    expect(events.at(-1)!.data).toMatchObject({ outcome: "refused", refusal_reason: "stale_data", answer_lang: lang, usage: { llm_calls: 1 } });
  });

  // A relative time ("today", "this week") is about News/Alerts freshness, not new Food places:
  // the Food snapshot still answers it.
  test.each(["today", "this_week"])("a food + news Question with the relative time %j is answered from the Food data, not refused as stale", async (relative) => {
    const fixture: LlmFixture = {
      ...foodKacchiSylhet,
      plan: {
        ...foodKacchiSylhet.plan,
        intents: ["food_find", "news_search"],
        news: { query_en: "road safety", query_bn: "সড়ক নিরাপত্তা" },
        time_range: { relative },
      },
    };
    const { events, llm } = await ask(fixture, { question: "any good kacchi in Sylhet, and is the road there safe today?" }, catalogue);

    expect(llm.composeInputs).toHaveLength(1);
    expect(events.at(-1)!.data).toMatchObject({ outcome: "answered", refusal_reason: null });
  });

  test("a requested range the dataset covers is answered from the data", async () => {
    const { events, llm } = await ask(newSince("2026-10-01"), {}, catalogue);

    expect(llm.composeInputs).toHaveLength(1);
    expect(events.at(-1)!.data).toMatchObject({ outcome: "answered" });
  });
});

describe("replace on zero valid citations", () => {
  test.each([
    ["Kacchi in Sylhet", "en", "I couldn't find a sourced answer to that. Try naming a place or a date."],
    ["সিলেটে কাচ্চি কোথায়?", "bn", "এর কোনো সূত্রসহ উত্তর খুঁজে পাইনি। একটি জায়গা বা তারিখের নাম লিখে দেখুন।"],
  ])("a factual Answer to %j that cites no valid Source ends with replace{no_valid_citations} and done(refused)", async (question, lang, text) => {
    const { events, llm } = await ask(kacchiAnswering("Sylhet is famous for its kacchi", " [7]."), { question }, catalogue);

    expect(llm.composeInputs).toHaveLength(1);
    const names = events.map((e) => e.event);
    expect(names.slice(-2)).toEqual(["replace", "done"]);
    expect(names.indexOf("replace")).toBeGreaterThan(names.lastIndexOf("delta"));
    expect(answerText(events)).toBe("Sylhet is famous for its kacchi.");
    expect(events.at(-2)!.data).toEqual({ text, reason: "no_valid_citations" });
    expect(events.at(-1)!.data).toMatchObject({
      outcome: "refused",
      refusal_reason: "no_valid_citations",
      answer_lang: lang,
      usage: { llm_calls: 2 },
    });
  });

  // Live smoke test: gemini-3.5-flash-lite wrote Bengali-digit markers in a Bangla Answer.
  test("Bengali-digit markers [১][২] count as valid citations and stream as ASCII [1][2]; an out-of-range [৯] is stripped", async () => {
    const { events } = await ask(
      kacchiAnswering("সিলেটে ভালো কাচ্চি পাওয়া যায় [", "১][২", "]। আরও আছে [৯]।"),
      { question: "সিলেটে কাচ্চি কোথায়?" },
      catalogue,
    );

    expect((events.find((e) => e.event === "sources")!.data as { sources: unknown[] }).sources.length).toBeGreaterThanOrEqual(2);
    expect(events.some((e) => e.event === "replace")).toBe(false);
    expect(answerText(events)).toBe("সিলেটে ভালো কাচ্চি পাওয়া যায় [1][2]। আরও আছে।");
    expect(events.at(-1)!.data).toMatchObject({ outcome: "answered", refusal_reason: null, answer_lang: "bn" });
  });

  // Live diagnostic: Groq's openai/gpt-oss-120b wrote lenticular markers 【1】, and may write fullwidth ［1］.
  test("lenticular 【1】【2】 and fullwidth ［1］ markers count as valid citations and stream as ASCII; an out-of-range 【9】 is stripped", async () => {
    const { events } = await ask(
      kacchiAnswering("Panshi serves kacchi \u3010", "1\u3011\u30102", "\u3011. Also try \uFF3B1\uFF3D. More \u30109\u3011."),
      { question: "Kacchi in Sylhet" },
      catalogue,
    );

    expect((events.find((e) => e.event === "sources")!.data as { sources: unknown[] }).sources.length).toBeGreaterThanOrEqual(2);
    expect(events.some((e) => e.event === "replace")).toBe(false);
    expect(answerText(events)).toBe("Panshi serves kacchi [1][2]. Also try [1]. More.");
    expect(events.at(-1)!.data).toMatchObject({ outcome: "answered", refusal_reason: null, answer_lang: "en" });
  });

  test.each([
    ["smalltalk", smalltalkHi],
    ["platform help", { ...helpCorroborationIndex, compose: { ...helpCorroborationIndex.compose, chunks: ["The Corroboration Index measures independent newsroom coverage."] } }],
  ])("a %s Answer without citations is exempt: no replace, done(answered)", async (_kind, fixture) => {
    const { events } = await ask(fixture as LlmFixture);

    expect(events.some((e) => e.event === "replace")).toBe(false);
    expect(events.at(-1)!.data).toMatchObject({ outcome: "answered", refusal_reason: null });
  });
});
