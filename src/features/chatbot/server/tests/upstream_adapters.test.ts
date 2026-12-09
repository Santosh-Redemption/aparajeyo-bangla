// Contract tests of the real HTTP adapters (ADR-0010): a stubbed fetch replays the Docs-repo mocks
// (tests/fixtures/contracts/, copied from contracts/rag_chatbot/mocks and contracts/news_map/mocks),
// so no live call is made. They pin the request each adapter sends and what it does with the reply.
import { describe, expect, test } from "vitest";
import { alertsHttp } from "../alerts/http";
import { foodHttp } from "../food/http";
import { newsHttp } from "../news/http";
import { UpstreamError, type Fetch } from "../upstream/http";
import alertsListMock from "./fixtures/contracts/alerts_list.json";
import foodSearchMock from "./fixtures/contracts/food_search.json";
import foodSearchEmptyMock from "./fixtures/contracts/food_search_empty.json";
import newsSearchMock from "./fixtures/contracts/news_search.json";

interface Call {
  url: URL;
  init: RequestInit;
}

/** A fetch that records each request and answers with `reply`. */
function stubFetch(reply: (url: URL) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch: Fetch = async (url, init) => {
    calls.push({ url: new URL(url), init });
    return reply(new URL(url));
  };
  return { fetch, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

describe("foodHttp (Food v0.5 GET /api/v1/food/search)", () => {
  test("sends the search as query parameters (lists comma-separated) and returns the mock's body", async () => {
    const { fetch, calls } = stubFetch(() => json(foodSearchMock));
    const food = foodHttp({ baseUrl: "https://food.example/", fetch });

    const response = await food.search({
      q: "kacchi",
      district_id: "BD6091",
      upazila_id: "BD60915000",
      category: ["restaurant", "fast_food"],
      cuisine: ["biryani_kacchi"],
      sort: "relevance",
      limit: 5,
    });

    expect(calls).toHaveLength(1);
    const { url, init } = calls[0];
    expect(`${url.origin}${url.pathname}`).toBe("https://food.example/api/v1/food/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "kacchi",
      district_id: "BD6091",
      upazila_id: "BD60915000",
      category: "restaurant,fast_food",
      cuisine: "biryani_kacchi",
      sort: "relevance",
      limit: "5",
    });
    expect(init.method ?? "GET").toBe("GET");
    expect(response.items.map((i) => i.id)).toEqual(foodSearchMock.items.map((i) => i.id));
    expect(response.attribution_text).toBe(foodSearchMock.attribution_text);
    expect(response.dataset_version).toBe(foodSearchMock.dataset_version);
  });

  test("the empty mock is a normal answer, not an error", async () => {
    const { fetch } = stubFetch(() => json(foodSearchEmptyMock));
    const response = await foodHttp({ baseUrl: "https://food.example", fetch }).search({ q: "sushi", limit: 5 });
    expect(response.items).toEqual([]);
  });
});

describe("upstream failures become a typed UpstreamError that never carries the upstream's body", () => {
  const leaky = "SECRET-stack-trace at db.query(password=hunter2)";
  const adapters = [
    ["food", (fetch: Fetch, timeoutMs?: number) => foodHttp({ baseUrl: "https://up.example", fetch, timeoutMs }).search({ q: "x", limit: 5 })],
    ["news", (fetch: Fetch, timeoutMs?: number) => newsHttp({ baseUrl: "https://up.example", fetch, timeoutMs }).search({ q: "x" })],
    ["alerts", (fetch: Fetch, timeoutMs?: number) => alertsHttp({ baseUrl: "https://up.example", fetch, timeoutMs }).list()],
  ] as const;

  for (const [domain, call] of adapters) {
    test(`${domain}: a 5xx`, async () => {
      const { fetch } = stubFetch(() => new Response(JSON.stringify({ error: { code: "INTERNAL_ERROR", message: leaky } }), { status: 503 }));
      const err = await call(fetch).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(UpstreamError);
      expect(err).toMatchObject({ domain, status: 503 });
      expect(String((err as Error).message)).not.toContain("SECRET");
    });

    test(`${domain}: a 4xx (our bug or config) is an upstream failure too`, async () => {
      const { fetch } = stubFetch(() => json({ error: { code: "INVALID_QUERY", message: leaky } }, 400));
      const err = await call(fetch).catch((e: unknown) => e);
      expect(err).toMatchObject({ domain, status: 400 });
      expect(String((err as Error).message)).not.toContain("SECRET");
    });

    test(`${domain}: a network fault`, async () => {
      const fetch: Fetch = async () => {
        throw new TypeError(`fetch failed: ${leaky}`);
      };
      const err = await call(fetch).catch((e: unknown) => e);
      expect(err).toMatchObject({ domain, status: null });
      expect(String((err as Error).message)).not.toContain("SECRET");
    });

    test(`${domain}: an upstream slower than the timeout is abandoned`, async () => {
      const fetch: Fetch = (_url, init) =>
        new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
      const started = performance.now();
      const err = await call(fetch, 50).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(UpstreamError);
      expect((err as Error).message).toContain("timeout");
      expect(performance.now() - started).toBeLessThan(1_000);
    });

    test(`${domain}: a 200 that isn't the contract's shape`, async () => {
      const { fetch } = stubFetch(() => new Response(`<html>${leaky}</html>`, { status: 200 }));
      const err = await call(fetch).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(UpstreamError);
      expect(String((err as Error).message)).not.toContain("SECRET");
      const { fetch: wrongJson } = stubFetch(() => json({ detail: leaky }));
      expect(await call(wrongJson).catch((e: unknown) => e)).toBeInstanceOf(UpstreamError);
    });
  }
});

describe("newsHttp (News v2.4 GET /api/v1/news/search, revised)", () => {
  test("sends q, q_alt, the filters and include_claims=false, and reads the run time from X-Query-Time", async () => {
    const { fetch, calls } = stubFetch(() => json(newsSearchMock, 200, { "x-query-time": "2026-11-26T11:02:13+06:00" }));
    const news = newsHttp({ baseUrl: "https://news.example", fetch });

    const result = await news.search({
      q: "jamuna bridge traffic",
      q_alt: "যমুনা সেতু যানজট",
      lang: "en",
      district_id: "BD3093",
      include_mentioned_districts: true,
      upazila_id: "BD30930047",
      category: ["transport", "civic"],
      from: "2026-11-20",
      to: "2026-11-26",
      travel_alerts_only: true,
      include_claims: false,
      sort: "recent",
      limit: 5,
    });

    const { url } = calls[0];
    expect(`${url.origin}${url.pathname}`).toBe("https://news.example/api/v1/news/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "jamuna bridge traffic",
      q_alt: "যমুনা সেতু যানজট",
      lang: "en",
      district_id: "BD3093",
      include_mentioned_districts: "true",
      upazila_id: "BD30930047",
      category: "transport,civic",
      from: "2026-11-20",
      to: "2026-11-26",
      travel_alerts_only: "true",
      include_claims: "false",
      sort: "recent",
      limit: "5",
    });
    expect(result.query_time).toBe("2026-11-26T11:02:13+06:00");
    expect(result.response.items.map((i) => i.id)).toEqual(newsSearchMock.items.map((i) => i.id));
    expect(result.response.items[0].sources.every((s) => !s.is_wire_duplicate)).toBe(true);
  });

  test("leaves unset filters to the endpoint's defaults; a missing X-Query-Time is null", async () => {
    const { fetch, calls } = stubFetch(() => json(newsSearchMock));
    const result = await newsHttp({ baseUrl: "https://news.example", fetch }).search({ q: "flood" });
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ q: "flood" });
    expect(result.query_time).toBeNull();
  });
});

describe("alertsHttp (News v2.3 GET /api/v1/alerts)", () => {
  test("lists the active alerts unfiltered and returns the mock's items", async () => {
    const { fetch, calls } = stubFetch(() => json(alertsListMock));
    const list = await alertsHttp({ baseUrl: "https://news.example/", fetch }).list();

    const { url } = calls[0];
    expect(`${url.origin}${url.pathname}`).toBe("https://news.example/api/v1/alerts");
    expect([...url.searchParams]).toEqual([]);
    expect(list.items.map((a) => a.id)).toEqual(alertsListMock.items.map((a) => a.id));
    expect(list.items[0].affected_district_ids).toEqual(alertsListMock.items[0].affected_district_ids);
  });
});
