// LedgerPort on a real Postgres (ticket 0012, ADR-0007): the global Daily LLM Ledger, keyed by BST day,
// checked before the Planner call.
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import postgres from "postgres";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { ChatErrorResponseSchema } from "../../../contract/schemas";
import { inMemoryAlerts } from "../../alerts/fake";
import { createChatApp, type ChatAppDeps } from "../../app";
import { inMemoryFoodSearch } from "../../food/fake";
import { migrate } from "../../db/migrate";
import { degradableLedger, postgresLedger } from "../../guards/ledger";
import { fixtureLlm } from "../../llm/fake";
import { inMemoryNewsSearch } from "../../news/fake";
import smalltalkHi from "../fixtures/llm/smalltalk_hi.json";
import { postgresContainer } from "../support/containers";
import { geminiPlan, geminiStream, groqPlan, groqStream, stubbedProviderLlm, wirePlan } from "../support/llmStub";
import { createTestDb, type TestDb } from "../support/db";
import { recordingLogger } from "../support/logger";
import { chatBody, postChat } from "../support/request";
import { readSse } from "../support/sse";

// 2026-12-10 20:30 BST: 3.5 h before the BST day ends.
const NOW = new Date("2026-12-10T14:30:00Z");
const now = () => NOW;

let db: TestDb;

beforeEach(async () => {
  db = await createTestDb();
});

afterEach(async () => {
  await db.drop();
});

function appWith(overrides: Partial<ChatAppDeps> = {}) {
  const llm = fixtureLlm(smalltalkHi);
  const app = createChatApp({
    llm,
    food: inMemoryFoodSearch(),
    alerts: inMemoryAlerts(),
    news: inMemoryNewsSearch(),
    now,
    ...overrides,
  });
  return { app, llm };
}

describe("Daily LLM Ledger", () => {
  test("with today's BST ledger at the cap, a request gets 503 busy before any stream and the Fake LLM is not called", async () => {
    await db.sql`INSERT INTO chat.llm_daily_ledger (day, llm_calls) VALUES ('2026-12-10', 100)`;
    const { app, llm } = appWith({ ledger: postgresLedger({ sql: db.sql, cap: 100, now }) });

    const res = await postChat(app, chatBody());

    expect(res.status).toBe(503);
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
    const body = ChatErrorResponseSchema.parse(await res.json());
    expect(body.error.code).toBe("busy");
    // Until the BST day ends (midnight in Dhaka is 18:00 UTC).
    expect(body.error.retry_after_s).toBe(3.5 * 3600);
    expect(llm.planInputs).toHaveLength(0);
  });

  test("every LLM call is counted in today's BST row: an answered request counts the Planner and the Composer", async () => {
    // 00:30 BST on 11 December is still 10 December in UTC.
    const late = () => new Date("2026-12-10T18:30:00Z");
    const { app } = appWith({ now: late, ledger: postgresLedger({ sql: db.sql, cap: 100, now: late }) });

    for (let i = 0; i < 2; i++) {
      const res = await postChat(app, chatBody());
      expect((await readSse(res)).at(-1)!.data).toMatchObject({ outcome: "answered" });
    }

    const rows = await db.sql`SELECT day::text AS day, llm_calls FROM chat.llm_daily_ledger`;
    expect(rows).toEqual([{ day: "2026-12-11", llm_calls: 4 }]);
  });
});

describe("Daily LLM Ledger with provider fallback (ticket 0013)", () => {
  const smalltalk = wirePlan({ intents: ["smalltalk"] });
  const calls = async () => (await db.sql`SELECT llm_calls FROM chat.llm_daily_ledger`)[0]?.llm_calls;

  test("both providers' calls are counted: Gemini 429s on both stages and Groq answers, so 4 calls", async () => {
    const { llm } = stubbedProviderLlm({
      gemini: { plan: [{ status: 429 }], compose: [{ status: 429 }] },
      groq: { plan: [groqPlan(smalltalk)], compose: [groqStream(["Hello!"])] },
    });
    const { app } = appWith({ llm, ledger: postgresLedger({ sql: db.sql, cap: 100, now }) });

    expect((await readSse(await postChat(app, chatBody()))).at(-1)!.data).toMatchObject({ provider: "groq" });

    expect(await calls()).toBe(4);
  });

  test("a re-asked malformed plan counts as a call", async () => {
    const { llm } = stubbedProviderLlm({ gemini: { plan: [geminiPlan(null, "{"), geminiPlan(smalltalk)], compose: [geminiStream(["Hi!"])] } });
    const { app } = appWith({ llm, ledger: postgresLedger({ sql: db.sql, cap: 100, now }) });

    await readSse(await postChat(app, chatBody()));

    expect(await calls()).toBe(3);
  });

  test("a turn that ends upstream_down still counts every request it sent", async () => {
    const { llm } = stubbedProviderLlm({ gemini: { plan: [{ status: 503 }] }, groq: { plan: [{ status: 503 }] } });
    const { app } = appWith({ llm, ledger: postgresLedger({ sql: db.sql, cap: 100, now }) });

    expect((await readSse(await postChat(app, chatBody()))).at(-1)!.event).toBe("error");

    expect(await calls()).toBe(2);
  });
});

describe("Degraded Ledger", () => {
  let pg: StartedPostgreSqlContainer | undefined;

  afterEach(async () => {
    await pg?.stop();
    pg = undefined;
  });

  test("stopping Postgres mid-test switches to a per-instance in-memory cap with a warning: requests succeed until the local cap, then busy", async () => {
    // Its own server: the run's shared one must keep running for the other files.
    pg = await postgresContainer().start();
    const sql = postgres(pg.getConnectionUri(), { max: 1, connect_timeout: 2, onnotice: () => {} });
    await migrate(sql);
    const logger = recordingLogger();
    // Cap 16, degraded fraction 1/4: each instance may make 4 calls (2 answered requests) on its own.
    const ledger = degradableLedger(postgresLedger({ sql, cap: 16, now }), { cap: 16, degradedFraction: 0.25, logger, now });
    const { app, llm } = appWith({ ledger });

    try {
      expect((await readSse(await postChat(app, chatBody()))).at(-1)!.event).toBe("done");
      expect(logger.warnings).toHaveLength(0);

      await pg.stop();
      pg = undefined;

      for (let i = 0; i < 2; i++) {
        const ok = await postChat(app, chatBody());
        expect(ok.status).toBe(200);
        expect((await readSse(ok)).at(-1)!.data).toMatchObject({ outcome: "answered" });
      }
      const res = await postChat(app, chatBody());

      expect(res.status).toBe(503);
      expect(ChatErrorResponseSchema.parse(await res.json()).error.code).toBe("busy");
      expect(llm.planInputs).toHaveLength(3);
      expect(JSON.stringify(logger.warnings)).toMatch(/degraded ledger/i);
    } finally {
      await sql.end({ timeout: 1 });
    }
  });
});
