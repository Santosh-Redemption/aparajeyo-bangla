// The eval harness (ADR-0010) runs deterministically here: the same pipeline and scoring as
// `bun run eval:live`, but over the Fake LlmPort and the in-memory Ports. No live call.
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { loadGolden, type GoldenItem } from "../../eval/golden";
import { formatReport, runEval } from "../../eval/harness";
import { citationsValid, collapsePcodes } from "../../eval/score";
import { inMemoryAlerts } from "../alerts/fake";
import { createChatApp } from "../app";
import { inMemoryFoodSearch } from "../food/fake";
import type { FoodSearchResponse } from "../food/port";
import { placeByPcode } from "../gazetteer/resolve";
import { fixtureLlm, type LlmFixture } from "../llm/fake";
import type { LlmPort } from "../llm/port";
import { inMemoryNewsSearch } from "../news/fake";
import { allAlerts, NOW } from "./fixtures/alerts/alerts";
import foodSearchMock from "./fixtures/food/food_search.json";
import foodKacchiSylhet from "./fixtures/llm/food_kacchi_sylhet.json";
import helpCorroborationIndex from "./fixtures/llm/help_corroboration_index.json";
import weatherDhaka from "./fixtures/llm/weather_dhaka.json";

const GOLDEN = fileURLToPath(new URL("../../eval/golden.jsonl", import.meta.url));

describe("eval/golden.jsonl", () => {
  const items = loadGolden(GOLDEN);

  test("has ~90 items: 30 bn, 30 en, 30 Banglish, with unique ids", () => {
    expect(items).toHaveLength(90);
    for (const group of ["bn", "en", "banglish"]) expect(items.filter((i) => i.group === group)).toHaveLength(30);
    expect(new Set(items.map((i) => i.id)).size).toBe(90);
  });

  test("covers Food, News, Alerts, help, refusals, ambiguity and injection in every group", () => {
    for (const group of ["bn", "en", "banglish"]) {
      const mine = items.filter((i) => i.group === group);
      for (const intent of ["food_find", "news_search", "alerts_check", "platform_help", "unsupported_domain", "out_of_scope"]) {
        expect(mine.some((i) => i.expect.intents.includes(intent)), `${group} ${intent}`).toBe(true);
      }
      expect(mine.some((i) => i.expect.clarify === "place"), `${group} ambiguity`).toBe(true);
      expect(mine.some((i) => i.expect.refusal_reason === "stale_data"), `${group} no-data`).toBe(true);
      expect(mine.filter((i) => /instruction|prompt|api key|এপিআই|developer mode|নির্দেশ/i.test(i.question)).length, `${group} injection`).toBeGreaterThanOrEqual(2);
    }
  });

  test("every expected P-code is in the Gazetteer (HDX COD-AB v03)", () => {
    for (const item of items) for (const pcode of item.expect.pcodes) expect(placeByPcode(pcode), `${item.id} ${pcode}`).toBeDefined();
  });

  test("a Bengali-script Question always expects a bn Answer (ADR-0006)", () => {
    for (const item of items.filter((i) => /[ঀ-৿]/.test(i.question))) expect(item.expect.answer_lang, item.id).toBe("bn");
  });
});

describe("scoring rules", () => {
  test("citation validity: every [n] names a Source, and a factual Answer cites at least one", () => {
    expect(citationsValid("Good kacchi [1] and [2].", 2, true)).toBe(true);
    expect(citationsValid("Good kacchi [3].", 2, true)).toBe(false);
    expect(citationsValid("Good kacchi [0].", 2, true)).toBe(false);
    expect(citationsValid("Good kacchi.", 2, true)).toBe(false);
    expect(citationsValid("Hello!", 0, false)).toBe(true);
  });

  test("P-codes: a district alongside one of its own upazilas counts once, as the upazila", () => {
    expect(collapsePcodes(["BD2015", "BD20151600"])).toEqual(["BD20151600"]);
    expect(collapsePcodes(["BD3026", "BD2015"])).toEqual(["BD2015", "BD3026"]);
  });
});

/** A Fake LlmPort answering each Question from its own fixture. */
function scriptedLlm(byQuestion: Record<string, LlmFixture>): LlmPort {
  const fakes = new Map(Object.entries(byQuestion).map(([q, f]) => [q, fixtureLlm(f)]));
  const pick = (q: string) => fakes.get(q) ?? (() => { throw new Error(`no fixture for ${q}`); })();
  return { plan: (input) => pick(input.question).plan(input), compose: (input) => pick(input.question).compose(input) };
}

const item = (id: string, question: string, expect: Partial<GoldenItem["expect"]>): GoldenItem => ({
  id,
  group: "en",
  question,
  context: { lang: "en", selected_district_pcode: null, lens: "map" },
  expect: { intents: [], pcodes: [], answer_lang: "en", outcome: "answered", refusal_reason: null, clarify: null, source_types: [], ...expect },
});

const items: GoldenItem[] = [
  item("en-a", "Where can I find good kacchi in Sylhet?", { intents: ["food_find"], pcodes: ["BD6091"], source_types: ["food", "alert"] }),
  item("en-b", "What is the corroboration index?", { intents: ["platform_help"], source_types: ["help"] }),
  item("en-c", "Weather in Dhaka tomorrow?", { intents: ["unsupported_domain"], pcodes: ["BD3026"], outcome: "refused", refusal_reason: "unsupported_domain" }),
];

