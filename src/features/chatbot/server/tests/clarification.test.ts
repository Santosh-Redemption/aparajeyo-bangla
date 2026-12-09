import { describe, expect, test } from "vitest";
import { ChatSseEventSchema } from "../../contract/schemas";
import { inMemoryAlerts } from "../alerts/fake";
import { createChatApp } from "../app";
import { inMemoryFoodSearch } from "../food/fake";
import { inMemoryNewsSearch } from "../news/fake";
import type { FoodSearchResponse } from "../food/port";
import { fixtureLlm, type LlmFixture } from "../llm/fake";
import foodSearchMock from "./fixtures/food/food_search.json";
import foodKacchiSylhet from "./fixtures/llm/food_kacchi_sylhet.json";
import { chatBody, postChat } from "./support/request";
import { readSse, type ParsedEvent } from "./support/sse";

const catalogue = foodSearchMock as unknown as FoodSearchResponse;

async function ask(fixture: LlmFixture, body: Record<string, unknown> = {}) {
  const llm = fixtureLlm(fixture);
  const food = inMemoryFoodSearch(catalogue);
  const res = await postChat(createChatApp({ llm, food, alerts: inMemoryAlerts(), news: inMemoryNewsSearch() }), chatBody(body));
  const events = await readSse(res);
  for (const e of events) expect(ChatSseEventSchema.safeParse(e).success).toBe(true);
  return { events, llm, food };
}

/** The Kacchi fixture with the Planner's Place Mentions replaced. */
function kacchiIn(...places: string[]): LlmFixture {
  return { ...foodKacchiSylhet, plan: { ...foodKacchiSylhet.plan, places: places.map((text) => ({ text })) } };
}

function answerText(events: ParsedEvent[]) {
  return events.filter((e) => e.event === "delta").map((e) => (e.data as { text: string }).text).join("");
}

describe("ambiguous place Clarification", () => {
  test("'Kaliganj', an upazila name in four districts, gets a Clarification listing every candidate, with no retrieval and no Composer call", async () => {
    const { events, llm, food } = await ask(kacchiIn("Kaliganj"), { question: "Kacchi in Kaliganj" });

    expect(llm.composeInputs).toHaveLength(0);
    expect(food.calls).toHaveLength(0);
    expect(events.map((e) => e.event)).toEqual(["status", "sources", "delta", "done"]);
    expect(events[1].data).toEqual({ sources: [] });
    expect(answerText(events)).toBe("Which Kaliganj do you mean?");
    expect(events.at(-1)!.data).toEqual({
      outcome: "clarified",
      refusal_reason: null,
      clarification: {
        kind: "place",
        options: [
          { label_en: "Kaliganj, Gazipur", label_bn: "কালীগঞ্জ, গাজীপুর", reply: "Kaliganj, Gazipur", pcode: "BD30330034" },
          { label_en: "Kaliganj, Jhenaidah", label_bn: "কালীগঞ্জ, ঝিনাইদহ", reply: "Kaliganj, Jhenaidah", pcode: "BD40440033" },
          { label_en: "Kaliganj, Satkhira", label_bn: "কালিগঞ্জ, সাতক্ষীরা", reply: "Kaliganj, Satkhira", pcode: "BD40870047" },
          { label_en: "Kaliganj, Lalmonirhat", label_bn: "কালীগঞ্জ, লালমনিরহাট", reply: "Kaliganj, Lalmonirhat", pcode: "BD55520039" },
        ],
      },
      answer_lang: "en",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      fallback_used: false,
      usage: { llm_calls: 1, input_tokens: 0, output_tokens: 0 },
    });
  });

  test.each([
    ["Kaliganj, Gazipur", "BD3033", "BD30330034"],
    ["Kaliganj, Satkhira", "BD4087", "BD40870047"],
    ["কালীগঞ্জ, লালমনিরহাট", "BD5552", "BD55520039"],
    ["কালিগঞ্জ, সাতক্ষীরা", "BD4087", "BD40870047"],
  ])("the follow-up turn %j (an option's reply) scopes the search to district %s and upazila %s", async (reply, district, adm3) => {
    const history = [
      { role: "user", text: "Kacchi in Kaliganj" },
      { role: "assistant", text: "Which Kaliganj do you mean?" },
    ];
    const { events, food } = await ask(kacchiIn(reply), { question: reply, history });

    expect(food.calls).toEqual([expect.objectContaining({ district_id: district, upazila_id: adm3 })]);
    // The fixture catalogue has nothing there, so the turn ends no_results; what matters is it isn't asked again.
    expect(events.at(-1)!.data).toMatchObject({ outcome: "refused", refusal_reason: "no_results", clarification: null });
  });

  test("'শেরপুর', both a district and an upazila of Bogura, offers the district and the upazila in Bangla", async () => {
    const { events, food } = await ask(kacchiIn("শেরপুর"), { question: "শেরপুরে কাচ্চি কোথায়?" });
    const bogura = "শেরপুর, বগু\u09dcা"; // ড় as the Gazetteer spells it: U+09DC, not ড + nukta

    expect(food.calls).toHaveLength(0);
    expect(answerText(events)).toBe("কোন শেরপুর বোঝাচ্ছেন?");
    expect(events.at(-1)!.data).toMatchObject({
      outcome: "clarified",
      answer_lang: "bn",
      clarification: {
        kind: "place",
        options: [
          { label_en: "Sherpur district", label_bn: "শেরপুর জেলা", reply: "শেরপুর জেলা", pcode: "BD4589" },
          { label_en: "Sherpur, Bogura", label_bn: bogura, reply: bogura, pcode: "BD50100088" },
        ],
      },
    });
  });

  test("the follow-up turn gives the Planner the History, with Citation Markers stripped, so it keeps the original Intent", async () => {
    const history = [
      { role: "user", text: "Kacchi in Kaliganj" },
      { role: "assistant", text: "Which Kaliganj do you mean?" },
      { role: "user", text: "And kacchi in Sylhet?" },
      { role: "assistant", text: "Zindabazar Kacchi Ghar is popular [1]. Also try [2][3]." },
    ];
    const { llm } = await ask(kacchiIn("Kaliganj, Gazipur"), { question: "Kaliganj, Gazipur", history });

    expect(llm.planInputs).toEqual([
      expect.objectContaining({
        question: "Kaliganj, Gazipur",
        history: [...history.slice(0, 3), { role: "assistant", text: "Zindabazar Kacchi Ghar is popular. Also try." }],
      }),
    ]);
  });

  test("a district named alongside an ambiguous place picks the candidate inside it, in either order", async () => {
    for (const places of [["Kaliganj", "Gazipur"], ["Gazipur", "Kaliganj"]]) {
      const { food } = await ask(kacchiIn(...places));
      expect(food.calls).toEqual([expect.objectContaining({ district_id: "BD3033", upazila_id: "BD30330034" })]);
    }
  });

  test("an ambiguous place next to a district that holds none of its candidates is still clarified", async () => {
    const { events, food } = await ask(kacchiIn("Sylhet", "Kaliganj"));
    expect(food.calls).toHaveLength(0);
    expect(events.at(-1)!.data).toMatchObject({ outcome: "clarified", clarification: { kind: "place" } });
  });

  test.each([
    ["BD3026", "BD3026"],
    [null, null],
  ])("an unknown place falls back to the Default Scope %s (or national) without a Clarification or an error", async (selected, district) => {
    const { events, food } = await ask(kacchiIn("Nowhere-pur"), {
      context: { lang: "en", selected_district_pcode: selected, lens: "food" },
    });
    expect(food.calls).toHaveLength(1);
    expect(food.calls[0].district_id ?? null).toBe(district);
    expect(events.at(-1)).toMatchObject({ event: "done", data: { clarification: null } });
    expect((events.at(-1)!.data as { outcome: string }).outcome).not.toBe("clarified");
  });

  test.each([
    ["Sherpur district", "BD4589", null],
    ["শেরপুর জেলা", "BD4589", null],
    ["Sherpur, Bogura", "BD5010", "BD50100088"],
  ])("the follow-up turn %j scopes the search to district %s and upazila %s", async (reply, district, adm3) => {
    const { food } = await ask(kacchiIn(reply), { question: reply });
    expect(food.calls).toEqual([expect.objectContaining({ district_id: district })]);
    expect(food.calls[0].upazila_id ?? null).toBe(adm3);
  });
});

