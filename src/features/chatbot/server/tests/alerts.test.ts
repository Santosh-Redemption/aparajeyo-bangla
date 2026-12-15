import { describe, expect, test } from "vitest";
import { ChatSseEventSchema, type Source } from "../../contract/schemas";
import { inMemoryAlerts } from "../alerts/fake";
import type { AlertDetail } from "../alerts/port";
import { createChatApp } from "../app";
import { inMemoryFoodSearch } from "../food/fake";
import { inMemoryNewsSearch } from "../news/fake";
import type { FoodSearchResponse } from "../food/port";
import { fixtureLlm, type LlmFixture } from "../llm/fake";
import { allAlerts, NOW } from "./fixtures/alerts/alerts";
import foodSearchMock from "./fixtures/food/food_search.json";
import alertsFloodSylhet from "./fixtures/llm/alerts_flood_sylhet.json";
import foodKacchiSylhet from "./fixtures/llm/food_kacchi_sylhet.json";
import { chatBody, postChat } from "./support/request";
import { readSse, type ParsedEvent } from "./support/sse";

const catalogue = foodSearchMock as unknown as FoodSearchResponse;

async function ask(
  fixture: LlmFixture,
  options: { body?: Record<string, unknown>; alerts?: AlertDetail[]; food?: FoodSearchResponse } = {},
) {
  const llm = fixtureLlm(fixture);
  const food = inMemoryFoodSearch(options.food ?? catalogue);
  const alerts = inMemoryAlerts(options.alerts ?? allAlerts);
  const app = createChatApp({ llm, food, alerts, news: inMemoryNewsSearch(), now: () => NOW });
  const events = await readSse(await postChat(app, chatBody(options.body)));
  for (const e of events) expect(ChatSseEventSchema.safeParse(e).success).toBe(true);
  return { events, llm, food, alerts };
}

/** A Source with the alert-only fields readable on every type (undefined on non-alerts). */
type AnySource = Source & Partial<Pick<Extract<Source, { type: "alert" }>, "severity" | "pinned">>;

function sourcesOf(events: ParsedEvent[]) {
  return (events.find((e) => e.event === "sources")!.data as { sources: AnySource[] }).sources;
}

function answerText(events: ParsedEvent[]) {
  return events.filter((e) => e.event === "delta").map((e) => (e.data as { text: string }).text).join("");
}

/** The Kacchi-in-Sylhet fixture with the Composer's Answer replaced. */
function kacchiAnswering(...chunks: string[]): LlmFixture {
  return { ...foodKacchiSylhet, compose: { ...foodKacchiSylhet.compose, chunks } };
}

