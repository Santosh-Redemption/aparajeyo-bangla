import { describe, expect, test } from "vitest";
import { ChatSseEventSchema, HelpTopicIdSchema, type Source } from "../../contract/schemas";
import { inMemoryAlerts } from "../alerts/fake";
import { createChatApp } from "../app";
import { inMemoryFoodSearch } from "../food/fake";
import { inMemoryNewsSearch } from "../news/fake";
import { fixtureLlm, type LlmFixture } from "../llm/fake";
import helpCorroborationIndex from "./fixtures/llm/help_corroboration_index.json";
import { chatBody, postChat } from "./support/request";
import { readSse } from "./support/sse";

function askHelp(fixture: LlmFixture = helpCorroborationIndex, llm = fixtureLlm(fixture)) {
  return postChat(createChatApp({ llm, food: inMemoryFoodSearch(), alerts: inMemoryAlerts(), news: inMemoryNewsSearch() }), chatBody({ question: "What is the Corroboration Index?" }));
}

function answerText(events: { event: string; data: unknown }[]) {
  return events.filter((e) => e.event === "delta").map((e) => (e.data as { text: string }).text).join("");
}

describe("platform-help questions", () => {
  test("a Corroboration Index question streams one cited help Source before any answer text", async () => {
    const events = await readSse(await askHelp());
    for (const e of events) expect(ChatSseEventSchema.safeParse(e).success).toBe(true);

    const names = events.map((e) => e.event);
    expect(names).toContain("status");
    expect(events.some((e) => e.event === "status" && (e.data as { state: string }).state === "searching:help")).toBe(true);
    const sourcesAt = names.indexOf("sources");
    expect(sourcesAt).toBeGreaterThanOrEqual(0);
    expect(sourcesAt).toBeLessThan(names.indexOf("delta"));

    const { sources } = events[sourcesAt].data as { sources: Source[] };
    expect(sources).toEqual([
      expect.objectContaining({ n: 1, type: "help", id: "corroboration_index", title_en: "Corroboration Index", attribution: "Aparajeyo" }),
    ]);
    expect(answerText(events)).toContain("[1]");
    expect(events.at(-1)).toMatchObject({ event: "done", data: { outcome: "answered", answer_lang: "en" } });
  });

  test("a Citation Marker with no matching Source is removed from the streamed text, even when split across chunks", async () => {
    const events = await readSse(
      await askHelp({
        ...helpCorroborationIndex,
        compose: { ...helpCorroborationIndex.compose, chunks: ["The Corroboration Index rates corroboration [1]", " [", "7] across scopes."] },
      }),
    );

    expect(answerText(events)).toBe("The Corroboration Index rates corroboration [1] across scopes.");
    for (const e of events.filter((e) => e.event === "delta")) {
      expect((e.data as { text: string }).text).not.toMatch(/\[\d*$/);
    }
  });

  test("the Composer receives the Help Card inside a <source id=1 type=help> block, with no URLs", async () => {
    const llm = fixtureLlm(helpCorroborationIndex);
    await readSse(await askHelp(helpCorroborationIndex, llm));

    expect(llm.composeInputs).toHaveLength(1);
    const { sourceBlocks } = llm.composeInputs[0];
    expect(sourceBlocks).toContain("<source id=1 type=help>");
    expect(sourceBlocks).toContain("independent newsroom");
    expect(sourceBlocks).not.toMatch(/https?:|\/\?|deep_link/);
  });

  test.each(HelpTopicIdSchema.options)("the %s Help Card exists in English and Bangla", async (topic) => {
    const fixture = { ...helpCorroborationIndex, plan: { intents: ["platform_help"], help_topic: topic } };
    const llm = fixtureLlm(fixture);
    const res = await postChat(createChatApp({ llm, food: inMemoryFoodSearch(), alerts: inMemoryAlerts(), news: inMemoryNewsSearch() }), chatBody({ question: "এটা কী?" }));
    const events = await readSse(res);

    const sources = (events.find((e) => e.event === "sources")!.data as { sources: Source[] }).sources;
    expect(sources).toEqual([expect.objectContaining({ type: "help", id: topic })]);
    expect(sources[0].title_en).toMatch(/[A-Za-z]/);
    expect(sources[0].title_bn).toMatch(/[\u0980-\u09FF]/);
    expect(llm.composeInputs[0].sourceBlocks).toMatch(/<source id=1 type=help>\{"title":"[^"]*[\u0980-\u09FF]/);
    expect(events.at(-1)!.event).toBe("done");
  });
});