describe("ambiguous intent Clarification", () => {
  /** The Kacchi fixture with the Planner asking which of these the user means. */
  function unsureBetween(...options: [string, string][]): LlmFixture {
    return {
      ...foodKacchiSylhet,
      plan: {
        ...foodKacchiSylhet.plan,
        clarify: { reason: "ambiguous_intent", options: options.map(([label_en, label_bn]) => ({ label_en, label_bn })) },
      },
    };
  }

  test.each([
    ["Sylhet?", "en", "What would you like to know?", "Food in Sylhet", "News from Sylhet"],
    ["সিলেট?", "bn", "আপনি কোনটি জানতে চান?", "সিলেটে খাবার", "সিলেটের খবর"],
  ])("the Planner's clarify for %j becomes a templated intent Clarification, with no retrieval and no Composer call", async (question, lang, text, reply1, reply2) => {
    const fixture = unsureBetween(["Food in Sylhet", "সিলেটে খাবার"], ["News from Sylhet", "সিলেটের খবর"]);
    const { events, llm, food } = await ask(fixture, { question });

    expect(llm.composeInputs).toHaveLength(0);
    expect(food.calls).toHaveLength(0);
    expect(events.map((e) => e.event)).toEqual(["status", "sources", "delta", "done"]);
    expect(events[1].data).toEqual({ sources: [] });
    expect(answerText(events)).toBe(text);
    expect(events.at(-1)!.data).toMatchObject({
      outcome: "clarified",
      refusal_reason: null,
      answer_lang: lang,
      usage: { llm_calls: 1 },
      clarification: {
        kind: "intent",
        options: [
          { label_en: "Food in Sylhet", label_bn: "সিলেটে খাবার", reply: reply1, pcode: null },
          { label_en: "News from Sylhet", label_bn: "সিলেটের খবর", reply: reply2, pcode: null },
        ],
      },
    });
  });

  test("a clarify with one reading is ignored (the contract needs 2 to 5 options) and the Plan is answered", async () => {
    const { events, food } = await ask(unsureBetween(["Food in Sylhet", "সিলেটে খাবার"]));
    expect(food.calls).toHaveLength(1);
    expect(events.at(-1)!.data).toMatchObject({ outcome: "answered", clarification: null });
  });

  test("a clarify with more than 5 readings offers the first 5", async () => {
    const readings = Array.from({ length: 7 }, (_, i): [string, string] => [`Reading ${i + 1}`, `পাঠ ${i + 1}`]);
    const { events } = await ask(unsureBetween(...readings));
    const done = events.at(-1)!.data as { clarification: { options: { label_en: string }[] } };
    expect(done.clarification.options.map((o) => o.label_en)).toEqual(["Reading 1", "Reading 2", "Reading 3", "Reading 4", "Reading 5"]);
  });
});
