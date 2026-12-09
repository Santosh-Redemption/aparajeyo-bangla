// Shared-Valkey hygiene (ticket 0012, ADR-0003): Food keeps its keys in the same 25 MB instance, so
// every key the chatbot writes is chat:*, has a TTL, and holds no raw IP or Visitor ID.
import { afterEach, beforeEach, expect, test } from "vitest";
import { inMemoryAlerts } from "../../alerts/fake";
import { createChatApp } from "../../app";
import { inMemoryFoodSearch } from "../../food/fake";
import type { FoodSearchResponse } from "../../food/port";
import { createRateLimit } from "../../guards/rateLimit";
import { createValkey, type ChatKv } from "../../kv/valkey";
import { fixtureLlm } from "../../llm/fake";
import { inMemoryNewsSearch } from "../../news/fake";
import { allAlerts, NOW } from "../fixtures/alerts/alerts";
import foodSearchMock from "../fixtures/food/food_search.json";
import foodKacchiSylhet from "../fixtures/llm/food_kacchi_sylhet.json";
import { chatBody } from "../support/request";
import { createFileValkey, type FileValkey } from "../support/valkey";

let valkey: FileValkey;
let kv: ChatKv;

beforeEach(async () => {
  valkey = await createFileValkey(4);
  kv = createValkey(valkey.url);
});

afterEach(async () => {
  kv.close();
  await valkey.drop();
});

test("every key written has the chat: prefix and a TTL, and no key holds a raw IP or Visitor ID", async () => {
  const app = createChatApp({
    llm: fixtureLlm(foodKacchiSylhet),
    food: inMemoryFoodSearch(foodSearchMock as unknown as FoodSearchResponse),
    alerts: inMemoryAlerts(allAlerts),
    news: inMemoryNewsSearch(),
    kv,
    rateLimit: createRateLimit({ kv }),
    now: () => NOW,
  });
  const visitors = ["v_hygiene_visitor_0001", "v_hygiene_visitor_0002"];
  const ips = ["203.0.113.50", "2001:db8::50"];

  // Enough traffic to hit every writer: rate-limit windows (allowed and denied) and the alerts cache.
  for (let i = 0; i < 12; i++) {
    const res = await app.request("/api/v1/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `10.1.1.1, ${ips[i % 2]}` },
      body: JSON.stringify(chatBody({ visitor_id: visitors[i % 2] })),
    });
    await res.text();
  }

  const keys = await valkey.keys();
  expect(keys).toContain("chat:alerts:list");
  expect(keys.filter((k) => k.startsWith("chat:rl:")).length).toBeGreaterThanOrEqual(8);
  for (const key of keys) {
    expect(key).toMatch(/^chat:/);
    const ttl = await valkey.client.ttl(key);
    expect(ttl, `TTL of ${key}`).toBeGreaterThan(0);
    for (const raw of [...visitors, ...ips, "10.1.1.1"]) expect(key).not.toContain(raw);
  }
});
