import { describe, expect, test } from "vitest";
import { ChatErrorResponseSchema, ChatSseEventSchema } from "../../contract/schemas";
import { inMemoryAlerts } from "../alerts/fake";
import { createChatApp } from "../app";
import { inMemoryFoodSearch } from "../food/fake";
import { inMemoryNewsSearch } from "../news/fake";
import { fixtureLlm } from "../llm/fake";
import smalltalkHi from "./fixtures/llm/smalltalk_hi.json";
import { chatBody, postChat } from "./support/request";
import { readSse } from "./support/sse";

function appWith(fixture = smalltalkHi) {
  return createChatApp({ llm: fixtureLlm(fixture), food: inMemoryFoodSearch(), alerts: inMemoryAlerts(), news: inMemoryNewsSearch() });
}

describe("POST /api/v1/chat", () => {
  test("a smalltalk question streams status(planning), sources, the answer text, then done(answered)", async () => {
    const res = await postChat(appWith(), chatBody({ question: "hi" }));

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);

    const events = await readSse(res);
    for (const e of events) expect(ChatSseEventSchema.safeParse(e).success).toBe(true);

    const names = events.map((e) => e.event);
    expect(names[0]).toBe("status");
    expect(events[0].data).toEqual({ state: "planning" });
    expect(names.filter((n) => n === "sources")).toHaveLength(1);
    const firstDelta = names.indexOf("delta");
    expect(firstDelta).toBeGreaterThan(names.indexOf("sources"));
    expect(names.at(-1)).toBe("done");

    const text = events.filter((e) => e.event === "delta").map((e) => (e.data as { text: string }).text).join("");
    expect(text).toBe("Hello! Ask me about food, news or official alerts anywhere in Bangladesh.");
    expect(events.at(-1)!.data).toMatchObject({ outcome: "answered", answer_lang: "en" });
  });

  test("a question over 1,000 characters is rejected with 400 bad_request before any stream", async () => {
    const res = await postChat(appWith(), chatBody({ question: "a".repeat(1001) }));

    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
    const body = await res.json();
    expect(ChatErrorResponseSchema.parse(body).error.code).toBe("bad_request");
  });

  test("a History of more than 6 turns is rejected with 400 bad_request", async () => {
    const turn = (i: number) => ({ role: i % 2 === 0 ? "user" : "assistant", text: `turn ${i}` });
    const res = await postChat(appWith(), chatBody({ history: Array.from({ length: 7 }, (_, i) => turn(i)) }));

    expect(res.status).toBe(400);
    expect(ChatErrorResponseSchema.parse(await res.json()).error.code).toBe("bad_request");
  });

  test("a History of exactly 6 turns is accepted", async () => {
    const turn = (i: number) => ({ role: i % 2 === 0 ? "user" : "assistant", text: `turn ${i}` });
    const res = await postChat(appWith(), chatBody({ history: Array.from({ length: 6 }, (_, i) => turn(i)) }));

    expect(res.status).toBe(200);
    expect((await readSse(res)).at(-1)!.event).toBe("done");
  });
});
