// CORS allowlist (ADR-0003; contract §1): the Map origin only, never `*`. Vercel previews are
// matched by a pattern whose `*` stands for one host label's characters (no dots), so a look-alike
// host can't slip through.
import { describe, expect, test } from "vitest";
import { inMemoryAlerts } from "../alerts/fake";
import { createChatApp } from "../app";
import { parseCorsOrigins } from "../cors";
import { inMemoryFoodSearch } from "../food/fake";
import { fixtureLlm } from "../llm/fake";
import { inMemoryNewsSearch } from "../news/fake";
import smalltalkHi from "./fixtures/llm/smalltalk_hi.json";
import { chatBody } from "./support/request";

const ORIGINS = ["https://aparajeyobangla.live", "https://*-aparajeyo-team.vercel.app", "http://localhost:3000"];

function app(rateLimited = false) {
  return createChatApp({
    llm: fixtureLlm(smalltalkHi),
    food: inMemoryFoodSearch(),
    alerts: inMemoryAlerts(),
    news: inMemoryNewsSearch(),
    corsOrigins: ORIGINS,
    rateLimit: rateLimited ? { hit: async () => ({ allowed: false, retryAfterSeconds: 42 }) } : undefined,
  });
}

const preflight = (origin: string) =>
  app().request("/api/v1/chat", {
    method: "OPTIONS",
    headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "content-type" },
  });

describe("allowed origins", () => {
  for (const origin of [
    "https://aparajeyobangla.live",
    "https://map-git-feature-x-aparajeyo-team.vercel.app",
    "https://map-8f3k2l1-aparajeyo-team.vercel.app",
    "http://localhost:3000",
  ]) {
    test(`a preflight from ${origin} allows POST with Content-Type`, async () => {
      const res = await preflight(origin);
      expect(res.status).toBe(204);
      expect(res.headers.get("access-control-allow-origin")).toBe(origin);
      expect(res.headers.get("access-control-allow-methods")).toContain("POST");
      expect(res.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("content-type");
    });
  }

  test("GET /health from the Map (the panel's warm-up) carries the origin", async () => {
    const res = await app().request("/health", { headers: { origin: "https://aparajeyobangla.live" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("https://aparajeyobangla.live");
  });

  test("a 429 exposes Retry-After to the browser", async () => {
    const res = await app(true).request("/api/v1/chat", {
      method: "POST",
      headers: { origin: "https://aparajeyobangla.live", "content-type": "application/json" },
      body: JSON.stringify(chatBody()),
    });
    expect(res.status).toBe(429);
    expect(res.headers.get("access-control-expose-headers")?.toLowerCase()).toContain("retry-after");
  });
});

describe("refused origins get no Access-Control-Allow-Origin", () => {
  for (const origin of [
    "https://evil.example",
    "https://aparajeyobangla.live.evil.example",
    "https://evil.example/-aparajeyo-team.vercel.app",
    "https://a.b-aparajeyo-team.vercel.app",
    "https://map-other-team.vercel.app",
    "http://aparajeyobangla.live",
    "http://localhost:3001",
  ]) {
    test(origin, async () => {
      const res = await preflight(origin);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    });
  }
});

describe("parseCorsOrigins (CHAT_CORS_ORIGINS)", () => {
  test("splits on commas and trims", () => {
    expect(parseCorsOrigins(" https://a.example , http://localhost:3000,")).toEqual(["https://a.example", "http://localhost:3000"]);
  });

  test("refuses a bare `*` and anything that isn't an origin", () => {
    expect(() => parseCorsOrigins("*")).toThrow();
    expect(() => parseCorsOrigins("https://a.example/path")).toThrow();
    expect(() => parseCorsOrigins("aparajeyobangla.live")).toThrow();
  });
});
