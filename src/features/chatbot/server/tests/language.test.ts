// Answer Language policy (ADR-0006): decided in code from the Question's script, the Planner's
// is_banglish flag and the Map UI lang; never by the LLM.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { ChatSseEventSchema, type ChatLang } from "../../contract/schemas";
import { inMemoryAlerts } from "../alerts/fake";
import { createChatApp } from "../app";
import { inMemoryFoodSearch } from "../food/fake";
import type { FoodSearchResponse } from "../food/port";
import { fixtureLlm, type LlmFixture } from "../llm/fake";
import { answerLanguage } from "../resolver";
import { inMemoryNewsSearch } from "../news/fake";
import { allAlerts, NOW } from "./fixtures/alerts/alerts";
import { newsItems } from "./fixtures/news/news";
import foodSearchMock from "./fixtures/food/food_search.json";
import foodKacchiSylhet from "./fixtures/llm/food_kacchi_sylhet.json";
import { chatBody, postChat } from "./support/request";
import { readSse } from "./support/sse";

const catalogue = foodSearchMock as unknown as FoodSearchResponse;

/** The Kacchi fixture with Plan fields overridden. */
function kacchi(plan: Partial<LlmFixture["plan"]> & { is_banglish?: boolean }): LlmFixture {
  return { ...foodKacchiSylhet, plan: { ...foodKacchiSylhet.plan, ...plan } };
}

async function ask(fixture: LlmFixture, question: string, lang: ChatLang = "en") {
  const llm = fixtureLlm(fixture);
  const food = inMemoryFoodSearch(catalogue);
  const news = inMemoryNewsSearch(newsItems, () => NOW);
  const app = createChatApp({ llm, food, alerts: inMemoryAlerts(allAlerts), news, now: () => NOW });
  const res = await postChat(app, chatBody({ question, context: { lang, selected_district_pcode: null, lens: "food" } }));
  const events = await readSse(res);
  for (const e of events) expect(ChatSseEventSchema.safeParse(e).success).toBe(true);
  const done = events.at(-1)!;
  expect(done.event).toBe("done");
  return { events, llm, food, news, answerLang: (done.data as { answer_lang: ChatLang }).answer_lang };
}

describe("Answer Language", () => {
  test.each([
    ["en", "en"],
    ["bn", "bn"],
  ] as const)("a Banglish Question with the Map UI lang %j is answered in %j", async (uiLang, expected) => {
    const { answerLang } = await ask(kacchi({ is_banglish: true }), "sylhet e valo kacchi kothay", uiLang);
    expect(answerLang).toBe(expected);
  });

  test.each([
    ["Kacchi in সিলেট", "en"],
    ["valo kacchi কোথায়?", "en"],
    ["সিলেটে কাচ্চি কোথায়?", "en"],
  ] as const)("a Question with any Bengali-script word (%j) is answered in bn, whatever the UI lang (%j) or is_banglish", async (question, uiLang) => {
    expect((await ask(kacchi({ is_banglish: false }), question, uiLang)).answerLang).toBe("bn");
    expect((await ask(kacchi({ is_banglish: true }), question, uiLang)).answerLang).toBe("bn");
  });

  test("a Latin-script Question the Planner does not mark Banglish is answered in en, even with the UI in bn", async () => {
    expect((await ask(kacchi({}), "Kacchi in Sylhet", "bn")).answerLang).toBe("en");
    expect((await ask(kacchi({ is_banglish: false }), "Kacchi in Sylhet", "bn")).answerLang).toBe("en");
  });
});

describe("bilingual retrieval", () => {
  test.each([
    ["bn", "কাচ্চি"],
    ["en", "kacchi"],
  ] as const)("a Food text search for a %j Answer sends the Planner's query in that language as q", async (uiLang, q) => {
    const { food } = await ask(kacchi({ is_banglish: true, food: { query_en: "kacchi", query_bn: "কাচ্চি" } }), "sylhet e valo kacchi kothay", uiLang);
    expect(food.calls).toEqual([expect.objectContaining({ q })]);
  });

  test("a Food text search falls back to the other language's query when the Answer Language's is missing", async () => {
    const { food } = await ask(kacchi({ food: { query_en: null, query_bn: "কাচ্চি" } }), "Kacchi in Sylhet");
    expect(food.calls).toEqual([expect.objectContaining({ q: "কাচ্চি" })]);
  });
});

/** Fields whose values are codes, dates or numbers, never prose in one language. */
const LANGUAGE_NEUTRAL = new Set(["category", "cuisines", "severity", "urgency", "issued_at", "expires_at", "event_time"]);

/** Every prose string the Composer reads in the <source> blocks, <pinned_alerts> included. */
function composerProse(sourceBlocks: string): string[] {
  const prose: string[] = [];
  const walk = (value: unknown, key: string) => {
    if (LANGUAGE_NEUTRAL.has(key)) return;
    if (typeof value === "string") prose.push(value);
    else if (Array.isArray(value)) value.forEach((v) => walk(v, key));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, k);
  };
  for (const [, json] of sourceBlocks.matchAll(/<source id=\d+ type=\w+>(.*?)<\/source>/g)) walk(JSON.parse(json), "");
  return prose;
}

