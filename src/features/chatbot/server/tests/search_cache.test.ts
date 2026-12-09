// The in-process LRU in front of Food and News search (ADR-0003: never the shared Valkey).
import { expect, test } from "vitest";
import { inMemoryFoodSearch } from "../food/fake";
import type { FoodSearchPort, FoodSearchResponse } from "../food/port";
import { inMemoryNewsSearch } from "../news/fake";
import { cachedFoodSearch, cachedNewsSearch, SEARCH_CACHE_MAX_ENTRIES, SEARCH_CACHE_TTL_MS } from "../upstream/searchCache";
import { UpstreamError } from "../upstream/http";
import foodSearchMock from "./fixtures/contracts/food_search.json";

const catalogue = foodSearchMock as unknown as FoodSearchResponse;

function clock(start = Date.parse("2026-12-10T10:00:00+06:00")) {
  let t = start;
  return { now: () => new Date(t), advance: (ms: number) => (t += ms) };
}

test("the limits are ADR-0003's: 200 entries, 5 minutes", () => {
  expect(SEARCH_CACHE_MAX_ENTRIES).toBe(200);
  expect(SEARCH_CACHE_TTL_MS).toBe(5 * 60_000);
});

test("the same Food search within 5 minutes is served from memory; whatever the key order", async () => {
  const fake = inMemoryFoodSearch(catalogue);
  const c = clock();
  const food = cachedFoodSearch(fake, { now: c.now });

  const first = await food.search({ q: "kacchi", district_id: "BD6091", limit: 5 });
  c.advance(SEARCH_CACHE_TTL_MS - 1);
  const second = await food.search({ limit: 5, district_id: "BD6091", q: "kacchi" });

  expect(fake.calls).toHaveLength(1);
  expect(second).toEqual(first);
});

test("an entry older than 5 minutes is fetched again; a different search is its own entry", async () => {
  const fake = inMemoryFoodSearch(catalogue);
  const c = clock();
  const food = cachedFoodSearch(fake, { now: c.now });

  await food.search({ q: "kacchi", limit: 5 });
  await food.search({ q: "kacchi", limit: 5, category: ["restaurant"] });
  c.advance(SEARCH_CACHE_TTL_MS);
  await food.search({ q: "kacchi", limit: 5 });

  expect(fake.calls).toHaveLength(3);
});

test("a failed search is not cached, so the next turn tries the upstream again", async () => {
  let calls = 0;
  const flaky: FoodSearchPort = {
    async search() {
      calls++;
      if (calls === 1) throw new UpstreamError("food", "HTTP 503", 503);
      return catalogue;
    },
  };
  const food = cachedFoodSearch(flaky, { now: clock().now });

  await expect(food.search({ q: "kacchi", limit: 5 })).rejects.toBeInstanceOf(UpstreamError);
  await expect(food.search({ q: "kacchi", limit: 5 })).resolves.toEqual(catalogue);
  expect(calls).toBe(2);
});

test("past the entry cap, the least recently used search is evicted", async () => {
  const fake = inMemoryFoodSearch(catalogue);
  const food = cachedFoodSearch(fake, { now: clock().now, maxEntries: 2 });

  await food.search({ q: "a", limit: 5 });
  await food.search({ q: "b", limit: 5 });
  await food.search({ q: "a", limit: 5 }); // a is now the most recent
  await food.search({ q: "c", limit: 5 }); // evicts b
  await food.search({ q: "a", limit: 5 });
  await food.search({ q: "b", limit: 5 });

  expect(fake.calls.map((p) => p.q)).toEqual(["a", "b", "c", "b"]);
});

test("News search is cached the same way, X-Query-Time included", async () => {
  const c = clock();
  const fake = inMemoryNewsSearch([], c.now);
  const news = cachedNewsSearch(fake, { now: c.now });

  const first = await news.search({ q: "flood", from: "2026-12-04", to: "2026-12-10" });
  c.advance(60_000);
  const second = await news.search({ q: "flood", from: "2026-12-04", to: "2026-12-10" });

  expect(fake.calls).toHaveLength(1);
  expect(second.query_time).toBe(first.query_time);
});
