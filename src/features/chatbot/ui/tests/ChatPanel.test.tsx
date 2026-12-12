import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { act } from "react";
import { ChatPanel, type ChatPanelProps } from "../ChatPanel";
import type { Source } from "../../contract/schemas";
import { controllableStream, flush, render, sse, sseResponse, type Mounted } from "./helpers";

const BASE = "http://chat.test";

const food: Source = {
  n: 1, type: "food", id: "f00d5001-0000-4000-8000-000000000001",
  title_en: "Example Zindabazar Kacchi Ghor", title_bn: "উদাহরণ জিন্দাবাজার কাচ্চি ঘর",
  timestamp: null, district_id: "BD6091", deep_link: "/?lens=food&place=f00d5001-0000-4000-8000-000000000001",
  attribution: "© OpenStreetMap contributors (ODbL), Overture Maps",
  category: "restaurant", rating: 4.5, dataset_version: "2026-11-30",
};

const done = (extra: Record<string, unknown> = {}) => ({
  outcome: "answered", refusal_reason: null, clarification: null, answer_lang: "en",
  provider: "gemini", model: "m", fallback_used: false, usage: { llm_calls: 2, input_tokens: 1, output_tokens: 1 },
  ...extra,
});

/** Routes fetch: /health resolves per `health`, chat POSTs take queued responses. */
function installFetch(opts: { health?: () => Promise<Response> } = {}) {
  const chatBodies: Array<Record<string, any>> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const queue: Array<() => Response | Promise<Response>> = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (url === `${BASE}/health`) {
      return opts.health ? opts.health() : Response.json({ status: "ok", service: "rag_chatbot", version: "t", time: "2026-12-09T10:00:00+06:00" });
    }
    if (url === `${BASE}/api/v1/chat`) {
      chatBodies.push(JSON.parse(String(init?.body)));
      const next = queue.shift();
      if (!next) throw new Error("no queued chat response");
      return next();
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  return { chatBodies, queue, restore: () => { globalThis.fetch = original; } };
}

let mounted: Mounted | undefined;
let net: ReturnType<typeof installFetch>;

async function mount(props: Partial<ChatPanelProps> = {}) {
  mounted = await render(
    <ChatPanel lang="en" selectedDistrictPcode="BD6091" lens="food" navigate={() => {}} apiBaseUrl={BASE} {...props} />,
  );
  await flush();
  return mounted.container;
}

const q = (c: HTMLElement, sel: string) => c.querySelector(sel) as HTMLElement | null;

async function ask(c: HTMLElement, text: string) {
  const input = q(c, "textarea")! as HTMLTextAreaElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { q(c, "form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await flush();
}

beforeEach(() => { localStorage.clear(); net = installFetch(); });
afterEach(async () => { await mounted?.unmount(); mounted = undefined; net.restore(); });

describe("ChatPanel streaming", () => {
  it("renders source chips from `sources` before the answer finishes, then streams text", async () => {
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    const c = await mount();
    await ask(c, "kacchi in sylhet?");

    s.push(sse("status", { state: "searching:food" }) + sse("sources", { sources: [food] }));
    await flush();
    assert.ok(q(c, '[data-testid="source-chip"]')?.textContent?.includes("Example Zindabazar Kacchi Ghor"));
    assert.ok(!c.textContent?.includes("is popular"));

    s.push(sse("delta", { text: "Kacchi Ghor [1] " }) + sse("delta", { text: "is popular." }) + sse("done", done()));
    s.close();
    await flush();
    assert.ok(q(c, '[data-testid="assistant-bubble"]')?.textContent?.includes("is popular."));
  });

  it("sends the question with Map Context and a contract-valid visitor id", async () => {
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Hi!" }) + sse("done", done())));
    const c = await mount({ lang: "bn", lens: "news", selectedDistrictPcode: null });
    await ask(c, "hello");
    const body = net.chatBodies[0];
    assert.equal(body.question, "hello");
    assert.deepEqual(body.history, []);
    assert.deepEqual(body.context, { lang: "bn", selected_district_pcode: null, lens: "news" });
    assert.equal(body.visitor_id, localStorage.getItem("chat_visitor_id"));
  });

  it("navigates with the server-built deep link when a chip or an inline [n] is clicked", async () => {
    const urls: string[] = [];
    net.queue.push(() => sseResponse(sse("sources", { sources: [food] }) + sse("delta", { text: "Try [1] or [9]." }) + sse("done", done())));
    const c = await mount({ navigate: (u) => urls.push(u) });
    await ask(c, "kacchi?");
    await act(async () => q(c, '[data-testid="source-chip"]')!.click());
    await act(async () => q(c, '[data-testid="citation"]')!.click());
    assert.deepEqual(urls, [food.deep_link, food.deep_link]);
    assert.equal(c.querySelectorAll('[data-testid="citation"]').length, 1, "[9] has no Source, so it stays plain text");
  });

  it("replaces the bubble text on `replace`", async () => {
    net.queue.push(() => sseResponse(
      sse("sources", { sources: [] }) + sse("delta", { text: "uncited claim" }) +
      sse("replace", { text: "I couldn't find a reliable source for that.", reason: "no_valid_citations" }) +
      sse("done", done({ outcome: "refused", refusal_reason: "no_valid_citations" })),
    ));
    const c = await mount();
    await ask(c, "q");
    const bubble = q(c, '[data-testid="assistant-bubble"]')!;
    assert.ok(bubble.textContent?.includes("I couldn't find a reliable source for that."));
    assert.ok(!bubble.textContent?.includes("uncited claim"));
  });

  it("shows the ODbL attribution footer when a Food Source is present", async () => {
    net.queue.push(() => sseResponse(sse("sources", { sources: [food] }) + sse("delta", { text: "See [1]." }) + sse("done", done())));
    const c = await mount();
    await ask(c, "q");
    assert.ok(q(c, '[data-testid="attribution"]')?.textContent?.includes("OpenStreetMap contributors (ODbL)"));
  });

  it("sends the last turns as History, using the text the user saw", async () => {
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "draft" }) + sse("replace", { text: "Shown text", reason: "out_of_scope" }) + sse("done", done({ outcome: "refused", refusal_reason: "out_of_scope" }))));
    for (let i = 0; i < 4; i++) net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "ok" }) + sse("done", done())));
    const c = await mount();
    for (const text of ["one", "two", "three", "four", "five"]) await ask(c, text);
    assert.deepEqual(net.chatBodies[1].history, [{ role: "user", text: "one" }, { role: "assistant", text: "Shown text" }]);
    assert.equal(net.chatBodies[4].history.length, 6);
    assert.deepEqual(net.chatBodies[4].history.at(-1), { role: "assistant", text: "ok" });
    assert.deepEqual(net.chatBodies[4].history[0], { role: "user", text: "two" });
  });

  it("sends a clarification option's reply as the next question", async () => {
    const clarification = { kind: "place", options: [
      { label_en: "Sylhet district", label_bn: "সিলেট জেলা", reply: "Sylhet district", pcode: "BD6091" },
      { label_en: "Sylhet Sadar", label_bn: "সিলেট সদর", reply: "Sylhet Sadar upazila", pcode: "BD60916200" },
    ] };
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Which Sylhet?" }) + sse("done", done({ outcome: "clarified", clarification }))));
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "ok" }) + sse("done", done())));
    const c = await mount();
    await ask(c, "sylhet");
    const option = Array.from(c.querySelectorAll("button")).find((b) => b.textContent === "Sylhet Sadar")!;
    await act(async () => option.click());
    await flush();
    assert.equal(net.chatBodies[1].question, "Sylhet Sadar upazila");
  });
});