describe("Pinned Alerts", () => {
  test("a food question in a district with a severe alert yields an Answer citing that Pinned Alert (contract mock chat_stream_answered.json)", async () => {
    const { events, llm } = await ask(
      kacchiAnswering("Zindabazar Kacchi Ghar is popular [1].", " Warning: flash floods in low-lying Sylhet [3]."),
      { body: { question: "সিলেটে ভালো কাচ্চি কোথায়?" }, alerts: allAlerts.filter((a) => a.id.endsWith("7")) },
    );

    const states = events.filter((e) => e.event === "status").map((e) => (e.data as { state: string }).state);
    expect(states).toEqual(["planning", "searching:food", "searching:alerts", "composing"]);

    const sources = sourcesOf(events);
    expect(sources.map((s) => s.type)).toEqual(["food", "food", "alert"]);
    expect(sources[2]).toEqual({
      n: 3,
      type: "alert",
      id: "a1e7c0de-0000-4000-8000-000000000007",
      title_en: "Flash flood warning for low-lying areas of Sylhet",
      title_bn: "সিলেটের নিম্নাঞ্চলে আকস্মিক বন্যার সতর্কতা",
      timestamp: "2026-12-10T06:00:00+06:00",
      district_id: "BD6091",
      deep_link: "/?alert=a1e7c0de-0000-4000-8000-000000000007",
      attribution: "বন্যা পূর্বাভাস ও সতর্কীকরণ কেন্দ্র",
      severity: "severe",
      pinned: true,
      expires_at: "2026-12-11T06:00:00+06:00",
    });

    const { sourceBlocks } = llm.composeInputs[0];
    expect(sourceBlocks).toMatch(/<pinned_alerts>\s*<source id=3 type=alert>.*সিলেটের নিম্নাঞ্চলে আকস্মিক বন্যার সতর্কতা.*<\/source>\s*<\/pinned_alerts>/s);
    // The primary Sources come first; the pinned block is the last thing in the Sources.
    expect(sourceBlocks).toMatch(/^<source id=1 type=food>.*\n<source id=2 type=food>.*\n<pinned_alerts>\n.*\n<\/pinned_alerts>$/);
    expect(sourceBlocks).not.toMatch(/https?:|\/\?|deep_link|source_url|ffwc\.gov\.bd/);

    expect(answerText(events)).toContain("[3]");
    expect(events.at(-1)).toMatchObject({ event: "done", data: { outcome: "answered" } });
  });

  test("only active extreme or severe alerts covering the district are pinned: not moderate, expired, inactive or other districts' alerts", async () => {
    const { events, llm } = await ask(foodKacchiSylhet);

    const alertSources = sourcesOf(events).filter((s) => s.type === "alert");
    // The earthquake is centred on Dhaka but lists Sylhet in affected_district_ids. Extreme comes before severe.
    expect(alertSources.map((s) => [s.n, s.id, s.pinned])).toEqual([
      [3, "a1e7c0de-0000-4000-8000-000000000005", true],
      [4, "a1e7c0de-0000-4000-8000-000000000007", true],
    ]);
    expect(alertSources[0]).toMatchObject({ district_id: "BD3026", attribution: "Bangladesh Meteorological Department" });
    expect(llm.composeInputs[0].sourceBlocks).not.toMatch(/fog|Expired|Withdrawn|Danger Signal|cold wave/i);
  });

  test("with no resolved district nothing is pinned and the alerts list isn't fetched", async () => {
    const { events, alerts } = await ask({ ...foodKacchiSylhet, plan: { ...foodKacchiSylhet.plan, places: [] } });

    expect(sourcesOf(events).every((s) => s.type === "food")).toBe(true);
    expect(alerts.calls).toBe(0);
  });

  test("a food question with no results still surfaces the Pinned Alerts: the no_results template cites them, without a Composer call", async () => {
    const { events, llm } = await ask(foodKacchiSylhet, { food: { ...catalogue, items: [] } });

    expect(llm.composeInputs).toHaveLength(0);
    expect(sourcesOf(events).map((s) => [s.n, s.type, s.pinned])).toEqual([
      [1, "alert", true],
      [2, "alert", true],
    ]);
    const text = answerText(events);
    expect(text).toMatch(/^I couldn't find anything for that in the Map's data\./);
    expect(text).toContain("Strong earthquake felt across Dhaka and Sylhet [1]");
    expect(text).toContain("Flash flood warning for low-lying areas of Sylhet [2]");
    expect(events.at(-1)).toMatchObject({ event: "done", data: { outcome: "refused", refusal_reason: "no_results" } });
  });

  test("the alerts list is cached for 60 s across requests", async () => {
    let clock = NOW.getTime();
    const alerts = inMemoryAlerts(allAlerts);
    const app = createChatApp({
      llm: fixtureLlm(foodKacchiSylhet),
      food: inMemoryFoodSearch(catalogue),
      alerts,
      news: inMemoryNewsSearch(),
      now: () => new Date(clock),
    });
    const askAt = async (offsetS: number) => {
      clock = NOW.getTime() + offsetS * 1000;
      return sourcesOf(await readSse(await postChat(app, chatBody())));
    };

    await askAt(0);
    const cached = await askAt(59);
    expect(alerts.calls).toBe(1);
    expect(cached.filter((s) => s.type === "alert")).toHaveLength(2);
    await askAt(61);
    expect(alerts.calls).toBe(2);
  });
});

/** The flood-in-Sylhet alerts_check fixture with the Planner's alert filters and places replaced. */
function alertsCheck(alerts: { categories?: string[]; min_severity?: string | null }, places = ["Sylhet"]): LlmFixture {
  return { ...alertsFloodSylhet, plan: { ...alertsFloodSylhet.plan, alerts, places: places.map((text) => ({ text })) } };
}

