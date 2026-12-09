// RateLimitPort on a real Valkey (ticket 0012, ADR-0003/0007): per-visitor and per-IP, 10/min and 60/day.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { ChatErrorResponseSchema } from "../../../contract/schemas";
import { inMemoryAlerts } from "../../alerts/fake";
import { createChatApp, type ChatAppDeps } from "../../app";
import { inMemoryFoodSearch } from "../../food/fake";
import { createRateLimit } from "../../guards/rateLimit";
import { createValkey, type ChatKv } from "../../kv/valkey";
import { fixtureLlm } from "../../llm/fake";
import { inMemoryNewsSearch } from "../../news/fake";
import smalltalkHi from "../fixtures/llm/smalltalk_hi.json";
import { chatBody } from "../support/request";
import { recordingLogger } from "../support/logger";
import { createFileValkey, type FileValkey } from "../support/valkey";

let valkey: FileValkey;
let kv: ChatKv;

beforeEach(async () => {
  valkey = await createFileValkey(2);
  kv = createValkey(valkey.url);
});

afterEach(async () => {
  kv.close();
  await valkey.drop();
});

function appWith(overrides: Partial<ChatAppDeps> = {}) {
  const llm = fixtureLlm(smalltalkHi);
  const app = createChatApp({
    llm,
    food: inMemoryFoodSearch(),
    alerts: inMemoryAlerts(),
    news: inMemoryNewsSearch(),
    rateLimit: createRateLimit({ kv }),
    ...overrides,
  });
  return { app, llm };
}

/** Sends one chat request and reads the whole response, so the stream finishes. */
async function ask(app: ReturnType<typeof createChatApp>, body = chatBody(), headers: Record<string, string> = {}) {
  const res = await app.request("/api/v1/chat", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream", ...headers },
    body: JSON.stringify(body),
  });
  return { res, text: await res.text() };
}

describe("per-visitor rate limit", () => {
  test("the 11th request from one visitor within a minute gets 429 rate_limited before any stream; the Fake LLM is not called", async () => {
    const { app, llm } = appWith();

    for (let i = 0; i < 10; i++) expect((await ask(app)).res.status).toBe(200);
    expect(llm.planInputs).toHaveLength(10);

    const { res, text } = await ask(app);

    expect(res.status).toBe(429);
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
    const body = ChatErrorResponseSchema.parse(JSON.parse(text));
    expect(body.error.code).toBe("rate_limited");
    expect(body.error.retry_after_s).toBeGreaterThan(0);
    expect(llm.planInputs).toHaveLength(10);
  });
});

describe("daily limit", () => {
  test("a visitor's 61st request in a day is rate_limited, with a retry_after of up to a day, even when the minute limit allows it", async () => {
    const { app, llm } = appWith({ rateLimit: createRateLimit({ kv, limits: { perMinute: 1000, perDay: 60 } }) });

    for (let i = 0; i < 60; i++) expect((await ask(app)).res.status).toBe(200);
    const { res, text } = await ask(app);

    expect(res.status).toBe(429);
    const retryAfter = ChatErrorResponseSchema.parse(JSON.parse(text)).error.retry_after_s!;
    expect(retryAfter).toBeGreaterThan(60);
    expect(retryAfter).toBeLessThanOrEqual(86_400);
    expect(res.headers.get("retry-after")).toBe(String(retryAfter));
    expect(llm.planInputs).toHaveLength(60);
  });
});

describe("Valkey unreachable", () => {
  test("limits fall back to in-memory counters with a warning log (fail open but bounded); the log holds no IP or Visitor ID", async () => {
    const down = createValkey("redis://127.0.0.1:1/0"); // nothing listens on port 1
    const logger = recordingLogger();
    const { app, llm } = appWith({ rateLimit: createRateLimit({ kv: down, logger }) });
    const fromIp = { "x-forwarded-for": "203.0.113.9" };

    try {
      for (let i = 0; i < 10; i++) expect((await ask(app, chatBody(), fromIp)).res.status).toBe(200);
      const { res, text } = await ask(app, chatBody(), fromIp);

      expect(res.status).toBe(429);
      expect(ChatErrorResponseSchema.parse(JSON.parse(text)).error.code).toBe("rate_limited");
      expect(llm.planInputs).toHaveLength(10);
      expect(logger.warnings.length).toBeGreaterThan(0);
      const logged = JSON.stringify(logger.warnings);
      expect(logged).toMatch(/valkey/i);
      expect(logged).not.toContain("203.0.113.9");
      expect(logged).not.toContain(chatBody().visitor_id);
    } finally {
      down.close();
    }
  });
});

describe("per-IP rate limit", () => {
  const visitor = (i: number) => `v_rotating_visitor_${String(i).padStart(4, "0")}`;

  test("the 11th request from one client IP within a minute is rate_limited, whatever Visitor IDs it rotates through", async () => {
    const { app, llm } = appWith();
    const fromIp = { "x-forwarded-for": "203.0.113.7" };

    for (let i = 0; i < 10; i++) expect((await ask(app, chatBody({ visitor_id: visitor(i) }), fromIp)).res.status).toBe(200);
    const { res, text } = await ask(app, chatBody({ visitor_id: visitor(10) }), fromIp);

    expect(res.status).toBe(429);
    expect(ChatErrorResponseSchema.parse(JSON.parse(text)).error.code).toBe("rate_limited");
    expect(llm.planInputs).toHaveLength(10);
  });

  test("X-Forwarded-For trusts exactly one proxy hop: the client-written entries before the last can't dodge the limit", async () => {
    const { app } = appWith();
    // Render's proxy appends the address it saw; everything before it was written by the client.
    const spoofed = (i: number) => ({ "x-forwarded-for": `10.0.0.${i}, 198.51.100.${i}, 203.0.113.7` });

    for (let i = 0; i < 10; i++) expect((await ask(app, chatBody({ visitor_id: visitor(i) }), spoofed(i))).res.status).toBe(200);

    expect((await ask(app, chatBody({ visitor_id: visitor(10) }), spoofed(10))).res.status).toBe(429);
    // Another client, behind the same proxy, is not affected.
    const other = { "x-forwarded-for": "10.0.0.1, 203.0.113.8" };
    expect((await ask(app, chatBody({ visitor_id: visitor(11) }), other)).res.status).toBe(200);
  });
});