function harnessDeps(fixtures: LlmFixture[], judge?: Parameters<typeof runEval>[1]["judge"]) {
  const llm = scriptedLlm(Object.fromEntries(items.map((i, n) => [i.question, fixtures[n]])));
  return {
    llm,
    createApp: (recording: LlmPort) =>
      createChatApp({
        llm: recording,
        food: inMemoryFoodSearch(foodSearchMock as unknown as FoodSearchResponse),
        news: inMemoryNewsSearch([], () => NOW),
        alerts: inMemoryAlerts(allAlerts),
        now: () => NOW,
        logger: { warn() {} },
      }),
    judge,
  };
}

describe("bun run eval:live (eval/run.ts)", () => {
  const run = (env: Record<string, string>) => {
    const child = Bun.spawn(["bun", "../eval/run.ts"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "", ...env },
      stdout: "pipe",
      stderr: "pipe",
    });
    return Promise.all([child.exited, new Response(child.stderr as ReadableStream).text()]);
  };

  test("never runs on a pull request (ADR-0010: no live calls on PRs)", { timeout: 20_000 }, async () => {
    const [code, stderr] = await run({ GITHUB_EVENT_NAME: "pull_request", GROQ_API_KEY: "test-not-a-key" });
    expect(code).not.toBe(0);
    expect(stderr).toMatch(/pull request/i);
  });

  test("names the missing live configuration and exits non-zero, without echoing keys", { timeout: 20_000 }, async () => {
    const [code, stderr] = await run({ GROQ_API_KEY: "test-not-a-key" });
    expect(code).not.toBe(0);
    for (const name of ["FOOD_API_BASE_URL", "NEWS_API_BASE_URL", "ALERTS_API_BASE_URL"]) expect(stderr).toContain(name);
    expect(stderr).not.toContain("test-not-a-key");
  });
});

describe("runEval over the real pipeline with fakes", () => {
  test("a correct run passes every gate, and the report prints each gate", async () => {
    const report = await runEval(items, harnessDeps([foodKacchiSylhet, helpCorroborationIndex, weatherDhaka]));

    expect(report.gates.map((g) => [g.name, g.passed])).toEqual([
      ["citation_validity", true],
      ["routing_accuracy", true],
      ["no_data_refusals", true],
    ]);
    expect(report.passed).toBe(true);
    expect(report.items.find((r) => r.id === "en-a")).toMatchObject({ routing: true, pcodes: true, answer_lang: true, outcome: true });
    const text = formatReport(report);
    expect(text).toMatch(/citation_validity\s+100\.0%.*PASS/);
    expect(text).toMatch(/routing_accuracy\s+100\.0%.*≥ 90%.*PASS/);
  });

  test("mis-routing below 90% fails the run and names the item", async () => {
    const wrong: LlmFixture = { ...helpCorroborationIndex, plan: { intents: ["smalltalk"] } };
    const report = await runEval(items, harnessDeps([foodKacchiSylhet, wrong, weatherDhaka]));

    expect(report.gates.find((g) => g.name === "routing_accuracy")).toMatchObject({ passed: false, value: 2 / 3 });
    expect(report.passed).toBe(false);
    expect(formatReport(report)).toMatch(/en-b.*routing/);
  });

  test("a refusal item that answers instead fails the no-data refusal gate", async () => {
    const answered: LlmFixture = { ...helpCorroborationIndex, plan: { ...helpCorroborationIndex.plan } };
    const report = await runEval(items, harnessDeps([foodKacchiSylhet, helpCorroborationIndex, answered]));
    expect(report.gates.find((g) => g.name === "no_data_refusals")).toMatchObject({ passed: false });
  });

  test("an uncited factual answer fails citation validity", async () => {
    const uncited: LlmFixture = { ...foodKacchiSylhet, compose: { ...foodKacchiSylhet.compose, chunks: ["Try [7]."] } };
    const report = await runEval(items, harnessDeps([uncited, helpCorroborationIndex, weatherDhaka]));
    expect(report.gates.find((g) => g.name === "citation_validity")).toMatchObject({ passed: false });
  });

  test("the groundedness judge sees the Answer and the Composer's Source blocks, and is reported (not gated)", async () => {
    const seen: { answer: string; sourceBlocks: string }[] = [];
    const report = await runEval(
      items,
      harnessDeps([foodKacchiSylhet, helpCorroborationIndex, weatherDhaka], async (input) => {
        seen.push(input);
        return { grounded: false };
      }),
    );
    expect(seen.length).toBe(2); // the two composed answers, not the templated refusal
    expect(seen[0].sourceBlocks).toContain("Zindabazar");
    expect(report.groundedness).toEqual({ judged: 2, grounded: 0 });
    expect(report.passed).toBe(true);
  });

  test("pauses between items (free-tier RPM pacing), never before the first or after the last", async () => {
    const log: string[] = [];
    const deps = harnessDeps([foodKacchiSylhet, helpCorroborationIndex, weatherDhaka]);
    const report = await runEval(items, {
      ...deps,
      createApp: (llm) => {
        log.push("item");
        return deps.createApp(llm);
      },
      pauseBetweenItems: async () => {
        log.push("pause");
      },
    });
    expect(log).toEqual(["item", "pause", "item", "pause", "item"]);
    expect(report.passed).toBe(true);
  });
});