describe("alerts_check questions", () => {
  test("'Any flood alerts in Sylhet?' returns the district's active flood alerts as alert Sources; a Pinned Alert is listed once", async () => {
    const { events, llm } = await ask(alertsFloodSylhet, { body: { question: "Any flood alerts in Sylhet?" } });

    const states = events.filter((e) => e.event === "status").map((e) => (e.data as { state: string }).state);
    expect(states).toEqual(["planning", "searching:alerts", "composing"]);
    // The expired and the withdrawn Sylhet flood alerts are left out; the earthquake is pinned.
    expect(sourcesOf(events).map((s) => [s.n, s.id, s.pinned, s.deep_link])).toEqual([
      [1, "a1e7c0de-0000-4000-8000-000000000007", true, "/?alert=a1e7c0de-0000-4000-8000-000000000007"],
      [2, "a1e7c0de-0000-4000-8000-000000000005", true, "/?alert=a1e7c0de-0000-4000-8000-000000000005"],
    ]);
    expect(llm.composeInputs[0].sourceBlocks).not.toMatch(/https?:|\/\?/);
    expect(events.at(-1)).toMatchObject({ event: "done", data: { outcome: "answered", refusal_reason: null } });
  });

  test("min_severity drops less severe alerts; a moderate alert can be answered with but is never pinned", async () => {
    const ids = async (alerts: Parameters<typeof alertsCheck>[0]) =>
      sourcesOf((await ask(alertsCheck(alerts))).events).map((s) => [s.id.slice(-1), s.severity, s.pinned]);

    expect(await ids({})).toEqual([
      ["5", "extreme", true],
      ["7", "severe", true],
      ["2", "moderate", false],
    ]);
    expect(await ids({ min_severity: "severe" })).toEqual([
      ["5", "extreme", true],
      ["7", "severe", true],
    ]);
    expect(await ids({ categories: ["agriculture"] })).toEqual([
      ["2", "moderate", false],
      ["5", "extreme", true],
      ["7", "severe", true],
    ]);
  });

  test("a district question leaves out National alerts and other districts' alerts; a national question (no place) includes them", async () => {
    const district = sourcesOf((await ask(alertsCheck({}))).events).map((s) => s.id.slice(-1));
    expect(district).not.toContain("8");
    expect(district).not.toContain("6");

    const national = sourcesOf((await ask(alertsCheck({}, []), { body: { question: "Any alerts in Bangladesh?" } })).events);
    expect(national.map((s) => [s.id.slice(-1), s.district_id, s.pinned])).toEqual([
      // Most severe first, then newest.
      ["5", "BD3026", false],
      ["6", "BD2022", false],
      ["7", "BD6091", false],
      ["2", "BD6091", false],
      ["8", null, false],
    ]);
  });

  test("an upazila or locality is checked against its district's alerts", async () => {
    const { events } = await ask(alertsCheck({ categories: ["flood"] }, ["Zindabazar"]));
    expect(sourcesOf(events).map((s) => s.id.slice(-1))).toEqual(["7", "5"]);
  });

  test("a district with no matching alert gets the no_results template, still citing its Pinned Alerts", async () => {
    const { events, llm } = await ask(alertsCheck({ categories: ["cyber"] }));
    expect(llm.composeInputs).toHaveLength(0);
    expect(sourcesOf(events).map((s) => [s.n, s.id.slice(-1)])).toEqual([
      [1, "5"],
      [2, "7"],
    ]);
    expect(events.at(-1)).toMatchObject({ event: "done", data: { outcome: "refused", refusal_reason: "no_results" } });
  });

  test("a Bangla question gets Bangla alert attribution and Composer content", async () => {
    const { events, llm } = await ask(alertsCheck({ categories: ["flood"] }), { body: { question: "সিলেটে বন্যার সতর্কতা আছে?" } });
    expect(sourcesOf(events)[0].attribution).toBe("বন্যা পূর্বাভাস ও সতর্কীকরণ কেন্দ্র");
    expect(llm.composeInputs[0].sourceBlocks).toContain('"headline":"সিলেটের নিম্নাঞ্চলে আকস্মিক বন্যার সতর্কতা"');
    expect(llm.composeInputs[0].sourceBlocks).toContain('"areas":["সিলেট"]');
  });

  test("a food + alerts question searches Food and Alerts concurrently", async () => {
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const food = inMemoryFoodSearch(catalogue);
    const alerts = inMemoryAlerts(allAlerts);
    // Each port waits until both have been called: sequential retrieval would never finish.
    const both = () => started.length === 2 && release();
    const app = createChatApp({
      llm: fixtureLlm({ ...foodKacchiSylhet, plan: { ...foodKacchiSylhet.plan, intents: ["food_find", "alerts_check"], alerts: {} } }),
      food: { search: async (p) => (started.push("food"), both(), await gate, food.search(p)) },
      alerts: { list: async () => (started.push("alerts"), both(), await gate, alerts.list()) },
      news: inMemoryNewsSearch(),
      now: () => NOW,
    });

    const events = await readSse(await postChat(app, chatBody({ question: "Kacchi and any alerts in Sylhet?" })));
    expect(started.sort()).toEqual(["alerts", "food"]);
    expect(sourcesOf(events).map((s) => s.type)).toEqual(["food", "food", "alert", "alert", "alert"]);
  });
});
