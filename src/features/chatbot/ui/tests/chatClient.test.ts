import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { streamChat } from "../chatClient";
import type { ChatRequest } from "../../contract/schemas";
import { collect, sse, sseResponse } from "./helpers";

const request: ChatRequest = {
  question: "sylhet e valo kacchi kothay?",
  history: [],
  context: { lang: "bn", selected_district_pcode: "BD6091", lens: "food" },
  visitor_id: "v_8kQ2nZxP4tLw9rYb",
};

const done = {
  outcome: "answered", refusal_reason: null, clarification: null, answer_lang: "bn",
  provider: "gemini", model: "m", fallback_used: false, usage: { llm_calls: 2, input_tokens: 1, output_tokens: 1 },
};

describe("streamChat", () => {
  it("POSTs the request as JSON to /api/v1/chat and yields known events in order", async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return sseResponse(sse("status", { state: "planning" }) + sse("mystery", {}) + sse("delta", { text: "hi" }) + sse("done", done));
    }) as unknown as typeof fetch;

    const events = await collect(streamChat({ baseUrl: "http://api.test/", request, fetchImpl }));

    assert.equal(seen?.url, "http://api.test/api/v1/chat");
    assert.equal(seen?.init.method, "POST");
    assert.deepEqual(JSON.parse(String(seen?.init.body)), request);
    assert.deepEqual(events.map((e) => e.event), ["status", "delta", "done"]);
  });

  it("turns a pre-stream 429 JSON body into an error event with retry_after_s", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { code: "rate_limited", message: "x", retry_after_s: 42 } }), {
        status: 429, headers: { "Content-Type": "application/json", "Retry-After": "42" },
      })) as unknown as typeof fetch;
    const events = await collect(streamChat({ baseUrl: "http://api.test", request, fetchImpl }));
    assert.deepEqual(events, [{ event: "error", data: { code: "rate_limited", retry_after_s: 42 } }]);
  });

  it("treats a stream that ends without done or error as upstream_down", async () => {
    const fetchImpl = (async () => sseResponse(sse("delta", { text: "partial" }))) as unknown as typeof fetch;
    const events = await collect(streamChat({ baseUrl: "http://api.test", request, fetchImpl }));
    assert.deepEqual(events.at(-1), { event: "error", data: { code: "upstream_down" } });
  });

  it("treats a network failure as upstream_down", async () => {
    const fetchImpl = (async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch;
    const events = await collect(streamChat({ baseUrl: "http://api.test", request, fetchImpl }));
    assert.deepEqual(events, [{ event: "error", data: { code: "upstream_down" } }]);
  });
});
