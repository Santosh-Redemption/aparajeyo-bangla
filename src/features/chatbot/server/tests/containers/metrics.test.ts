// Anonymized request metrics in chat.request_metrics (ticket 0012, ADR-0008): Turn Outcome, intents,
// provider, usage and latency, with a hashed Visitor ID. Never Question text, Answer text or an IP.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { inMemoryAlerts } from "../../alerts/fake";
import { createChatApp, type ChatAppDeps } from "../../app";
import { bstDate } from "../../clock";
import { inMemoryFoodSearch } from "../../food/fake";
import { postgresLedger } from "../../guards/ledger";
import { fixtureLlm } from "../../llm/fake";
import { postgresMetrics } from "../../metrics/requestMetrics";
import { inMemoryNewsSearch } from "../../news/fake";
import smalltalkHi from "../fixtures/llm/smalltalk_hi.json";
import { createTestDb, type TestDb } from "../support/db";
import { geminiPlan, geminiStream, groqStream, stubbedProviderLlm, wirePlan } from "../support/llmStub";
import { chatBody } from "../support/request";
import { readSse } from "../support/sse";

let db: TestDb;

beforeEach(async () => {
  db = await createTestDb();
});

afterEach(async () => {
  await db.drop();
});

function appWith(overrides: Partial<ChatAppDeps> = {}) {
  return createChatApp({
    llm: fixtureLlm(smalltalkHi),
    food: inMemoryFoodSearch(),
    alerts: inMemoryAlerts(),
    news: inMemoryNewsSearch(),
    metrics: postgresMetrics({ sql: db.sql }),
    ...overrides,
  });
}

async function ask(app: ReturnType<typeof createChatApp>, body: object, ip = "203.0.113.42") {
  const res = await app.request("/api/v1/chat", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
  return res.headers.get("content-type")?.startsWith("text/event-stream") ? readSse(res) : res.json();
}

describe("request metrics", () => {
  test("an answered request writes one row of outcome, intents, provider, usage and latency, keyed by a hashed Visitor ID", async () => {
    const body = chatBody({ question: "hi there, I live at 12 Lake Road", history: [{ role: "user", text: "my phone is 01700000000" }] });
    const events = await ask(appWith(), body);
    const answer = (events as { event: string; data: { text?: string } }[]).filter((e) => e.event === "delta").map((e) => e.data.text).join("");

    const rows = await db.sql`SELECT * FROM chat.request_metrics`;
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row).toMatchObject({
      outcome: "answered",
      refusal_reason: null,
      intents: ["smalltalk"],
      answer_lang: "en",
      provider: smalltalkHi.provider,
      model: smalltalkHi.model,
      llm_calls: 2,
      input_tokens: smalltalkHi.compose.usage.input_tokens,
      output_tokens: smalltalkHi.compose.usage.output_tokens,
    });
    expect(row.latency_ms).toBeGreaterThanOrEqual(0);
    expect(row.visitor_hash).toMatch(/^[0-9a-f]{32}$/);

    const stored = JSON.stringify(rows);
    expect(stored).not.toContain(body.visitor_id);
    expect(stored).not.toContain("203.0.113.42");
    expect(stored).not.toContain("Lake Road");
    expect(stored).not.toContain("01700000000");
    expect(stored).not.toContain(answer);
  });

  test("a busy request writes a busy row with no LLM calls", async () => {
    await db.sql`INSERT INTO chat.llm_daily_ledger (day, llm_calls) VALUES (${bstDate(new Date())}, 5)`;
    const app = appWith({ ledger: postgresLedger({ sql: db.sql, cap: 5 }) });

    expect(await ask(app, chatBody())).toMatchObject({ error: { code: "busy" } });

    const rows = await db.sql`SELECT outcome, llm_calls, intents, provider FROM chat.request_metrics`;
    expect(rows).toEqual([{ outcome: "busy", llm_calls: 0, intents: [], provider: null }]);
  });

  test("a fallback answer records the provider and model that answered, with fallback_used (ticket 0013)", async () => {
    const { llm } = stubbedProviderLlm({
      gemini: { plan: [geminiPlan(wirePlan({ intents: ["smalltalk"] }))], compose: [{ status: 503 }] },
      groq: { compose: [groqStream(["Hello!"])] },
    });

    await ask(appWith({ llm }), chatBody());

    const rows = await db.sql`SELECT outcome, provider, model, fallback_used, llm_calls FROM chat.request_metrics`;
    expect(rows).toEqual([{ outcome: "answered", provider: "groq", model: "openai/gpt-oss-120b", fallback_used: true, llm_calls: 2 }]);
  });

  test("a stream that breaks mid-answer writes an error row naming the provider that failed", async () => {
    const { llm } = stubbedProviderLlm({
      gemini: { plan: [geminiPlan(wirePlan({ intents: ["smalltalk"] }))], compose: [geminiStream(["Hello"], "error")] },
    });

    await ask(appWith({ llm }), chatBody());

    const rows = await db.sql`SELECT outcome, provider, model, fallback_used, llm_calls FROM chat.request_metrics`;
    expect(rows).toEqual([{ outcome: "error", provider: "gemini", model: "gemini-3.5-flash-lite", fallback_used: false, llm_calls: 2 }]);
  });

  test("rows are kept 90 days: recording purges older rows and leaves newer ones", async () => {
    const old = (days: number) => db.sql`
      INSERT INTO chat.request_metrics (created_at, visitor_hash, outcome, latency_ms)
      VALUES (now() - make_interval(days => ${days}), ${"a".repeat(32)}, 'answered', 1)`;
    await old(91);
    await old(89);

    await ask(appWith(), chatBody());

    const ages = await db.sql`
      SELECT round(extract(epoch FROM now() - created_at) / 86400)::int AS days
      FROM chat.request_metrics ORDER BY created_at`;
    expect(ages.map((r) => r.days)).toEqual([89, 0]);
  });
});