describe("ChatPanel failures", () => {
  it("keeps partial text when the stream drops and retries the same request", async () => {
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Full answer." }) + sse("done", done())));
    const c = await mount();
    await ask(c, "q");
    s.push(sse("sources", { sources: [] }) + sse("delta", { text: "Partial ans" }));
    await flush();
    s.fail();
    await flush();

    const bubble = q(c, '[data-testid="assistant-bubble"]')!;
    assert.ok(bubble.textContent?.includes("Partial ans"));
    const retry = Array.from(c.querySelectorAll("button")).find((b) => b.textContent === "Retry")!;
    assert.ok(retry, "Retry button shown");
    await act(async () => retry.click());
    await flush();

    assert.deepEqual(net.chatBodies[1], net.chatBodies[0]);
    assert.ok(q(c, '[data-testid="assistant-bubble"]')?.textContent?.includes("Full answer."));
    assert.equal(c.querySelectorAll('[data-testid="assistant-bubble"]').length, 1);
  });

  for (const [lang, code, expected] of [
    ["en", "rate_limited", "You're asking a bit fast"],
    ["bn", "rate_limited", "একটু দ্রুত প্রশ্ন"],
    ["en", "busy", "today's limit"],
    ["bn", "busy", "আজকের সীমা"],
  ] as const) {
    it(`shows a friendly ${lang} message for ${code}`, async () => {
      net.queue.push(() => Response.json(
        { error: { code, message: "server text", retry_after_s: 42 } },
        { status: code === "busy" ? 503 : 429, headers: { "Retry-After": "42" } },
      ));
      const c = await mount({ lang });
      await ask(c, "q");
      const bubble = q(c, '[data-testid="assistant-bubble"]')!;
      assert.ok(bubble.textContent?.includes(expected), bubble.textContent ?? "");
      assert.ok(!bubble.textContent?.includes("server text"));
    });
  }
});

describe("ChatPanel chrome", () => {
  it("follows the host's lang for its labels and omits the privacy notice", async () => {
    const c = await mount({ lang: "bn" });
    assert.equal(q(c, "h2")?.textContent, "অরা");
    assert.equal(q(c, '[data-testid="privacy-notice"]'), null);
    await mounted!.unmount();
    const c2 = await mount({ lang: "en" });
    assert.equal(q(c2, "h2")?.textContent, "Ora");
    assert.equal(q(c2, '[data-testid="privacy-notice"]'), null);
  });

  it("shows the waking-up banner on a cold start, keeps the draft, and clears it once warm", async () => {
    let wake!: () => void;
    net.restore();
    net = installFetch({
      health: () => new Promise((resolve) => {
        wake = () => resolve(Response.json({ status: "ok", service: "rag_chatbot", version: "t", time: "2026-12-09T10:00:00+06:00" }));
      }),
    });
    const c = await mount({ wakeBannerDelayMs: 5 });
    const input = q(c, "textarea") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "my draft");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    assert.ok(q(c, '[data-testid="warmup-banner"]')?.textContent?.includes("Waking up the assistant"));
    assert.equal((q(c, 'button[type="submit"]') as HTMLButtonElement).disabled, true);

    await act(async () => wake());
    await flush();
    assert.equal(q(c, '[data-testid="warmup-banner"]'), null);
    assert.equal((q(c, "textarea") as HTMLTextAreaElement).value, "my draft");
    assert.equal((q(c, 'button[type="submit"]') as HTMLButtonElement).disabled, false);
  });
});
