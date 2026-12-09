// The 60 s alerts-list cache in the shared Valkey (ticket 0012, ADR-0003): chat:alerts:list, shared by
// every Chat Service instance; per-instance memory while Valkey is unreachable.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { Source } from "../../../contract/schemas";
import { inMemoryAlerts, type FakeAlerts } from "../../alerts/fake";
import { createChatApp } from "../../app";
import { inMemoryFoodSearch } from "../../food/fake";
import type { FoodSearchResponse } from "../../food/port";
import { createValkey, type ChatKv } from "../../kv/valkey";
import { fixtureLlm } from "../../llm/fake";
import { inMemoryNewsSearch } from "../../news/fake";
import { allAlerts, NOW } from "../fixtures/alerts/alerts";
import foodSearchMock from "../fixtures/food/food_search.json";
import foodKacchiSylhet from "../fixtures/llm/food_kacchi_sylhet.json";
import { chatBody, postChat } from "../support/request";
import { readSse } from "../support/sse";
import { createFileValkey, type FileValkey } from "../support/valkey";

let valkey: FileValkey;
let kv: ChatKv;

beforeEach(async () => {
  valkey = await createFileValkey(3);
  kv = createValkey(valkey.url);
});

afterEach(async () => {
  kv.close();
  await valkey.drop();
});

/** One Chat Service instance; the alerts port can be shared to count upstream fetches across instances. */
function instance(alerts: FakeAlerts, sharedKv: ChatKv = kv) {
  return createChatApp({
    llm: fixtureLlm(foodKacchiSylhet),
    food: inMemoryFoodSearch(foodSearchMock as unknown as FoodSearchResponse),
    alerts,
    news: inMemoryNewsSearch(),
    kv: sharedKv,
    now: () => NOW,
  });
}

async function alertSources(app: ReturnType<typeof createChatApp>) {
  const events = await readSse(await postChat(app, chatBody()));
  return (events.find((e) => e.event === "sources")!.data as { sources: Source[] }).sources.filter((s) => s.type === "alert");
}

describe("alerts list cache in Valkey", () => {
  test("two instances share one fetch through chat:alerts:list, which expires within 60 s", async () => {
    const alerts = inMemoryAlerts(allAlerts);

    expect(await alertSources(instance(alerts))).toHaveLength(2);
    expect(await alertSources(instance(alerts))).toHaveLength(2);

    expect(alerts.calls).toBe(1);
    const ttl = await valkey.client.ttl("chat:alerts:list");
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60);
  });

  test("with Valkey unreachable, each instance caches the list in memory and requests still answer", async () => {
    const down = createValkey("redis://127.0.0.1:1/0");
    const alerts = inMemoryAlerts(allAlerts);
    const app = instance(alerts, down);

    try {
      expect(await alertSources(app)).toHaveLength(2);
      expect(await alertSources(app)).toHaveLength(2);
      expect(alerts.calls).toBe(1);
    } finally {
      down.close();
    }
  });
});