describe("a Banglish food + news Question with the Map UI in bn", () => {
  const banglishSylhet = kacchi({
    is_banglish: true,
    intents: ["food_find", "news_search"],
    places: [{ text: "sylhet" }],
    food: { query_en: "kacchi", query_bn: "কাচ্চি" },
    news: { query_en: "Sylhet roads", query_bn: "সিলেটের রাস্তা" },
  });

  test("searches News with q in Bangla and the English q_alt", async () => {
    const { news } = await ask(banglishSylhet, "sylhet e valo kacchi ar rasta kemon", "bn");
    expect(news.calls).toEqual([expect.objectContaining({ q: "সিলেটের রাস্তা", q_alt: "Sylhet roads", lang: "bn" })]);
  });

  test("gives the Composer food, news and Pinned Alert content in Bangla only", async () => {
    const { llm } = await ask(banglishSylhet, "sylhet e valo kacchi ar rasta kemon", "bn");
    const { sourceBlocks } = llm.composeInputs[0];
    expect(sourceBlocks).toContain("type=food");
    expect(sourceBlocks).toContain("type=news");
    expect(sourceBlocks).toContain("<pinned_alerts>");

    const prose = composerProse(sourceBlocks);
    expect(prose.length).toBeGreaterThan(0);
    // Latin-script text is allowed only where the data has no Bangla (the mock's English-only names).
    expect(prose.filter((text) => /[A-Za-z]{3,}/.test(text) && !/^Example /.test(text))).toEqual([]);
  });
});

describe("templated text follows the Answer Language of a Banglish Question", () => {
  const deltas = (events: { event: string; data: unknown }[]) =>
    events.filter((e) => e.event === "delta").map((e) => (e.data as { text: string }).text);

  test("an out_of_scope Refusal is in Bangla with the UI in bn", async () => {
    const { events } = await ask(kacchi({ is_banglish: true, intents: ["out_of_scope"] }), "amake ekta kobita likhe dao", "bn");
    expect(deltas(events).join("")).toBe("আমি শুধু বাংলাদেশের খাবার, খবর, সরকারি সতর্কতা আর এই মানচিত্র নিয়ে সাহায্য করতে পারি।");
  });

  test("an ambiguous-place Clarification is in Bangla, and each option replies in Bangla", async () => {
    const { events } = await ask(kacchi({ is_banglish: true, places: [{ text: "kaliganj" }] }), "kaliganj e kacchi kothay", "bn");
    const done = events.at(-1)!.data as { outcome: string; clarification: { options: { reply: string }[] } };
    expect(done.outcome).toBe("clarified");
    expect(deltas(events).join("")).toMatch(/^কোন .+ বোঝাচ্ছেন\?$/);
    for (const option of done.clarification.options) expect(option.reply).toMatch(/[ঀ-৿]/);
  });

  test("the 30-day clamp notice on a News Answer is in Bangla", async () => {
    const longRange = kacchi({
      is_banglish: true,
      intents: ["news_search"],
      places: [{ text: "gazipur" }],
      news: { query_en: "Gazipur incident", query_bn: "গাজীপুর ঘটনা" },
      time_range: { from: "2026-09-01", to: "2026-12-09" },
    });
    const llm = { ...longRange, compose: { ...longRange.compose, chunks: ["গাজীপুরে একটি কারখানায় আগুন লেগেছে [1]।"] } };
    const { events } = await ask(llm, "gazipur e gato 3 mash e ki hoyeche", "bn");
    expect(deltas(events).at(-1)).toBe("\n\n(খবর একবারে ৩০ দিনের খোঁজা যায়, তাই শুধু ২০২৬-১১-১০ থেকে ২০২৬-১২-০৯ পর্যন্ত দেখেছি।)");
  });
});

describe("golden set (eval/golden.jsonl)", () => {
  interface GoldenItem {
    id: string;
    group: "bn" | "en" | "banglish";
    question: string;
    context: { lang: ChatLang };
    expect: { answer_lang: ChatLang };
  }
  const items: GoldenItem[] = readFileSync(new URL("../../eval/golden.jsonl", import.meta.url), "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));

  test("holds at least 10 items per language group", () => {
    for (const group of ["bn", "en", "banglish"]) expect(items.filter((i) => i.group === group).length).toBeGreaterThanOrEqual(10);
  });

  test("every item's expected Answer Language is the one the policy decides", () => {
    // Only Banglish items are marked is_banglish by a correct Planner.
    const wrong = items.filter(
      (i) => answerLanguage(i.question, { intents: [], is_banglish: i.group === "banglish" }, i.context.lang) !== i.expect.answer_lang,
    );
    expect(wrong.map((i) => i.id)).toEqual([]);
  });
});
